/**
 * Utilidades compartidas de seguridad, URLs y sanitización para Tienda-web.
 */

const DEFAULT_SITE_URL = 'https://minimarket-flor.vercel.app';
const DEFAULT_WHATSAPP = '51970560023';

export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, '');
}

/**
 * Serializa objetos JSON-LD escapando caracteres que podrían cerrar etiquetas <script> (prevención XSS).
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Normaliza un número telefónico para enlaces wa.me (solo dígitos, anteponiendo 51 a móviles peruanos de 9 dígitos).
 */
export function sanitizeWhatsAppNumber(rawPhone?: string | null, fallback = DEFAULT_WHATSAPP): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) {
    return fallback.replace(/\D/g, '');
  }
  if (digits.length === 9 && digits.startsWith('9')) {
    return `51${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(rawPhone?: string | null, message?: string): string {
  const digits = sanitizeWhatsAppNumber(rawPhone);
  if (!message || !message.trim()) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/**
 * Abre una URL externa previniendo reverse-tabnabbing (noopener,noreferrer).
 */
export function openExternalSafe(url: string): void {
  if (typeof window === 'undefined') return;
  window.open(url, '_blank', 'noopener,noreferrer');
}
