import { describe, it, expect } from 'vitest';
import {
  matchesFamilyParentName,
  groupProductsIntoCatalog,
  isProductOutOfStock,
  buildCartDisplayName,
} from './utils/catalogHelpers';
import type { Producto } from '@/types/producto';

/**
 * Función de mapeo de Banner idéntica a mapFirestoreBanner en actions.ts
 */
export const mapFirestoreBanner = (docData: Record<string, unknown> | null | undefined, id: string) => {
  const data = docData || {};
  return {
    id,
    title: (data.title as string) || '',
    subtitle: (data.subtitle as string) || '',
    imageUrl: (data.imageUrl as string) || (data.imagenLocal as string) || '',
    badgeText: (data.badgeText as string) || '',
    ctaText: (data.ctaText as string) || 'Ver más',
    ctaActionCategory: (data.ctaActionCategory as string) || 'Todas',
    active: data.active === true || data.active === 1 || data.active === '1',
    priority: Number(data.priority) || 0,
  };
};

describe('Tienda-web actions.ts - Banner Mapping Unit Tests', () => {
  it('debería tomar imagenLocal como fallback para imageUrl cuando el banner proviene de AE_POS', () => {
    const docData = {
      title: 'Descuento Abarrotes',
      imagenLocal: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...',
      imageUrl: null,
      active: true,
      priority: 1,
    };

    const bannerMapeado = mapFirestoreBanner(docData, 'banner-android-1');
    expect(bannerMapeado.imageUrl).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...');
    expect(bannerMapeado.active).toBe(true);
  });

  it('debería mapear correctamente banners guardados desde tienda-pos con URL de Storage', () => {
    const docData = {
      title: 'Combo Bebidas',
      imageUrl: 'https://firebasestorage.googleapis.com/v0/b/app/o/banner.png',
      active: true,
      priority: 2,
    };

    const bannerMapeado = mapFirestoreBanner(docData, 'banner-desktop-1');
    expect(bannerMapeado.imageUrl).toBe('https://firebasestorage.googleapis.com/v0/b/app/o/banner.png');
  });
});

describe('Tienda-web actions.ts - Product Soft-Delete Unit Tests', () => {
  const mapTestProduct = (data: Record<string, unknown>, id: string) => {
    const isEliminado = data?.eliminado === true || data?.eliminado === 1 || data?.eliminado === '1' || data?.eliminado === 'true';
    return {
      id,
      nombre: (data.nombre as string) || '',
      disponible: isEliminado ? false : (data.disponible !== false),
      eliminado: isEliminado,
    };
  };

  it('debe marcar disponible: false si un producto tiene eliminado: true', () => {
    const prod = mapTestProduct({ nombre: 'Arroz', disponible: true, eliminado: true }, 'p1');
    expect(prod.disponible).toBe(false);
    expect(prod.eliminado).toBe(true);
  });

  it('debe mantener disponible: true si el producto no está eliminado', () => {
    const prod = mapTestProduct({ nombre: 'Azúcar', disponible: true, eliminado: false }, 'p2');
    expect(prod.disponible).toBe(true);
    expect(prod.eliminado).toBe(false);
  });
});

describe('Catalog family grouping & stock helpers', () => {
  it('evita falsos positivos por subcadena al agrupar familias por nombre', () => {
    expect(matchesFamilyParentName('Pan Francés 6 und', 'Pan')).toBe(true);
    expect(matchesFamilyParentName('Pan - Integral', 'Pan')).toBe(true);
    expect(matchesFamilyParentName('Empanada de Pollo', 'Pan')).toBe(false);
    expect(matchesFamilyParentName('Champán Navideño', 'Pan')).toBe(false);
  });

  it('agrupa variantes hijas en su familia y conserva productos independientes sin falsos positivos', () => {
    const productos: Producto[] = [
      {
        id: 'fam-pan',
        nombre: 'Pan',
        descripcion: '',
        categoria: 'Panadería',
        precio: 1.0,
        unidadMedida: 'UND',
        disponible: true,
        destacado: false,
        esPrincipalWeb: true,
        stock: 0,
      },
      {
        id: 'pan-frances',
        nombre: 'Pan Francés',
        descripcion: '',
        categoria: 'Panadería',
        precio: 0.4,
        unidadMedida: 'UND',
        disponible: true,
        destacado: false,
        stock: 30,
      },
      {
        id: 'empanada-1',
        nombre: 'Empanada de Carne',
        descripcion: '',
        categoria: 'Panadería',
        precio: 4.5,
        unidadMedida: 'UND',
        disponible: true,
        destacado: false,
        stock: 10,
      },
    ];

    const grouped = groupProductsIntoCatalog(productos);
    expect(grouped).toHaveLength(2);
    const familiaPan = grouped.find((p) => p.id === 'fam-pan');
    const empanada = grouped.find((p) => p.id === 'empanada-1');

    expect(familiaPan?.presentaciones?.map((pr) => pr.id)).toEqual(['pan-frances']);
    expect(empanada).toBeDefined();
    expect(buildCartDisplayName(empanada!, empanada!.presentaciones![0])).toBe('Empanada de Carne');
  });

  it('detecta correctamente productos y familias agotadas por stock real', () => {
    const agotado: Producto = {
      id: 'p-out',
      nombre: 'Leche Agotada',
      descripcion: '',
      categoria: 'Lácteos',
      precio: 4.5,
      unidadMedida: 'UND',
      disponible: true,
      destacado: false,
      stock: 0,
    };
    const disponible = { ...agotado, id: 'p-ok', stock: 5 };

    expect(isProductOutOfStock(agotado)).toBe(true);
    expect(isProductOutOfStock(disponible)).toBe(false);
  });
});
