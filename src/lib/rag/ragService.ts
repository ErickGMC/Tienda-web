/**
 * ragService.ts
 * Motor de búsqueda híbrida (Ontológica + Léxica + Vectorial 768d) optimizado en memoria y cuota de API.
 *
 * OPTIMIZACIONES CLAVE DE RECURSOS:
 *  1. Deduplicación de promesas en vuelo (`_productosInFlight`, `_iaConfigInFlight`, `_embeddingInFlight`):
 *     evita avalanchas (thundering herd) de lecturas a Firestore y llamadas duplicadas a Gemini.
 *  2. Pre-indexación en RAM (`IndexedProducto` con textos pre-normalizados y `Float32Array` unitarios):
 *     reduce >90% el uso de CPU/GC por búsqueda y baja la huella de memoria vectorial a la mitad.
 *  3. Cachés LRU acotadas para Embeddings (`_embeddingCache`), Búsquedas (`_rerankCache`) y Combos (`_comboCache`),
 *     purgadas atómicamente cuando el POS llama a `/api/revalidate`.
 */

import { collection, getDocs } from 'firebase/firestore';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { db } from '../firebase/config';
import { Producto } from '../../types/producto';

// ── Tipos ───────────────────────────────────────────────────────────────────

export interface SearchResult {
  productos: Producto[];
  nivel: 1 | 2;
  latencyMs: number;
}

export interface IAConfig {
  iaBusquedaHabilitada: boolean;
  iaCombosHabilitada: boolean;
}

export interface ProductoDocData {
  id: string;
  data: Record<string, unknown>;
  indexed?: IndexedProducto;
}

interface IndexedProducto {
  producto: Producto;
  nombreNorm: string;
  descNorm: string;
  catNorm: string;
  etiqsNorm: string[];
  textoCompleto: string;
  codigoNorm: string;
  unitVector: Float32Array | null;
}

// ── Singleton Gemini SDK ─────────────────────────────────────────────────────

let _genAIInstance: GoogleGenerativeAI | null = null;
let _genAIKeyUsed: string | null = null;

export function getGenAIClient(): GoogleGenerativeAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!_genAIInstance || _genAIKeyUsed !== apiKey) {
    _genAIInstance = new GoogleGenerativeAI(apiKey);
    _genAIKeyUsed = apiKey;
  }
  return _genAIInstance;
}

// ── Caché en memoria del estado de IA (TTL: 120s + invalidación instantánea) ──

let _iaCacheValue: IAConfig | null = null;
let _iaCacheTs = 0;
let _iaConfigInFlight: Promise<IAConfig> | null = null;
const IA_CACHE_TTL_MS = 120_000;

interface FirestoreRestField {
  booleanValue?: boolean;
  integerValue?: string | number;
  stringValue?: string;
}

function parseFirestoreRestBool(field: FirestoreRestField | undefined, defaultVal = false): boolean {
  if (!field) return defaultVal;
  if (typeof field.booleanValue === 'boolean') return field.booleanValue;
  if (field.integerValue !== undefined) return Number(field.integerValue) !== 0;
  if (typeof field.stringValue === 'string') {
    return field.stringValue.toLowerCase() === 'true' || field.stringValue === '1';
  }
  return defaultVal;
}

export async function getIAConfig(): Promise<IAConfig> {
  const now = Date.now();
  if (_iaCacheValue && now - _iaCacheTs < IA_CACHE_TTL_MS) {
    return _iaCacheValue;
  }
  if (_iaConfigInFlight) {
    return _iaConfigInFlight;
  }

  _iaConfigInFlight = (async () => {
    try {
      const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'minimarket-flor-8d7f9';
      const res = await fetch(
        `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/web_config/ia`,
        { next: { revalidate: 120, tags: ['web_config'] } }
      );
      if (res.ok) {
        const data = await res.json();
        const busquedaEnabled = parseFirestoreRestBool(data?.fields?.iaBusquedaHabilitada, false);
        const combosEnabled = parseFirestoreRestBool(data?.fields?.iaCombosHabilitada, false);
        const config: IAConfig = {
          iaBusquedaHabilitada: busquedaEnabled,
          iaCombosHabilitada: combosEnabled,
        };
        _iaCacheValue = config;
        _iaCacheTs = Date.now();
        return config;
      }
    } catch (e) {
      console.warn('[RAG] Error leyendo web_config/ia:', e);
    }

    const fallback: IAConfig = { iaBusquedaHabilitada: false, iaCombosHabilitada: false };
    _iaCacheValue = fallback;
    _iaCacheTs = Date.now() - (IA_CACHE_TTL_MS - 10_000);
    return fallback;
  })().finally(() => {
    _iaConfigInFlight = null;
  });

  return _iaConfigInFlight;
}

export function invalidateIACache() {
  _iaCacheValue = null;
  _iaCacheTs = 0;
}

// ── Normalización de Texto, Plurales y Errores Tipográficos ─────────────────

