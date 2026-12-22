/**
 * API Route: /api/search-ia
 * Búsqueda híbrida acotada en longitud y protegida con rate limiting por namespace.
 */

import { NextResponse } from 'next/server';
import { buscar, getIAConfig } from '@/lib/rag/ragService';
import { checkRateLimit, getClientIp } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const limit = checkRateLimit(clientIp, 30, 60_000, 'search-ia');
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'RATE_LIMIT_EXCEEDED', mensaje: 'Demasiadas búsquedas consecutivas.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      );
    }

    let body: { termino?: unknown };
    try {
      body = (await request.json()) as { termino?: unknown };
    } catch {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
    }

    const rawTermino = typeof body?.termino === 'string' ? body.termino.trim().replace(/\s+/g, ' ') : '';
    if (rawTermino.length < 2 || rawTermino.length > 160) {
      return NextResponse.json({ error: 'Término de búsqueda inválido (2 a 160 caracteres)' }, { status: 400 });
    }

    const iaConfig = await getIAConfig();
    const usarIA = iaConfig.iaBusquedaHabilitada;
    const resultado = await buscar(rawTermino, usarIA);

    return NextResponse.json(
      {
        ...resultado,
        iaHabilitada: usarIA,
        iaCombosHabilitada: iaConfig.iaCombosHabilitada,
      },
      {
        headers: {
          'X-Search-Level': String(resultado.nivel),
          'X-Latency-Ms': String(resultado.latencyMs),
          'X-IA-Enabled': String(usarIA),
        },
      }
    );
  } catch (error: unknown) {
    console.error('[API /search-ia] Error:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
