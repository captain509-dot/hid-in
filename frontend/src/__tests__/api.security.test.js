import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const tokenMockState = {
  isNative: false,
  accessToken: null,
  refreshToken: null
};

const mockSecureTokenStore = {
  isCapacitorNative: vi.fn(() => tokenMockState.isNative),
  hydrateNativeTokens: vi.fn(async () => {}),
  getAccessTokenSync: vi.fn(() => (tokenMockState.isNative ? tokenMockState.accessToken : null)),
  getRefreshTokenSync: vi.fn(() => (tokenMockState.isNative ? tokenMockState.refreshToken : null)),
  setNativeTokens: vi.fn(async (access, refresh) => {
    tokenMockState.accessToken = access || null;
    if (refresh !== undefined) tokenMockState.refreshToken = refresh || null;
  }),
  clearNativeTokens: vi.fn(async () => {
    tokenMockState.accessToken = null;
    tokenMockState.refreshToken = null;
  })
};

vi.mock('../utils/secureTokenStore', () => mockSecureTokenStore);

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(String(k), String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    }
  };
}

function makeJsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' ? 'application/json' : null)
    },
    json: async () => body
  };
}

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function loadApi({ isNative = false, accessToken = null, refreshToken = null } = {}) {
  vi.resetModules();
  tokenMockState.isNative = isNative;
  tokenMockState.accessToken = accessToken;
  tokenMockState.refreshToken = refreshToken;
  globalThis.window = {
    location: {
      origin: isNative ? 'capacitor://localhost' : 'https://hidin.app',
      protocol: isNative ? 'capacitor:' : 'https:'
    }
  };
  const mod = await import('../api');
  return mod.api;
}

