'use client';

import React, { useEffect } from 'react';
import { useTiendaStore } from '@/lib/store';
import { X, Trash2, Send, Plus, Minus } from 'lucide-react';
import Image from 'next/image';

export default function CartModal() {
  const {
    isCartModalOpen,
    setCartModalOpen,
    consultaList,
    updateConsultaQuantity,
    removeFromConsulta,
    clearConsulta,
    showPrices,
    config,
    empresa,
  } = useTiendaStore();

  useEffect(() => {
    if (!isCartModalOpen) return;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCartModalOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isCartModalOpen, setCartModalOpen]);

  if (!isCartModalOpen) return null;

  const totalUnidades = consultaList.reduce((acc, item) => acc + (item.cantidad || 1), 0);
  const totalEstimado = consultaList.reduce((acc, item) => {
    const itemVisible = showPrices && item.mostrarPrecioWeb !== false && item.precio > 0;
    return acc + (itemVisible ? item.precio * (item.cantidad || 1) : 0);
  }, 0);

  const handleConsultar = () => {
    if (consultaList.length === 0) return;

    const numero = (config?.whatsapp || empresa?.telefono || '51970560023').replace(/\D/g, '');
    const lineas = consultaList.map((p, index) => {
      const qty = p.cantidad || 1;
      const variante = p.etiquetaVariante && !p.nombre.includes(p.etiquetaVariante) ? ` (${p.etiquetaVariante})` : '';
      const mostrarPrecioItem = showPrices && p.mostrarPrecioWeb !== false && p.precio > 0;
      const subtotalItem = Math.round(p.precio * qty * 100) / 100;
      const precioStr = mostrarPrecioItem ? ` — S/ ${subtotalItem.toFixed(2)}` : '';
      return `${index + 1}. *${qty}x* ${p.nombre}${variante}${precioStr}`;
    });

    let mensaje = `Hola, me interesa consultar disponibilidad y realizar este pedido (${totalUnidades} unid.):\n\n`;
    mensaje += lineas.join('\n');

    if (showPrices && totalEstimado > 0) {
      mensaje += `\n\n*Total estimado:* S/ ${totalEstimado.toFixed(2)}`;
    }
    mensaje += '\n\n¿Me podrían confirmar disponibilidad? ¡Muchas gracias!';

    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`, '_blank');
    setCartModalOpen(false);
  };

  return (
    <div className="fixed inset-0 z-[100] flex justify-end" role="dialog" aria-modal="true" aria-label="Mi Lista de Compras">
      <div
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
        onClick={() => setCartModalOpen(false)}
      />

      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col animate-slide-in-right border-l border-slate-200 dark:border-slate-800">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            Mi Lista de Compras
            <span className="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400 text-xs py-0.5 px-2.5 rounded-full tabular-nums">
              {totalUnidades} {totalUnidades === 1 ? 'unid.' : 'unids.'}
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setCartModalOpen(false)}
            aria-label="Cerrar lista"
            className="p-2 rounded-full text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          {consultaList.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-400">
              <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                <span className="text-2xl">🛒</span>
              </div>
              <p className="font-medium">Tu lista está vacía.</p>
              <button
                type="button"
                onClick={() => setCartModalOpen(false)}
                className="mt-4 text-amber-600 dark:text-amber-400 hover:underline font-semibold cursor-pointer"
              >
                Explorar productos
              </button>
            </div>
          ) : (
            consultaList.map((producto) => {
              const qty = producto.cantidad || 1;
              const mostrarPrecioItem = showPrices && producto.mostrarPrecioWeb !== false && producto.precio > 0;
              const subtotal = Math.round(producto.precio * qty * 100) / 100;

              return (
                <div
                  key={producto.id}
                  className="flex gap-3 p-3 bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 rounded-2xl shadow-2xs items-center"
                >
                  <div className="relative w-14 h-14 bg-slate-100 dark:bg-slate-900 rounded-xl overflow-hidden flex-shrink-0">
                    {producto.imagenUrl ? (
                      <Image
                        src={producto.imagenUrl}
                        alt={producto.nombre}
                        fill
                        sizes="56px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-amber-500 font-bold text-sm uppercase">
                        {producto.nombre.slice(0, 2)}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100 line-clamp-2">
                      {producto.nombre}
                    </h4>
                    <div className="flex items-center justify-between mt-1.5 gap-2">
                      {/* Controles de cantidad */}
                      <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-900 rounded-full p-0.5 border border-slate-200 dark:border-slate-700">
                        <button
                          type="button"
                          onClick={() => updateConsultaQuantity(producto.id, -1)}
                          aria-label="Reducir cantidad"
                          className="w-7 h-7 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2 text-xs font-black text-slate-900 dark:text-white tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateConsultaQuantity(producto.id, 1)}
                          aria-label="Aumentar cantidad"
                          className="w-7 h-7 rounded-full flex items-center justify-center bg-amber-500 text-white hover:bg-amber-600 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {mostrarPrecioItem && (
                        <span className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          S/ {subtotal.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeFromConsulta(producto.id)}
                    className="p-2 text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 rounded-full transition-colors flex-shrink-0 cursor-pointer"
                    title="Eliminar"
                    aria-label={`Quitar ${producto.nombre}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        {consultaList.length > 0 && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 space-y-3">
            {showPrices && totalEstimado > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">Total estimado:</span>
                <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  S/ {totalEstimado.toFixed(2)}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleConsultar}
              className="w-full bg-[#25D366] hover:bg-[#1ebe5d] text-white font-bold py-3.5 px-4 rounded-xl shadow-lg shadow-[#25D366]/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Enviar pedido por WhatsApp
            </button>

            <button
              type="button"
              onClick={clearConsulta}
              className="w-full py-1.5 text-xs text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition-colors font-semibold cursor-pointer"
            >
              Vaciar lista
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
