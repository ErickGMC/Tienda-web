'use client';

import React, { useEffect, useState } from 'react';
import { useTiendaStore } from '@/lib/store';
import { X, Trash2, Send, Plus, Minus, Copy, Check, MapPin, ChevronDown, ChevronUp } from 'lucide-react';
import Image from 'next/image';
import { buildWhatsAppUrl, openExternalSafe } from '@/lib/utils/security';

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
    showToast,
  } = useTiendaStore();

  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedOrder, setCopiedOrder] = useState(false);
  const [showDeliveryNote, setShowDeliveryNote] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [deliveryRef, setDeliveryRef] = useState('');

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
  const hasHiddenPriceItems =
    showPrices && consultaList.some((item) => item.mostrarPrecioWeb === false || item.precio <= 0);

  const buildOrderMessage = () => {
    const lineas = consultaList.map((p, index) => {
      const qty = p.cantidad || 1;
      const variante =
        p.etiquetaVariante && !p.nombre.toLowerCase().includes(p.etiquetaVariante.toLowerCase())
          ? ` (${p.etiquetaVariante})`
          : '';
      const mostrarPrecioItem = showPrices && p.mostrarPrecioWeb !== false && p.precio > 0;
      const subtotalItem = Math.round(p.precio * qty * 100) / 100;
      const precioStr = mostrarPrecioItem ? ` — S/ ${subtotalItem.toFixed(2)}` : '';
      return `${index + 1}. *${qty}x* ${p.nombre}${variante}${precioStr}`;
    });

    let mensaje = `Hola, me interesa consultar disponibilidad y realizar este pedido (${totalUnidades} unid.):\n\n`;
    mensaje += lineas.join('\n');

    if (showPrices && totalEstimado > 0) {
      mensaje += `\n\n*Total estimado${hasHiddenPriceItems ? ' (parcial)' : ''}:* S/ ${totalEstimado.toFixed(2)}`;
    }
    if (customerName.trim()) {
      mensaje += `\n*Cliente:* ${customerName.trim()}`;
    }
    if (deliveryRef.trim()) {
      mensaje += `\n*Referencia / Entrega:* ${deliveryRef.trim()}`;
    }
    mensaje += '\n\n¿Me podrían confirmar disponibilidad? ¡Muchas gracias!';
    return mensaje;
  };

  const handleConsultar = () => {
    if (consultaList.length === 0) return;
    openExternalSafe(buildWhatsAppUrl(config?.whatsapp || empresa?.telefono, buildOrderMessage()));
    setCartModalOpen(false);
  };

  const handleCopyOrder = async () => {
    if (consultaList.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildOrderMessage());
      setCopiedOrder(true);
      showToast('Pedido copiado al portapapeles');
      setTimeout(() => setCopiedOrder(false), 2000);
    } catch {
      showToast('No se pudo copiar automáticamente');
    }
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
            <>
              {consultaList.map((producto) => {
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

                        {mostrarPrecioItem ? (
                          <span className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                            S/ {subtotal.toFixed(2)}
                          </span>
                        ) : showPrices ? (
                          <span className="text-[10px] font-semibold text-slate-400">Por cotizar</span>
                        ) : null}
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
              })}

              {/* Sección colapsable opcional: Nombre y referencia de entrega */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowDeliveryNote((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-amber-400 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-500" />
                    Añadir nombre o referencia de entrega (opcional)
                  </span>
                  {showDeliveryNote ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showDeliveryNote && (
                  <div className="mt-2 space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      maxLength={80}
                      placeholder="Tu nombre (ej. María López)"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="text"
                      value={deliveryRef}
                      onChange={(e) => setDeliveryRef(e.target.value)}
                      maxLength={140}
                      placeholder="Dirección o referencia (ej. Frente al parque, pago con Yape)"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {consultaList.length > 0 && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 space-y-2.5">
            {showPrices && totalEstimado > 0 && (
              <div className="px-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    Total estimado:
                  </span>
                  <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                    S/ {totalEstimado.toFixed(2)}
                  </span>
                </div>
                {hasHiddenPriceItems && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                    * Subtotal parcial: algunos productos se cotizan al confirmar.
                  </p>
                )}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleConsultar}
                className="flex-1 bg-[#25D366] hover:bg-[#1ebe5d] text-white font-bold py-3.5 px-4 rounded-xl shadow-lg shadow-[#25D366]/25 transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
              >
                <Send className="w-4 h-4" />
                Enviar por WhatsApp
              </button>

              <button
                type="button"
                onClick={handleCopyOrder}
                title="Copiar pedido"
                aria-label="Copiar pedido al portapapeles"
                className="px-3.5 py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-amber-400 hover:text-amber-600 transition-colors flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
              >
                {copiedOrder ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span className="hidden sm:inline">{copiedOrder ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>

            {confirmClear ? (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900">
                <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                  ¿Vaciar los {totalUnidades} productos?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearConsulta();
                      setConfirmClear(false);
                      showToast('Lista de compras vaciada');
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  >
                    Sí, vaciar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="w-full py-1.5 text-xs text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition-colors font-semibold cursor-pointer"
              >
                Vaciar lista
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
