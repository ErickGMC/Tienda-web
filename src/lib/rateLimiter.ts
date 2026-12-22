/**
 * rateLimiter.ts
 * Rate limiter en memoria acotada con namespaces por endpoint para proteger cuota de Gemini y Firestore.
 */

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const MAX_STORE_ENTRIES = 5_000;
const store = new Map<string, RateLimitRecord>();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of store.entries()) {
    if (now > record.resetTime) {
      store.delete(key);
    }
  }
}, 60_000);

// No bloquear el cierre limpio del proceso Node / Vitest
if (typeof cleanupTimer === 'object' && cleanupTimer !== null && 'unref' in cleanupTimer) {
  (cleanupTimer as NodeJS.Timeout).unref();
}

function evictIfNeeded(now: number) {
  if (store.size < MAX_STORE_ENTRIES) return;
  for (const [key, record] of store.entries()) {
    if (now > record.resetTime) {
      store.delete(key);
    }
    if (store.size < MAX_STORE_ENTRIES * 0.85) return;
  }
  const oldestKey = store.keys().next().value;
  if (oldestKey) store.delete(oldestKey);
}

/**
 * Valida si un cliente supera el límite permitido dentro de un namespace específico.
 */
export function checkRateLimit(
  ip: string,
  maxRequests: number = 10,
  windowMs: number = 60_000,
  namespace: string = 'global'
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const key = `${namespace}:${ip}`;
  const record = store.get(key);

  if (!record || now > record.resetTime) {
    evictIfNeeded(now);
    store.set(key, {
      count: 1,
      resetTime: now + windowMs,
    });
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      retryAfterSec: Math.ceil(windowMs / 1000),
    };
  }

  if (record.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((record.resetTime - now) / 1000)),
    };
  }

  record.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - record.count),
    retryAfterSec: Math.max(1, Math.ceil((record.resetTime - now) / 1000)),
  };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim().slice(0, 64);
  }
  return '127.0.0.1';
}
