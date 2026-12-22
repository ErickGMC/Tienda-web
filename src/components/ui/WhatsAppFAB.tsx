'use client';

import { useSyncExternalStore } from 'react';
import { useTiendaStore } from '@/lib/store';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import type { WebConfig, EmpresaConfig } from '@/lib/actions';

interface WhatsAppFABProps {
  initialConfig?: WebConfig;
  initialEmpresa?: EmpresaConfig;
}

const emptySubscribe = () => () => {};

export default function WhatsAppFAB({ initialConfig, initialEmpresa }: WhatsAppFABProps) {
  const { config, empresa, consultaList, showPrices, setCartModalOpen } = useTiendaStore();
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const effectiveConfig = config || initialConfig;
  const effectiveEmpresa = empresa || initialEmpresa;
  const telefonoStr = (
    effectiveConfig?.whatsapp ||
    effectiveEmpresa?.telefono ||
    '51970560023'
  ).replace(/\D/g, '');

  const totalUnits = mounted
    ? consultaList.reduce((acc, item) => acc + (item.cantidad || 1), 0)
    : 0;

  const handleClick = () => {
    if (totalUnits > 0) {
      setCartModalOpen(true);
      return;
    }

    const storeName = effectiveConfig?.nombreTienda || 'Minimarket Flor';
    const mensaje = `Hola ${storeName}, estoy visitando su catálogo virtual y quisiera hacer una consulta.`;
    window.open(`https://wa.me/${telefonoStr}?text=${encodeURIComponent(mensaje)}`, '_blank');
  };

  return (
    <div className="fixed bottom-6 right-6 z-[90] flex items-center">
      <button
        type="button"
        onClick={handleClick}
        className="relative w-14 h-14 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-full flex items-center justify-center shadow-lg shadow-[#25D366]/40 transition-transform duration-200 hover:scale-105 group animate-fab-pulse cursor-pointer"
        aria-label={totalUnits > 0 ? `Ver mi lista (${totalUnits} productos)` : 'Consultar por WhatsApp'}
      >
        {totalUnits > 0 ? <ShoppingBag className="w-6 h-6" /> : <MessageCircle className="w-7 h-7" />}

        {totalUnits > 0 && (
          <span className="absolute -top-1 -right-1 bg-amber-500 text-white font-extrabold text-xs min-w-6 h-6 px-1 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-md tabular-nums">
            {totalUnits}
          </span>
        )}

        <span className="absolute right-full mr-4 bg-slate-900 text-white text-xs font-semibold px-3 py-2 rounded-xl whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none shadow-md hidden sm:block">
          {totalUnits > 0
            ? `Revisar y enviar mi lista (${totalUnits} unid.${showPrices ? '' : ' • cotizar'})`
            : '¿Necesitas ayuda? Escríbenos'}
          <span className="absolute top-1/2 -right-1 -translate-y-1/2 border-t-4 border-t-transparent border-l-4 border-l-slate-900 border-b-4 border-b-transparent" />
        </span>
      </button>
    </div>
  );
}