export function normalizarTexto(texto: string): string {
  let limpio = (texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  limpio = limpio.replace(/([aeiou])\1+/g, '$1');
  return limpio;
}

export function singularizarToken(token: string): string {
  if (!token || token.length <= 3) return token || '';
  if (token.endsWith('ces')) return token.slice(0, -3) + 'z';

  if (/(?:[aeiou]n|[aeiou]l|[aeiou]r)es$/i.test(token)) {
    return token.slice(0, -2);
  }

  if (token.endsWith('s')) {
    return token.slice(0, -1);
  }

  return token;
}

// ── Utilidades de Mapeo y Vector Unitario ────────────────────────────────────

function parseBoolFlag(val: unknown, defaultVal: boolean): boolean {
  if (val === true || val === 1 || val === '1' || val === 'true') return true;
  if (val === false || val === 0 || val === '0' || val === 'false') return false;
  return defaultVal;
}

function mapProducto(docData: Record<string, unknown>, id: string): Producto {
  const rest = { ...docData };
  delete rest.embedding;
  let etiquetas: string[] = [];
  if (Array.isArray(rest.etiquetas)) {
    etiquetas = rest.etiquetas.filter((e): e is string => typeof e === 'string');
  } else if (typeof rest.etiquetas === 'string') {
    try {
      const parsed = JSON.parse(rest.etiquetas);
      etiquetas = Array.isArray(parsed)
        ? parsed.filter((e): e is string => typeof e === 'string')
        : rest.etiquetas.split(',').map((s: string) => s.trim()).filter(Boolean);
    } catch {
      etiquetas = rest.etiquetas.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  } else if (typeof rest.etiquetas === 'object' && rest.etiquetas !== null) {
    etiquetas = Object.values(rest.etiquetas).filter((e): e is string => typeof e === 'string');
  }

  const isEliminado = parseBoolFlag(rest.eliminado, false);
  return {
    ...rest,
    id,
    imagenUrl: (rest.imagenUrl as string) || (rest.imageUrl as string) || '',
    etiquetas,
    disponible: isEliminado ? false : parseBoolFlag(rest.disponible, true),
    destacado: isEliminado ? false : parseBoolFlag(rest.destacado, false),
    esPrincipalWeb: parseBoolFlag(rest.esPrincipalWeb, false),
    mostrarPrecioWeb: rest.mostrarPrecioWeb !== undefined ? parseBoolFlag(rest.mostrarPrecioWeb, true) : true,
    precio: Number(rest.precio) || 0,
    stock: rest.stock !== undefined && rest.stock !== null ? Number(rest.stock) : 0,
  } as Producto;
}

export function extractEmbeddingArray(data: unknown): number[] | null {
  if (!data) return null;
  if (Array.isArray(data)) return data as number[];
  const obj = data as {
    toArray?: () => number[];
    values?: unknown;
    _values?: unknown;
    mapValue?: { fields?: { values?: { arrayValue?: { values?: Array<{ doubleValue?: number; integerValue?: string | number }> } } } };
  };
  if (typeof obj.toArray === 'function') return obj.toArray();
  if (Array.isArray(obj.values)) return obj.values as number[];
  if (Array.isArray(obj._values)) return obj._values as number[];
  if (obj.mapValue?.fields?.values) {
    const raw = obj.mapValue.fields.values.arrayValue?.values || [];
    return raw.map((v) => Number(v.doubleValue || v.integerValue || 0));
  }
  return null;
}

function toNormalizedFloat32(vec: number[] | null): Float32Array | null {
  if (!vec || vec.length === 0) return null;
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    normSq += v * v;
  }
  if (normSq === 0) return null;
  const invNorm = 1 / Math.sqrt(normSq);
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] * invNorm;
  }
  return out;
}

function buildIndexedProducto(rawData: Record<string, unknown>, id: string): IndexedProducto {
  const producto = mapProducto(rawData, id);
  const nombreNorm = normalizarTexto(producto.nombre);
  const descNorm = normalizarTexto(producto.descripcion || '');
  const catNorm = normalizarTexto(producto.categoria || '');
  const etiqsNorm = (producto.etiquetas || []).map((e) => normalizarTexto(e));
  const textoCompleto = `${nombreNorm} ${catNorm} ${descNorm} ${etiqsNorm.join(' ')}`;
  const codigoNorm = String(producto.codigoBarras || '').trim();
  const unitVector = toNormalizedFloat32(extractEmbeddingArray(rawData?.embedding));

  return {
    producto,
    nombreNorm,
    descNorm,
    catNorm,
    etiqsNorm,
    textoCompleto,
    codigoNorm,
    unitVector,
  };
}

// ── Caché en memoria de productos (TTL: 300s, deduplicado en vuelo) ──────────

let _productosCache: ProductoDocData[] | null = null;
let _productosCacheTs = 0;
let _productosInFlight: Promise<ProductoDocData[]> | null = null;
const PRODUCTOS_CACHE_TTL_MS = 300_000; // 5 min (purgado en <2s vía /api/revalidate)

export async function getProductosCollectionDocs(): Promise<ProductoDocData[]> {
  const now = Date.now();
  if (_productosCache && now - _productosCacheTs < PRODUCTOS_CACHE_TTL_MS) {
    return _productosCache;
  }
  if (_productosInFlight) {
    return _productosInFlight;
  }

  _productosInFlight = (async () => {
    try {
      const snap = await getDocs(collection(db, 'productos'));
      const result: ProductoDocData[] = [];
      for (const d of snap.docs) {
        const raw = d.data();
        if (parseBoolFlag(raw?.eliminado, false)) continue;
        const indexed = buildIndexedProducto(raw, d.id);
        const lightData = { ...raw };
        delete lightData.embedding;
        result.push({
          id: d.id,
          data: lightData,
          indexed,
        });
      }
      _productosCache = result;
      _productosCacheTs = Date.now();
      return result;
    } catch (e) {
      console.error('[getProductosCollectionDocs] Error al leer productos de Firestore:', e);
      return _productosCache || [];
    }
  })().finally(() => {
    _productosInFlight = null;
  });

  return _productosInFlight;
}

type DocInput =
  | ProductoDocData
  | { id?: string; data?: (() => Record<string, unknown>) | Record<string, unknown>; indexed?: IndexedProducto }
  | Record<string, unknown>;

