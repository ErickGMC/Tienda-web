/**
 * API Route: /api/ia-status
 * Endpoint ligero con caché corta de borde + memoria para evitar invocaciones redundantes.
 */

import { NextResponse } from 'next/server';
import { getIAConfig } from '@/lib/rag/ragService';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const iaConfig = await getIAConfig();
    return NextResponse.json(
      {
        iaHabilitada: iaConfig.iaBusquedaHabilitada,
        iaCombosHabilitada: iaConfig.iaCombosHabilitada,
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60',
        },
      }
    );
  } catch {
    return NextResponse.json(
      { iaHabilitada: false, iaCombosHabilitada: false },
      { status: 200 }
    );
  }
}
