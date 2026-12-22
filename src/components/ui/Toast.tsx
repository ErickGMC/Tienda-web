'use client';

import { CheckCircle2 } from 'lucide-react';
import { useTiendaStore } from '@/lib/store';

export default function Toast() {
  const { toastMessage, isToastVisible } = useTiendaStore();

  if (!isToastVisible || !toastMessage) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 sm:bottom-10 left-1/2 -translate-x-1/2 z-[110] pointer-events-none"
    >
      <div className="bg-slate-900 text-white px-5 py-3 rounded-full shadow-lg shadow-slate-900/20 flex items-center gap-2 font-medium text-sm border border-slate-700/50 animate-toast-in">
        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
        <span>{toastMessage}</span>
      </div>
    </div>
  );
}