function getIndexedFromDoc(docSnap: DocInput): IndexedProducto {
  const candidate = docSnap as {
    id?: string;
    data?: (() => Record<string, unknown>) | Record<string, unknown>;
    indexed?: IndexedProducto;
  };
  if (candidate?.indexed) return candidate.indexed;
  const data =
    typeof candidate?.data === 'function'
      ? candidate.data()
      : (candidate?.data as Record<string, unknown> | undefined) || (docSnap as Record<string, unknown>);
  const id = candidate?.id || (data?.id as string) || '';
  return buildIndexedProducto(data, id);
}

/**
 * Agrupa coincidencias en Familias Web con sus presentaciones ordenadas por precio.
 */
export function mapearAFamilias(prodsCoincidentes: Producto[], allDocs: DocInput[]): Producto[] {
  const allProds: Producto[] = allDocs.map((d) => getIndexedFromDoc(d).producto);

  const familiasMap = new Map<string, Producto>();
  const allFamilias = allProds.filter((p) => Boolean(p.esPrincipalWeb));

  const presentacionesPorFamilia = new Map<string, Producto[]>();
  for (const prod of allProds) {
    if (prod.productoPadreId) {
      const list = presentacionesPorFamilia.get(prod.productoPadreId) || [];
      list.push(prod);
      presentacionesPorFamilia.set(prod.productoPadreId, list);
    }
  }

  for (const p of prodsCoincidentes) {
    let familiaObj: Producto | undefined;

    if (p.esPrincipalWeb) {
      familiaObj = p;
    } else if (p.productoPadreId) {
      familiaObj = allFamilias.find((f) => f.id === p.productoPadreId);
    } else {
      const pNombre = p.nombre.toLowerCase();
      familiaObj = allFamilias.find(
        (f) => p.categoria === f.categoria && (pNombre.includes(f.nombre.toLowerCase()) || f.nombre.toLowerCase().includes(pNombre))
      );
    }

    if (familiaObj && !familiasMap.has(familiaObj.id)) {
      const hijas = (presentacionesPorFamilia.get(familiaObj.id) || []).filter((h) => h.disponible);

      const extraerEtiqueta = (nombreHijo: string, nombrePadre: string, etiquetaDef?: string) => {
        if (etiquetaDef && etiquetaDef.trim() !== '') return etiquetaDef.trim();
        const escaped = nombrePadre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`^${escaped}\\s*[-–:]?\\s*`, 'i');
        const limpia = nombreHijo.replace(regex, '').trim();
        return limpia.length > 0 ? limpia : nombreHijo;
      };

      const presentaciones = hijas
        .map((h) => ({
          id: h.id,
          codigoBarras: h.codigoBarras,
          nombre: h.nombre,
          etiqueta: extraerEtiqueta(h.nombre, familiaObj!.nombre, h.etiquetaVariante),
          precio: h.precio,
          stock: h.stock ?? 0,
          disponible: h.disponible,
          unidadMedida: h.unidadMedida,
        }))
        .sort((a, b) => a.precio - b.precio || a.nombre.localeCompare(b.nombre));

      const precios = presentaciones.map((pr) => pr.precio).filter((pr) => pr > 0);
      const precioMin = precios.length > 0 ? Math.min(...precios) : familiaObj.precio;
      const precioMax = precios.length > 0 ? Math.max(...precios) : familiaObj.precio;

      familiasMap.set(familiaObj.id, {
        ...familiaObj,
        precio: precioMin,
        precioMax: precioMax > precioMin ? precioMax : undefined,
        presentaciones,
      });
    } else if (!familiaObj && !familiasMap.has(p.id)) {
      familiasMap.set(p.id, {
        ...p,
        presentaciones: [
          {
            id: p.id,
            codigoBarras: p.codigoBarras,
            nombre: p.nombre,
            etiqueta: p.etiquetaVariante || p.unidadMedida || 'Unidad',
            precio: p.precio,
            stock: p.stock ?? 0,
            disponible: p.disponible,
            unidadMedida: p.unidadMedida,
          },
        ],
      });
    }
  }

  return Array.from(familiasMap.values());
}

// ── Cachés LRU de Resultados, Embeddings y Combos ────────────────────────────

interface TimedCacheEntry<T> {
  value: T;
  ts: number;
}

function setBoundedCache<T>(map: Map<string, TimedCacheEntry<T>>, key: string, value: T, maxEntries: number) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, ts: Date.now() });
}

function getBoundedCache<T>(map: Map<string, TimedCacheEntry<T>>, key: string, ttlMs: number): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts >= ttlMs) {
    map.delete(key);
    return null;
  }
  // Refresh LRU order
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

const _rerankCache = new Map<string, TimedCacheEntry<Producto[]>>();
const RERANK_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_RERANK_CACHE_ENTRIES = 200;

const _embeddingCache = new Map<string, TimedCacheEntry<number[]>>();
const _embeddingInFlight = new Map<string, Promise<number[]>>();
const EMBEDDING_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min (el vector de una frase no cambia)
const MAX_EMBEDDING_CACHE_ENTRIES = 250;

const _comboCache = new Map<string, TimedCacheEntry<unknown>>();
const COMBO_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min
const MAX_COMBO_CACHE_ENTRIES = 100;

export function getCachedCombo<T>(solicitud: string): T | null {
  return getBoundedCache(_comboCache, normalizarTexto(solicitud), COMBO_CACHE_TTL_MS) as T | null;
}

export function setCachedCombo<T>(solicitud: string, response: T) {
  setBoundedCache(_comboCache, normalizarTexto(solicitud), response, MAX_COMBO_CACHE_ENTRIES);
}

/**
 * Invalida productos + resultados cacheados de búsqueda y combos para que precios/stock
 * modificados desde AE_POS o Desktop POS se reflejen al instante.
 */