describe('api.js security regressions (QA-R3-01, QA-R3-08, QA-R3-09)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.localStorage = createMemoryStorage();
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    delete globalThis.window;
  });

  describe('QA-R3-01: Capacitor native vs Web CORS credentials and headers', () => {
    it('sends credentials: omit + Bearer / X-Refresh-Token when IS_CAPACITOR is true', async () => {
      const api = await loadApi({
        isNative: true,
        accessToken: 'cap-access-jwt',
        refreshToken: 'cap-refresh-token'
      });

      globalThis.fetch.mockResolvedValueOnce(makeJsonResponse(200, { ok: true }));
      await api.request('/auth/me');

      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      const [reqUrl, reqOpts] = globalThis.fetch.mock.calls[0];
      expect(reqUrl).toBe('https://hid-in.onrender.com/api/auth/me');
      expect(reqOpts.credentials).toBe('omit');
      expect(reqOpts.headers['Authorization']).toBe('Bearer cap-access-jwt');
      expect(reqOpts.headers['X-Client-Platform']).toBe('capacitor');

      globalThis.fetch.mockResolvedValueOnce(
        makeJsonResponse(200, { token: 'new-access', refreshToken: 'new-refresh' })
      );
      const refreshed = await api.refreshAccessToken();
      expect(refreshed).toBe(true);

      const [refUrl, refOpts] = globalThis.fetch.mock.calls[1];
      expect(refUrl).toBe('https://hid-in.onrender.com/api/auth/refresh');
      expect(refOpts.credentials).toBe('omit');
      expect(refOpts.headers['X-Refresh-Token']).toBe('cap-refresh-token');
      expect(refOpts.headers['X-Client-Platform']).toBe('capacitor');
      expect(mockSecureTokenStore.setNativeTokens).toHaveBeenCalledWith('new-access', 'new-refresh');
    });

    it('sends credentials: include without Bearer / X-Refresh-Token on Web', async () => {
      const api = await loadApi({ isNative: false });

      globalThis.fetch.mockResolvedValueOnce(makeJsonResponse(200, { ok: true }));
      await api.request('/auth/me');

      const [reqUrl, reqOpts] = globalThis.fetch.mock.calls[0];
      expect(reqUrl).toBe('/api/auth/me');
      expect(reqOpts.credentials).toBe('include');
      expect(reqOpts.headers['Authorization']).toBeUndefined();
      expect(reqOpts.headers['X-Client-Platform']).toBeUndefined();

      globalThis.fetch.mockResolvedValueOnce(makeJsonResponse(200, { ok: true }));
      const refreshed = await api.refreshAccessToken();
      expect(refreshed).toBe(true);

      const [refUrl, refOpts] = globalThis.fetch.mock.calls[1];
      expect(refUrl).toBe('/api/auth/refresh');
      expect(refOpts.credentials).toBe('include');
      expect(refOpts.headers['X-Refresh-Token']).toBeUndefined();
    });
  });

  describe('QA-R3-08: Zero localStorage PII, legacy scrubbing, UUID events, and cache isolation', () => {
    it('scrubs legacy PII from USER, OFFLINE_USERS, and SAVED_ACCOUNTS in initSession and never re-persists PII', async () => {
      localStorage.setItem(
        'kjv_persistent_auth_user_v1',
        JSON.stringify({
          id: 1,
          username: 'BrotherTim',
          contact: 'tim@example.com',
          email: 'tim@example.com',
          phone: '+15551234567',
          password_hash: '$2b$12$secret',
          local_pw_hash: 'legacyhash',
          xp: 50,
          coins: 120
        })
      );
      localStorage.setItem(
        'kjv_offline_users_db',
        JSON.stringify([
          {
            id: 1,
            username: 'BrotherTim',
            contact: 'tim@example.com',
            email: 'tim@example.com',
            phone: '+15551234567',
            password_hash: '$2b$12$secret',
            local_pw_hash: 'legacyhash',
            xp: 50
          },
          {
            id: 2,
            username: 'OtherBeliever',
            contact: 'other@example.com',
            password_hash: '$2b$12$other',
            local_pw_hash: 'otherhash',
            xp: 900
          }
        ])
      );
      localStorage.setItem(
        'kjv_saved_accounts_v1',
        JSON.stringify([
          {
            username: 'BrotherTim',
            contact: 'tim@example.com',
            email: 'tim@example.com',
            local_pw_hash: 'legacyhash'
          }
        ])
      );

      const api = await loadApi({ isNative: false });
      await api.initSession();

      const assertNoPii = (obj) => {
        expect(obj.contact).toBeUndefined();
        expect(obj.email).toBeUndefined();
        expect(obj.phone).toBeUndefined();
        expect(obj.password_hash).toBeUndefined();
        expect(obj.local_pw_hash).toBeUndefined();
      };

      assertNoPii(JSON.parse(localStorage.getItem('kjv_persistent_auth_user_v1')));
      for (const u of JSON.parse(localStorage.getItem('kjv_offline_users_db'))) {
        assertNoPii(u);
      }
      for (const a of JSON.parse(localStorage.getItem('kjv_saved_accounts_v1'))) {
        assertNoPii(a);
      }
      for (const saved of api.getSavedAccounts()) {
        assertNoPii(saved);
      }

      // Subsequent setUser, streak update, and lesson completion never persist PII and emit valid UUIDv4
      api.setUser({
        id: 1,
        username: 'BrotherTim',
        contact: 'leak@example.com',
        email: 'leak@example.com',
        phone: '+15550001111',
        password_hash: 'bad',
        local_pw_hash: 'bad2',
        xp: 50,
        coins: 120
      });
      api.recordDailyActivity();

      globalThis.fetch.mockResolvedValueOnce(
        makeJsonResponse(200, {
          user: { id: 1, username: 'BrotherTim', xp: 75, coins: 122 }
        })
      );
      await api.completeLesson('lesson-1-1', 100, [], { elapsedSeconds: 45 });

      const lessonBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
      expect(lessonBody.clientEventId).toMatch(UUID_V4_REGEX);

      assertNoPii(JSON.parse(localStorage.getItem('kjv_persistent_auth_user_v1')));
      for (const u of JSON.parse(localStorage.getItem('kjv_offline_users_db'))) {
        assertNoPii(u);
      }
    });

    it('isolates cross-user offline cache in getProfile and searchUsers', async () => {
      localStorage.setItem(
        'kjv_persistent_auth_user_v1',
        JSON.stringify({ id: 1, username: 'BrotherTim', xp: 50, coins: 100 })
      );
      localStorage.setItem(
        'kjv_offline_users_db',
        JSON.stringify([
          { id: 1, username: 'BrotherTim', xp: 50, coins: 100 },
          { id: 2, username: 'OtherBeliever', xp: 900, coins: 500 }
        ])
      );

      const api = await loadApi({ isNative: false });
      globalThis.fetch.mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(api.getProfile('OtherBeliever')).rejects.toThrow(/User not found/i);
      await expect(api.searchUsers('Other')).resolves.toEqual([]);
    });

    it('emits a valid RFC 4122 v4 UUID clientEventId even when crypto.randomUUID is unavailable', async () => {
      localStorage.setItem(
        'kjv_persistent_auth_user_v1',
        JSON.stringify({ id: 1, username: 'BrotherTim', xp: 50, coins: 100 })
      );

      const originalCrypto = globalThis.crypto;
      Object.defineProperty(globalThis, 'crypto', {
        value: { getRandomValues: undefined },
        configurable: true
      });

      try {
        const api = await loadApi({ isNative: false });
        globalThis.fetch.mockResolvedValueOnce(
          makeJsonResponse(200, {
            user: { id: 1, username: 'BrotherTim', xp: 75, coins: 102 }
          })
        );
        await api.completeLesson('lesson-1-1', 100, [], { elapsedSeconds: 30 });
        const lessonBody = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
        expect(lessonBody.clientEventId).toMatch(UUID_V4_REGEX);
      } finally {
        Object.defineProperty(globalThis, 'crypto', {
          value: originalCrypto,
          configurable: true
        });
      }
    });
  });

  describe('QA-R3-09: Server 403/404/409 policy rejections propagate and leave local state uncorrupted', () => {
    it('rethrows isServerError without mutating local state in addFriend, completeChallenge, repairStreak, buyStreakFreeze', async () => {
      const initialUser = {
        id: 1,
        username: 'BrotherTim',
        xp: 100,
        coins: 200,
        gems: 200,
        streak: 0,
        lost_streak: 5,
        lost_streak_date: '2026-12-20',
        streak_freezes: 0
      };
      localStorage.setItem('kjv_persistent_auth_user_v1', JSON.stringify(initialUser));
      localStorage.setItem('kjv_offline_friends_db', JSON.stringify([]));
      localStorage.setItem(
        'kjv_offline_challenges_db',
        JSON.stringify([
          {
            id: 42,
            challenger_username: 'BrotherTim',
            opponent_username: 'FriendBob',
            status: 'accepted',
            challenger_score: null,
            opponent_score: null
          }
        ])
      );

      const api = await loadApi({ isNative: false });

      // 1. addFriend -> 403 Blocked
      globalThis.fetch.mockResolvedValueOnce(
        makeJsonResponse(403, { error: 'Cannot add blocked user' })
      );
      await expect(api.addFriend('BlockedUser')).rejects.toMatchObject({
        isServerError: true,
        status: 403
      });
      expect(JSON.parse(localStorage.getItem('kjv_offline_friends_db'))).toEqual([]);

      // 2. completeChallenge -> 404 Not Found
      globalThis.fetch.mockResolvedValueOnce(
        makeJsonResponse(404, { error: 'Challenge not found' })
      );
      await expect(api.completeChallenge(42, 100, 10)).rejects.toMatchObject({
        isServerError: true,
        status: 404
      });
      let storedUser = JSON.parse(localStorage.getItem('kjv_persistent_auth_user_v1'));
      expect(storedUser.xp).toBe(100);
      expect(storedUser.coins).toBe(200);
      expect(JSON.parse(localStorage.getItem('kjv_offline_challenges_db'))[0].challenger_score).toBeNull();

      // 3. repairStreak -> 409 Conflict
      globalThis.fetch.mockResolvedValueOnce(
        makeJsonResponse(409, { error: 'Streak repair window expired' })
      );
      await expect(api.repairStreak()).rejects.toMatchObject({
        isServerError: true,
        status: 409
      });
      storedUser = JSON.parse(localStorage.getItem('kjv_persistent_auth_user_v1'));
      expect(storedUser.coins).toBe(200);
      expect(storedUser.streak).toBe(0);
      expect(storedUser.lost_streak).toBe(5);

      // 4. buyStreakFreeze -> 403 Forbidden
      globalThis.fetch.mockResolvedValueOnce(
        makeJsonResponse(403, { error: 'Insufficient balance on server' })
      );
      await expect(api.buyStreakFreeze()).rejects.toMatchObject({
        isServerError: true,
        status: 403
      });
      storedUser = JSON.parse(localStorage.getItem('kjv_persistent_auth_user_v1'));
      expect(storedUser.coins).toBe(200);
      expect(storedUser.streak_freezes).toBe(0);
    });
  });
});
