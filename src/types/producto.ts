export type CategoriaProducto =
  | 'Abarrotes'
  | 'Bebidas'
  | 'Golosinas'
  | 'Lácteos'
  | 'Carnes'
  | 'Verduras'
  | 'Frutas'
  | 'Panadería'
  | 'Aseo y limpieza'
  | 'Ferreteria y electricidad'
  | 'Bazar'
  | 'Medicina'
  | 'Libreria'
  | 'Ocasión y Otros'
  | 'Otros'
  | (string & {});

export type UnidadMedida =
  | 'unidad'
  | 'kg'
  | 'litro'
  | 'servicio'
  | 'variable'
  | 'UND'
  | 'KG'
  | 'GR'
  | 'LT'
  | 'PAQ'
  | 'CAJA'
  | 'BOL'
  | 'DOC'
  | 'BOT'
  | 'LATA'
  | (string & {});

export interface PresentacionVariante {
  id: string;
  codigoBarras?: string;
  nombre: string;
  etiqueta: string; // Ej: "295ml Vidrio", "500ml Pet", "3L Familiar"
  precio: number;
  stock: number;
  disponible: boolean;
  unidadMedida?: string;
}

export interface Producto {
  id: string; // ID autogenerado por Firestore
  codigoBarras?: string;
  nombre: string;
  descripcion: string; // Importante para la integración con IA
  categoria: CategoriaProducto;
  precio: number;
  precioMax?: number; // Si hay múltiples variantes con distintos precios
  unidadMedida: UnidadMedida;
  imagenUrl?: string;
  disponible: boolean;
  destacado: boolean; // Para mostrar en la pantalla principal o hero
  etiquetas?: string[]; // Ej: ["desayuno", "rapido", "caliente"]
  stock?: number;

  // ── Catálogo Web y Familias de Productos ──
  esPrincipalWeb?: boolean;
  productoPadreId?: string;
  etiquetaVariante?: string;
  mostrarPrecioWeb?: boolean; // Control individual: false para ocultar precio en la web
  presentaciones?: PresentacionVariante[]; // Variantes agrupadas bajo esta familia

  // ── Campos RAG / Búsqueda Semántica ──
  texto_rag?: string;
  embedding?: number[];
}