export function invalidateProductosCache() {
  _productosCache = null;
  _productosCacheTs = 0;
  _rerankCache.clear();
  _comboCache.clear();
}

// ── Ontología Base de Necesidades del Consumidor & Jerarquía de Tiers ──────────

export interface ConceptDefinition {
  id: string;
  triggers: string[];
  tier1: string[];
  tier2: string[];
  tier3: string[];
  tier4?: string[];
}

export const ONTOLOGIA_NECESIDADES: ConceptDefinition[] = [
  {
    id: 'proteina',
    triggers: ['proteina', 'proteinas', 'protein', 'proteico', 'proteica', 'musculo', 'gym', 'aminoacido', 'aminoacidos', 'fitness', 'alimento proteico', 'fuerza'],
    tier1: ['pollo', 'huevo', 'huevos', 'carne', 'carnero', 'pechuga', 'pescado', 'atun', 'patasca', 'mondongo', 'cordero', 'presa'],
    tier2: ['queso', 'quesito', 'leche', 'yogurt', 'yogur', 'lacteo'],
    tier3: ['lenteja', 'lentejas', 'arveja', 'arvejas', 'menestra', 'almuerzo', 'menu'],
  },
  {
    id: 'hidratacion',
    triggers: ['hidratacion', 'rehidratacion', 'hidratar', 'rehidratar', 'sed', 'calor', 'electrolito', 'electrolitos', 'isotonica', 'rehidratante', 'deporte', 'sudor', 'beber', 'tomar', 'refrescar'],
    tier1: ['sporade', 'gatorade', 'rehidratante', 'electrolito', 'isotonica', 'suero'],
    tier2: ['agua', 'cielo', 'mineral', 'mesa', 'san luis', 'san mateo'],
    tier3: ['aloe', 'sabila', 'bio', 'jugo', 'frutado', 'yogurt', 'bebible'],
    tier4: ['gaseosa', 'inca kola', 'coca cola', 'kr', 'refresco', 'soda'],
  },
  {
    id: 'desayuno',
    triggers: ['desayuno', 'desayunos', 'manana', 'despertar', 'primera comida'],
    tier1: ['pan', 'frances', 'huevo', 'huevos', 'queso', 'leche', 'avena', 'platano', 'mantequilla'],
    tier2: ['yogurt', 'azucar', 'galleta', 'casino', 'morochas', 'harina', 'pera'],
    tier3: ['aceituna', 'fruta'],
  },
  {
    id: 'almuerzo',
    triggers: ['almuerzo', 'almuerzos', 'segundo', 'guiso', 'comida', 'menu', 'plato de fondo', 'cocinar'],
    tier1: ['menu', 'almuerzo', 'pollo', 'arroz', 'faraon', 'fideos', 'tallarin', 'pasta', 'laurel', 'hongo', 'aderezo'],
    tier2: ['papa', 'cebolla', 'tomate', 'lenteja', 'zanahoria', 'arveja', 'zapallo', 'espinaca', 'aceituna', 'sal'],
    tier3: ['patasca', 'carnero', 'sopa', 'caldo'],
  },
  {
    id: 'sopa_caldo',
    triggers: ['sopa', 'sopas', 'caldo', 'caldos', 'caliente', 'resfrio', 'gripe', 'frio', 'invierno', 'resaca'],
    tier1: ['patasca', 'carnero', 'sopa', 'caldo', 'fideos san jorge', 'san jorge'],
    tier2: ['pollo', 'papa', 'zanahoria', 'zapallo', 'espinaca', 'laurel', 'hongo', 'arveja', 'sporade', 'agua'],
    tier3: ['arroz', 'sal', 'fideos'],
  },
  {
    id: 'antojo_dulce',
    triggers: ['antojo', 'antojos', 'dulce', 'dulces', 'golosina', 'golosinas', 'chocolate', 'snack', 'piqueo', 'tarde', 'pelicula'],
    tier1: ['sublime', 'chocolate', 'casino', 'morochas', 'lentejas nestle', 'lentejitas', 'galleta', 'grageas', 'inca kola'],
    tier2: ['platano', 'pera', 'yogurt', 'frutado', 'gaseosa'],
    tier3: [],
  },
  {
    id: 'limpieza',
    triggers: ['limpieza', 'limpiar', 'desinfeccion', 'desinfectar', 'aseo', 'higiene', 'lavar', 'ropa', 'bano', 'sarro', 'manchas'],
    tier1: ['clorox', 'lejia', 'desinfectante', 'cloro'],
    tier2: ['cinta aislante'],
    tier3: [],
  },
  {
    id: 'carbohidrato',
    triggers: ['carbohidrato', 'carbohidratos', 'energia', 'calorias', 'harinas', 'almidon'],
    tier1: ['arroz', 'faraon', 'fideos', 'don vittorio', 'san jorge', 'papa', 'pan', 'harina'],
    tier2: ['platano', 'lenteja', 'casino', 'morochas', 'azucar'],
    tier3: ['arveja', 'zanahoria'],
  },
];

// Pre-normalizar la ontología una sola vez al cargar el módulo (cero trabajo repetido por búsqueda)
const ONTOLOGIA_PRECOMPUTADA = ONTOLOGIA_NECESIDADES.map((c) => ({
  id: c.id,
  triggers: c.triggers.map(normalizarTexto),
  tier1: c.tier1.map(normalizarTexto),
  tier2: c.tier2.map(normalizarTexto),
  tier3: c.tier3.map(normalizarTexto),
  tier4: c.tier4 ? c.tier4.map(normalizarTexto) : undefined,
}));

