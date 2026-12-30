/**
 * verifyAuth.ts
 * Verificación fail-closed para endpoints administrativos (/api/revalidate y /api/embed-producto).
 * Soporta:
 *  1) Header secreto de servidor a servidor (Desktop POS): x-revalidate-secret / x-embed-secret
 *     comparado en tiempo constante con crypto.timingSafeEqual.
 *  2) Firebase ID Token (Mobile POS AE_POS): Authorization: Bearer <idToken>
 *     con timeouts acotados para no colgar funciones serverless.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

const EXTERNAL_FETCH_TIMEOUT_MS = 8_000;

const ALLOWED_PERMISSIONS = new Set([
  'all',
  '*',
  'web:configurar',
  'web:configure',
  'web:admin',
  'inventario:modificar',
  'inventory:write',
  'inventario:editar',
]);

export function constantTimeSecretEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const hashA = createHash('sha256').update(provided, 'utf8').digest();
  const hashB = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

export async function verifyPosAdminOrEditorRequest(
  request: Request,
  secretHeaderName: 'x-revalidate-secret' | 'x-embed-secret'
): Promise<boolean> {
  const configuredSecret = (process.env.EMBED_SECRET || process.env.REVALIDATE_SECRET || '').trim();
  const providedSecret = (request.headers.get(secretHeaderName) || '').trim();

  if (configuredSecret.length >= 8 && constantTimeSecretEquals(providedSecret, configuredSecret)) {
    return true;
  }

  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearerToken) {
    return false;
  }

  return verifyFirebaseStaffIdToken(bearerToken);
}

export async function verifyFirebaseStaffIdToken(idToken: string): Promise<boolean> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyD0GPWoxJAxMvK6u8ZE1F24CXxJRYvdoxo';
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'minimarket-flor-8d7f9';
  if (!apiKey || !projectId || !idToken) return false;

  try {
    const authRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
        signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
      }
    );
    if (!authRes.ok) return false;
    const authJson = await authRes.json();
    const user = authJson?.users?.[0];
    if (!user?.localId || user?.disabled) return false;

    const uid: string = user.localId;

    const docRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/usuarios/${encodeURIComponent(uid)}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
      }
    );
    if (!docRes.ok) return false;
    const docJson = await docRes.json();
    const fields = docJson?.fields || {};

    const activoField = fields.activo;
    const isActivo =
      activoField?.booleanValue !== undefined
        ? activoField.booleanValue
        : activoField?.integerValue !== undefined
          ? Number(activoField.integerValue) !== 0
          : true;
    if (!isActivo) return false;

    const role = (fields.role?.stringValue || '').toLowerCase();
    if (role === 'admin') return true;

    const arrayPerms: string[] = (fields.permisos?.arrayValue?.values || [])
      .map((v: { stringValue?: string }) => v?.stringValue)
      .filter((v: string | undefined): v is string => Boolean(v));

    if (arrayPerms.some((p) => ALLOWED_PERMISSIONS.has(p))) {
      return true;
    }

    const stringPerms: string = fields.permisos?.stringValue || '';
    if (stringPerms === 'all' || stringPerms === '["all"]') {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}
