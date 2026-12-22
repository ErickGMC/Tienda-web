/**
 * API Route: /api/revalidate
 * Webhook fail-closed llamado por Desktop POS (x-revalidate-secret) o Mobile POS AE_POS (Bearer Firebase ID Token).
 */

import { NextResponse } from 'next/server';
import { revalidateTag, revalidatePath } from 'next/cache';
import { invalidateProductosCache, invalidateIACache } from '@/lib/rag/ragService';
import { verifyPosAdminOrEditorRequest } from '@/lib/firebase/verifyAuth';
import { checkRateLimit, getClientIp } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';

const ALLOWED_TAGS = new Set(['productos', 'banners', 'web_config']);

export async function POST(request: Request) {
  const clientIp = getClientIp(request);
  const limit = checkRateLimit(clientIp, 30, 60_000, 'revalidate');
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Demasiadas solicitudes de revalidación' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const authorized = await verifyPosAdminOrEditorRequest(request, 'x-revalidate-secret');
  if (!authorized) {
    console.warn('[revalidate] Intento de acceso no autorizado bloqueado.');
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let body: { tags?: string[] } = {};
  try {
    body = await request.json();
  } catch {
    // Body vacío — revalidar todo por defecto
  }

  const requestedTags = Array.isArray(body.tags)
    ? body.tags.filter((t): t is string => typeof t === 'string' && ALLOWED_TAGS.has(t))
    : [];

  const tagsToRevalidate = requestedTags.length > 0
    ? requestedTags
    : ['productos', 'banners', 'web_config'];

  const revalidated: string[] = [];

  const revalidateTagCompat = revalidateTag as unknown as (tag: string, profile?: string) => void;

  for (const tag of tagsToRevalidate) {
    try {
      revalidateTagCompat(tag, 'max');
      revalidated.push(tag);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[revalidate] Error al revalidar tag "${tag}":`, msg);
    }
  }

  try {
    revalidatePath('/', 'layout');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[revalidate] Error al revalidar path:', msg);
  }

  if (tagsToRevalidate.includes('productos')) {
    invalidateProductosCache();
  }
  if (tagsToRevalidate.includes('web_config')) {
    invalidateIACache();
  }

  return NextResponse.json({
    revalidated: true,
    tags: revalidated,
    timestamp: new Date().toISOString(),
  });
}
