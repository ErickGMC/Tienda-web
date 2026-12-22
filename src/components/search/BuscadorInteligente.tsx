'use client';

/**
 * BuscadorInteligente.tsx
 * Barra de búsqueda única y responsiva hidratada desde SSR (cero llamadas a /api/ia-status al montar).
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search, Sparkles, X, Loader2 } from 'lucide-react';
import { Producto } from '@/types/producto';
import { useTiendaStore } from '@/lib/store';
import type { IAConfig } from '@/lib/rag/ragService';

interface SearchApiResult {
  productos: Producto[];
  nivel: 1 | 2;
  latencyMs: number;
  iaHabilitada: boolean;
  iaCombosHabilitada?: boolean;
}

interface BuscadorInteligenteProps {
  mostrarCombos?: boolean;
  initialIaConfig?: IAConfig;
  onAbrirCombos?: () => void;
  className?: string;
}

const MIN_CHARS = 2;

export default function BuscadorInteligente({
  mostrarCombos = true,
  initialIaConfig,
  onAbrirCombos,
  className = '',
}: BuscadorInteligenteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { searchQuery, setSearchInfo, setIsSearching, clearSearch, isSearching } = useTiendaStore();

  const [draftState, setDraftState] = useState<{ syncedStoreQuery: string; value: string }>({
    syncedStoreQuery: searchQuery,
    value: searchQuery || '',
  });
  const inputValue =
    draftState.syncedStoreQuery === searchQuery ? draftState.value : searchQuery || '';
  const setInputValue = (val: string) =>
    setDraftState({ syncedStoreQuery: searchQuery, value: val });

  const [iaOverride, setIaOverride] = useState<{
    busqueda: boolean;
    combos: boolean;
  } | null>(null);

  const iaHabilitada = iaOverride?.busqueda ?? Boolean(initialIaConfig?.iaBusquedaHabilitada);
  const iaCombosHabilitada = iaOverride?.combos ?? Boolean(initialIaConfig?.iaCombosHabilitada);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialIaConfig) return;
    let cancelled = false;
    fetch('/api/ia-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setIaOverride({
            busqueda: Boolean(data.iaHabilitada),
            combos: Boolean(data.iaCombosHabilitada),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialIaConfig]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const realizarBusqueda = useCallback(
    async (termino: string) => {
      const terminoLimpio = termino.trim();

      if (terminoLimpio.length < MIN_CHARS) {
        if (terminoLimpio.length === 0) {
          clearSearch();
        }
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (pathname !== '/') {
        router.push('/');
      }

      setIsSearching(true);
      try {
        const response = await fetch('/api/search-ia', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ termino: terminoLimpio }),
          signal: controller.signal,
        });

        if (!response.ok) throw new Error('Error en búsqueda');

        const data: SearchApiResult = await response.json();

        setIaOverride((prev) => ({
          busqueda: Boolean(data.iaHabilitada),
          combos:
            data.iaCombosHabilitada !== undefined
              ? Boolean(data.iaCombosHabilitada)
              : (prev?.combos ?? Boolean(initialIaConfig?.iaCombosHabilitada)),
        }));

        setSearchInfo({
          term: terminoLimpio,
          productos: data.productos || [],
          nivel: data.nivel,
          latencyMs: data.latencyMs ?? null,
        });

        setTimeout(() => {
          const productsGrid = document.getElementById('productos-grid');
          if (productsGrid) {
            const y = productsGrid.getBoundingClientRect().top + window.scrollY - 100;
            window.scrollTo({ top: y, behavior: 'smooth' });
          }
        }, 60);
      } catch (err: unknown) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        if (!isAbort) {
          setSearchInfo({
            term: terminoLimpio,
            productos: null,
            nivel: 1,
            latencyMs: null,
          });
        }
      } finally {
        if (abortControllerRef.current === controller) {
          setIsSearching(false);
        }
      }
    },
    [clearSearch, initialIaConfig?.iaCombosHabilitada, pathname, router, setIsSearching, setSearchInfo]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputValue(val);
    if (val.trim() === '') {
      abortControllerRef.current?.abort();
      clearSearch();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      realizarBusqueda(inputValue);
    }
  };

  const handleLimpiar = () => {
    abortControllerRef.current?.abort();
    setInputValue('');
    clearSearch();
    inputRef.current?.focus();
  };

  return (
    <div className={`relative w-full max-w-2xl mx-auto ${className}`}>
      <div className="relative group">
        <div
          className={`absolute -inset-0.5 rounded-full blur transition-opacity duration-300 ${
            iaHabilitada
              ? 'bg-gradient-to-r from-violet-500 to-indigo-600 opacity-25 group-focus-within:opacity-70'
              : 'bg-gradient-to-r from-amber-400 to-orange-500 opacity-20 group-focus-within:opacity-50'
          }`}
        />

        <div className="relative flex items-center w-full bg-white dark:bg-slate-900 rounded-full shadow-sm border border-slate-200 dark:border-slate-800 p-1.5 pl-3.5 overflow-hidden">
          <div className="text-slate-400 pr-1.5 flex-shrink-0">
            <Search className="w-4 h-4 text-amber-500" />
          </div>

          <input
            ref={inputRef}
            type="search"
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            maxLength={160}
            aria-label="Buscar productos"
            placeholder={
              iaHabilitada
                ? 'Busca un producto o necesidad (ej. desayuno, gripe)...'
                : 'Buscar productos por nombre o categoría...'
            }
            className="w-full py-1.5 sm:py-2 px-1.5 bg-transparent text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none text-xs sm:text-sm min-w-0 font-medium"
            autoComplete="off"
          />

          <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0 pl-1">
            {isSearching && <Loader2 className="w-4 h-4 text-amber-500 animate-spin mr-1" />}

            {inputValue && !isSearching && (
              <button
                type="button"
                onClick={handleLimpiar}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full transition-colors cursor-pointer"
                title="Limpiar búsqueda"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => realizarBusqueda(inputValue)}
              disabled={isSearching}
              className="py-1.5 sm:py-2 px-3 sm:px-3.5 rounded-full text-white font-bold text-xs flex items-center gap-1.5 justify-center transition-all cursor-pointer shadow-sm disabled:opacity-50 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 shadow-amber-500/20"
              title="Buscar ahora"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline text-xs">Buscar</span>
            </button>

            {mostrarCombos && iaCombosHabilitada && onAbrirCombos && (
              <button
                type="button"
                onClick={onAbrirCombos}
                className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white text-[11px] sm:text-xs font-bold rounded-full transition-all shadow-sm flex-shrink-0 cursor-pointer"
                title="Armar combo con IA"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-100" />
                <span>Combo IA</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
