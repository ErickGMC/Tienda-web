import { create } from 'zustand';
import { persist, createJSONStorage, StateStorage } from 'zustand/middleware';
import { Producto } from '../types/producto';
import { WebConfig, EmpresaConfig } from './actions';

export interface ConsultaCartItem extends Producto {
  cantidad: number;
}

const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(name) : null;
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(name, value);
      }
    } catch {
      // Ignorar cuota llena o modo privado estricto sin romper la app
    }
  },
  removeItem: (name) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(name);
      }
    } catch {
      // Ignorar entornos sin acceso a storage
    }
  },
};

export function sanitizePersistedConsultaList(raw: unknown): ConsultaCartItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is ConsultaCartItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ConsultaCartItem).id === 'string' &&
        (item as ConsultaCartItem).id.trim().length > 0 &&
        typeof (item as ConsultaCartItem).nombre === 'string' &&
        (item as ConsultaCartItem).nombre.trim().length > 0
    )
    .slice(0, 100)
    .map((item) => ({
      ...item,
      precio: Number.isFinite(Number(item.precio)) && Number(item.precio) >= 0 ? Number(item.precio) : 0,
      cantidad: Math.max(1, Math.min(99, Math.round(Number(item.cantidad) || 1))),
    }));
}

interface TiendaState {
  searchQuery: string;
  activeSearchTerm: string;
  ragProductos: Producto[] | null;
  searchNivel: 1 | 2 | null;
  searchLatencyMs: number | null;
  isSearching: boolean;
  selectedCategory: string;
  consultaList: ConsultaCartItem[];
  showPrices: boolean;
  config: WebConfig | null;
  empresa: EmpresaConfig | null;
  isCartModalOpen: boolean;
  toastMessage: string;
  isToastVisible: boolean;
  setSearchQuery: (query: string) => void;
  setSearchInfo: (info: {
    term: string;
    productos: Producto[] | null;
    nivel?: 1 | 2 | null;
    latencyMs?: number | null;
  }) => void;
  setIsSearching: (isSearching: boolean) => void;
  clearSearch: () => void;
  setRagProductos: (prods: Producto[] | null) => void;
  setSelectedCategory: (category: string) => void;
  addToConsulta: (producto: Producto, cantidad?: number) => void;
  updateConsultaQuantity: (id: string, delta: number) => void;
  removeFromConsulta: (id: string) => void;
  clearConsulta: () => void;
  setShowPrices: (show: boolean) => void;
  setCartModalOpen: (isOpen: boolean) => void;
  setConfig: (config: WebConfig, empresa: EmpresaConfig) => void;
  showToast: (message: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useTiendaStore = create<TiendaState>()(
  persist(
    (set) => ({
      searchQuery: '',
      activeSearchTerm: '',
      ragProductos: null,
      searchNivel: null,
      searchLatencyMs: null,
      isSearching: false,
      selectedCategory: 'Todas',
      consultaList: [],
      showPrices: false,
      isCartModalOpen: false,
      config: null,
      empresa: null,
      toastMessage: '',
      isToastVisible: false,
      setSearchQuery: (query) =>
        set((state) => ({
          searchQuery: query,
          activeSearchTerm: query.trim() === '' ? '' : state.activeSearchTerm,
          ragProductos: query.trim() === '' ? null : state.ragProductos,
          searchNivel: query.trim() === '' ? null : state.searchNivel,
          searchLatencyMs: query.trim() === '' ? null : state.searchLatencyMs,
        })),
      setSearchInfo: ({ term, productos, nivel = null, latencyMs = null }) =>
        set({
          activeSearchTerm: term,
          searchQuery: term,
          ragProductos: productos,
          searchNivel: nivel,
          searchLatencyMs: latencyMs,
          isSearching: false,
        }),
      setIsSearching: (isSearching) => set({ isSearching }),
      clearSearch: () =>
        set({
          searchQuery: '',
          activeSearchTerm: '',
          ragProductos: null,
          searchNivel: null,
          searchLatencyMs: null,
          isSearching: false,
        }),
      setRagProductos: (prods) => set({ ragProductos: prods }),
      setSelectedCategory: (category) => set({ selectedCategory: category }),
      addToConsulta: (producto, cantidad = 1) =>
        set((state) => {
          const safeAdd = Math.max(1, Math.min(99, Math.round(cantidad)));
          const existingIndex = state.consultaList.findIndex((p) => p.id === producto.id);
          if (existingIndex >= 0) {
            const updated = [...state.consultaList];
            const prev = updated[existingIndex];
            updated[existingIndex] = {
              ...prev,
              precio: producto.precio,
              mostrarPrecioWeb: producto.mostrarPrecioWeb,
              cantidad: Math.min(99, (prev.cantidad || 1) + safeAdd),
            };
            return { consultaList: updated };
          }
          return {
            consultaList: [...state.consultaList, { ...producto, cantidad: safeAdd }],
          };
        }),
      updateConsultaQuantity: (id, delta) =>
        set((state) => {
          const updated = state.consultaList
            .map((item) => {
              if (item.id !== id) return item;
              const nextQty = (item.cantidad || 1) + delta;
              return nextQty > 0 ? { ...item, cantidad: Math.min(99, nextQty) } : null;
            })
            .filter((item): item is ConsultaCartItem => item !== null);
          return { consultaList: updated };
        }),
      removeFromConsulta: (id) =>
        set((state) => ({
          consultaList: state.consultaList.filter((p) => p.id !== id),
        })),
      clearConsulta: () => set({ consultaList: [] }),
      setShowPrices: (show) => set({ showPrices: show }),
      setCartModalOpen: (isOpen) => set({ isCartModalOpen: isOpen }),
      setConfig: (config, empresa) => set({ config, empresa }),
      showToast: (message) => {
        if (toastTimer) clearTimeout(toastTimer);
        set({ toastMessage: message, isToastVisible: true });
        toastTimer = setTimeout(() => {
          set({ isToastVisible: false });
        }, 2500);
      },
    }),
    {
      name: 'minimarket_flor_lista_v1',
      storage: createJSONStorage(() => safeLocalStorage),
      // Solo persistimos la lista de compras del cliente para no guardar estados efímeros de búsqueda
      partialize: (state) => ({
        consultaList: state.consultaList.map((item) => ({
          ...item,
          cantidad: item.cantidad || 1,
        })),
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<TiendaState> | undefined;
        return {
          ...currentState,
          consultaList: sanitizePersistedConsultaList(persisted?.consultaList),
        };
      },
    }
  )
);
