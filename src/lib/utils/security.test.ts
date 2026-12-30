import { describe, it, expect } from 'vitest';
import {
  serializeJsonLd,
  sanitizeWhatsAppNumber,
  buildWhatsAppUrl,
  getSiteUrl,
} from './security';
import { constantTimeSecretEquals } from '../firebase/verifyAuth';

describe('security utilities', () => {
  it('escapa etiquetas script y caracteres peligrosos en JSON-LD', () => {
    const payload = {
      name: 'Minimarket </script><script>alert(1)</script> & Más',
    };
    const serialized = serializeJsonLd(payload);
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('<script>');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(serialized).toContain('\\u0026');
  });

  it('normaliza números de WhatsApp peruanos y limpia símbolos', () => {
    expect(sanitizeWhatsAppNumber('+51 970-560-023')).toBe('51970560023');
    expect(sanitizeWhatsAppNumber('987 654 321')).toBe('51987654321');
    expect(sanitizeWhatsAppNumber('')).toBe('51970560023');
    expect(buildWhatsAppUrl('+51 970 560 023', 'Hola mundo')).toBe(
      'https://wa.me/51970560023?text=Hola%20mundo'
    );
  });

  it('normaliza SITE_URL sin barra final', () => {
    expect(getSiteUrl().endsWith('/')).toBe(false);
    expect(getSiteUrl().startsWith('https://')).toBe(true);
  });

  it('compara secretos en tiempo constante correctamente', () => {
    expect(constantTimeSecretEquals('mi-secreto-largo-123', 'mi-secreto-largo-123')).toBe(true);
    expect(constantTimeSecretEquals('mi-secreto-largo-123', 'mi-secreto-largo-124')).toBe(false);
    expect(constantTimeSecretEquals('', 'mi-secreto-largo-123')).toBe(false);
  });
});
