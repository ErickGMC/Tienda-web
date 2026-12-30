'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { Producto, PresentacionVariante } from '@/types/producto';
import {
  MessageCircle,
  Plus,
  Minus,
  X,
  Layers,
  CheckCircle2,
  XCircle,
  ShoppingBag,
  Search,
  ExternalLink,
  ShoppingBag as CartIcon,
} from 'lucide-react';
import Image from 'next/image';
import { useTiendaStore } from '@/lib/store';
import { buildWhatsAppUrl, openExternalSafe } from '@/lib/utils/security';
import { buildCartDisplayName, isPresentationOutOfStock } from '@/lib/utils/catalogHelpers';

interface FamilyDetailDrawerProps {
  familia: Producto | null;
  isOpen: boolean;
  onClose: () => void;
}

export default function FamilyDetailDrawer({ familia, isOpen, onClose }: FamilyDetailDrawerProps) {
  const {
    consultaList,
    addToConsulta,
    updateConsultaQuantity,
    showPrices,
    empresa,
    config,
    showToast,
    setCartModalOpen,
  } = useTiendaStore();

  const [filterState, setFilterState] = useState<{ familyId?: string; text: string }>({
    familyId: familia?.id,
    text: '',
  });
  const filterText = filterState.familyId === familia?.id ? filterState.text : '';
  const setFilterText = (text: string) => setFilterState({ familyId: familia?.id, text });

  // Bloquear scroll de fondo mientras el drawer está abierto
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  // Soporte para cerrar con tecla Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const presentaciones: PresentacionVariante[] = useMemo(() => {
    return familia && familia.presentaciones ? familia.presentaciones : [];
  }, [familia]);

  const presentacionesFiltradas = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return presentaciones;
    return presentaciones.filter(
      (p) =>
        (p.etiqueta && p.etiqueta.toLowerCase().includes(q)) ||
        (p.nombre && p.nombre.toLowerCase().includes(q)) ||
        (p.codigoBarras && p.codigoBarras.toLowerCase().includes(q))
    );
  }, [presentaciones, filterText]);

  const itemsAgregadosDeEstaFamilia = useMemo(() => {
    const presentacionIds = new Set(presentaciones.map((p) => p.id));
    return consultaList.filter((item) => presentacionIds.has(item.id));
  }, [consultaList, presentaciones]);

  const totalUnitsInCart = useMemo(
    () => consultaList.reduce((acc, item) => acc + (item.cantidad || 1), 0),
    [consultaList]
  );

  if (!isOpen || !familia) return null;

  const debeMostrarPrecio = Boolean(showPrices && familia.mostrarPrecioWeb !== false);
  const isSingleStandalone = !familia.esPrincipalWeb && presentaciones.length <= 1;

  // Handler WhatsApp para una variante individual
  const handleConsultarWhatsappItem = (pres: PresentacionVariante, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const agotado = isPresentationOutOfStock(pres);
    let mensaje = `Hola, quisiera consultar por el producto: *${familia.nombre}*`;
    if (!isSingleStandalone) {
      mensaje += `\nPresentación: *${pres.etiqueta || pres.nombre}*`;
    }
    if (debeMostrarPrecio && pres.precio > 0) {
      mensaje += `\nPrecio: *S/ ${pres.precio.toFixed(2)}*`;
    }
    mensaje += agotado
      ? `\nVeo que figura agotado en la web, ¿cuándo vuelve a ingresar?`
      : `\n¿Tienen stock disponible en tienda?`;
    openExternalSafe(buildWhatsAppUrl(config?.whatsapp || empresa?.telefono, mensaje));
  };

  // Handler WhatsApp para toda la familia o lo seleccionado
  const handleConsultarWhatsappGlobal = () => {
    let mensaje = '';

    if (itemsAgregadosDeEstaFamilia.length > 0) {
      mensaje = `Hola, quisiera cotizar estas opciones de *${familia.nombre}*:\n`;
      itemsAgregadosDeEstaFamilia.forEach((item, idx) => {
        const qty = item.cantidad || 1;
        mensaje += `\n${idx + 1}. *${qty}x* ${item.nombre}`;
        if (debeMostrarPrecio && item.precio > 0) {
          mensaje += ` — S/ ${(item.precio * qty).toFixed(2)}`;
        }
      });
      mensaje += `\n\n¿Me confirman disponibilidad y tiempo de entrega?`;
    } else {
      mensaje = `Hola, quisiera consultar por: *${familia.nombre}* (${familia.categoria}).`;
      if (!isSingleStandalone && presentaciones.length > 0) {
        mensaje += `\nOpciones disponibles: ${presentaciones
          .map((p) => p.etiqueta || p.nombre)
          .slice(0, 4)
          .join(', ')}${presentaciones.length > 4 ? '...' : ''}`;
      }
      mensaje += `\n\n¿Tienen disponible para entrega hoy?`;
    }

    openExternalSafe(buildWhatsAppUrl(config?.whatsapp || empresa?.telefono, mensaje));
  };

  const handleAddVariant = (pres: PresentacionVariante, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isPresentationOutOfStock(pres)) {
      showToast('Esta presentación está temporalmente agotada');
      return;
    }
    const displayName = buildCartDisplayName(familia, pres);
    const prodItem: Producto = {
      ...familia,
      id: pres.id,
      nombre: displayName,
      precio: pres.precio,
      stock: pres.stock,
      unidadMedida: pres.unidadMedida || familia.unidadMedida,
      codigoBarras: pres.codigoBarras || familia.codigoBarras,
    };
    addToConsulta(prodItem, 1);
    showToast(`"${displayName}" agregado a tu lista`);
  };

  const handleOpenCart = () => {
    onClose();
    setCartModalOpen(true);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden animate-fade-in" role="dialog" aria-modal="true" aria-label={familia.nombre}>
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity cursor-pointer"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:inset-y-0 sm:right-0 max-h-[92vh] sm:max-h-full w-full sm:max-w-md md:max-w-lg lg:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-t-none sm:rounded-l-3xl shadow-2xl border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 flex flex-col z-50 overflow-hidden animate-slide-in-right">
        <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5 sm:hidden shrink-0" />

        {/* Cabecera */}
        <div className="p-3.5 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/70 backdrop-blur-md shrink-0">
          <div className="flex items-start justify-between gap-3 mb-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2.5 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold rounded-full border border-amber-500/20">
                {familia.categoria}
              </span>
              {!isSingleStandalone && (
                <span className="px-2.5 py-0.5 bg-purple-500/10 text-purple-700 dark:text-purple-300 text-[11px] font-extrabold rounded-full border border-purple-500/20 flex items-center gap-1">
                  <Layers className="w-3 h-3" />
                  {presentaciones.length} presentaciones
                </span>
              )}
              <Link
                href={`/productos/${encodeURIComponent(familia.id)}`}
                onClick={onClose}
                className="px-2.5 py-0.5 bg-slate-200/70 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 hover:text-amber-600 dark:hover:text-amber-400 text-[11px] font-bold rounded-full flex items-center gap-1 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Ver ficha</span>
              </Link>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel"
              className="p-2 text-slate-400 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-slate-200/60 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-full transition-colors cursor-pointer shrink-0"
              title="Cerrar panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {familia.imagenUrl ? (
              <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 border border-slate-200 dark:border-slate-700 shadow-xs">
                <Image src={familia.imagenUrl} alt={familia.nombre} fill sizes="64px" className="object-cover" />
              </div>
            ) : (
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
                <span className="text-amber-600 dark:text-amber-400 font-black text-lg uppercase">
                  {familia.nombre.substring(0, 2)}
                </span>
              </div>
            )}

            <div className="flex-1 min-w-0">
              <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-tight truncate">
                {familia.nombre}
              </h2>
              {familia.descripcion ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{familia.descripcion}</p>
              ) : (
                <p className="text-xs text-slate-400 dark:text-slate-500 italic mt-0.5">
                  {isSingleStandalone
                    ? 'Agrega a tu lista o consulta disponibilidad por WhatsApp'
                    : 'Selecciona tu presentación para consultar o pedir'}
                </p>
              )}
            </div>
          </div>

          {presentaciones.length > 4 && (
            <div className="relative mt-3">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar por tamaño, volumen o tipo..."
                className="w-full pl-8.5 pr-8 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all"
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => setFilterText('')}
                  aria-label="Limpiar filtro"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Cuerpo: Lista de presentaciones con stock real y controles de cantidad */}
        <div className="flex-1 p-3 sm:p-4 overflow-y-auto space-y-1.5 custom-scrollbar">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1 mb-1">
            <span>{isSingleStandalone ? 'Producto' : `Presentación (${presentacionesFiltradas.length})`}</span>
            <span>Precio y Acción</span>
          </div>

          {presentacionesFiltradas.length > 0 ? (
            presentacionesFiltradas.map((pres, idx) => {
              const existingItem = consultaList.find((p) => p.id === pres.id);
              const qtyInCart = existingItem?.cantidad || 0;
              const agotado = isPresentationOutOfStock(pres);

              return (
                <div
                  key={pres.id || idx}
                  className={`group relative p-2.5 sm:p-3 rounded-2xl border transition-all duration-150 flex items-center justify-between gap-3 select-none ${
                    agotado
                      ? 'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800 opacity-75'
                      : qtyInCart > 0
                        ? 'bg-amber-500/10 dark:bg-amber-500/15 border-amber-500/40 shadow-xs'
                        : 'bg-slate-50/70 dark:bg-slate-800/50 hover:bg-slate-100/90 dark:hover:bg-slate-800/90 border-slate-200/80 dark:border-slate-700/60 hover:border-amber-400/60'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 border ${
                          qtyInCart > 0
                            ? 'bg-amber-500 text-white border-amber-600'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                        {isSingleStandalone ? familia.nombre : pres.etiqueta || pres.nombre}
                      </h4>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 ml-7">
                      {agotado ? (
                        <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold text-[10px]">
                          <XCircle className="w-3 h-3 shrink-0" /> Agotado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold text-[10px]">
                          <CheckCircle2 className="w-3 h-3 shrink-0" /> En tienda
                        </span>
                      )}
                      <span>•</span>
                      <span>{pres.unidadMedida || familia.unidadMedida || 'und'}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    {debeMostrarPrecio ? (
                      <div className="text-right mr-0.5">
                        <span className="text-sm sm:text-base font-black text-slate-900 dark:text-emerald-400 tabular-nums">
                          S/ {pres.precio.toFixed(2)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-slate-200/60 dark:bg-slate-700/60 px-2 py-0.5 rounded-md">
                        Consultar
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={(e) => handleConsultarWhatsappItem(pres, e)}
                      aria-label="Consultar por WhatsApp"
                      className="p-2 text-slate-400 hover:text-[#25D366] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl transition-all cursor-pointer"
                      title="Consultar por WhatsApp"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>

                    {agotado ? (
                      <span className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        Sin stock
                      </span>
                    ) : qtyInCart > 0 ? (
                      <div className="inline-flex items-center gap-0.5 bg-white dark:bg-slate-900 rounded-xl p-0.5 border border-amber-400/70 shadow-2xs">
                        <button
                          type="button"
                          onClick={() => updateConsultaQuantity(pres.id, -1)}
                          aria-label="Reducir cantidad"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-1.5 text-xs font-black text-slate-900 dark:text-white tabular-nums">
                          {qtyInCart}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateConsultaQuantity(pres.id, 1)}
                          aria-label="Aumentar cantidad"
                          className="w-7 h-7 rounded-lg flex items-center justify-center bg-amber-500 text-white hover:bg-amber-600 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleAddVariant(pres, e)}
                        className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer shadow-xs bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-white shadow-amber-500/20"
                        title="Agregar a la lista"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[3]" />
                        <span>Agregar</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
              <ShoppingBag className="w-8 h-8 opacity-40 mx-auto mb-2 text-amber-500" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {filterText
                  ? `No hay opciones que coincidan con "${filterText}"`
                  : 'Esta familia no tiene presentaciones configuradas.'}
              </p>
              {filterText && (
                <button
                  type="button"
                  onClick={() => setFilterText('')}
                  className="mt-2 text-xs font-bold text-amber-600 dark:text-amber-400 underline cursor-pointer"
                >
                  Ver todas las opciones
                </button>
              )}
            </div>
          )}
        </div>

        {/* Pie fijo */}
        <div className="p-3.5 sm:p-4 bg-slate-50 dark:bg-slate-800/90 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span className="text-[11px] sm:text-xs">
              {itemsAgregadosDeEstaFamilia.length > 0 ? (
                <strong className="text-amber-600 dark:text-amber-400 font-extrabold">
                  {itemsAgregadosDeEstaFamilia.reduce((a, i) => a + (i.cantidad || 1), 0)} unid. de este producto en lista
                </strong>
              ) : (
                'Toca "+ Agregar" para armar tu pedido'
              )}
            </span>

            {totalUnitsInCart > 0 && (
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                Total en lista: <span className="text-slate-900 dark:text-white font-black">{totalUnitsInCart}</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleConsultarWhatsappGlobal}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] active:scale-95 text-white text-xs font-black rounded-xl transition-all shadow-md shadow-[#25D366]/20 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {itemsAgregadosDeEstaFamilia.length > 0 ? 'Consultar Selección' : 'Consultar WhatsApp'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleOpenCart}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 active:scale-95 text-xs font-black rounded-xl transition-all shadow-md cursor-pointer"
            >
              <CartIcon className="w-4 h-4 shrink-0 text-amber-500" />
              <span className="truncate">
                Ver Mi Lista {totalUnitsInCart > 0 ? `(${totalUnitsInCart})` : ''}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
