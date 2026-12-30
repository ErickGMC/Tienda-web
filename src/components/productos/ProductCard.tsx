'use client';

import React, { memo } from 'react';
import { Producto } from '@/types/producto';
import { Layers, ArrowRight, Star } from 'lucide-react';
import Image from 'next/image';
import { isProductOutOfStock } from '@/lib/utils/catalogHelpers';

interface ProductCardProps {
  producto: Producto;
  showPrices?: boolean;
  priority?: boolean;
  onSelect?: (producto: Producto) => void;
}

function ProductCardComponent({
  producto,
  showPrices = false,
  priority = false,
  onSelect,
}: ProductCardProps) {
  const totalOpciones = producto.presentaciones ? producto.presentaciones.length : 0;
  const tieneMultiplesPresentaciones = totalOpciones > 1;
  const agotado = isProductOutOfStock(producto);
  const debeMostrarPrecio = Boolean(showPrices && producto.mostrarPrecioWeb !== false && producto.precio > 0);
  const tieneRangoPrecios = Boolean(producto.precioMax && producto.precioMax > producto.precio);

  const handleClick = () => {
    onSelect?.(producto);
  };

  return (
    <article
      onClick={handleClick}
      role="button"
      tabIndex={0}
      aria-label={`Ver opciones de ${producto.nombre}${agotado ? ' (Agotado)' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleClick();
        }
      }}
      className={`group relative flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden hover:shadow-xl hover:border-amber-400 dark:hover:border-amber-500/50 hover:-translate-y-1 transition-all duration-300 ease-out cursor-pointer select-none ${
        agotado ? 'opacity-80' : ''
      }`}
    >
      {/* Área de Imagen Representativa */}
      <div className="relative aspect-square w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        {producto.imagenUrl ? (
          <Image
            src={producto.imagenUrl}
            alt={producto.nombre}
            fill
            priority={priority}
            sizes="(max-width: 640px) 48vw, (max-width: 1024px) 31vw, 23vw"
            className={`object-cover group-hover:scale-105 transition-transform duration-500 ${
              agotado ? 'grayscale-[45%]' : ''
            }`}
          />
        ) : (
          <div className="w-full h-full bg-slate-100 dark:bg-slate-800/80 flex flex-col items-center justify-center p-4 text-center border-b border-slate-200 dark:border-slate-800">
            <span className="text-amber-500 font-bold text-3xl uppercase tracking-wider mb-1">
              {producto.nombre.substring(0, 2)}
            </span>
            <span className="text-[10px] text-slate-400 font-medium line-clamp-1 max-w-[80%]">
              {producto.categoria}
            </span>
          </div>
        )}

        {/* Badges Superiores */}
        <div className="absolute top-2 left-2 right-2 sm:top-3 sm:left-3 sm:right-3 flex items-center justify-between gap-1 pointer-events-none z-10">
          <div className="px-2 py-0.5 sm:px-3 sm:py-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-full text-[10px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 shadow-sm truncate max-w-[62%]">
            {producto.categoria}
          </div>

          {agotado ? (
            <div className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-rose-600/95 backdrop-blur-sm rounded-full text-[10px] sm:text-xs font-bold text-white shadow-sm shrink-0">
              Agotado
            </div>
          ) : tieneMultiplesPresentaciones ? (
            <div className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-purple-600/90 backdrop-blur-sm rounded-full text-[10px] sm:text-xs font-bold text-white shadow-sm flex items-center gap-1 shrink-0">
              <Layers className="w-3 h-3 text-white shrink-0" />
              <span>{totalOpciones} Opciones</span>
            </div>
          ) : producto.destacado ? (
            <div className="px-2 py-0.5 bg-amber-500/95 rounded-full text-[10px] font-bold text-white shadow-sm flex items-center gap-0.5 shrink-0">
              <Star className="w-2.5 h-2.5 fill-current" />
              <span className="hidden sm:inline">Top</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Contenido */}
      <div className="p-3 sm:p-4 flex flex-col flex-1">
        <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white line-clamp-2 mb-1 group-hover:text-amber-500 transition-colors leading-snug">
          {producto.nombre}
        </h3>

        {producto.descripcion ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 line-clamp-2">
            {producto.descripcion}
          </p>
        ) : (
          <p className="text-xs text-slate-400 mb-3">
            {agotado
              ? 'Sin stock temporal — consultar reposición'
              : tieneMultiplesPresentaciones
                ? `${totalOpciones} presentaciones en tienda`
                : 'Disponible en tienda'}
          </p>
        )}

        {/* Pie con Precio Dinámico (cuando está activo) + CTA */}
        <div className="mt-auto pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          {debeMostrarPrecio ? (
            <div className="min-w-0">
              {tieneRangoPrecios && (
                <span className="block text-[10px] font-semibold text-slate-400 leading-none mb-0.5">
                  Desde
                </span>
              )}
              <span className="text-sm sm:text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                S/ {producto.precio.toFixed(2)}
              </span>
            </div>
          ) : (
            <span className="text-xs font-bold text-amber-600 dark:text-amber-400 group-hover:text-amber-500">
              {agotado ? 'Consultar llegada' : tieneMultiplesPresentaciones ? 'Ver presentaciones' : 'Consultar'}
            </span>
          )}

          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center group-hover:bg-amber-500 group-hover:text-white transition-all shrink-0">
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
        </div>
      </div>
    </article>
  );
}

const ProductCard = memo(ProductCardComponent);
export default ProductCard;
