import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const secureStorageState = {
  data: new Map(),
  keychainAccess: null
};

const preferencesState = {
  data: new Map()
};

const mockSecureStorage = {
  setDefaultKeychainAccess: vi.fn(async (access) => {
    secureStorageState.keychainAccess = access;
  }),
  get: vi.fn(async (key) => (secureStorageState.data.has(key) ? secureStorageState.data.get(key) : null)),
  set: vi.fn(async (key, val) => {
    secureStorageState.data.set(key, val);
  }),
  remove: vi.fn(async (key) => {
    secureStorageState.data.delete(key);
  })
};

const mockPreferences = {
  get: vi.fn(async ({ key }) => ({
    value: preferencesState.data.has(key) ? preferencesState.data.get(key) : null
  })),
  remove: vi.fn(async ({ key }) => {
    preferencesState.data.delete(key);
  })
};

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: mockSecureStorage,
  KeychainAccess: {
    afterFirstUnlockThisDeviceOnly: 'afterFirstUnlockThisDeviceOnly'
  }
}));

vi.mock('@capacitor/preferences', () => ({
  Preferences: mockPreferences
}));

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(String(k), String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    }
  };
}

describe('secureTokenStore (Web vs Capacitor Native)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    secureStorageState.data.clear();
    secureStorageState.keychainAccess = null;
    preferencesState.data.clear();
    globalThis.localStorage = createMemoryStorage();
  });

  afterEach(() => {
    delete globalThis.window;
  });

  it('keeps tokens out of localStorage and SecureStorage on Web', async () => {
    globalThis.window = {
      location: { protocol: 'https:', origin: 'https://hidin.app' }
    };
    localStorage.setItem('kjv_persistent_auth_token_v1', 'legacy-web-jwt');

    const store = await import('../utils/secureTokenStore');
    expect(store.isCapacitorNative()).toBe(false);

    await store.hydrateNativeTokens();
    expect(localStorage.getItem('kjv_persistent_auth_token_v1')).toBeNull();
    expect(mockSecureStorage.get).not.toHaveBeenCalled();

    await store.setNativeTokens('web-access', 'web-refresh');
    expect(mockSecureStorage.set).not.toHaveBeenCalled();
    expect(store.getAccessTokenSync()).toBeNull();
    expect(store.getRefreshTokenSync()).toBeNull();

    await store.clearNativeTokens();
    expect(mockSecureStorage.remove).not.toHaveBeenCalled();
  });

  it('persists, hydrates, migrates legacy Preferences, and clears tokens on Capacitor Native', async () => {
    globalThis.window = {
      Capacitor: { isNativePlatform: () => true },
      location: { protocol: 'capacitor:', origin: 'capacitor://localhost' }
    };
    localStorage.setItem('kjv_persistent_auth_token_v1', 'legacy-native-jwt');
    preferencesState.data.set('hidin_native_access_token_v2', 'migrated-access');
    preferencesState.data.set('hidin_native_refresh_token_v2', 'migrated-refresh');

    const store = await import('../utils/secureTokenStore');
    expect(store.isCapacitorNative()).toBe(true);

    // Hydrate should migrate from legacy Preferences into SecureStorage and purge legacy keys
    await store.hydrateNativeTokens();
    expect(localStorage.getItem('kjv_persistent_auth_token_v1')).toBeNull();
    expect(secureStorageState.keychainAccess).toBe('afterFirstUnlockThisDeviceOnly');
    expect(store.getAccessTokenSync()).toBe('migrated-access');
    expect(store.getRefreshTokenSync()).toBe('migrated-refresh');
    expect(secureStorageState.data.get('hidin_sec_access_v3')).toBe('migrated-access');
    expect(secureStorageState.data.get('hidin_sec_refresh_v3')).toBe('migrated-refresh');
    expect(preferencesState.data.size).toBe(0);

    // Updating tokens writes to SecureStorage and updates sync getters
    await store.setNativeTokens('fresh-access', 'fresh-refresh');
    expect(store.getAccessTokenSync()).toBe('fresh-access');
    expect(store.getRefreshTokenSync()).toBe('fresh-refresh');
    expect(secureStorageState.data.get('hidin_sec_access_v3')).toBe('fresh-access');
    expect(secureStorageState.data.get('hidin_sec_refresh_v3')).toBe('fresh-refresh');

    // Clearing removes in-memory + SecureStorage + Preferences keys
    await store.clearNativeTokens();
    expect(store.getAccessTokenSync()).toBeNull();
    expect(store.getRefreshTokenSync()).toBeNull();
    expect(secureStorageState.data.size).toBe(0);
    expect(mockSecureStorage.remove).toHaveBeenCalledWith('hidin_sec_access_v3');
    expect(mockSecureStorage.remove).toHaveBeenCalledWith('hidin_sec_refresh_v3');
  });
});
