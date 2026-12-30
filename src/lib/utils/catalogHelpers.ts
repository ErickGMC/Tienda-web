import { Producto, PresentacionVariante } from '@/types/producto';

export const ORDEN_CATEGORIAS_BASE: string[] = [
  'Abarrotes',
  'Bebidas',
  'Golosinas',
  'Lácteos',
  'Carnes',
  'Verduras',
  'Frutas',
  'Panadería',
  'Aseo y limpieza',
  'Ferreteria y electricidad',
  'Bazar',
  'Medicina',
  'Libreria',
  'Ocasión y Otros',
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeForMatch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Comprueba si un producto candidato pertenece a una familia padre por prefijo o límite de palabra.
 * Evita falsos positivos por subcadena (ej. "Pan" NO debe absorber "Empanada" ni "Champán").
 */
export function matchesFamilyParentName(candidateName: string, parentName: string): boolean {
  const cand = normalizeForMatch(candidateName);
  const parent = normalizeForMatch(parentName);
  if (!cand || !parent || parent.length < 2) return false;
  if (cand === parent) return true;

  // Coincidencia exacta al inicio seguida de separador/espacio (ej. "Inca Kola 1.5L", "Pan - Francés")
  const prefixRegex = new RegExp(`^${escapeRegex(parent)}(?:\\s|[-–:/]|$)`, 'i');
  return prefixRegex.test(cand);
}

/**
 * Extrae una etiqueta limpia de variante removiendo el nombre padre al inicio.
 */
export function extractVariantLabel(nombreHijo: string, nombrePadre: string, etiquetaDef?: string): string {
  if (etiquetaDef && etiquetaDef.trim() !== '') return etiquetaDef.trim();
  const escapedPadre = escapeRegex(nombrePadre.trim());
  const regex = new RegExp(`^${escapedPadre}\\s*[-–:]?\\s*`, 'i');
  const limpia = nombreHijo.replace(regex, '').trim();
  return limpia.length > 0 ? limpia : nombreHijo;
}

/**
 * Agrupa productos en familias y variantes sin falsos positivos.
 */
export function groupProductsIntoCatalog(todosLosProductos: Producto[]): Producto[] {
  const padresExplicitMap = new Map<string, Producto>();
  const variantesPorPadre = new Map<string, Producto[]>();
  const idsHijosAsignados = new Set<string>();

  for (const prod of todosLosProductos) {
    if (prod.esPrincipalWeb) {
      padresExplicitMap.set(prod.id, prod);
    }
    if (prod.productoPadreId && prod.productoPadreId.trim() !== '') {
      const lista = variantesPorPadre.get(prod.productoPadreId) || [];
      lista.push(prod);
      variantesPorPadre.set(prod.productoPadreId, lista);
      idsHijosAsignados.add(prod.id);
    }
  }

  for (const prod of todosLosProductos) {
    if (prod.esPrincipalWeb || padresExplicitMap.has(prod.id)) {
      for (const candidato of todosLosProductos) {
        if (candidato.id === prod.id || candidato.esPrincipalWeb || idsHijosAsignados.has(candidato.id)) continue;
        if (
          candidato.categoria.trim().toLowerCase() === prod.categoria.trim().toLowerCase() &&
          matchesFamilyParentName(candidato.nombre, prod.nombre)
        ) {
          const lista = variantesPorPadre.get(prod.id) || [];
          lista.push(candidato);
          variantesPorPadre.set(prod.id, lista);
          idsHijosAsignados.add(candidato.id);
        }
      }
    }
  }

  const catalogoFinal: Producto[] = [];

  for (const prod of todosLosProductos) {
    const esHijo = Boolean(prod.productoPadreId) || idsHijosAsignados.has(prod.id);
    if (esHijo) continue;

    if (!prod.esPrincipalWeb) {
      catalogoFinal.push({
        ...prod,
        presentaciones: [
          {
            id: prod.id,
            codigoBarras: prod.codigoBarras,
            nombre: prod.nombre,
            etiqueta: prod.etiquetaVariante || prod.unidadMedida || 'Unidad',
            precio: prod.precio,
            stock: prod.stock ?? 0,
            disponible: prod.disponible,
            unidadMedida: prod.unidadMedida,
          },
        ],
      });
      continue;
    }

    const variantesHijas = variantesPorPadre.get(prod.id) || [];
    const presentaciones: PresentacionVariante[] = [];

    if (prod.etiquetaVariante) {
      presentaciones.push({
        id: prod.id,
        codigoBarras: prod.codigoBarras,
        nombre: prod.nombre,
        etiqueta: prod.etiquetaVariante,
        precio: prod.precio,
        stock: prod.stock ?? 0,
        disponible: prod.disponible,
        unidadMedida: prod.unidadMedida,
      });
    }

    for (const v of variantesHijas) {
      presentaciones.push({
        id: v.id,
        codigoBarras: v.codigoBarras,
        nombre: v.nombre,
        etiqueta: extractVariantLabel(v.nombre, prod.nombre, v.etiquetaVariante),
        precio: v.precio,
        stock: v.stock ?? 0,
        disponible: v.disponible,
        unidadMedida: v.unidadMedida,
      });
    }

    // Si es familia padre sin hijos aún, exponer el propio documento para que no quede vacía
    if (presentaciones.length === 0) {
      presentaciones.push({
        id: prod.id,
        codigoBarras: prod.codigoBarras,
        nombre: prod.nombre,
        etiqueta: prod.unidadMedida || 'Unidad',
        precio: prod.precio,
        stock: prod.stock ?? 0,
        disponible: prod.disponible,
        unidadMedida: prod.unidadMedida,
      });
    }

    presentaciones.sort((a, b) => a.precio - b.precio || a.nombre.localeCompare(b.nombre));

    const precios = presentaciones.map((p) => p.precio).filter((p) => p > 0);
    const precioMin = precios.length > 0 ? Math.min(...precios) : prod.precio;
    const precioMax = precios.length > 0 ? Math.max(...precios) : prod.precio;

    catalogoFinal.push({
      ...prod,
      precio: precioMin,
      precioMax: precioMax > precioMin ? precioMax : undefined,
      presentaciones,
    });
  }

  return catalogoFinal;
}

/**
 * Determina si un producto o familia está completamente agotado según stock real.
 * Si `stock` es `undefined` se asume disponible (compatibilidad con productos sin control de stock).
 */
export function isProductOutOfStock(producto: Producto): boolean {
  if (!producto.disponible) return true;
  if (producto.presentaciones && producto.presentaciones.length > 0) {
    return producto.presentaciones.every(
      (pr) => !pr.disponible || (typeof pr.stock === 'number' && pr.stock <= 0)
    );
  }
  return typeof producto.stock === 'number' && producto.stock <= 0;
}

export function isPresentationOutOfStock(pres: PresentacionVariante): boolean {
  return !pres.disponible || (typeof pres.stock === 'number' && pres.stock <= 0);
}

/**
 * Genera el nombre limpio de un producto al agregarlo al carrito (evita sufijos redundantes como " - UND").
 */
export function buildCartDisplayName(familia: Producto, pres: PresentacionVariante): string {
  const isSingleStandalone = !familia.esPrincipalWeb && (familia.presentaciones?.length ?? 0) <= 1;
  if (isSingleStandalone) {
    return familia.nombre;
  }
  const label = (pres.etiqueta || '').trim();
  if (!label || familia.nombre.toLowerCase().includes(label.toLowerCase())) {
    return pres.nombre || familia.nombre;
  }
  return `${familia.nombre} - ${label}`;
}
