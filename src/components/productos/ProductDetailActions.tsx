'use client';

import React, { useState, useMemo } from 'react';
import { Producto, PresentacionVariante } from '@/types/producto';
import { useTiendaStore } from '@/lib/store';
import { buildWhatsAppUrl, openExternalSafe } from '@/lib/utils/security';
import { buildCartDisplayName, isPresentationOutOfStock } from '@/lib/utils/catalogHelpers';
import {
  MessageCircle,
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  XCircle,
  Share2,
  Check,
} from 'lucide-react';

interface ProductDetailActionsProps {
  product: Producto;
  showPricesGlobal: boolean;
  whatsappPhone: string;
}

export default function ProductDetailActions({
  product,
  showPricesGlobal,
  whatsappPhone,
}: ProductDetailActionsProps) {
  const { addToConsulta, showToast, setCartModalOpen } = useTiendaStore();

  const presentaciones: PresentacionVariante[] = useMemo(() => {
    if (product.presentaciones && product.presentaciones.length > 0) {
      return product.presentaciones;
    }
    return [
      {
        id: product.id,
        codigoBarras: product.codigoBarras,
        nombre: product.nombre,
        etiqueta: product.etiquetaVariante || product.unidadMedida || 'Unidad',
        precio: product.precio,
        stock: product.stock ?? 1,
        disponible: product.disponible,
        unidadMedida: product.unidadMedida,
      },
    ];
  }, [product]);

  const initialVariant = useMemo(
    () => presentaciones.find((p) => !isPresentationOutOfStock(p)) || presentaciones[0],
    [presentaciones]
  );

  const [selectedId, setSelectedId] = useState<string>(initialVariant.id);
  const [quantity, setQuantity] = useState<number>(1);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const activeVariant = presentaciones.find((p) => p.id === selectedId) || initialVariant;
  const hasMultipleVariants = presentaciones.length > 1;
  const agotado = isPresentationOutOfStock(activeVariant);
  const debeMostrarPrecio = Boolean(
    showPricesGlobal && product.mostrarPrecioWeb !== false && activeVariant.precio > 0
  );

  const handleAddToList = () => {
    if (agotado) {
      showToast('Esta presentación está temporalmente agotada');
      return;
    }
    const displayName = buildCartDisplayName(product, activeVariant);
    addToConsulta(
      {
        ...product,
        id: activeVariant.id,
        nombre: displayName,
        precio: activeVariant.precio,
        stock: activeVariant.stock,
        unidadMedida: activeVariant.unidadMedida || product.unidadMedida,
        codigoBarras: activeVariant.codigoBarras || product.codigoBarras,
      },
      quantity
    );
    showToast(`"${displayName}" (x${quantity}) agregado a tu lista`);
  };

  const handleConsultWhatsapp = () => {
    const labelVariant = hasMultipleVariants
      ? ` — Presentación: *${activeVariant.etiqueta || activeVariant.nombre}*`
      : '';
    const priceNote = debeMostrarPrecio
      ? ` (S/ ${(activeVariant.precio * quantity).toFixed(2)})`
      : '';
    const mensaje = agotado
      ? `Hola, veo que *${product.nombre}*${labelVariant} figura agotado en la web. ¿Cuándo vuelve a ingresar?`
      : `Hola, me interesa pedir *${quantity}x ${product.nombre}*${labelVariant}${priceNote}. ¿Tienen disponibilidad?`;

    openExternalSafe(buildWhatsAppUrl(whatsappPhone, mensaje));
  };

  const handleShareLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (!url) return;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.nombre, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Enlace del producto copiado');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Cancelado por usuario o sin permisos de portapapeles
    }
  };

  return (
    <div className="space-y-6">
      {/* Precio y Estado de Stock */}
      <div className="flex flex-wrap items-center gap-3">
        {debeMostrarPrecio ? (
          <p className="text-3xl text-amber-600 dark:text-amber-400 font-black tabular-nums">
            S/ {activeVariant.precio.toFixed(2)}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {activeVariant.unidadMedida || product.unidadMedida || 'unidad'}
            </span>
          </p>
        ) : (
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-sm font-semibold">
            Consulta precio actualizado por WhatsApp
          </div>
        )}

        {agotado ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold">
            <XCircle className="w-3.5 h-3.5" /> Agotado temporalmente
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Disponible en tienda
          </span>
        )}
      </div>

      {/* Selector de Presentaciones (si es familia) */}
      {hasMultipleVariants && (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Elige una presentación ({presentaciones.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {presentaciones.map((pres) => {
              const isSelected = pres.id === activeVariant.id;
              const presOut = isPresentationOutOfStock(pres);
              return (
                <button
                  key={pres.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(pres.id);
                    setQuantity(1);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-amber-500 text-white border-amber-500 shadow-sm shadow-amber-500/20'
                      : presOut
                        ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 border-slate-200 dark:border-slate-700 line-through'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                  }`}
                >
                  <span>{pres.etiqueta || pres.nombre}</span>
                  {showPricesGlobal && product.mostrarPrecioWeb !== false && pres.precio > 0 && (
                    <span
                      className={`tabular-nums ${
                        isSelected ? 'text-amber-100' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      S/ {pres.precio.toFixed(2)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selector de Cantidad + Agregar a Mi Lista */}
      <div className="flex flex-wrap items-center gap-3">
        {!agotado && (
          <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-2xl p-1 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Reducir cantidad"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-10 text-center font-black text-base text-slate-900 dark:text-white tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(99, q + 1))}
              aria-label="Aumentar cantidad"
              className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-500 text-white hover:bg-amber-600 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={handleAddToList}
          disabled={agotado}
          className="flex-1 min-w-[190px] bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white font-bold py-3.5 px-6 rounded-2xl shadow-md shadow-amber-500/20 disabled:shadow-none transition-all flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
        >
          <ShoppingBag className="w-5 h-5" />
          <span>{agotado ? 'Sin stock' : 'Agregar a Mi Lista'}</span>
        </button>

        <button
          type="button"
          onClick={handleShareLink}
          aria-label="Compartir enlace del producto"
          title="Compartir enlace"
          className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-500 transition-colors cursor-pointer"
        >
          {copiedLink ? <Check className="w-5 h-5 text-emerald-500" /> : <Share2 className="w-5 h-5" />}
        </button>
      </div>

      {/* Botón WhatsApp Directo + Ver Lista */}
      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={handleConsultWhatsapp}
          className="flex-1 bg-[#25D366] hover:bg-[#1ebe5d] text-white text-sm sm:text-base font-bold py-3.5 px-6 rounded-2xl shadow-lg shadow-[#25D366]/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <MessageCircle className="w-5 h-5" />
          <span>{agotado ? 'Consultar reposición por WhatsApp' : 'Pedir directo por WhatsApp'}</span>
        </button>

        <button
          type="button"
          onClick={() => setCartModalOpen(true)}
          className="px-5 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer"
        >
          Ver Mi Lista
        </button>
      </div>
    </div>
  );
}
