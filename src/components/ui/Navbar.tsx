'use client';

import { useState, useEffect, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Store, ListPlus, Info } from 'lucide-react';
import BuscadorInteligente from '../search/BuscadorInteligente';
import { useTiendaStore } from '@/lib/store';
import type { WebConfig, EmpresaConfig } from '@/lib/actions';
import type { IAConfig } from '@/lib/rag/ragService';

// Carga diferida: los modales solo descargan y parsean su JS cuando el usuario los abre
const CartModal = dynamic(() => import('./CartModal'), { ssr: false });
const IAComboModal = dynamic(() => import('../cart/IAComboModal'), { ssr: false });

interface NavbarProps {
  initialConfig?: WebConfig;
  initialEmpresa?: EmpresaConfig;
  initialIaConfig?: IAConfig;
}

export default function Navbar({
  initialConfig,
  initialEmpresa,
  initialIaConfig,
}: NavbarProps) {
  const {
    consultaList,
    isCartModalOpen,
    setCartModalOpen,
    config,
    empresa,
    setConfig,
    setShowPrices,
    setSelectedCategory,
    clearSearch,
  } = useTiendaStore();

  const [isComboModalOpen, setIsComboModalOpen] = useState(false);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    if (initialConfig || initialEmpresa) {
      setConfig(initialConfig || {}, initialEmpresa || {});
      if (initialConfig?.mostrarPrecios !== undefined) {
        setShowPrices(Boolean(initialConfig.mostrarPrecios));
      }
    }
  }, [initialConfig, initialEmpresa, setConfig, setShowPrices]);

  const handleReset = () => {
    setSelectedCategory('Todas');
    clearSearch();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const effectiveConfig = config || initialConfig;
  const effectiveEmpresa = empresa || initialEmpresa;
  const nombreComercial =
    effectiveConfig?.nombreTienda || effectiveEmpresa?.nombreComercial || 'Minimarket Flor';

  const totalUnits = mounted
    ? consultaList.reduce((acc, item) => acc + (item.cantidad || 1), 0)
    : 0;

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur-xl transition-all">
        {/* Una sola instancia del buscador reorganizada con CSS flex-wrap / order (evita duplicar DOM y listeners) */}
        <div className="container mx-auto px-3 sm:px-4 py-2.5 md:py-0 md:h-20 flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5 md:gap-4">
          {/* Logo & Links */}
          <div className="order-1 flex items-center gap-3 sm:gap-6">
            <Link href="/" className="flex items-center gap-2 group" onClick={handleReset}>
              <div className="p-1.5 sm:p-2 bg-gradient-to-br from-amber-400 to-orange-500 rounded-xl text-white shadow-lg shadow-amber-500/30 group-hover:shadow-amber-500/50 transition-all duration-300">
                <Store className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <span className="text-lg sm:text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-600 dark:from-white dark:to-slate-300">
                {nombreComercial}
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-4">
              <Link
                href="/"
                className="text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-amber-500 transition-colors"
                onClick={handleReset}
              >
                Catálogo
              </Link>
              <Link
                href="/nosotros"
                className="text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-amber-500 transition-colors"
              >
                Comunidad
              </Link>
            </nav>
          </div>

          {/* Acciones Derecha (Mi Lista & Comunidad móvil) */}
          <div className="order-2 md:order-3 flex items-center gap-2 sm:gap-3">
            <Link
              href="/nosotros"
              className="p-2 rounded-full text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800 transition-colors md:hidden"
              title="Comunidad"
              aria-label="Ir a Comunidad"
            >
              <Info className="w-5 h-5" />
            </Link>

            <button
              type="button"
              onClick={() => setCartModalOpen(true)}
              className="relative flex items-center justify-center gap-2 px-3 sm:px-4 py-2 rounded-full font-semibold text-xs sm:text-sm text-white bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition-colors shadow-sm cursor-pointer"
            >
              <ListPlus className="w-4 h-4" />
              <span className="hidden sm:inline">Mi Lista</span>
              {totalUnits > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 px-1 items-center justify-center rounded-full bg-amber-500 text-[10px] font-extrabold text-white shadow tabular-nums">
                  {totalUnits}
                </span>
              )}
            </button>
          </div>

          {/* Buscador Único (fila completa en móvil, centrado en desktop) */}
          <div className="order-3 md:order-2 w-full md:flex-1 md:max-w-2xl min-w-0">
            <BuscadorInteligente
              mostrarCombos={true}
              initialIaConfig={initialIaConfig}
              onAbrirCombos={() => setIsComboModalOpen(true)}
            />
          </div>
        </div>
      </header>

      {isCartModalOpen && <CartModal />}
      {isComboModalOpen && (
        <IAComboModal isOpen={isComboModalOpen} onClose={() => setIsComboModalOpen(false)} />
      )}
    </>
  );
}