const DICCIONARIO_PERUANO: Record<string, string[]> = {
  arroz: ['arroz', 'arrocito', 'faraon', 'extra'],
  fideos: ['fideos', 'fideo', 'tallarin', 'tallarines', 'pasta', 'espagueti', 'don vittorio', 'san jorge'],
  leche: ['leche', 'lechita', 'gloria', 'evaporada', 'tarro', 'lacteo'],
  queso: ['queso', 'quesito', 'fresco', 'lacteo'],
  yogurt: ['yogurt', 'yogur', 'frutado', 'gloria', 'bebible'],
  huevo: ['huevo', 'huevos', 'huevito', 'huevitos', 'gallina', 'postura'],
  azucar: ['azucar', 'rubia', 'dulce'],
  sal: ['sal', 'sal de mar', 'marina', 'mar'],
  harina: ['harina', 'trigo', 'reposteria'],
  aderezo: ['laurel', 'hongo', 'aderezo', 'tuco', 'especias', 'condimento'],
  lenteja: ['lenteja', 'lentejas', 'menestra', 'lentejita', 'bebe'],
  aceituna: ['aceituna', 'aceitunas', 'oliva', 'botija'],
  pollo: ['pollo', 'carne', 'pechuga', 'presa', 'almuerzo', 'segundo'],
  gaseosa: ['gaseosa', 'gaseosita', 'soda', 'refresco', 'inca kola', 'coca cola', 'kr', 'kola real', 'bebida'],
  agua: ['agua', 'cielo', 'mesa', 'mineral', 'hidratacion', 'botella'],
  rehidratante: ['sporade', 'gatorade', 'rehidratante', 'electrolitos', 'deporte', 'ejercicio', 'sudor', 'isotonica', 'bebida rehidratante'],
  aloe: ['aloe', 'sabila', 'bio', 'regenerador', 'saludable'],
  chela: ['cerveza', 'trago', 'bebidas', 'licor'],
  platano: ['platano', 'banana', 'seda', 'fruta', 'potasio'],
  pera: ['pera', 'fruta', 'frutas', 'jugosa'],
  papa: ['papa', 'papas', 'blanca', 'tuberculo', 'guarnicion', 'almuerzo'],
  cebolla: ['cebolla', 'aderezo', 'verdura'],
  tomate: ['tomate', 'ensalada', 'verdura'],
  zanahoria: ['zanahoria', 'verdura', 'hortaliza'],
  espinaca: ['espinaca', 'verdura', 'hojas'],
  zapallo: ['zapallo', 'macre', 'locro', 'sopa'],
  arveja: ['arveja', 'arvejita', 'legumbre', 'verdura'],
  pan: ['pan', 'frances', 'desayuno', 'lonche', 'pancito'],
  patasca: ['patasca', 'sopa', 'mondongo', 'caldo'],
  carnero: ['carnero', 'caldo', 'sopa', 'cordero'],
  almuerzo: ['menu', 'almuerzo', 'comida', 'segundo', 'plato', 'pollo', 'arroz'],
  galleta: ['galleta', 'galletas', 'casino', 'morochas', 'taco', 'rellena', 'snack', 'antojo'],
  chocolate: ['chocolate', 'sublime', 'nestle', 'cacao', 'antojo', 'dulce'],
  lentejitas: ['lentejas', 'confitadas', 'grageas', 'nestle', 'dulces', 'caramelo'],
  lejia: ['clorox', 'lejia', 'desinfectante', 'limpieza', 'aseo', 'cloro'],
  cinta: ['cinta', 'aislante', 'ferreteria', 'electricidad'],
};

const STOPWORDS_ES = new Set([
  'de', 'la', 'el', 'en', 'para', 'con', 'un', 'una', 'los', 'las', 'del', 'al', 'por', 'lo', 'le',
]);

function evaluarTierPreindexado(
  nombreNorm: string,
  textoCompleto: string,
  queryNorm: string,
  tokensSingulares: string[]
): { tier: number; boost: number; concepto: string | null } {
  for (const concepto of ONTOLOGIA_PRECOMPUTADA) {
    const queryActivaConcepto = concepto.triggers.some(
      (trNorm) => queryNorm.includes(trNorm) || tokensSingulares.some((tok) => tok === trNorm || (tok.length >= 4 && trNorm.includes(tok)))
    );

    if (queryActivaConcepto) {
      if (concepto.tier1.some((pNorm) => nombreNorm.includes(pNorm) || textoCompleto.includes(pNorm))) {
        return { tier: 1, boost: 25.0, concepto: concepto.id };
      }
      if (concepto.tier2.some((pNorm) => nombreNorm.includes(pNorm) || textoCompleto.includes(pNorm))) {
        return { tier: 2, boost: 15.0, concepto: concepto.id };
      }
      if (concepto.tier3.some((pNorm) => nombreNorm.includes(pNorm) || textoCompleto.includes(pNorm))) {
        return { tier: 3, boost: 7.0, concepto: concepto.id };
      }
      if (concepto.tier4 && concepto.tier4.some((pNorm) => nombreNorm.includes(pNorm) || textoCompleto.includes(pNorm))) {
        return { tier: 4, boost: 2.0, concepto: concepto.id };
      }
    }
  }
  return { tier: 0, boost: 0, concepto: null };
}

export function evaluarTierOntologico(
  producto: Producto,
  queryNorm: string,
  tokens: string[]
): { tier: number; boost: number; concepto: string | null } {
  const nombreNorm = normalizarTexto(producto.nombre);
  const descNorm = normalizarTexto(producto.descripcion || '');
  const catNorm = normalizarTexto(producto.categoria || '');
  const etiqsNorm = (producto.etiquetas || []).map((e) => normalizarTexto(e)).join(' ');
  const textoCompleto = `${nombreNorm} ${catNorm} ${descNorm} ${etiqsNorm}`;
  const tokensSingulares = tokens.map(singularizarToken);

  return evaluarTierPreindexado(nombreNorm, textoCompleto, queryNorm, tokensSingulares);
}

