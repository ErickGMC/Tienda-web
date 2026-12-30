/**
 * API Route: /api/combos-ia
 * Armador de Combos con Gemini AI con caché LRU en memoria, ahorro de llamadas Embedding
 * y fallback algorítmico 100% resiliente (incluso sin GEMINI_API_KEY o sin cuota).
 */

import { NextResponse } from 'next/server';
import { getWebConfig, getEmpresaConfig } from '@/lib/actions';
import {
  getIAConfig,
  getGenAIClient,
  generarEmbedding,
  busquedaSemantica,
  busquedaExacta,
  evaluarTierOntologico,
  normalizarTexto,
  getCachedCombo,
  setCachedCombo,
} from '@/lib/rag/ragService';
import { checkRateLimit, getClientIp } from '@/lib/rateLimiter';
import { Producto } from '@/types/producto';

export interface ProductoCombo {
  id: string;
  nombre: string;
  precio: number;
  cantidad: number;
  subtotal: number;
  imagenUrl?: string;
  mostrarPrecioWeb?: boolean;
  tier?: number;
}

export interface ComboResponse {
  titulo: string;
  descripcion: string;
  productos: ProductoCombo[];
  totalEstimado: number;
  preciosOcultos?: boolean;
}

export async function POST(request: Request) {
  try {
    const [iaConfig, webConfig, empresaConfig] = await Promise.all([
      getIAConfig(),
      getWebConfig(),
      getEmpresaConfig(),
    ]);
    if (!iaConfig.iaCombosHabilitada) {
      return NextResponse.json(
        { error: 'IA_DISABLED', mensaje: 'El servicio de IA de combos está temporalmente deshabilitado.' },
        { status: 503 }
      );
    }

    const mostrarPreciosGlobal = Boolean(webConfig?.mostrarPrecios);
    const storeName =
      webConfig?.nombreTienda?.trim() ||
      empresaConfig?.nombreComercial?.trim() ||
      'Minimarket Flor';

    const clientIp = getClientIp(request);
    const limit = checkRateLimit(clientIp, 10, 60_000, 'combos-ia');
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'RATE_LIMIT_EXCEEDED', mensaje: 'Demasiadas solicitudes. Por favor intente en un minuto.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      );
    }

    let body: { solicitud?: unknown };
    try {
      body = (await request.json()) as { solicitud?: unknown };
    } catch {
      return NextResponse.json({ error: 'Solicitud JSON inválida' }, { status: 400 });
    }

    const { solicitud } = body || {};
    if (!solicitud || typeof solicitud !== 'string' || solicitud.trim().length < 5 || solicitud.length > 300) {
      return NextResponse.json({ error: 'Solicitud inválida (debe tener entre 5 y 300 caracteres)' }, { status: 400 });
    }

    const solicitudLimpia = solicitud.trim().replace(/\s+/g, ' ');
    const comboCacheKey = `${mostrarPreciosGlobal ? 'p1' : 'p0'}:${solicitudLimpia}`;

    // 1. Respuesta en 0ms y 0 tokens para combos frecuentes o chips sugeridos
    const cachedCombo = getCachedCombo<ComboResponse>(comboCacheKey);
    if (cachedCombo) {
      return NextResponse.json(cachedCombo, { headers: { 'X-Combo-Cache': 'HIT' } });
    }

    const queryNorm = normalizarTexto(solicitudLimpia);
    const tokens = queryNorm.split(/\s+/);
    const genAI = getGenAIClient();

    // 2. Recuperación eficiente: primero búsqueda léxica/ontológica ($0).
    //    Solo generamos embedding si hay API key y la búsqueda exacta trajo pocos candidatos (< 8).
    const exactos = await busquedaExacta(solicitudLimpia, 24);
    let semanticos: Producto[] = [];

    if (genAI && exactos.length < 8) {
      try {
        const embedding = await generarEmbedding(solicitudLimpia);
        semanticos = await busquedaSemantica(embedding, 24, solicitudLimpia);
      } catch (embErr: unknown) {
        const msg = embErr instanceof Error ? embErr.message : String(embErr);
        console.warn('[combos-ia] Embedding no disponible, continuando con candidatos ontológicos/léxicos:', msg);
      }
    }

    const mapaCandidatos = new Map<string, Producto>();
    for (const p of exactos) mapaCandidatos.set(p.id, p);
    for (const p of semanticos) mapaCandidatos.set(p.id, p);

    const productosRelevantes = Array.from(mapaCandidatos.values()).filter(
      (p) => p.disponible && (p.stock === undefined || p.stock > 0 || (p.presentaciones?.some((pr) => pr.stock > 0) ?? true))
    );

    if (productosRelevantes.length === 0) {
      return NextResponse.json({
        titulo: 'Sin resultados',
        descripcion: 'No encontramos productos disponibles para tu solicitud en este momento.',
        productos: [],
        totalEstimado: 0,
      } as ComboResponse);
    }

    const generarComboAlgoritmico = () => {
      const topProds = productosRelevantes.slice(0, 5);
      const productosCombo: ProductoCombo[] = topProds.map((prod) => {
        const showItemPrice = mostrarPreciosGlobal && prod.mostrarPrecioWeb !== false && prod.precio > 0;
        const visiblePrice = showItemPrice ? prod.precio : 0;
        return {
          id: prod.id,
          nombre: prod.nombre,
          precio: visiblePrice,
          cantidad: 1,
          subtotal: showItemPrice ? Math.round(prod.precio * 100) / 100 : 0,
          imagenUrl: prod.imagenUrl,
          mostrarPrecioWeb: showItemPrice,
          tier: 1,
        };
      });

      const totalEstimado = mostrarPreciosGlobal
        ? Math.round(
            productosCombo.reduce((acc, p) => acc + (p.mostrarPrecioWeb ? p.subtotal : 0), 0) * 100
          ) / 100
        : 0;

      const fallbackRes: ComboResponse = {
        titulo: `Combo: ${solicitudLimpia.slice(0, 28)}`,
        descripcion: 'Seleccionamos los productos más recomendados y disponibles en bodega para tu pedido.',
        productos: productosCombo,
        totalEstimado,
        preciosOcultos: !mostrarPreciosGlobal,
      };
      return NextResponse.json(fallbackRes);
    };

    if (!genAI) {
      return generarComboAlgoritmico();
    }

    // Limitar contexto a los 22 candidatos más relevantes para ahorrar tokens de entrada en Gemini
    const catalogoContexto = productosRelevantes
      .slice(0, 22)
      .map((p) => {
        const priceSegment =
          mostrarPreciosGlobal && p.mostrarPrecioWeb !== false && p.precio > 0
            ? ` | S/ ${p.precio.toFixed(2)}`
            : '';
        return `- ID: ${p.id} | ${p.nombre}${priceSegment} | Cat: ${p.categoria}`;
      })
      .join('\n');

    const primaryModelName = process.env.GEMINI_GENERATIVE_MODEL || 'gemini-2.5-flash';
    const fallbackModelName = process.env.GEMINI_FALLBACK_GENERATIVE_MODEL || 'gemini-2.0-flash';

    const prompt = `Eres el casero experto de ${storeName} (bodega peruana).
Arma un combo coherente con la gastronomía y costumbres del Perú para:
"${solicitudLimpia}"

CATÁLOGO DISPONIBLE (usa SOLO estos IDs exactos):
${catalogoContexto}

REGLAS:
1. Pon primero los productos principales que resuelven directamente la solicitud y después los complementos.
2. 'cantidad' es un entero entre 1 y 8 unidades/paquetes (nunca gramos).
3. ${
      mostrarPreciosGlobal
        ? 'Si el cliente indica presupuesto (ej. S/ 20), la suma (precio * cantidad) no debe superarlo.'
        : 'No inventes ni menciones precios en la descripción.'
    }
4. Responde SOLO JSON válido sin bloques markdown:
{"titulo":"Máx 5 palabras","descripcion":"2 oraciones cálidas explicando el combo.","productos":[{"id":"ID_EXACTO","nombre":"Nombre","cantidad":1}]}`;

    let result;
    try {
      const primaryModel = genAI.getGenerativeModel({ model: primaryModelName });
      result = await primaryModel.generateContent(prompt);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[combos-ia] Modelo principal (${primaryModelName}) falló: ${msg}. Probando respaldo...`);
      try {
        const fallbackModel = genAI.getGenerativeModel({ model: fallbackModelName });
        result = await fallbackModel.generateContent(prompt);
      } catch (fallbackErr: unknown) {
        const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        console.warn(`[combos-ia] Respaldo falló, usando fallback algorítmico: ${fbMsg}`);
        return generarComboAlgoritmico();
      }
    }

    const jsonStr = result.response.text().replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    let llmResponse: { titulo: string; descripcion: string; productos: { id: string; nombre?: string; cantidad: number }[] };

    try {
      llmResponse = JSON.parse(jsonStr);
      if (!Array.isArray(llmResponse.productos)) throw new Error('productos no es array');
    } catch {
      return generarComboAlgoritmico();
    }

    const productosById = new Map(productosRelevantes.map((p) => [p.id, p]));
    const productosByName = new Map(productosRelevantes.map((p) => [p.nombre.toLowerCase().trim(), p]));
    const seenIds = new Set<string>();

    const productosCombo: ProductoCombo[] = llmResponse.productos
      .map((item, originalIndex): ProductoCombo | null => {
        let prod = productosById.get(item.id);
        if (!prod && item.nombre) {
          prod = productosByName.get(item.nombre.toLowerCase().trim());
        }
        if (!prod && item.nombre) {
          const itemNombreNorm = item.nombre.toLowerCase();
          prod = productosRelevantes.find(
            (p) => p.nombre.toLowerCase().includes(itemNombreNorm) || itemNombreNorm.includes(p.nombre.toLowerCase())
          );
        }
        if (!prod || seenIds.has(prod.id)) return null;
        seenIds.add(prod.id);

        const cantidad = Math.min(8, Math.max(1, Math.round(Number(item.cantidad) || 1)));
        const evalOnto = evaluarTierOntologico(prod, queryNorm, tokens);
        const showItemPrice = mostrarPreciosGlobal && prod.mostrarPrecioWeb !== false && prod.precio > 0;
        const visiblePrice = showItemPrice ? prod.precio : 0;
        const subtotal = showItemPrice ? Math.round(prod.precio * cantidad * 100) / 100 : 0;

        return {
          id: prod.id,
          nombre: prod.nombre,
          precio: visiblePrice,
          cantidad,
          subtotal,
          imagenUrl: prod.imagenUrl,
          mostrarPrecioWeb: showItemPrice,
          tier: evalOnto.tier > 0 ? evalOnto.tier : originalIndex + 10,
        };
      })
      .filter((p): p is ProductoCombo => p !== null);

    if (productosCombo.length === 0) {
      return generarComboAlgoritmico();
    }

    productosCombo.sort((a, b) => (a.tier ?? 99) - (b.tier ?? 99));

    const totalEstimado = mostrarPreciosGlobal
      ? Math.round(
          productosCombo.reduce((acc, p) => acc + (p.mostrarPrecioWeb ? p.subtotal : 0), 0) * 100
        ) / 100
      : 0;

    const response: ComboResponse = {
      titulo: llmResponse.titulo || 'Combo Personalizado',
      descripcion: llmResponse.descripcion || 'Productos seleccionados según tu solicitud.',
      productos: productosCombo,
      totalEstimado,
      preciosOcultos: !mostrarPreciosGlobal,
    };

    setCachedCombo(comboCacheKey, response);
    return NextResponse.json(response, { headers: { 'X-Combo-Cache': 'MISS' } });
  } catch (error: unknown) {
    console.error('[API /combos-ia] Error:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
