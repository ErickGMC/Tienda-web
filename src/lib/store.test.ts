import { describe, it, expect, beforeEach } from 'vitest';
import { sanitizePersistedConsultaList, useTiendaStore } from './store';
import type { Producto } from '@/types/producto';

const SAMPLE_PRODUCT: Producto = {
  id: 'prod-arroz-1',
  nombre: 'Arroz Costeño 1kg',
  descripcion: 'Arroz superior',
  categoria: 'Abarrotes',
  precio: 4.8,
  unidadMedida: 'UND',
  disponible: true,
  destacado: false,
  stock: 20,
};

describe('useTiendaStore & persisted storage sanitization', () => {
  beforeEach(() => {
    useTiendaStore.getState().clearConsulta();
  });

  it('sanitiza listas corruptas o valores extremos desde localStorage', () => {
    const cleaned = sanitizePersistedConsultaList([
      null,
      { id: '', nombre: 'Inválido', precio: 5, cantidad: 1 },
      { ...SAMPLE_PRODUCT, cantidad: 500, precio: -10 },
      { ...SAMPLE_PRODUCT, id: 'p-2', nombre: 'Leche Gloria', cantidad: 0, precio: 4.2 },
    ]);

    expect(cleaned).toHaveLength(2);
    expect(cleaned[0].cantidad).toBe(99);
    expect(cleaned[0].precio).toBe(0);
    expect(cleaned[1].cantidad).toBe(1);
    expect(cleaned[1].precio).toBe(4.2);
  });

  it('acumula cantidades al agregar el mismo producto y elimina al llegar a 0', () => {
    const store = useTiendaStore.getState();
    store.addToConsulta(SAMPLE_PRODUCT, 2);
    store.addToConsulta(SAMPLE_PRODUCT, 3);
    expect(useTiendaStore.getState().consultaList[0].cantidad).toBe(5);

    store.updateConsultaQuantity(SAMPLE_PRODUCT.id, -5);
    expect(useTiendaStore.getState().consultaList).toHaveLength(0);
  });
});
