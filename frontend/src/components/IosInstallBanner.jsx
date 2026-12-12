import React, { useState, useEffect } from 'react';
import { Share, PlusSquare, X } from 'lucide-react';

const DISMISS_KEY = 'hid_in_ios_install_banner_dismissed_v1';

function shouldShowIosInstallPrompt() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  // Never show inside Capacitor native app wrapper
  if (
    window.Capacitor?.isNativePlatform?.() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  ) {
    return false;
  }

  // Already installed to Home Screen (standalone PWA mode)
  const isStandalone =
    window.navigator.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)')?.matches === true;
  if (isStandalone) return false;

  // Detect iPhone / iPad / iPod (including iPadOS desktop-class Safari UA)
  const ua = navigator.userAgent || '';
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;

  try {
    if (localStorage.getItem(DISMISS_KEY) === '1') return false;
  } catch {}

  return true;
}

export default function IosInstallBanner({ variant = 'light' }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(shouldShowIosInstallPrompt());
  }, []);

  if (!visible) return null;

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {}
  };

  const isDark = variant === 'dark';

  return (
    <div
      className={`rounded-2xl p-3.5 border shadow-sm flex items-start gap-3 animate-in fade-in ${
        isDark
          ? 'bg-white/10 border-brass-400/40 text-parchment-50'
          : 'bg-parchment-50 border-brass-400/60 text-ink-900'
      }`}
    >
      <img
        src="/apple-touch-icon.png"
        alt="Hid In"
        className="w-10 h-10 rounded-xl border border-brass-400/50 shrink-0 shadow-xs"
      />

      <div className="flex-1 min-w-0 text-left space-y-1">
        <div className="flex items-start justify-between gap-2">
          <p className={`text-xs font-display font-bold leading-tight ${isDark ? 'text-brass-200' : 'text-sanctuary-800'}`}>
            Install Hid In on Your iPhone
          </p>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install tip"
            className={`p-0.5 rounded-md transition ${
              isDark ? 'text-sanctuary-200 hover:text-white' : 'text-ink-400 hover:text-ink-800'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className={`text-[11px] leading-snug ${isDark ? 'text-parchment-200' : 'text-ink-600'}`}>
          Get the full-screen app with zero browser bar: tap{' '}
          <span className="inline-flex items-center gap-0.5 font-extrabold align-baseline">
            <Share className="w-3 h-3 inline" /> Share
          </span>{' '}
          in Safari, then choose{' '}
          <span className="inline-flex items-center gap-0.5 font-extrabold align-baseline">
            <PlusSquare className="w-3 h-3 inline" /> Add to Home Screen
          </span>
          .
        </p>
      </div>
    </div>
  );
}