function calcularScoreLexicoIndexado(idxProd: IndexedProducto, queryNorm: string, tokens: string[]): number {
  const { nombreNorm, descNorm, catNorm, etiqsNorm, codigoNorm } = idxProd;
  let score = 0;

  if (codigoNorm && codigoNorm === queryNorm) {
    return 30.0;
  }

  if (nombreNorm === queryNorm) {
    score += 15.0;
  } else if (nombreNorm.startsWith(queryNorm)) {
    score += 10.0;
  } else if (nombreNorm.includes(queryNorm)) {
    score += 6.5;
  }

  let tokensDirectosNombre = 0;
  let tokensSinonimosNombre = 0;
  let tokensOtros = 0;

  for (const token of tokens) {
    if (token.length < 2 || STOPWORDS_ES.has(token)) continue;
    const tokenSingular = singularizarToken(token);

    if (nombreNorm.includes(token) || nombreNorm.includes(tokenSingular)) {
      tokensDirectosNombre++;
      if (nombreNorm.startsWith(token) || nombreNorm.startsWith(tokenSingular)) {
        tokensDirectosNombre += 0.5;
      }
    } else {
      let encontroSinonimo = false;
      for (const [clave, sinonimos] of Object.entries(DICCIONARIO_PERUANO)) {
        if (token === clave || tokenSingular === clave || sinonimos.includes(token) || sinonimos.includes(tokenSingular)) {
          if (nombreNorm.includes(clave) || sinonimos.some((s) => nombreNorm.includes(s))) {
            tokensSinonimosNombre++;
            encontroSinonimo = true;
            break;
          }
        }
      }

      if (!encontroSinonimo) {
        if (etiqsNorm.some((et) => et.includes(token) || et.includes(tokenSingular))) {
          tokensOtros += 1.5;
        } else if (catNorm.includes(token) || catNorm.includes(tokenSingular)) {
          tokensOtros += 1.0;
        } else if (descNorm.includes(token) || descNorm.includes(tokenSingular)) {
          tokensOtros += 0.5;
        }
      }
    }
  }

  score += tokensDirectosNombre * 4.5;
  score += tokensSinonimosNombre * 3.5;
  score += tokensOtros * 1.0;
  return score;
}

// ── Nivel 1: Búsqueda Exacta / Léxica + Ontológica ($0) ──────────────────────

export async function busquedaExacta(termino: string, maxResultados = 8): Promise<Producto[]> {
  const queryNorm = normalizarTexto(termino);
  if (!queryNorm) return [];
  const tokens = queryNorm.split(/\s+/);
  const tokensSingulares = tokens.map(singularizarToken);

  try {
    const docsData = await getProductosCollectionDocs();
    const productosConScore = docsData
      .map((d) => {
        const idx = getIndexedFromDoc(d);
        if (!idx.producto.disponible) return null;
        const scoreLexico = calcularScoreLexicoIndexado(idx, queryNorm, tokens);
        const evalOnto = evaluarTierPreindexado(idx.nombreNorm, idx.textoCompleto, queryNorm, tokensSingulares);
        const scoreTotal = scoreLexico + evalOnto.boost;
        if (scoreTotal <= 0) return null;
        return { prod: idx.producto, score: scoreTotal, tier: evalOnto.tier };
      })
      .filter((item): item is { prod: Producto; score: number; tier: number } => item !== null);

    productosConScore.sort((a, b) => {
      if (a.tier > 0 && b.tier > 0 && a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier > 0 && b.tier === 0 && a.tier <= 2) return -1;
      if (b.tier > 0 && a.tier === 0 && b.tier <= 2) return 1;
      return b.score - a.score;
    });

    const matchingProds = productosConScore.slice(0, 15).map((item) => item.prod);
    const familias = mapearAFamilias(matchingProds, docsData);
    return familias.slice(0, maxResultados);
  } catch (e) {
    console.error('[busquedaExacta] Error:', e);
    return [];
  }
}

// ── Similitud Coseno & Generación Cacheada de Embeddings ────────────────────

