// SEC-14 & R2-09: Hardware-backed native token storage (iOS Keychain afterFirstUnlockThisDeviceOnly /
// Android Keystore AES-256-GCM) via @aparajita/capacitor-secure-storage.
// On Web: ZERO tokens in localStorage — relies exclusively on HttpOnly; Secure; SameSite=Lax cookies.

import { SecureStorage, KeychainAccess } from '@aparajita/capacitor-secure-storage';
import { Preferences } from '@capacitor/preferences';

const SECURE_ACCESS_KEY = 'hidin_sec_access_v3';
const SECURE_REFRESH_KEY = 'hidin_sec_refresh_v3';
const LEGACY_PREF_ACCESS_KEY = 'hidin_native_access_token_v2';
const LEGACY_PREF_REFRESH_KEY = 'hidin_native_refresh_token_v2';

export function isCapacitorNative() {
  return !!(
    (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) ||
    (typeof window !== 'undefined' &&
      (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:'))
  );
}

let memAccessToken = null;
let memRefreshToken = null;
let hydrated = false;

function scrubLegacyLocalStorageTokens() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('kjv_persistent_auth_token_v1');
    }
  } catch {}
}

async function initKeychainAccessibility() {
  try {
    await SecureStorage.setDefaultKeychainAccess(KeychainAccess.afterFirstUnlockThisDeviceOnly);
  } catch {}
}

export async function hydrateNativeTokens() {
  scrubLegacyLocalStorageTokens();
  if (hydrated) return;
  hydrated = true;
  if (!isCapacitorNative()) return;

  await initKeychainAccessibility();

  try {
    const [secAccess, secRefresh] = await Promise.all([
      SecureStorage.get(SECURE_ACCESS_KEY).catch(() => null),
      SecureStorage.get(SECURE_REFRESH_KEY).catch(() => null)
    ]);
    memAccessToken = typeof secAccess === 'string' && secAccess ? secAccess : null;
    memRefreshToken = typeof secRefresh === 'string' && secRefresh ? secRefresh : null;

    // One-time migration from legacy plaintext Preferences -> hardware Keychain/Keystore
    if (!memAccessToken || !memRefreshToken) {
      const [legA, legR] = await Promise.all([
        Preferences.get({ key: LEGACY_PREF_ACCESS_KEY }).catch(() => ({ value: null })),
        Preferences.get({ key: LEGACY_PREF_REFRESH_KEY }).catch(() => ({ value: null }))
      ]);
      if (legA?.value || legR?.value) {
        await setNativeTokens(legA?.value || memAccessToken, legR?.value || memRefreshToken);
      }
    }
    // Always purge legacy plaintext Preferences keys
    await Promise.all([
      Preferences.remove({ key: LEGACY_PREF_ACCESS_KEY }).catch(() => {}),
      Preferences.remove({ key: LEGACY_PREF_REFRESH_KEY }).catch(() => {})
    ]);
  } catch {}
}

export function getAccessTokenSync() {
  return isCapacitorNative() ? memAccessToken : null;
}

export function getRefreshTokenSync() {
  return isCapacitorNative() ? memRefreshToken : null;
}

export async function setNativeTokens(accessToken, refreshToken) {
  scrubLegacyLocalStorageTokens();
  if (!isCapacitorNative()) return;
  memAccessToken = accessToken || null;
  if (refreshToken !== undefined) {
    memRefreshToken = refreshToken || null;
  }
  await initKeychainAccessibility();
  try {
    if (memAccessToken) {
      await SecureStorage.set(SECURE_ACCESS_KEY, memAccessToken);
    } else {
      await SecureStorage.remove(SECURE_ACCESS_KEY).catch(() => {});
    }
    if (refreshToken !== undefined) {
      if (memRefreshToken) {
        await SecureStorage.set(SECURE_REFRESH_KEY, memRefreshToken);
      } else {
        await SecureStorage.remove(SECURE_REFRESH_KEY).catch(() => {});
      }
    }
  } catch {}
}

export async function clearNativeTokens() {
  scrubLegacyLocalStorageTokens();
  memAccessToken = null;
  memRefreshToken = null;
  if (!isCapacitorNative()) return;
  try {
    await Promise.all([
      SecureStorage.remove(SECURE_ACCESS_KEY).catch(() => {}),
      SecureStorage.remove(SECURE_REFRESH_KEY).catch(() => {}),
      Preferences.remove({ key: LEGACY_PREF_ACCESS_KEY }).catch(() => {}),
      Preferences.remove({ key: LEGACY_PREF_REFRESH_KEY }).catch(() => {})
    ]);
  } catch {}
}
