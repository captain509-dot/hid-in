// SEC-16 & R2-07: Native Capacitor lifecycle bridge (StatusBar, SplashScreen, Back Button, Haptics, Browser)
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { isCapacitorNative } from './secureTokenStore';

export async function initNativeBridge({ onBackButton } = {}) {
  if (!isCapacitorNative()) return () => {};

  try {
    await StatusBar.setStyle({ style: Style.Light });
    await StatusBar.setBackgroundColor({ color: '#FFFDF8' });
  } catch {}

  try {
    await SplashScreen.hide();
  } catch {}

  let backListener = null;
  try {
    backListener = await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      const handled = typeof onBackButton === 'function' ? onBackButton() : false;
      if (!handled && !canGoBack) {
        CapacitorApp.minimizeApp().catch(() => {});
      }
    });
  } catch {}

  return () => {
    try {
      backListener?.remove?.();
    } catch {}
  };
}

// R2-07: Open external legal & deletion pages in SFSafariViewController / Chrome Custom Tabs
export async function openExternalUrl(url) {
  if (!url) return;
  if (isCapacitorNative()) {
    try {
      await Browser.open({ url, presentationStyle: 'popover' });
      return;
    } catch {}
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function triggerHapticTap() {
  if (!isCapacitorNative()) return;
  try {
    Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  } catch {}
}
