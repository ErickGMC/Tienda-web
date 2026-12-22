/**
 * API Route: /api/embed-producto
 * Genera el vector de embedding (768 dims) de un producto y lo guarda en Firestore.
 * Protegido fail-closed con x-embed-secret (Desktop POS) o Bearer Firebase ID Token (AE_POS).
 */

import { NextResponse } from 'next/server';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getGenAIClient, invalidateProductosCache } from '@/lib/rag/ragService';
import { verifyPosAdminOrEditorRequest } from '@/lib/firebase/verifyAuth';
import { checkRateLimit, getClientIp } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function getAdminDb() {
  if (getApps().length === 0) {
    initializeApp({
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'minimarket-flor-8d7f9',
    });
  }
  return getFirestore();
}

function parsearEtiquetas(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((e): e is string => typeof e === 'string');
  if (typeof raw === 'object') return Object.values(raw as Record<string, unknown>).filter((e): e is string => typeof e === 'string');
  if (typeof raw === 'string') {
    let val: unknown = raw;
    for (let i = 0; i < 4; i++) {
      try {
        val = JSON.parse(val as string);
        if (Array.isArray(val)) return val.filter((e): e is string => typeof e === 'string');
        if (typeof val !== 'string') break;
      } catch {
        return raw.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }
  }
  return [];
}

function inferirConceptosSemanticos(nombre: string, categoria: string, desc: string): string[] {
  const texto = `${nombre} ${categoria} ${desc}`.toLowerCase();
  const conceptos: string[] = [];

  if (/pollo|carne|huevo|queso|pescado|atun|patasca|carnero/.test(texto)) {
    conceptos.push('proteina', 'alimento proteico', 'desarrollo muscular', 'fuerza');
  }
  if (/agua|sporade|gatorade|rehidratante|cielo|mineral|isotonica|electrolito/.test(texto)) {
    conceptos.push('hidratacion', 'rehidratacion', 'calmar la sed', 'electrolitos', 'deporte');
  }
  if (/pan|leche|huevo|queso|avena|yogurt|platano/.test(texto)) {
    conceptos.push('desayuno', 'primera comida del dia', 'manana');
  }
  if (/arroz|fideo|tallarin|pollo|menu|aderezo|papa|lenteja/.test(texto)) {
    conceptos.push('almuerzo', 'segundo', 'comida criolla', 'guiso');
  }
  if (/lejia|clorox|desinfectante|limpieza|cloro|aseo/.test(texto)) {
    conceptos.push('limpieza', 'desinfeccion', 'aseo del hogar', 'higiene');
  }
  if (/chocolate|sublime|galleta|casino|morocha|lentejas|dulce/.test(texto)) {
    conceptos.push('antojo dulce', 'snack', 'golosina', 'piqueo');
  }
  if (/arroz|fideo|papa|pan|harina|avena/.test(texto)) {
    conceptos.push('carbohidratos', 'energia');
  }

  return conceptos;
}

function construirTextoRAG(p: {
  nombre: string;
  categoria?: string;
  descripcion?: string;
  etiquetas?: unknown;
  unidadMedida?: string;
  disponible?: boolean;
  precio?: number;
  etiquetaVariante?: string;
  esPrincipalWeb?: boolean;
}): string {
  const partes: string[] = [
    `Producto: ${p.nombre}`,
    `Categoría: ${p.categoria || 'Sin categoría'}`,
  ];

  if (p.descripcion && p.descripcion.trim()) {
    partes.push(`Descripción: ${p.descripcion.trim().slice(0, 800)}`);
  }

  const etiquetas = parsearEtiquetas(p.etiquetas);
  if (etiquetas.length > 0) {
    partes.push(`Etiquetas: ${etiquetas.slice(0, 30).join(', ')}`);
  }

  const conceptos = inferirConceptosSemanticos(p.nombre, p.categoria || '', p.descripcion || '');
  if (conceptos.length > 0) {
    partes.push(`Necesidades y Conceptos: ${conceptos.join(', ')}`);
  }

  if (p.unidadMedida && p.unidadMedida !== 'unidad') {
    partes.push(`Unidad: ${p.unidadMedida}`);
  }

  if (p.etiquetaVariante) {
    partes.push(`Presentación / Variante: ${p.etiquetaVariante}`);
  }

  if (p.esPrincipalWeb) {
    partes.push('Familia de productos con múltiples presentaciones');
  }

  partes.push(`Disponible: ${p.disponible !== false ? 'Sí' : 'No'}`);

  if (p.precio != null && Number(p.precio) > 0) {
    partes.push(`Precio: S/ ${Number(p.precio).toFixed(2)}`);
  }

  return partes.join('. ');
}

export async function POST(request: Request) {
  const clientIp = getClientIp(request);
  const limit = checkRateLimit(clientIp, 60, 60_000, 'embed-producto');
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Demasiadas solicitudes' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const authorized = await verifyPosAdminOrEditorRequest(request, 'x-embed-secret');
  if (!authorized) {
    console.warn('[embed-producto] Intento de acceso no autorizado bloqueado.');
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Body inválido' }, { status: 400 });
  }

  const {
    productoId,
    nombre,
    descripcion,
    categoria,
    etiquetas,
    precio,
    unidadMedida,
    disponible,
    etiquetaVariante,
    esPrincipalWeb,
  } = body || {};

  if (!productoId || typeof productoId !== 'string' || productoId.length > 128) {
    return NextResponse.json({ error: 'productoId válido es requerido' }, { status: 400 });
  }
  if (!nombre || typeof nombre !== 'string' || !nombre.trim() || nombre.length > 300) {
    return NextResponse.json({ error: 'nombre válido es requerido' }, { status: 400 });
  }

  const textoRAG = construirTextoRAG({
    nombre: nombre.trim(),
    descripcion: typeof descripcion === 'string' ? descripcion : undefined,
    categoria: typeof categoria === 'string' ? categoria : undefined,
    etiquetas,
    precio: typeof precio === 'number' ? precio : undefined,
    unidadMedida: typeof unidadMedida === 'string' ? unidadMedida : undefined,
    disponible: typeof disponible === 'boolean' ? disponible : undefined,
    etiquetaVariante: typeof etiquetaVariante === 'string' ? etiquetaVariante : undefined,
    esPrincipalWeb: typeof esPrincipalWeb === 'boolean' ? esPrincipalWeb : undefined,
  });

  const genAI = getGenAIClient();
  const modelo = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2';

  if (!genAI) {
    return NextResponse.json({ error: 'GEMINI_API_KEY no configurada' }, { status: 500 });
  }

  try {
    const embeddingModel = genAI.getGenerativeModel({ model: modelo });
    let embeddingValues: number[];
    try {
      const embedReq: Parameters<typeof embeddingModel.embedContent>[0] & { outputDimensionality?: number } = {
        content: { role: 'user', parts: [{ text: textoRAG }] },
        outputDimensionality: 768,
      };
      const result = await embeddingModel.embedContent(embedReq);
      embeddingValues = result.embedding.values.slice(0, 768);
    } catch {
      const fallback = await embeddingModel.embedContent(textoRAG);
      embeddingValues = fallback.embedding.values.slice(0, 768);
    }

    const adminDb = getAdminDb();
    await adminDb.collection('productos').doc(productoId).update({
      texto_rag: textoRAG,
      embedding: FieldValue.vector(embeddingValues),
      embedding_generado_en: new Date().toISOString(),
    });

    invalidateProductosCache();

    return NextResponse.json({
      success: true,
      productoId,
      dims: embeddingValues.length,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[embed-producto] Error generando embedding para "${nombre}":`, msg);
    return NextResponse.json({ error: 'Error generando embedding' }, { status: 500 });
  }
}