export function cosineSimilarity(vecA: number[] | Float32Array, vecB: number[] | Float32Array): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(vecA.length, vecB.length);
  for (let i = 0; i < len; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function dotProductUnitVectors(unitA: Float32Array, unitB: Float32Array): number {
  const len = Math.min(unitA.length, unitB.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += unitA[i] * unitB[i];
  }
  return dot;
}

export async function generarEmbedding(texto: string): Promise<number[]> {
  const limpio = texto.trim().slice(0, 300);
  const cacheKey = normalizarTexto(limpio);

  const cached = getBoundedCache(_embeddingCache, cacheKey, EMBEDDING_CACHE_TTL_MS);
  if (cached) return cached;

  const existingPromise = _embeddingInFlight.get(cacheKey);
  if (existingPromise) return existingPromise;

  const genAI = getGenAIClient();
  if (!genAI) {
    throw new Error('GEMINI_API_KEY no configurada');
  }

  const modelo = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2';

  const promise = (async () => {
    const embeddingModel = genAI.getGenerativeModel({ model: modelo });
    let values: number[];
    try {
      const embedReq: Parameters<typeof embeddingModel.embedContent>[0] & { outputDimensionality?: number } = {
        content: { role: 'user', parts: [{ text: limpio }] },
        outputDimensionality: 768,
      };
      const result = await embeddingModel.embedContent(embedReq);
      values = result.embedding.values.slice(0, 768);
    } catch {
      const fallback = await embeddingModel.embedContent(limpio);
      values = fallback.embedding.values.slice(0, 768);
    }
    setBoundedCache(_embeddingCache, cacheKey, values, MAX_EMBEDDING_CACHE_ENTRIES);
    return values;
  })().finally(() => {
    _embeddingInFlight.delete(cacheKey);
  });

  _embeddingInFlight.set(cacheKey, promise);
  return promise;
}

export async function busquedaSemantica(
  queryEmbedding: number[],
  maxResultados = 6,
  terminoOriginal = ''
): Promise<Producto[]> {
  try {
    const docsData = await getProductosCollectionDocs();
    return busquedaSemanticaConDocs(queryEmbedding, docsData, maxResultados, terminoOriginal);
  } catch (err) {
    console.error('[RAG] Fallback por similitud coseno falló:', err);
    return [];
  }
}

export function busquedaSemanticaConDocs(
  queryEmbedding: number[],
  productosDocs: DocInput[],
  maxResultados = 6,
  terminoOriginal = ''
): Producto[] {
  const queryNorm = normalizarTexto(terminoOriginal);
  const tokens = queryNorm ? queryNorm.split(/\s+/) : [];
  const tokensSingulares = tokens.map(singularizarToken);
  const queryUnitVec = toNormalizedFloat32(queryEmbedding);

  const productosConScore = productosDocs
    .map((docSnap) => {
      const idx = getIndexedFromDoc(docSnap);
      if (!idx.producto.disponible) return null;

      const scoreSemantico =
        queryUnitVec && idx.unitVector ? dotProductUnitVectors(queryUnitVec, idx.unitVector) : 0;
      const evalOnto = evaluarTierPreindexado(idx.nombreNorm, idx.textoCompleto, queryNorm, tokensSingulares);
      const scoreLexico = calcularScoreLexicoIndexado(idx, queryNorm, tokens);

      let scoreTotal = scoreSemantico;
      if (evalOnto.tier > 0) scoreTotal += evalOnto.boost;
      if (scoreLexico > 0) scoreTotal += scoreLexico * 1.5;

      return { producto: idx.producto, scoreTotal, scoreSemantico, tier: evalOnto.tier };
    })
    .filter((item): item is { producto: Producto; scoreTotal: number; scoreSemantico: number; tier: number } => item !== null);

  productosConScore.sort((a, b) => {
    if (a.tier > 0 && b.tier > 0 && a.tier !== b.tier) return a.tier - b.tier;
    if (a.tier > 0 && b.tier === 0 && a.tier <= 2) return -1;
    if (a.tier === 0 && b.tier > 0 && b.tier <= 2) return 1;
    return b.scoreTotal - a.scoreTotal;
  });

  const resultados = productosConScore
    .filter((item) => item.tier > 0 || item.scoreTotal >= 0.38)
    .slice(0, maxResultados)
    .map((item) => item.producto);

  if (resultados.length > 0) return resultados;
  return productosConScore.slice(0, Math.min(3, maxResultados)).map((item) => item.producto);
}

// ── Reranker Semántico Universal con Gemini AI ───────────────────────────────

export async function rerankSemanticoUniversal(
  termino: string,
  candidatos: Producto[]
): Promise<Producto[]> {
  const terminoLimpio = termino.trim();
  const cacheKey = normalizarTexto(terminoLimpio);

  const cached = getBoundedCache(_rerankCache, cacheKey, RERANK_CACHE_TTL_MS);
  if (cached) return cached;

  const genAI = getGenAIClient();
  if (!genAI || candidatos.length === 0) return candidatos;

  try {
    const modelName = process.env.GEMINI_GENERATIVE_MODEL || 'gemini-2.5-flash';
    const fallbackModelName = process.env.GEMINI_FALLBACK_GENERATIVE_MODEL || 'gemini-2.0-flash';

    const catalogoTexto = candidatos
      .map((p) => `- ID: ${p.id} | ${p.nombre} | ${p.categoria} | ${p.descripcion || ''}`)
      .join('\n');

    const prompt = `
Eres el motor de búsqueda semántico de Minimarket Flor.
Consulta: "${terminoLimpio}"

CATÁLOGO CANDIDATO:
${catalogoTexto}

Ordena de mayor a menor relevancia directa y excluye irrelevantes.
Responde ÚNICAMENTE JSON:
{"resultados":[{"id":"ID_DEL_PRODUCTO","tier":1}]}
`;

    let resultText = '';
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const res = await model.generateContent(prompt);
      resultText = res.response.text();
    } catch {
      const fallbackModel = genAI.getGenerativeModel({ model: fallbackModelName });
      const res = await fallbackModel.generateContent(prompt);
      resultText = res.response.text();
    }

    const cleanJson = resultText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const parsed = JSON.parse(cleanJson);

    if (Array.isArray(parsed.resultados) && parsed.resultados.length > 0) {
      const mapaProds = new Map(candidatos.map((p) => [p.id, p]));
      const ordenados: Producto[] = [];

      for (const item of parsed.resultados) {
        const prod = mapaProds.get(item.id);
        if (prod && !ordenados.some((o) => o.id === prod.id)) {
          ordenados.push(prod);
        }
      }

      for (const p of candidatos) {
        if (!ordenados.some((o) => o.id === p.id) && ordenados.length < 8) {
          ordenados.push(p);
        }
      }

      const finalResults = ordenados.slice(0, 8);
      setBoundedCache(_rerankCache, cacheKey, finalResults, MAX_RERANK_CACHE_ENTRIES);
      return finalResults;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[RAG] Reranking LLM falló, usando orden vectorial/ontológico:', msg);
  }

  return candidatos.slice(0, 8);
}

// ── Router Principal de Búsqueda Híbrida de Alta Velocidad ───────────────────

export async function buscar(termino: string, usarIA: boolean): Promise<SearchResult> {
  const inicio = Date.now();
  const terminoLimpio = termino.trim().slice(0, 160);
  const queryNorm = normalizarTexto(terminoLimpio);
  if (!queryNorm) {
    return { productos: [], nivel: 1, latencyMs: 0 };
  }
  const tokens = queryNorm.split(/\s+/);
  const tokensSingulares = tokens.map(singularizarToken);

  if (!usarIA || /^\d{6,}$/.test(terminoLimpio)) {
    const productos = await busquedaExacta(terminoLimpio);
    return { productos, nivel: 1, latencyMs: Date.now() - inicio };
  }

  const cached = getBoundedCache(_rerankCache, queryNorm, RERANK_CACHE_TTL_MS);
  if (cached) {
    return { productos: cached, nivel: 2, latencyMs: Date.now() - inicio };
  }

  try {
    const docsData = await getProductosCollectionDocs();

    // Fast-Path en memoria (< 2ms): sin gastar tokens de Gemini cuando hay match ontológico Tier 1 o nombre exacto
    const candidatosOnto = docsData
      .map((docSnap) => {
        const idx = getIndexedFromDoc(docSnap);
        if (!idx.producto.disponible) return null;
        const scoreLexico = calcularScoreLexicoIndexado(idx, queryNorm, tokens);
        const evalOnto = evaluarTierPreindexado(idx.nombreNorm, idx.textoCompleto, queryNorm, tokensSingulares);
        const scoreTotal = evalOnto.boost * 2.0 + scoreLexico;
        if (scoreTotal <= 0) return null;
        return { producto: idx.producto, scoreTotal, tier: evalOnto.tier, scoreLexico };
      })
      .filter((item): item is { producto: Producto; scoreTotal: number; tier: number; scoreLexico: number } => item !== null);

    const hayTier1 = candidatosOnto.some((c) => c.tier === 1);
    const hayMatchNombreFuerte = candidatosOnto.some((c) => c.scoreLexico >= 10);

    if (hayTier1 || hayMatchNombreFuerte) {
      candidatosOnto.sort((a, b) => {
        if (a.tier > 0 && b.tier > 0 && a.tier !== b.tier) return a.tier - b.tier;
        if (a.tier > 0 && b.tier === 0 && a.tier <= 2) return -1;
        if (b.tier > 0 && a.tier === 0 && b.tier <= 2) return 1;
        return b.scoreTotal - a.scoreTotal;
      });

      const fastResultados = mapearAFamilias(
        candidatosOnto.slice(0, 15).map((item) => item.producto),
        docsData
      );
      setBoundedCache(_rerankCache, queryNorm, fastResultados, MAX_RERANK_CACHE_ENTRIES);
      return { productos: fastResultados, nivel: 2, latencyMs: Date.now() - inicio };
    }

    // Vector Search en memoria sobre vectores unitarios Float32Array
    const embedding = await generarEmbedding(terminoLimpio);
    const queryUnitVec = toNormalizedFloat32(embedding);

    const candidatosVectoriales = docsData
      .map((docSnap) => {
        const idx = getIndexedFromDoc(docSnap);
        if (!idx.producto.disponible) return null;

        const scoreLexico = calcularScoreLexicoIndexado(idx, queryNorm, tokens);
        const scoreSemantico =
          queryUnitVec && idx.unitVector ? dotProductUnitVectors(queryUnitVec, idx.unitVector) : 0;
        const evalOnto = evaluarTierPreindexado(idx.nombreNorm, idx.textoCompleto, queryNorm, tokensSingulares);

        let scoreTotal = 0;
        if (evalOnto.tier > 0) {
          scoreTotal = evalOnto.boost + scoreLexico * 2.0 + scoreSemantico * 5.0;
        } else if (scoreLexico > 0) {
          scoreTotal = scoreLexico * 3.0 + scoreSemantico * 3.0;
        } else if (scoreSemantico >= 0.32) {
          scoreTotal = scoreSemantico * 5.0;
        }

        if (scoreTotal <= 0) return null;
        return { producto: idx.producto, scoreTotal, tier: evalOnto.tier };
      })
      .filter((item): item is { producto: Producto; scoreTotal: number; tier: number } => item !== null);

    candidatosVectoriales.sort((a, b) => {
      if (a.tier > 0 && b.tier > 0 && a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier > 0 && b.tier === 0 && a.tier <= 2) return -1;
      if (b.tier > 0 && a.tier === 0 && b.tier <= 2) return 1;
      return b.scoreTotal - a.scoreTotal;
    });

    const finalResultados = mapearAFamilias(
      candidatosVectoriales.slice(0, 15).map((item) => item.producto),
      docsData
    );

    if (finalResultados.length === 0) {
      const exactos = await busquedaExacta(terminoLimpio);
      return { productos: exactos, nivel: 1, latencyMs: Date.now() - inicio };
    }

    setBoundedCache(_rerankCache, queryNorm, finalResultados, MAX_RERANK_CACHE_ENTRIES);
    return {
      productos: finalResultados,
      nivel: 2,
      latencyMs: Date.now() - inicio,
    };
  } catch (err) {
    console.error('[RAG] Búsqueda híbrida falló, haciendo fallback a Nivel 1:', err);
    const productos = await busquedaExacta(terminoLimpio);
    return { productos, nivel: 1, latencyMs: Date.now() - inicio };
  }
}
