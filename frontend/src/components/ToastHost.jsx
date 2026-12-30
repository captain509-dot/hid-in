import React, { useEffect, useState } from 'react';
import { CheckCircle, AlertTriangle, Info, X } from 'lucide-react';
import { subscribeToasts } from '../utils/toast';

export default function ToastHost() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    return subscribeToasts((item) => {
      setToasts((prev) => [...prev.slice(-2), item]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, item.durationMs || 4000);
    });
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[60] w-11/12 max-w-md space-y-2 pointer-events-none"
    >
      {toasts.map((t) => {
        const isErr = t.type === 'error';
        const isSuccess = t.type === 'success';
        const palette = isErr
          ? 'bg-wax-700 text-parchment-50 border-wax-500'
          : isSuccess
            ? 'bg-sanctuary-800 text-parchment-50 border-brass-400'
            : 'bg-ink-900 text-parchment-50 border-parchment-300/30';
        const Icon = isErr ? AlertTriangle : isSuccess ? CheckCircle : Info;
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-xl text-xs font-bold ${palette}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Icon className="w-4 h-4 shrink-0" />
              <span className="leading-snug break-words">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              aria-label="Dismiss notification"
              className="p-1 opacity-75 hover:opacity-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
