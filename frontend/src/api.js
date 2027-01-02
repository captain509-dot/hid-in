import { CURRICULUM, RESPONSE_QUESTIONS, ALL_VERSES, ALL_JOURNEYS, SOULWINNING_JOURNEY } from './data/seedCurriculum';
import { normalizeRefKey, resolveVerseByIdSync, loadKjvBible } from './data/kjvBible';
import { buildCustomJourney, dedupeVerses, suggestCustomCourseTitle } from './utils/customCourses';
import {
  clearNativeTokens,
  getAccessTokenSync,
  getRefreshTokenSync,
  hydrateNativeTokens,
  isCapacitorNative,
  setNativeTokens
} from './utils/secureTokenStore';
import {
  calculateLessonRewards,
  STREAK_KEEP_COST,
  DAILY_STUDY_GOAL_SECONDS,
  DAILY_STUDY_GOAL_BONUS_XP,
  DAILY_LESSON_MILESTONE_STEP,
  DUEL_REWARDS,
  RESPONSE_SUBMISSION_XP,
  RESPONSE_SUBMISSION_COINS
} from './utils/rewards';

// Detect Capacitor Native environment vs Web
const IS_CAPACITOR = isCapacitorNative();

// SEC-21 & R2-21: Unified HTTPS API origin (overrideable via VITE_API_BASE_URL)
const DEFAULT_CLOUD_API =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
  'https://hid-in.onrender.com/api';

let inFlightRefreshPromise = null;

const API_BASE = IS_CAPACITOR
  ? DEFAULT_CLOUD_API
  : (window.location.origin.includes('localhost:5173') ? 'http://localhost:4000/api' : '/api');

const WEB_ORIGIN_BASE = IS_CAPACITOR
  ? DEFAULT_CLOUD_API.replace(/\/api\/?$/, '')
  : (window.location.origin.includes('localhost:5173') ? 'http://localhost:4000' : window.location.origin);

// Storage keys for permanent persistence across app updates
const STORAGE_KEYS = {
  TOKEN: 'kjv_persistent_auth_token_v1',
  USER: 'kjv_persistent_auth_user_v1',
  OFFLINE_USERS: 'kjv_offline_users_db',
  SAVED_ACCOUNTS: 'kjv_saved_accounts_v1',
  LAST_USERNAME: 'kjv_last_username_v1',
  OFFLINE_PROGRESS: 'kjv_offline_progress_db',
  OFFLINE_COMPLETED: 'kjv_offline_completed_db',
  OFFLINE_SUBMISSIONS: 'kjv_offline_submissions_db',
  OFFLINE_FRIENDS: 'kjv_offline_friends_db',
  OFFLINE_CHALLENGES: 'kjv_offline_challenges_db',
  ACTIVE_JOURNEY: 'kjv_active_journey_v1',
  ACTIVITY_DATES: 'kjv_activity_dates_v1',
  DAILY_LESSONS: 'kjv_daily_lesson_counts_v1',
  DAILY_STUDY_TIME: 'kjv_daily_study_time_v1',
  UNIT_EXAM_ATTEMPTS: 'kjv_unit_exam_attempts_v1',
  PENDING_SYNC: 'kjv_pending_cloud_sync_v1',
  PENDING_COMPLETIONS: 'kjv_pending_completions_v1',
  SYNC_META: 'kjv_cloud_sync_meta_v1',
  CUSTOM_COURSES: 'kjv_custom_courses_v1'
};

function generateClientEventId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function sanitizeUserForStorage(user) {
  if (!user || typeof user !== 'object') return user;
  const {
    contact: _c,
    email: _e,
    phone: _ph,
    password_hash: _p,
    local_pw_hash: _lp,
    ...safeUser
  } = user;
  return safeUser;
}

function scrubLegacyLocalStoragePii() {
  try {
    const rawUser = getLocalData(STORAGE_KEYS.USER, null);
    if (rawUser && typeof rawUser === 'object') {
      setLocalData(STORAGE_KEYS.USER, sanitizeUserForStorage(rawUser));
    }
    const rawOfflineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, null);
    if (Array.isArray(rawOfflineUsers)) {
      setLocalData(
        STORAGE_KEYS.OFFLINE_USERS,
        rawOfflineUsers.map((u) => sanitizeUserForStorage(u))
      );
    }
    const rawSavedAccounts = getLocalData(STORAGE_KEYS.SAVED_ACCOUNTS, null);
    if (Array.isArray(rawSavedAccounts)) {
      setLocalData(
        STORAGE_KEYS.SAVED_ACCOUNTS,
        rawSavedAccounts
          .filter((a) => a && a.username)
          .map((a) => {
            const clean = sanitizeUserForStorage(a);
            return {
              username: clean.username,
              ...(clean.lastUsedAt ? { lastUsedAt: clean.lastUsedAt } : {})
            };
          })
      );
    }
  } catch {}
}

function enqueuePendingCompletion(ownerKey, entry) {
  if (!ownerKey || !entry?.clientEventId) return;
  const list = getLocalData(STORAGE_KEYS.PENDING_COMPLETIONS, []);
  if (list.some((item) => item && item.clientEventId === entry.clientEventId)) return;
  list.push({ ...entry, owner_username: ownerKey });
  // Bound queue to 100 entries to prevent unbounded storage growth
  const trimmed = list.length > 100 ? list.slice(-100) : list;
  setLocalData(STORAGE_KEYS.PENDING_COMPLETIONS, trimmed);
}

function removePendingCompletionIds(clientEventIds) {
  if (!Array.isArray(clientEventIds) || clientEventIds.length === 0) return;
  const idSet = new Set(clientEventIds.filter(Boolean));
  if (idSet.size === 0) return;
  const list = getLocalData(STORAGE_KEYS.PENDING_COMPLETIONS, []);
  const remaining = list.filter((item) => item && !idSet.has(item.clientEventId));
  if (remaining.length !== list.length) {
    setLocalData(STORAGE_KEYS.PENDING_COMPLETIONS, remaining);
  }
}

function getPendingCompletionsForUser(user) {
  if (!user || user.isGuest) return [];
  const ownerKey = getUserActivityKey(user);
  const list = getLocalData(STORAGE_KEYS.PENDING_COMPLETIONS, []);
  return list.filter((item) => item && item.clientEventId && (item.owner_username || '').toLowerCase() === ownerKey);
}

function markPendingCloudSync(user) {
  if (!user || !user.username || user.isGuest) return;
  const key = getUserActivityKey(user);
  const map = getLocalData(STORAGE_KEYS.PENDING_SYNC, {});
  map[key] = Date.now();
  setLocalData(STORAGE_KEYS.PENDING_SYNC, map);
}

function clearPendingCloudSync(user) {
  if (!user || !user.username) return;
  const key = getUserActivityKey(user);
  const map = getLocalData(STORAGE_KEYS.PENDING_SYNC, {});
  if (map[key]) {
    delete map[key];
    setLocalData(STORAGE_KEYS.PENDING_SYNC, map);
  }
}

function hasPendingCloudSyncForUser(user) {
  if (!user || !user.username || user.isGuest) return false;
  const key = getUserActivityKey(user);
  const map = getLocalData(STORAGE_KEYS.PENDING_SYNC, {});
  return !!map[key];
}

function getStoredSyncMeta() {
  return getLocalData(STORAGE_KEYS.SYNC_META, {
    status: 'idle',
    lastSyncedAt: null,
    storageMode: null,
    persistentStorage: null,
    lastError: null
  });
}

function updateStoredSyncMeta(patch = {}) {
  const prev = getStoredSyncMeta();
  const next = { ...prev, ...patch };
  setLocalData(STORAGE_KEYS.SYNC_META, next);
  return next;
}

// SEC-14: Local password hashing removed — server bcrypt-12 is the sole credential verifier.

function saveRecentAccount(username) {
  const cleanUser = (username || '').trim();
  if (!cleanUser || cleanUser.toLowerCase() === 'soulwinner') return;
  try {
    localStorage.setItem(STORAGE_KEYS.LAST_USERNAME, cleanUser);
  } catch {}
  const list = getLocalData(STORAGE_KEYS.SAVED_ACCOUNTS, []);
  const filtered = list
    .filter(a => a?.username && a.username.toLowerCase() !== cleanUser.toLowerCase())
    .map(a => ({ username: a.username, ...(a.lastUsedAt ? { lastUsedAt: a.lastUsedAt } : {}) }));
  filtered.unshift({
    username: cleanUser,
    lastUsedAt: new Date().toISOString()
  });
  setLocalData(STORAGE_KEYS.SAVED_ACCOUNTS, filtered.slice(0, 6));
}

function getLocalData(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function setLocalData(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('Local storage write error:', e);
  }
}

// Local calendar date helper (YYYY-MM-DD in device's local timezone, not UTC)
function getLocalDateString(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeDateString(val) {
  if (!val || typeof val !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return null;
  return getLocalDateString(parsed);
}

// DST-safe difference in calendar days (later - earlier)
function diffCalendarDays(earlierDateStr, laterDateStr) {
  const e = normalizeDateString(earlierDateStr);
  const l = normalizeDateString(laterDateStr);
  if (!e || !l) return null;
  const [y1, m1, d1] = e.split('-').map(Number);
  const [y2, m2, d2] = l.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / (1000 * 60 * 60 * 24));
}

function addCalendarDays(dateStr, deltaDays) {
  const norm = normalizeDateString(dateStr);
  if (!norm) return getLocalDateString();
  const [y, m, d] = norm.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function computeStreakFromDates(dateList, todayStr) {
  const uniqueDates = Array.from(
    new Set((dateList || []).map(normalizeDateString).filter(Boolean))
  ).sort();
  if (uniqueDates.length === 0) return { streak: 0, lastDate: null };

  const dateSet = new Set(uniqueDates);
  const lastDate = uniqueDates[uniqueDates.length - 1];
  const gapFromToday = diffCalendarDays(lastDate, todayStr);

  // If the most recent activity was more than 1 calendar day ago, streak expired
  if (gapFromToday === null || gapFromToday > 1) {
    return { streak: 0, lastDate };
  }

  const anchor = dateSet.has(todayStr) ? todayStr : lastDate;
  let streak = 0;
  let [y, m, d] = anchor.split('-').map(Number);

  while (true) {
    const cursor = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!dateSet.has(cursor)) break;
    streak += 1;
    const prev = new Date(Date.UTC(y, m - 1, d - 1));
    y = prev.getUTCFullYear();
    m = prev.getUTCMonth() + 1;
    d = prev.getUTCDate();
  }

  return { streak, lastDate: anchor };
}

function getUserActivityKey(user) {
  if (user && user.username) return user.username.trim().toLowerCase();
  return 'local';
}

function getUserKnownIds(user) {
  const ids = new Set();
  if (!user) return ids;
  if (user.id !== undefined && user.id !== null) ids.add(String(user.id));
  if (Array.isArray(user.known_ids)) {
    user.known_ids.forEach(id => {
      if (id !== undefined && id !== null) ids.add(String(id));
    });
  }
  if (user.username) {
    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    const match = offlineUsers.find(
      u => u?.username && u.username.toLowerCase() === user.username.toLowerCase()
    );
    if (match) {
      if (match.id !== undefined && match.id !== null) ids.add(String(match.id));
      if (Array.isArray(match.known_ids)) {
        match.known_ids.forEach(id => {
          if (id !== undefined && id !== null) ids.add(String(id));
        });
      }
    }
  }
  return ids;
}

// Strict per-account ownership check so Account 1 and Account 2 on the same device
// NEVER bleed completed lessons, verse progress, streaks, or friends into each other.
function recordBelongsToUser(record, user) {
  if (!record || !user || !user.username) return false;
  const ownerKey = getUserActivityKey(user);
  if (record.owner_username) {
    return String(record.owner_username).trim().toLowerCase() === ownerKey;
  }
  // Legacy rows created before owner_username existed
  if (record.user_id !== undefined && record.user_id !== null) {
    const recUid = String(record.user_id).trim();
    if (recUid.toLowerCase() === ownerKey) return true;
    const knownIds = getUserKnownIds(user);
    if (knownIds.has(recUid)) {
      // Guard against colliding small numeric IDs when another non-guest account also has that ID
      const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
      const claimedByOther = offlineUsers.some(
        u =>
          u?.username &&
          !u.isGuest &&
          u.username.toLowerCase() !== ownerKey &&
          String(u.id) === recUid
      );
      if (!claimedByOther) return true;
    }
  }
  return false;
}

// One-time safe migration: isolates legacy local progress strictly by authenticated user ownerKey
// (SEC-20: zero hardcoded developer usernames)
function migrateAndRecoverUserLocalData(user) {
  if (!user || !user.username || user.isGuest) return user;
  const ownerKey = getUserActivityKey(user);
  const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
  const allActivityMap = getLocalData(STORAGE_KEYS.ACTIVITY_DATES, {});
  const knownIds = getUserKnownIds(user);

  const otherRealAccounts = offlineUsers.filter(
    u => u?.username && !u.isGuest && u.username.toLowerCase() !== ownerKey
  );
  const otherKnownIds = new Set();
  for (const other of otherRealAccounts) {
    if (other.id !== undefined && other.id !== null) otherKnownIds.add(String(other.id));
    if (Array.isArray(other.known_ids)) {
      other.known_ids.forEach(id => {
        if (id !== undefined && id !== null) otherKnownIds.add(String(id));
      });
    }
  }

  const isPrimaryRecoveryTarget = otherRealAccounts.length === 0;

  const myActivityDates = new Set(
    (Array.isArray(allActivityMap[ownerKey]) ? allActivityMap[ownerKey] : [])
      .map(normalizeDateString)
      .filter(Boolean)
  );

  // Helper: check if a timestamp uniquely belongs to a specific account's activity dates
  const findUniqueDateOwner = (isoTs) => {
    const d = normalizeDateString(isoTs);
    if (!d) return null;
    const matchingKeys = Object.keys(allActivityMap).filter(k =>
      k !== 'local' &&
      k !== 'soulwinner' &&
      Array.isArray(allActivityMap[k]) &&
      allActivityMap[k].some(dt => normalizeDateString(dt) === d)
    );
    return matchingKeys.length === 1 ? matchingKeys[0].toLowerCase() : null;
  };

  let completedChanged = false;
  const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
  for (const row of completed) {
    if (!row || row.owner_username) continue;
    const recUid = row.user_id !== undefined && row.user_id !== null ? String(row.user_id).trim() : '';

    if (recUid.toLowerCase() === ownerKey) {
      row.owner_username = ownerKey;
      completedChanged = true;
      continue;
    }

    const uniqueDateOwner = findUniqueDateOwner(row.completed_at);
    if (uniqueDateOwner) {
      row.owner_username = uniqueDateOwner;
      completedChanged = true;
      continue;
    }

    const isOrphanedId =
      !recUid ||
      recUid === 'local' ||
      recUid === 'guest-local' ||
      !otherKnownIds.has(recUid);
    const isCollidingPrimaryId = isPrimaryRecoveryTarget && knownIds.has(recUid);

    if (knownIds.has(recUid) && !otherKnownIds.has(recUid)) {
      row.owner_username = ownerKey;
      completedChanged = true;
    } else if ((isOrphanedId || isCollidingPrimaryId) && isPrimaryRecoveryTarget) {
      row.owner_username = ownerKey;
      completedChanged = true;
    } else if (
      myActivityDates.size > 0 &&
      myActivityDates.has(normalizeDateString(row.completed_at)) &&
      isOrphanedId
    ) {
      row.owner_username = ownerKey;
      completedChanged = true;
    }
  }
  if (completedChanged) {
    setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);
  }

  let progressChanged = false;
  const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
  for (const row of progress) {
    if (!row || row.owner_username) continue;
    const recUid = row.user_id !== undefined && row.user_id !== null ? String(row.user_id).trim() : '';

    if (recUid.toLowerCase() === ownerKey) {
      row.owner_username = ownerKey;
      progressChanged = true;
      continue;
    }

    const isOrphanedId =
      !recUid ||
      recUid === 'local' ||
      recUid === 'guest-local' ||
      !otherKnownIds.has(recUid);
    const isCollidingPrimaryId = isPrimaryRecoveryTarget && knownIds.has(recUid);

    if (knownIds.has(recUid) && !otherKnownIds.has(recUid)) {
      row.owner_username = ownerKey;
      progressChanged = true;
    } else if ((isOrphanedId || isCollidingPrimaryId) && isPrimaryRecoveryTarget) {
      row.owner_username = ownerKey;
      progressChanged = true;
    }
  }
  if (progressChanged) {
    setLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, progress);
  }

  // Scope legacy unscoped friends to primary account if none have owner_username yet
  let friendsChanged = false;
  const friends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
  for (const f of friends) {
    if (!f || f.owner_username) continue;
    if (f.username && f.username.toLowerCase() === ownerKey) continue;
    if (isPrimaryRecoveryTarget) {
      f.owner_username = ownerKey;
      friendsChanged = true;
    }
  }
  if (friendsChanged) {
    setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
  }

  return user;
}

function mergeServerProgressIntoLocal(user, serverCompletedLessons = [], serverVerseProgress = []) {
  if (!user || !user.username || user.isGuest) return false;
  const ownerKey = getUserActivityKey(user);
  let anyChanged = false;

  if (Array.isArray(serverCompletedLessons) && serverCompletedLessons.length > 0) {
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    let changed = false;
    for (const item of serverCompletedLessons) {
      if (!item || !item.lesson_id) continue;
      const existing = completed.find(
        c => recordBelongsToUser(c, user) && c.lesson_id === item.lesson_id
      );
      if (!existing) {
        completed.push({
          id: item.id || Date.now() + Math.random(),
          user_id: user.id,
          owner_username: ownerKey,
          lesson_id: item.lesson_id,
          score: typeof item.score === 'number' ? item.score : 100,
          passed: item.passed !== false,
          passed_by_attempts: !!(item.passed_by_attempts || item.passedByAttempts),
          elapsed_seconds: typeof item.elapsed_seconds === 'number' ? item.elapsed_seconds : 0,
          completed_at: item.completed_at || new Date().toISOString()
        });
        changed = true;
      } else {
        if (!existing.owner_username) {
          existing.owner_username = ownerKey;
          changed = true;
        }
        if (item.passed !== false && existing.passed === false) {
          existing.passed = true;
          changed = true;
        }
        if ((item.passed_by_attempts || item.passedByAttempts) && !existing.passed_by_attempts) {
          existing.passed_by_attempts = true;
          existing.passed = true;
          changed = true;
        }
        if (typeof item.score === 'number' && item.score > (existing.score || 0)) {
          existing.score = item.score;
          changed = true;
        }
      }
    }
    if (changed) {
      setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);
      anyChanged = true;
    }
  }

  if (Array.isArray(serverVerseProgress) && serverVerseProgress.length > 0) {
    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
    let changed = false;
    for (const vp of serverVerseProgress) {
      if (!vp || !vp.verse_id) continue;
      const existing = progress.find(
        p => recordBelongsToUser(p, user) && p.verse_id === vp.verse_id
      );
      if (!existing) {
        progress.push({
          id: vp.id || Date.now() + Math.random(),
          user_id: user.id,
          owner_username: ownerKey,
          verse_id: vp.verse_id,
          times_correct: vp.times_correct || 0,
          times_incorrect: vp.times_incorrect || 0,
          needs_review: !!(vp.needs_review === 1 || vp.needs_review === true),
          days_learned: vp.days_learned || 1
        });
        changed = true;
      } else {
        if (!existing.owner_username) {
          existing.owner_username = ownerKey;
          changed = true;
        }
        if ((vp.times_correct || 0) > (existing.times_correct || 0)) {
          existing.times_correct = vp.times_correct;
          changed = true;
        }
        if ((vp.times_incorrect || 0) > (existing.times_incorrect || 0)) {
          existing.times_incorrect = vp.times_incorrect;
          changed = true;
        }
        if ((vp.days_learned || 0) > (existing.days_learned || 0)) {
          existing.days_learned = vp.days_learned;
          changed = true;
        }
      }
    }
    if (changed) {
      setLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, progress);
      anyChanged = true;
    }
  }

  return anyChanged;
}

function mergeServerDailyStudyTimeIntoLocal(user, serverDailyStudyTime) {
  if (!user || !user.username || user.isGuest || !serverDailyStudyTime || typeof serverDailyStudyTime !== 'object') {
    return false;
  }
  const ownerKey = getUserActivityKey(user);
  const allStudy = getLocalData(STORAGE_KEYS.DAILY_STUDY_TIME, {});
  if (!allStudy[ownerKey] || typeof allStudy[ownerKey] !== 'object') {
    allStudy[ownerKey] = {};
  }
  let changed = false;
  for (const [dateKey, rec] of Object.entries(serverDailyStudyTime)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !rec || typeof rec !== 'object') continue;
    const prev = allStudy[ownerKey][dateKey] || { seconds: 0, tenMinBonusClaimed: false };
    const nextSec = Math.max(prev.seconds || 0, Math.round(Number(rec.seconds) || 0));
    const nextClaimed = !!(prev.tenMinBonusClaimed || rec.tenMinBonusClaimed);
    if (nextSec !== prev.seconds || nextClaimed !== prev.tenMinBonusClaimed) {
      allStudy[ownerKey][dateKey] = { seconds: nextSec, tenMinBonusClaimed: nextClaimed };
      changed = true;
    }
  }
  if (changed) {
    setLocalData(STORAGE_KEYS.DAILY_STUDY_TIME, allStudy);
  }
  return changed;
}

function mergeServerFriendsIntoLocal(user, serverFriends = []) {
  if (!user || !user.username || user.isGuest || !Array.isArray(serverFriends) || serverFriends.length === 0) {
    return;
  }
  const ownerKey = getUserActivityKey(user);
  const friends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
  let changed = false;

  for (const sf of serverFriends) {
    if (!sf || !sf.username || sf.username.toLowerCase() === ownerKey) continue;
    const existing = friends.find(
      f =>
        f &&
        f.username &&
        f.username.toLowerCase() === sf.username.toLowerCase() &&
        f.owner_username &&
        f.owner_username.toLowerCase() === ownerKey
    );
    if (!existing) {
      friends.push({
        ...sf,
        owner_username: ownerKey,
        coins: getCoinsValue(sf)
      });
      changed = true;
    } else {
      Object.assign(existing, sf, { owner_username: ownerKey, coins: getCoinsValue(sf) });
      changed = true;
    }
  }

  if (changed) setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
}

function mergeServerCustomCoursesIntoLocal(user, serverCourses = []) {
  if (!user || !user.username || user.isGuest || !Array.isArray(serverCourses) || serverCourses.length === 0) {
    return false;
  }
  const ownerKey = getUserActivityKey(user);
  const stored = getLocalData(STORAGE_KEYS.CUSTOM_COURSES, []);
  let changed = false;

  for (const sc of serverCourses) {
    if (!sc || !sc.id) continue;
    const idx = stored.findIndex(
      c => c && c.id === sc.id && String(c.owner_username || '').toLowerCase() === ownerKey
    );
    const serverTs = Date.parse(sc.deletedAt || sc.updatedAt || sc.createdAt || '') || 0;
    const normalized = {
      id: sc.id,
      owner_username: ownerKey,
      title: sc.title || 'Custom Course',
      selectedVerses: Array.isArray(sc.selectedVerses) ? sc.selectedVerses : [],
      includeLearned: !!sc.includeLearned,
      learnedVerses: Array.isArray(sc.learnedVerses) ? sc.learnedVerses : [],
      includeHard: !!sc.includeHard,
      hardVerses: Array.isArray(sc.hardVerses) ? sc.hardVerses : [],
      createdAt: sc.createdAt || new Date().toISOString(),
      updatedAt: sc.updatedAt || new Date().toISOString(),
      deletedAt: sc.deletedAt || null
    };
    if (idx < 0) {
      stored.push(normalized);
      changed = true;
    } else {
      const localTs = Date.parse(stored[idx].deletedAt || stored[idx].updatedAt || stored[idx].createdAt || '') || 0;
      if (serverTs > localTs) {
        stored[idx] = normalized;
        changed = true;
      }
    }
  }

  if (changed) setLocalData(STORAGE_KEYS.CUSTOM_COURSES, stored);
  return changed;
}

function getAllStoredCustomCoursesForUser(user) {
  if (!user || !user.username) return [];
  const ownerKey = getUserActivityKey(user);
  const stored = getLocalData(STORAGE_KEYS.CUSTOM_COURSES, []);
  return stored.filter(
    c => c && c.id && String(c.owner_username || '').toLowerCase() === ownerKey
  );
}

function getAllCustomCourseVersesForUser(user) {
  const courses = getAllStoredCustomCoursesForUser(user).filter(c => !c.deletedAt);
  const out = [];
  for (const c of courses) {
    if (Array.isArray(c.selectedVerses)) out.push(...c.selectedVerses);
    if (Array.isArray(c.learnedVerses)) out.push(...c.learnedVerses);
    if (Array.isArray(c.hardVerses)) out.push(...c.hardVerses);
  }
  return out;
}

function getHarvestedDatesForUser(user) {
  const allMap = getLocalData(STORAGE_KEYS.ACTIVITY_DATES, {});
  const userKey = getUserActivityKey(user);
  const storedDates = Array.isArray(allMap[userKey]) ? allMap[userKey] : [];

  // Also include historical lesson completion timestamps stored on this device for THIS account only
  const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
  const completedDates = completed
    .filter(c => recordBelongsToUser(c, user))
    .map(c => normalizeDateString(c.completed_at))
    .filter(Boolean);

  const combined = [...storedDates, ...completedDates];

  // Include user's stored last_active_date if they had an active streak
  if (user && user.last_active_date && (user.streak || 0) > 0) {
    const normLast = normalizeDateString(user.last_active_date);
    if (normLast) combined.push(normLast);
  }

  return Array.from(new Set(combined)).sort();
}

function saveActivityDatesForUser(user, dates) {
  const allMap = getLocalData(STORAGE_KEYS.ACTIVITY_DATES, {});
  const userKey = getUserActivityKey(user);
  allMap[userKey] = Array.from(new Set(dates.map(normalizeDateString).filter(Boolean))).sort();
  setLocalData(STORAGE_KEYS.ACTIVITY_DATES, allMap);
}

function getCoinsValue(user) {
  if (!user) return 0;
  if (typeof user.coins === 'number') return user.coins;
  if (typeof user.gems === 'number') return user.gems;
  return 100;
}

function enrichUserWithLocalStats(user) {
  if (!user) return null;
  migrateAndRecoverUserLocalData(user);
  const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
  const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
  const challenges = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);

  const userComp = completed.filter(c => recordBelongsToUser(c, user));
  const userPassedComp = userComp.filter(c => c.passed !== false && c.lesson_id !== 'review-session');
  const userProg = progress.filter(p => recordBelongsToUser(p, user));
  const uniqueLessons = new Set(userPassedComp.map(c => c.lesson_id)).size;
  const localTime = userComp.reduce(
    (sum, c) => sum + (typeof c.elapsed_seconds === 'number' && c.elapsed_seconds > 0 ? c.elapsed_seconds : 0),
    0
  );
  const localAccCount = userComp.filter(c => typeof c.score === 'number').length;
  const localAccSum = userComp.reduce((sum, c) => sum + (typeof c.score === 'number' ? c.score : 0), 0);

  const accuracy_count = Math.max(user.accuracy_count || 0, localAccCount);
  const accuracy_sum = Math.max(user.accuracy_sum || 0, localAccSum);
  const avg_accuracy =
    typeof user.avg_accuracy === 'number' && user.avg_accuracy > 0 && accuracy_count <= 0
      ? user.avg_accuracy
      : accuracy_count > 0
        ? Math.round(accuracy_sum / accuracy_count)
        : (user.avg_accuracy || 0);

  const uLower = (user.username || '').toLowerCase();
  const localDuelWins = challenges.filter(
    c => c.status === 'completed' && c.winner_username && c.winner_username.toLowerCase() === uLower
  ).length;

  const coins = getCoinsValue(user);
  const longest_streak = Math.max(user.longest_streak || 0, user.streak || 0);
  const levels_passed = Math.max(user.levels_passed || 0, uniqueLessons);
  const total_time_seconds = Math.max(user.total_time_seconds || 0, localTime);
  const verses_practiced = Math.max(user.verses_practiced || 0, userProg.length);
  const verses_mastered = Math.max(
    user.verses_mastered || 0,
    userProg.filter(p => p.times_correct >= 3 && !p.needs_review).length
  );
  const duel_wins = Math.max(user.duel_wins || 0, localDuelWins);
  const recoveredMinXp = userComp.reduce(
    (sum, c) => sum + (typeof c.xp_earned === 'number' && c.xp_earned > 0 ? c.xp_earned : 15),
    0
  );
  const xp = Math.max(user.xp || 0, recoveredMinXp);

  return {
    ...user,
    xp,
    coins,
    gems: coins,
    longest_streak,
    levels_passed,
    total_time_seconds,
    accuracy_sum,
    accuracy_count,
    avg_accuracy,
    verses_practiced,
    verses_mastered,
    duel_wins
  };
}

function syncUserToOfflineDb(user, extra = {}) {
  if (!user || !user.username) return;
  const coins = getCoinsValue(user);
  const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
  const idx = offlineUsers.findIndex(
    u => u.username && u.username.toLowerCase() === user.username.toLowerCase()
  );
  const existing = idx >= 0 ? sanitizeUserForStorage(offlineUsers[idx]) : {};
  const knownIdsSet = new Set(
    [
      ...(Array.isArray(existing.known_ids) ? existing.known_ids : []),
      ...(Array.isArray(user.known_ids) ? user.known_ids : []),
      existing.id,
      user.id
    ]
      .filter(v => v !== undefined && v !== null)
      .map(v => String(v))
  );
  const mergedRecord = sanitizeUserForStorage({
    ...existing,
    id: user.id ?? existing.id ?? Date.now(),
    known_ids: Array.from(knownIdsSet),
    username: user.username,
    isGuest: user.isGuest ?? existing.isGuest ?? false,
    synced_to_server: extra.synced_to_server ?? existing.synced_to_server ?? false,
    streak: user.streak ?? existing.streak ?? 0,
    longest_streak: Math.max(user.longest_streak || 0, existing.longest_streak || 0, user.streak || 0),
    last_active_date: user.last_active_date ?? existing.last_active_date ?? null,
    streak_freezes: user.streak_freezes ?? existing.streak_freezes ?? 0,
    lost_streak: user.lost_streak ?? existing.lost_streak ?? 0,
    lost_streak_date: user.lost_streak_date ?? existing.lost_streak_date ?? null,
    streak_saved_date: user.streak_saved_date ?? existing.streak_saved_date ?? null,
    coins_updated_at: user.coins_updated_at ?? user.gems_updated_at ?? existing.coins_updated_at ?? 0,
    gems_updated_at: user.coins_updated_at ?? user.gems_updated_at ?? existing.gems_updated_at ?? 0,
    xp: Math.max(user.xp ?? 0, existing.xp ?? 0),
    coins,
    gems: coins,
    total_time_seconds: Math.max(user.total_time_seconds || 0, existing.total_time_seconds || 0),
    levels_passed: Math.max(user.levels_passed || 0, existing.levels_passed || 0),
    accuracy_sum: Math.max(user.accuracy_sum || 0, existing.accuracy_sum || 0),
    accuracy_count: Math.max(user.accuracy_count || 0, existing.accuracy_count || 0),
    avg_accuracy: user.avg_accuracy ?? existing.avg_accuracy ?? 0,
    verses_practiced: Math.max(user.verses_practiced || 0, existing.verses_practiced || 0),
    verses_mastered: Math.max(user.verses_mastered || 0, existing.verses_mastered || 0),
    duel_wins: Math.max(user.duel_wins || 0, existing.duel_wins || 0),
    created_at: user.created_at ?? existing.created_at ?? new Date().toISOString()
  });

  if (idx >= 0) {
    offlineUsers[idx] = mergedRecord;
  } else {
    offlineUsers.push(mergedRecord);
  }
  setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);
}

function evaluateAndSaveStreak(user, isActivity = false, todayStr = getLocalDateString()) {
  if (!user) return null;

  let workingUser = {
    streak_freezes: 0,
    lost_streak: 0,
    lost_streak_date: null,
    ...user
  };

  const dates = getHarvestedDatesForUser(workingUser);
  const rawGap = diffCalendarDays(workingUser.last_active_date, todayStr);

  // Check if streak would expire due to missed day(s)
  if (rawGap !== null && rawGap > 1 && (workingUser.streak || 0) > 0) {
    const missedDays = rawGap - 1;
    const freezes = workingUser.streak_freezes || 0;
    if (freezes >= missedDays) {
      // Automatically consume Streak Shield(s) to preserve the streak!
      workingUser.streak_freezes = freezes - missedDays;
      workingUser.streak_saved_date = todayStr;
      for (let i = 1; i <= missedDays; i++) {
        dates.push(addCalendarDays(workingUser.last_active_date, i));
      }
      workingUser.last_active_date = addCalendarDays(todayStr, -1);
    } else {
      // Save lost streak so user can pay 100 diamonds to keep/restore it
      workingUser.lost_streak = Math.max(workingUser.lost_streak || 0, workingUser.streak || 0);
      workingUser.lost_streak_date = workingUser.last_active_date;
      workingUser.streak = 0;
    }
  }

  if (isActivity) {
    dates.push(todayStr);
  }
  const uniqueDates = Array.from(new Set(dates)).sort();
  saveActivityDatesForUser(workingUser, uniqueDates);

  const dateResult = computeStreakFromDates(uniqueDates, todayStr);
  const gap = diffCalendarDays(workingUser.last_active_date, todayStr);

  let ruleStreak = 0;
  if (isActivity) {
    if (gap === 1) {
      ruleStreak = (workingUser.streak || 0) + 1;
    } else if (gap !== null && gap <= 0) {
      ruleStreak = Math.max(1, workingUser.streak || 0);
    } else {
      ruleStreak = 1;
    }
  } else {
    if (gap !== null && gap <= 1) {
      ruleStreak = workingUser.streak || 0;
    } else {
      ruleStreak = 0;
    }
  }

  const finalStreak = Math.max(dateResult.streak, ruleStreak);

  let finalLastActive = workingUser.last_active_date ? normalizeDateString(workingUser.last_active_date) : null;
  if (isActivity) {
    finalLastActive = gap !== null && gap < 0 ? finalLastActive : todayStr;
  } else if (dateResult.lastDate && (!finalLastActive || dateResult.lastDate > finalLastActive)) {
    finalLastActive = dateResult.lastDate;
  }

  const updatedUser = enrichUserWithLocalStats({
    ...workingUser,
    streak: finalStreak,
    longest_streak: Math.max(workingUser.longest_streak || 0, finalStreak),
    last_active_date: finalLastActive
  });

  api.setUser(updatedUser);
  syncUserToOfflineDb(updatedUser);
  return sanitizeUserForStorage(updatedUser);
}

export const api = {
  async initSession() {
    scrubLegacyLocalStoragePii();
    await hydrateNativeTokens();
  },

  getLegalUrl(pagePath) {
    const clean = pagePath.startsWith('/') ? pagePath : `/${pagePath}`;
    return `${WEB_ORIGIN_BASE}${clean}`;
  },

  getToken() {
    // SEC-14: On Web, auth uses HttpOnly cookies (no token in localStorage).
    // On Capacitor Native, returns in-memory hydrated native token.
    if (IS_CAPACITOR) {
      return getAccessTokenSync();
    }
    const u = this.getUser();
    return u && !u.isGuest ? 'cookie-session' : null;
  },

  async setToken(token, refreshToken) {
    if (IS_CAPACITOR) {
      await setNativeTokens(token, refreshToken);
    } else {
      try {
        localStorage.removeItem(STORAGE_KEYS.TOKEN);
      } catch {}
    }
  },

  getUser() {
    return getLocalData(STORAGE_KEYS.USER, null);
  },

  setUser(user) {
    if (user) {
      // Never persist sensitive contact PII or password hashes into localStorage
      setLocalData(STORAGE_KEYS.USER, sanitizeUserForStorage(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.USER);
    }
  },

  async logout() {
    const current = this.getUser();
    if (current && !current.isGuest && current.username) {
      saveRecentAccount(current.username);
    }
    try {
      await this.request('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch {}
    await clearNativeTokens();
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
  },

  async clearAllLocalUserData(usernameToPurge = null) {
    const targetLower = (usernameToPurge || this.getUser()?.username || '').toLowerCase();
    await clearNativeTokens();
    // R2-09: Purge ALL user-scoped keys across localStorage on account deletion
    const keysToScrub = [
      STORAGE_KEYS.TOKEN,
      STORAGE_KEYS.USER,
      STORAGE_KEYS.PENDING_SYNC,
      STORAGE_KEYS.PENDING_COMPLETIONS,
      STORAGE_KEYS.SYNC_META,
      STORAGE_KEYS.OFFLINE_FRIENDS,
      STORAGE_KEYS.OFFLINE_CHALLENGES,
      STORAGE_KEYS.OFFLINE_SUBMISSIONS
    ];
    for (const k of keysToScrub) {
      try {
        localStorage.removeItem(k);
      } catch {}
    }
    if (targetLower) {
      const saved = getLocalData(STORAGE_KEYS.SAVED_ACCOUNTS, []).filter(
        a => a?.username?.toLowerCase() !== targetLower
      );
      setLocalData(STORAGE_KEYS.SAVED_ACCOUNTS, saved);
      const offline = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []).filter(
        u => u?.username?.toLowerCase() !== targetLower
      );
      setLocalData(STORAGE_KEYS.OFFLINE_USERS, offline);
      const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []).filter(
        c => (c?.owner_username || '').toLowerCase() !== targetLower
      );
      setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);
      const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []).filter(
        p => (p?.owner_username || '').toLowerCase() !== targetLower
      );
      setLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, progress);
      const courses = getLocalData(STORAGE_KEYS.CUSTOM_COURSES, []).filter(
        c => (c?.owner_username || '').toLowerCase() !== targetLower
      );
      setLocalData(STORAGE_KEYS.CUSTOM_COURSES, courses);
      for (const mapKey of [
        STORAGE_KEYS.ACTIVITY_DATES,
        STORAGE_KEYS.DAILY_LESSONS,
        STORAGE_KEYS.DAILY_STUDY_TIME,
        STORAGE_KEYS.UNIT_EXAM_ATTEMPTS
      ]) {
        const obj = getLocalData(mapKey, {});
        if (obj && typeof obj === 'object' && targetLower in obj) {
          delete obj[targetLower];
          setLocalData(mapKey, obj);
        }
      }
      if ((localStorage.getItem(STORAGE_KEYS.LAST_USERNAME) || '').toLowerCase() === targetLower) {
        localStorage.removeItem(STORAGE_KEYS.LAST_USERNAME);
      }
    }
  },

  getSavedAccounts() {
    const saved = getLocalData(STORAGE_KEYS.SAVED_ACCOUNTS, []);
    const offline = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []).filter(
      u => u && u.username && !u.isGuest && u.username.toLowerCase() !== 'soulwinner'
    );
    const seen = new Set();
    const merged = [];
    for (const acc of [...saved, ...offline]) {
      const key = acc.username.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ username: acc.username });
    }
    return merged.slice(0, 6);
  },

  getLastUsername() {
    try {
      const last = localStorage.getItem(STORAGE_KEYS.LAST_USERNAME);
      if (last) return last;
    } catch {}
    const saved = this.getSavedAccounts();
    return saved.length > 0 ? saved[0].username : '';
  },

  wakeServer() {
    try {
      fetch(`${API_BASE}/journeys`, { method: 'GET' }).catch(() => {});
    } catch {}
  },

  syncStreak(dateOverride = null) {
    const user = this.getUser();
    if (!user) return null;
    return evaluateAndSaveStreak(user, false, dateOverride || getLocalDateString());
  },

  recordDailyActivity(dateOverride = null) {
    const user = this.getUser();
    if (!user) return null;
    return evaluateAndSaveStreak(user, true, dateOverride || getLocalDateString());
  },

  getLessonsCompletedToday(dateOverride = null) {
    const user = this.getUser();
    const todayStr = dateOverride || getLocalDateString();
    const userKey = getUserActivityKey(user);
    const allCounts = getLocalData(STORAGE_KEYS.DAILY_LESSONS, {});
    const storedCount = Number(allCounts?.[userKey]?.[todayStr] || 0);

    // Also count today's entries in OFFLINE_COMPLETED for THIS user only as a baseline
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const offlineTodayCount = completed.filter(c => {
      return recordBelongsToUser(c, user) && normalizeDateString(c.completed_at) === todayStr;
    }).length;

    return Math.max(storedCount, offlineTodayCount);
  },

  recordLessonCompletedToday(dateOverride = null) {
    const user = this.getUser();
    const todayStr = dateOverride || getLocalDateString();
    const userKey = getUserActivityKey(user);

    const prevCount = this.getLessonsCompletedToday(todayStr);
    const alreadyActiveToday =
      prevCount >= 1 ||
      (user && normalizeDateString(user.last_active_date) === todayStr && (user.streak || 0) > 0);

    // Increment accurately by 1 for every lesson completed today (including review lessons & retries)
    const nextCount = prevCount + 1;

    const allCounts = getLocalData(STORAGE_KEYS.DAILY_LESSONS, {});
    if (!allCounts[userKey] || typeof allCounts[userKey] !== 'object') {
      allCounts[userKey] = {};
    }
    allCounts[userKey][todayStr] = nextCount;
    setLocalData(STORAGE_KEYS.DAILY_LESSONS, allCounts);

    const hitThreeLessonBonus = nextCount > 0 && nextCount % DAILY_LESSON_MILESTONE_STEP === 0;

    return {
      lessonsToday: nextCount,
      streakContinuedEarlierToday: alreadyActiveToday,
      hitThreeLessonBonus
    };
  },

  getDailyStudyStatus(dateOverride = null) {
    const user = this.getUser();
    const todayStr = dateOverride || getLocalDateString();
    const userKey = getUserActivityKey(user);
    const allStudy = getLocalData(STORAGE_KEYS.DAILY_STUDY_TIME, {});
    const dayRec = allStudy?.[userKey]?.[todayStr] || { seconds: 0, tenMinBonusClaimed: false };
    const secondsToday = Math.max(0, Math.round(Number(dayRec.seconds) || 0));
    const tenMinBonusClaimed = !!dayRec.tenMinBonusClaimed;
    return {
      secondsToday,
      tenMinBonusClaimed,
      goalSeconds: DAILY_STUDY_GOAL_SECONDS,
      remainingSeconds: Math.max(0, DAILY_STUDY_GOAL_SECONDS - secondsToday)
    };
  },

  previewDailyMilestones(addSeconds = 0, { includeLesson = true, dateOverride = null } = {}) {
    const todayStr = dateOverride || getLocalDateString();
    const studyStatus = this.getDailyStudyStatus(todayStr);
    const safeAdd = typeof addSeconds === 'number' && addSeconds > 0 ? Math.round(addSeconds) : 0;
    const projectedSeconds = studyStatus.secondsToday + safeAdd;
    const hitDailyTenMinBonus = !studyStatus.tenMinBonusClaimed && projectedSeconds >= DAILY_STUDY_GOAL_SECONDS;
    const prevLessons = this.getLessonsCompletedToday(todayStr);
    const projectedLessons = includeLesson ? prevLessons + 1 : prevLessons;
    const hitThreeLessonBonus =
      includeLesson && projectedLessons > 0 && projectedLessons % DAILY_LESSON_MILESTONE_STEP === 0;

    return {
      hitDailyTenMinBonus,
      hitThreeLessonBonus,
      projectedSeconds,
      projectedLessons,
      isFirstLessonOfDay: prevLessons === 0
    };
  },

  recordDailyStudyTime(addSeconds = 0, dateOverride = null) {
    const user = this.getUser();
    const todayStr = dateOverride || getLocalDateString();
    const userKey = getUserActivityKey(user);
    const safeAdd = typeof addSeconds === 'number' && addSeconds > 0 ? Math.round(addSeconds) : 0;

    const allStudy = getLocalData(STORAGE_KEYS.DAILY_STUDY_TIME, {});
    if (!allStudy[userKey] || typeof allStudy[userKey] !== 'object') {
      allStudy[userKey] = {};
    }
    const prevRec = allStudy[userKey][todayStr] || { seconds: 0, tenMinBonusClaimed: false };
    const prevSeconds = Math.max(0, Math.round(Number(prevRec.seconds) || 0));
    const totalSeconds = prevSeconds + safeAdd;
    const hitTenMinBonus = !prevRec.tenMinBonusClaimed && totalSeconds >= DAILY_STUDY_GOAL_SECONDS;
    const tenMinBonusClaimed = !!(prevRec.tenMinBonusClaimed || hitTenMinBonus);

    allStudy[userKey][todayStr] = {
      seconds: totalSeconds,
      tenMinBonusClaimed
    };
    setLocalData(STORAGE_KEYS.DAILY_STUDY_TIME, allStudy);

    return {
      prevSeconds,
      totalSeconds,
      hitTenMinBonus,
      tenMinBonusClaimed
    };
  },

  getUnitExamFailedAttempts(lessonId) {
    if (!lessonId) return 0;
    const user = this.getUser();
    const userKey = getUserActivityKey(user);
    const allAttempts = getLocalData(STORAGE_KEYS.UNIT_EXAM_ATTEMPTS, {});
    return Math.max(0, Number(allAttempts?.[userKey]?.[lessonId] || 0));
  },

  recordUnitExamFailedAttempt(lessonId) {
    if (!lessonId) return 0;
    const user = this.getUser();
    const userKey = getUserActivityKey(user);
    const allAttempts = getLocalData(STORAGE_KEYS.UNIT_EXAM_ATTEMPTS, {});
    if (!allAttempts[userKey] || typeof allAttempts[userKey] !== 'object') {
      allAttempts[userKey] = {};
    }
    const next = Math.max(0, Number(allAttempts[userKey][lessonId] || 0)) + 1;
    allAttempts[userKey][lessonId] = next;
    setLocalData(STORAGE_KEYS.UNIT_EXAM_ATTEMPTS, allAttempts);
    return next;
  },

  clearUnitExamFailedAttempts(lessonId) {
    if (!lessonId) return;
    const user = this.getUser();
    const userKey = getUserActivityKey(user);
    const allAttempts = getLocalData(STORAGE_KEYS.UNIT_EXAM_ATTEMPTS, {});
    if (allAttempts?.[userKey]?.[lessonId]) {
      delete allAttempts[userKey][lessonId];
      setLocalData(STORAGE_KEYS.UNIT_EXAM_ATTEMPTS, allAttempts);
    }
  },

  async passUnitExamByAttempts(lessonId, score = 0) {
    let user = this.getUser();
    if (user) migrateAndRecoverUserLocalData(user);
    const ownerKey = getUserActivityKey(user);
    const localDate = getLocalDateString();

    let serverRes = null;
    try {
      serverRes = await this.request('/lessons/pass-by-attempts', {
        method: 'POST',
        body: JSON.stringify({ lessonId, score, localDate })
      });
    } catch (err) {
      if (err?.isServerError) throw err;
      console.warn('Syncing pass-by-attempts to cloud deferred:', err);
    }

    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const existingIdx = completed.findIndex(
      c => c.lesson_id === lessonId && recordBelongsToUser(c, user)
    );
    if (existingIdx >= 0) {
      completed[existingIdx].owner_username = ownerKey;
      completed[existingIdx].passed = true;
      completed[existingIdx].passed_by_attempts = true;
      completed[existingIdx].score = Math.max(completed[existingIdx].score || 0, score);
      completed[existingIdx].completed_at = new Date().toISOString();
    } else {
      completed.push({
        id: Date.now(),
        user_id: user ? user.id : 'local',
        owner_username: ownerKey,
        lesson_id: lessonId,
        score,
        passed: true,
        passed_by_attempts: true,
        xp_earned: 0,
        elapsed_seconds: 0,
        completed_at: new Date().toISOString()
      });
    }
    setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);
    this.clearUnitExamFailedAttempts(lessonId);

    if (user) {
      user = sanitizeUserForStorage(enrichUserWithLocalStats(user));
      this.setUser(user);
      syncUserToOfflineDb(user);
      if (serverRes) {
        clearPendingCloudSync(user);
      } else {
        markPendingCloudSync(user);
      }
    }

    return { passed: true, passedByAttempts: true, user };
  },

  reconcileServerUser(serverUser, { allowAccountSwitch = false } = {}) {
    if (!serverUser) return this.syncStreak();
    let localUser = this.getUser();
    let isSameUser = !!(
      localUser &&
      localUser.username &&
      serverUser.username &&
      localUser.username.toLowerCase() === serverUser.username.toLowerCase()
    );

    // HARD IDENTITY GUARD: Background calls (getMe, duel finish, lesson sync) must NEVER
    // silently switch the signed-in user to a different account!
    if (!allowAccountSwitch && localUser && localUser.username && !localUser.isGuest && !isSameUser) {
      console.warn(
        `[Hid In] Blocked cross-account switch from "${localUser.username}" to "${serverUser.username}"`
      );
      return this.syncStreak();
    }

    if (!isSameUser && serverUser.username) {
      const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
      const offlineMatch = offlineUsers.find(
        u => u?.username && u.username.toLowerCase() === serverUser.username.toLowerCase()
      );
      if (offlineMatch) {
        localUser = offlineMatch;
        isSameUser = true;
      }
    }

    const merged = {
      ...(isSameUser ? localUser : {}),
      ...serverUser
    };

    if (isSameUser) {
      const todayStr = getLocalDateString();
      const localGap = diffCalendarDays(localUser.last_active_date, todayStr);
      const localValid = localGap !== null && localGap <= 1;
      const serverGap = diffCalendarDays(serverUser.last_active_date, todayStr);
      const serverValid = serverGap !== null && serverGap <= 1;

      if (localValid && (!serverValid || (localUser.streak || 0) >= (serverUser.streak || 0))) {
        merged.streak = localUser.streak;
        merged.last_active_date = localUser.last_active_date;
        if (merged.streak > 0) {
          merged.lost_streak = 0;
          merged.lost_streak_date = null;
        }
      }
      if ((localUser.xp || 0) > (serverUser.xp || 0)) {
        merged.xp = localUser.xp;
      }
      // Preserve higher comparable lifetime stats
      merged.longest_streak = Math.max(localUser.longest_streak || 0, serverUser.longest_streak || 0, merged.streak || 0);
      merged.total_time_seconds = Math.max(localUser.total_time_seconds || 0, serverUser.total_time_seconds || 0);
      merged.levels_passed = Math.max(localUser.levels_passed || 0, serverUser.levels_passed || 0);
      merged.verses_practiced = Math.max(localUser.verses_practiced || 0, serverUser.verses_practiced || 0);
      merged.verses_mastered = Math.max(localUser.verses_mastered || 0, serverUser.verses_mastered || 0);
      merged.duel_wins = Math.max(localUser.duel_wins || 0, serverUser.duel_wins || 0);
      if ((localUser.accuracy_count || 0) > (serverUser.accuracy_count || 0)) {
        merged.accuracy_count = localUser.accuracy_count;
        merged.accuracy_sum = localUser.accuracy_sum;
        merged.avg_accuracy = localUser.avg_accuracy;
      }

      // Respect local coin spends / streak freeze updates if newer than server,
      // AND never let a freshly restarted server (with lower XP/levels) clobber higher local coins!
      const localCoins = getCoinsValue(localUser);
      const serverCoins = getCoinsValue(serverUser);
      const localCoinTs = Number(localUser.coins_updated_at || localUser.gems_updated_at || 0);
      const serverCoinTs = Number(serverUser.coins_updated_at || serverUser.gems_updated_at || 0);
      const serverLaggingBehind =
        (localUser.xp || 0) > (serverUser.xp || 0) ||
        (localUser.levels_passed || 0) > (serverUser.levels_passed || 0);

      if (localCoinTs > serverCoinTs || (serverLaggingBehind && localCoins > serverCoins)) {
        merged.coins = localCoins;
        merged.gems = localCoins;
        merged.streak_freezes = Math.max(localUser.streak_freezes || 0, serverUser.streak_freezes || 0);
        merged.lost_streak = localUser.lost_streak ?? 0;
        merged.lost_streak_date = localUser.lost_streak_date ?? null;
        merged.coins_updated_at = Math.max(localCoinTs, Date.now());
        merged.gems_updated_at = merged.coins_updated_at;
      } else if (serverCoinTs === 0 && localCoins > serverCoins) {
        merged.coins = localCoins;
        merged.gems = localCoins;
        merged.coins_updated_at = localCoinTs || Date.now();
        merged.gems_updated_at = merged.coins_updated_at;
      } else {
        merged.coins = serverCoins;
        merged.gems = serverCoins;
        merged.coins_updated_at = serverCoinTs;
        merged.gems_updated_at = serverCoinTs;
      }
      if ((localUser.lost_streak || 0) > 0 && !(merged.streak > 0) && !merged.lost_streak) {
        merged.lost_streak = localUser.lost_streak;
        merged.lost_streak_date = localUser.lost_streak_date;
      }
    } else {
      const serverCoins = getCoinsValue(serverUser);
      merged.coins = serverCoins;
      merged.gems = serverCoins;
    }

    return evaluateAndSaveStreak(merged, false);
  },

  async repairStreak() {
    let user = this.syncStreak() || this.getUser();
    if (!user) throw new Error('Please sign in first');

    const localDate = getLocalDateString();
    const lostStreak = user.lost_streak || 0;
    if (lostStreak <= 0 || lostStreak <= (user.streak || 0)) {
      throw new Error('No expired streak available to restore.');
    }
    const currentCoins = getCoinsValue(user);
    if (currentCoins < STREAK_KEEP_COST) {
      throw new Error(`You need ${STREAK_KEEP_COST} coins to restore your streak.`);
    }

    const activeToday = normalizeDateString(user.last_active_date) === localDate && (user.streak || 0) > 0;
    const restoredStreak = activeToday ? lostStreak + 1 : lostStreak;
    const restoredLastActive = activeToday ? localDate : addCalendarDays(localDate, -1);

    let res = null;
    try {
      res = await this.request('/streak/repair', {
        method: 'POST',
        body: JSON.stringify({ localDate })
      });
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    const dates = getHarvestedDatesForUser(user);
    for (let i = 0; i < restoredStreak; i++) {
      dates.push(addCalendarDays(restoredLastActive, -i));
    }
    saveActivityDatesForUser(user, dates);

    if (res?.user) {
      const synced = sanitizeUserForStorage(
        enrichUserWithLocalStats({ ...user, ...res.user, coins_updated_at: Date.now() })
      );
      this.setUser(synced);
      syncUserToOfflineDb(synced);
      clearPendingCloudSync(synced);
      return { message: res.message, user: synced };
    }

    const nextCoins = currentCoins - STREAK_KEEP_COST;
    const nowTs = Date.now();
    user = sanitizeUserForStorage(
      enrichUserWithLocalStats({
        ...user,
        coins: nextCoins,
        gems: nextCoins,
        streak: restoredStreak,
        longest_streak: Math.max(user.longest_streak || 0, restoredStreak),
        last_active_date: restoredLastActive,
        lost_streak: 0,
        lost_streak_date: null,
        coins_updated_at: nowTs,
        gems_updated_at: nowTs
      })
    );
    this.setUser(user);
    syncUserToOfflineDb(user);
    markPendingCloudSync(user);

    return { message: `Your ${user.streak}-day streak has been restored!`, user };
  },

  async buyStreakFreeze() {
    let user = this.syncStreak() || this.getUser();
    if (!user) throw new Error('Please sign in first');

    const currentCoins = getCoinsValue(user);
    if (currentCoins < STREAK_KEEP_COST) {
      throw new Error(`You need ${STREAK_KEEP_COST} coins to get a Streak Freeze.`);
    }

    let res = null;
    try {
      res = await this.request('/streak/buy-freeze', {
        method: 'POST',
        body: JSON.stringify({})
      });
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    if (res?.user) {
      const synced = sanitizeUserForStorage(
        enrichUserWithLocalStats({ ...user, ...res.user, coins_updated_at: Date.now() })
      );
      this.setUser(synced);
      syncUserToOfflineDb(synced);
      clearPendingCloudSync(synced);
      return { message: res.message, user: synced };
    }

    const nextCoins = currentCoins - STREAK_KEEP_COST;
    const nowTs = Date.now();
    user = sanitizeUserForStorage(
      enrichUserWithLocalStats({
        ...user,
        coins: nextCoins,
        gems: nextCoins,
        streak_freezes: (user.streak_freezes || 0) + 1,
        coins_updated_at: nowTs,
        gems_updated_at: nowTs
      })
    );
    this.setUser(user);
    syncUserToOfflineDb(user);
    markPendingCloudSync(user);

    return { message: 'Streak Freeze equipped! Your streak is protected if you miss a day.', user };
  },

  async dismissLostStreak() {
    let user = this.getUser();
    if (!user) return null;
    user = sanitizeUserForStorage({ ...user, lost_streak: 0, lost_streak_date: null });
    this.setUser(user);
    syncUserToOfflineDb(user);
    try {
      await this.request('/streak/dismiss-lost', { method: 'POST', body: JSON.stringify({}) });
    } catch {}
    return user;
  },

  // Network request with HttpOnly cookie / native token support, CSRF header, and automatic 401 refresh
  async request(endpoint, options = {}) {
    const { timeoutMs, _retriedRefresh = false, ...fetchOptions } = options;
    const effectiveTimeout = typeof timeoutMs === 'number'
      ? timeoutMs
      : (endpoint.startsWith('/auth/') ? 35000 : 25000);

    const headers = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'HidInApp',
      ...(IS_CAPACITOR ? { 'X-Client-Platform': 'capacitor' } : {}),
      ...fetchOptions.headers
    };

    if (IS_CAPACITOR) {
      const nativeAccess = getAccessTokenSync();
      if (nativeAccess) {
        headers['Authorization'] = `Bearer ${nativeAccess}`;
      }
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), effectiveTimeout);

      const res = await fetch(`${API_BASE}${endpoint}`, {
        ...fetchOptions,
        // R3-01: Native Capacitor uses Bearer tokens + split CORS (credentials: false)
        credentials: IS_CAPACITOR ? 'omit' : 'include',
        headers,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      // Transparent single-retry refresh on expired 15m access token
      if (
        res.status === 401 &&
        !_retriedRefresh &&
        endpoint !== '/auth/login' &&
        endpoint !== '/auth/register' &&
        endpoint !== '/auth/refresh' &&
        endpoint !== '/auth/logout'
      ) {
        const refreshed = await this.refreshAccessToken();
        if (refreshed) {
          return this.request(endpoint, { ...options, _retriedRefresh: true });
        }
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return null;
      }

      const data = await res.json();
      if (!res.ok) {
        const err = new Error(data.error || 'Server error');
        err.status = res.status;
        err.code = data.code || null;
        err.isServerError = true;
        throw err;
      }
      return data;
    } catch (err) {
      if (err?.isServerError) {
        throw err;
      }
      if (
        err instanceof SyntaxError ||
        err?.name === 'AbortError' ||
        err?.name === 'TypeError' ||
        err?.message?.includes('JSON') ||
        err?.message?.includes('doctype') ||
        err?.message?.includes('fetch') ||
        err?.message?.includes('abort') ||
        err?.message?.includes('NetworkError')
      ) {
        return null;
      }
      throw err;
    }
  },

  // R2-11: Single-flight refresh mutex prevents concurrent 401s from triggering reuse revocation
  async refreshAccessToken() {
    if (inFlightRefreshPromise) {
      return inFlightRefreshPromise;
    }
    inFlightRefreshPromise = (async () => {
      try {
        const headers = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'HidInApp',
          ...(IS_CAPACITOR ? { 'X-Client-Platform': 'capacitor' } : {})
        };
        if (IS_CAPACITOR) {
          const rt = getRefreshTokenSync();
          if (!rt) return false;
          headers['X-Refresh-Token'] = rt;
        }
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: IS_CAPACITOR ? 'omit' : 'include',
          headers,
          body: JSON.stringify({})
        });
        if (!res.ok) return false;
        const data = await res.json().catch(() => null);
        if (IS_CAPACITOR && data?.token) {
          await setNativeTokens(data.token, data.refreshToken);
        }
        return true;
      } catch {
        return false;
      } finally {
        inFlightRefreshPromise = null;
      }
    })();
    return inFlightRefreshPromise;
  },

  // ---------------- AUTHENTICATION (Hardened Server-Verified Auth — SEC-01, SEC-02, SEC-14) ----------------

  async register(username, contact, password) {
    const trimmedUsername = (username || '').trim();
    const trimmedContact = (contact || '').trim();

    if (!trimmedUsername || !trimmedContact || !password) {
      throw new Error('Username, email or phone, and password are required.');
    }
    if (trimmedUsername.length < 3) {
      throw new Error('Username must be at least 3 characters long.');
    }
    if (password.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }

    const localDate = getLocalDateString();
    const serverRes = await this.request('/auth/register', {
      method: 'POST',
      timeoutMs: 35000,
      body: JSON.stringify({ username: trimmedUsername, contact: trimmedContact, password, localDate })
    });

    if (!serverRes || !serverRes.user) {
      throw new Error('Could not reach the server to create your account. Please check your internet connection and try again.');
    }

    if (IS_CAPACITOR && serverRes.token) {
      await this.setToken(serverRes.token, serverRes.refreshToken);
    }
    syncUserToOfflineDb(serverRes.user, { synced_to_server: true });
    saveRecentAccount(serverRes.user.username);
    mergeServerProgressIntoLocal(serverRes.user, serverRes.completedLessons, serverRes.verseProgress);
    const synced = this.reconcileServerUser(serverRes.user, { allowAccountSwitch: true });
    return { ...serverRes, user: synced || serverRes.user };
  },

  async login(username, password) {
    const trimmedIdentifier = (username || '').trim();
    if (!trimmedIdentifier || !password) {
      throw new Error('Username and password are required.');
    }

    const localDate = getLocalDateString();
    const serverRes = await this.request('/auth/login', {
      method: 'POST',
      timeoutMs: 35000,
      body: JSON.stringify({ username: trimmedIdentifier, password, localDate })
    });

    if (!serverRes || !serverRes.user) {
      throw new Error('Could not reach the server to sign in. Please check your internet connection and try again.');
    }

    if (IS_CAPACITOR && serverRes.token) {
      await this.setToken(serverRes.token, serverRes.refreshToken);
    }
    syncUserToOfflineDb(serverRes.user, { synced_to_server: true });
    saveRecentAccount(serverRes.user.username);
    mergeServerProgressIntoLocal(serverRes.user, serverRes.completedLessons, serverRes.verseProgress);
    mergeServerFriendsIntoLocal(serverRes.user, serverRes.friends);
    mergeServerDailyStudyTimeIntoLocal(serverRes.user, serverRes.dailyStudyTime);
    mergeServerCustomCoursesIntoLocal(serverRes.user, serverRes.customCourses);
    const synced = this.reconcileServerUser(serverRes.user, { allowAccountSwitch: true });
    updateStoredSyncMeta({
      status: 'synced',
      lastSyncedAt: new Date().toISOString(),
      lastError: null
    });
    return { ...serverRes, user: synced || serverRes.user };
  },

  loginAsGuest() {
    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    let guest = offlineUsers.find(
      u => u.isGuest || (u.username && u.username.toLowerCase() === 'soulwinner')
    );

    if (!guest) {
      guest = {
        id: 'guest-local',
        username: 'Soulwinner',
        isGuest: true,
        streak: 0,
        longest_streak: 0,
        coins: 100,
        gems: 100,
        xp: 0,
        total_time_seconds: 0,
        levels_passed: 0,
        accuracy_sum: 0,
        accuracy_count: 0,
        avg_accuracy: 0,
        verses_practiced: 0,
        verses_mastered: 0,
        duel_wins: 0,
        last_active_date: null,
        created_at: new Date().toISOString()
      };
      offlineUsers.push(guest);
      setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);
    }

    clearNativeTokens();
    guest = evaluateAndSaveStreak(guest, false);
    return guest;
  },

  // SEC-02: Server-only out-of-band password reset (no client-side fallback code)
  async forgotPassword(contact) {
    const res = await this.request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ contact: (contact || '').trim() })
    });
    if (!res) {
      throw new Error('Could not reach the server. Please check your internet connection and try again.');
    }
    return res;
  },

  async resetPassword(contact, resetCode, newPassword) {
    const trimmedContact = (contact || '').trim();
    if (!newPassword || newPassword.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    const serverRes = await this.request('/auth/reset-password', {
      method: 'POST',
      timeoutMs: 35000,
      body: JSON.stringify({ contact: trimmedContact, resetCode: (resetCode || '').trim(), newPassword })
    });
    if (!serverRes) {
      throw new Error('Could not reach the server to reset your password.');
    }
    return serverRes;
  },

  // SEC-05: In-App Account Deletion
  async deleteAccount(password, confirmation) {
    const current = this.getUser();
    const res = await this.request('/auth/account', {
      method: 'DELETE',
      timeoutMs: 35000,
      body: JSON.stringify({ password, confirmation })
    });
    if (!res || !res.ok) {
      throw new Error(res?.error || 'Could not delete account right now.');
    }
    await this.clearAllLocalUserData(current?.username || null);
    return res;
  },

  // SEC-09: Report Content & Block Users
  async reportContent(targetType, targetId, reason, details = '') {
    const res = await this.request('/reports', {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId, reason, details })
    });
    if (!res) throw new Error('Could not submit report while offline.');
    return res;
  },

  async blockUser(username) {
    const res = await this.request('/users/block', {
      method: 'POST',
      body: JSON.stringify({ username })
    });
    if (!res) throw new Error('Could not block user while offline.');
    return res;
  },

  async unblockUser(username) {
    const res = await this.request(`/users/block/${encodeURIComponent(username)}`, {
      method: 'DELETE'
    });
    if (!res) throw new Error('Could not unblock user while offline.');
    return res;
  },

  async getBlockedUsers() {
    const res = await this.request('/users/blocked');
    return Array.isArray(res) ? res : [];
  },

  async createDeviceTransfer({ currentPassword = '' } = {}) {
    const current = enrichUserWithLocalStats(this.syncStreak() || this.getUser());
    if (!current || !current.username || current.isGuest) {
      throw new Error('Sign in with a real account on this device first.');
    }
    if (!currentPassword) {
      throw new Error('Enter your current password to generate a transfer code.');
    }

    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []).filter(
      p => recordBelongsToUser(p, current)
    );
    const ownerKey = getUserActivityKey(current);
    const localFriends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []).filter(
      f => f && f.username && (!f.owner_username || f.owner_username.toLowerCase() === ownerKey)
    );
    const localCustomCourses = getAllStoredCustomCoursesForUser(current);

    const res = await this.request('/auth/device-transfer/create', {
      method: 'POST',
      timeoutMs: 40000,
      body: JSON.stringify({
        currentPassword,
        localDate: getLocalDateString(),
        verseProgress: progress.slice(0, 500).map(p => ({
          verse_id: p.verse_id,
          times_correct: p.times_correct || 0,
          times_incorrect: p.times_incorrect || 0,
          needs_review: !!p.needs_review
        })),
        friendUsernames: localFriends.slice(0, 50).map(f => f.username),
        customCourses: localCustomCourses.slice(0, 20)
      })
    });

    if (!res || !res.code) {
      throw new Error('Could not reach the cloud server to sync. Please check your internet connection and try again.');
    }

    let syncedUser = current;
    if (res.user) {
      syncUserToOfflineDb(res.user, { synced_to_server: true });
      saveRecentAccount(res.user.username);
      mergeServerProgressIntoLocal(res.user, res.completedLessons, res.verseProgress);
      mergeServerFriendsIntoLocal(res.user, res.friends);
      mergeServerCustomCoursesIntoLocal(res.user, res.customCourses);
      syncedUser = this.reconcileServerUser(res.user) || res.user;
    }

    return {
      ...res,
      user: syncedUser
    };
  },

  async claimDeviceTransfer(username, code) {
    const cleanUsername = (username || '').trim();
    const cleanCode = String(code || '').replace(/\s+/g, '').trim();
    if (!cleanUsername || !cleanCode) {
      throw new Error('Username and transfer code are required.');
    }

    const res = await this.request('/auth/device-transfer/claim', {
      method: 'POST',
      timeoutMs: 40000,
      body: JSON.stringify({
        username: cleanUsername,
        code: cleanCode,
        localDate: getLocalDateString()
      })
    });

    if (!res || !res.user) {
      throw new Error('Could not reach the cloud server. Please try again in a moment.');
    }

    if (IS_CAPACITOR && res.token) {
      await this.setToken(res.token, res.refreshToken);
    }
    syncUserToOfflineDb(res.user, { synced_to_server: true });
    saveRecentAccount(res.user.username);
    mergeServerProgressIntoLocal(res.user, res.completedLessons, res.verseProgress);
    mergeServerFriendsIntoLocal(res.user, res.friends);
    mergeServerDailyStudyTimeIntoLocal(res.user, res.dailyStudyTime);
    mergeServerCustomCoursesIntoLocal(res.user, res.customCourses);
    const synced = this.reconcileServerUser(res.user, { allowAccountSwitch: true });
    clearPendingCloudSync(synced || res.user);
    updateStoredSyncMeta({
      status: 'synced',
      lastSyncedAt: new Date().toISOString(),
      lastError: null
    });
    return {
      ...res,
      user: synced || res.user
    };
  },

  getCloudSyncMeta() {
    const user = this.getUser();
    const token = this.getToken();
    const meta = getStoredSyncMeta();
    const isLocalOnlyToken = !!(user && !user.isGuest && (!token || token.startsWith('local-jwt-')));
    return {
      ...meta,
      pending: hasPendingCloudSyncForUser(user),
      isLocalOnlyToken
    };
  },

  hasPendingCloudSync() {
    return hasPendingCloudSyncForUser(this.getUser());
  },

  async requestWithColdStartRetry(endpoint, options = {}, maxRetries = 2) {
    let attempt = 0;
    while (attempt <= maxRetries) {
      const res = await this.request(endpoint, options);
      if (res !== null) return res;
      attempt += 1;
      if (attempt <= maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 2500 * attempt));
      }
    }
    return null;
  },

  async pushLocalStatsToServer(userOverride = null, { retries = 1 } = {}) {
    const token = this.getToken();
    if (!token || token.startsWith('local-jwt-')) return null;

    const current = enrichUserWithLocalStats(userOverride || this.getUser());
    if (!current || current.isGuest) return null;

    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []).filter(
      c => recordBelongsToUser(c, current)
    );
    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []).filter(
      p => recordBelongsToUser(p, current)
    );
    const ownerKey = getUserActivityKey(current);
    const localFriends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []).filter(
      f => f && f.username && (!f.owner_username || f.owner_username.toLowerCase() === ownerKey)
    );
    const allStudy = getLocalData(STORAGE_KEYS.DAILY_STUDY_TIME, {});
    const userStudyTime = (allStudy && typeof allStudy[ownerKey] === 'object') ? allStudy[ownerKey] : {};
    const localCustomCourses = getAllStoredCustomCoursesForUser(current);

    const pendingCompletions = getPendingCompletionsForUser(current).slice(0, 50);
    const pendingEventIds = pendingCompletions.map((item) => item.clientEventId);

    try {
      const res = await this.requestWithColdStartRetry(
        '/auth/sync-stats',
        {
          method: 'POST',
          timeoutMs: 35000,
          body: JSON.stringify({
            localDate: getLocalDateString(),
            pendingCompletions: pendingCompletions.map((item) => ({
              lessonId: item.lessonId,
              score: item.score,
              localDate: item.localDate,
              elapsedSeconds: item.elapsedSeconds,
              isUnitCompletion: !!item.isUnitCompletion,
              isSectionFinal: !!(item.isSectionFinal || item.isUnitCompletion),
              isPassed: item.isPassed !== false,
              passedByAttempts: !!item.passedByAttempts,
              isReviewLesson: !!item.isReviewLesson,
              clientEventId: item.clientEventId
            })),
            verseProgress: progress.map(p => ({
              verse_id: p.verse_id,
              times_correct: p.times_correct || 0,
              times_incorrect: p.times_incorrect || 0,
              needs_review: !!p.needs_review,
              days_learned: p.days_learned || 1
            })),
            friendUsernames: localFriends.map(f => f.username),
            customCourses: localCustomCourses
          })
        },
        retries
      );
      if (res?.user) {
        removePendingCompletionIds(pendingEventIds);
        if (current.username.toLowerCase() === res.user.username?.toLowerCase()) {
          mergeServerProgressIntoLocal(res.user, res.completedLessons, res.verseProgress);
          mergeServerFriendsIntoLocal(res.user, res.friends);
          mergeServerDailyStudyTimeIntoLocal(res.user, res.dailyStudyTime);
          mergeServerCustomCoursesIntoLocal(res.user, res.customCourses);
        }
        clearPendingCloudSync(current);
        updateStoredSyncMeta({
          status: 'synced',
          lastSyncedAt: res.serverSyncedAt || new Date().toISOString(),
          storageMode: res.storageMode || null,
          persistentStorage: typeof res.persistentStorage === 'boolean' ? res.persistentStorage : null,
          lastError: null
        });
        return this.reconcileServerUser(res.user);
      }
    } catch (err) {
      updateStoredSyncMeta({
        status: 'error',
        lastError: err?.message || 'Could not push stats to cloud'
      });
    }
    return null;
  },

  async syncWithCloud({ forcePush = false, retries = 2 } = {}) {
    const activeLocal = this.syncStreak();
    if (!activeLocal || activeLocal.isGuest) {
      return { ok: false, user: activeLocal, pulledUpdates: false, pushedUpdates: false };
    }

    const token = this.getToken();
    if (!token || token.startsWith('local-jwt-')) {
      updateStoredSyncMeta({
        status: 'needs_auth',
        lastError: 'Signed in locally only. Use "Sign In on Another Device / Sync to Cloud" to link with the cloud server.'
      });
      return {
        ok: false,
        needsAuth: true,
        user: activeLocal,
        pulledUpdates: false,
        pushedUpdates: false
      };
    }

    updateStoredSyncMeta({ status: 'syncing', lastError: null });
    const localDate = getLocalDateString();

    try {
      const serverUser = await this.requestWithColdStartRetry(
        `/auth/me?localDate=${encodeURIComponent(localDate)}`,
        { timeoutMs: 35000 },
        retries
      );

      if (!serverUser || !serverUser.username) {
        updateStoredSyncMeta({
          status: 'offline',
          lastError: 'Unable to reach the cloud server right now. Your progress is safely saved locally and will retry.'
        });
        return { ok: false, offline: true, user: activeLocal, pulledUpdates: false, pushedUpdates: false };
      }

      // Guard against stale JWT resolving to a different user on an outdated server
      if (
        activeLocal.username &&
        serverUser.username.toLowerCase() !== activeLocal.username.toLowerCase()
      ) {
        console.warn(
          `[Hid In] Ignored mismatched /auth/me user "${serverUser.username}" for active "${activeLocal.username}"`
        );
        return { ok: false, user: activeLocal, pulledUpdates: false, pushedUpdates: false };
      }

      if (serverUser.refreshedToken) {
        this.setToken(serverUser.refreshedToken);
      }

      const pulledProgress = mergeServerProgressIntoLocal(
        serverUser,
        serverUser.completedLessons,
        serverUser.verseProgress
      );
      mergeServerFriendsIntoLocal(serverUser, serverUser.friends);
      const pulledStudy = mergeServerDailyStudyTimeIntoLocal(serverUser, serverUser.dailyStudyTime);
      const pulledCustomCourses = mergeServerCustomCoursesIntoLocal(serverUser, serverUser.customCourses);

      const {
        completedLessons: serverCompletedList = [],
        verseProgress: serverProgressList = [],
        friends: serverFriendsList = [],
        customCourses: serverCustomCoursesList = [],
        dailyStudyTime: _serverDailyStudyTime,
        refreshedToken: _refreshedToken,
        storageMode = null,
        persistentStorage = null,
        serverSyncedAt = null,
        ...cleanServerUser
      } = serverUser;

      const prevXp = activeLocal.xp || 0;
      const prevLevels = activeLocal.levels_passed || 0;
      const prevStreak = activeLocal.streak || 0;
      const prevCoins = getCoinsValue(activeLocal);

      let reconciled = this.reconcileServerUser(cleanServerUser);
      const statsChangedFromServer = !!(
        reconciled &&
        ((reconciled.xp || 0) !== prevXp ||
          (reconciled.levels_passed || 0) !== prevLevels ||
          (reconciled.streak || 0) !== prevStreak ||
          getCoinsValue(reconciled) !== prevCoins)
      );
      const pulledUpdates = !!(pulledProgress || pulledStudy || pulledCustomCourses || statsChangedFromServer);

      // Thorough set-based comparison to see if this device has ANY data the cloud server lacks
      const ownerKey = getUserActivityKey(reconciled);
      const localPassedLessons = reconciled
        ? getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []).filter(
            c => recordBelongsToUser(c, reconciled) && c.passed !== false && c.lesson_id !== 'review-session'
          )
        : [];
      const serverPassedIds = new Set(
        (Array.isArray(serverCompletedList) ? serverCompletedList : [])
          .filter(c => c && c.lesson_id && c.passed !== false && c.lesson_id !== 'review-session')
          .map(c => c.lesson_id)
      );
      const hasMissingServerLessons = localPassedLessons.some(c => !serverPassedIds.has(c.lesson_id));

      const localProgress = reconciled
        ? getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []).filter(p => recordBelongsToUser(p, reconciled))
        : [];
      const serverProgMap = new Map(
        (Array.isArray(serverProgressList) ? serverProgressList : [])
          .filter(p => p && p.verse_id)
          .map(p => [p.verse_id, p])
      );
      const hasAheadVerseProgress = localProgress.some(p => {
        const sp = serverProgMap.get(p.verse_id);
        return !sp || (p.times_correct || 0) > (sp.times_correct || 0) || (p.days_learned || 0) > (sp.days_learned || 0);
      });

      const localFriends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []).filter(
        f => f && f.username && f.owner_username && f.owner_username.toLowerCase() === ownerKey
      );
      const serverFriendNames = new Set(
        (Array.isArray(serverFriendsList) ? serverFriendsList : [])
          .filter(f => f && f.username)
          .map(f => f.username.toLowerCase())
      );
      const hasMissingServerFriends = localFriends.some(f => !serverFriendNames.has(f.username.toLowerCase()));

      const localCustomCourses = getAllStoredCustomCoursesForUser(reconciled);
      const serverCourseTsMap = new Map(
        (Array.isArray(serverCustomCoursesList) ? serverCustomCoursesList : [])
          .filter(c => c && c.id)
          .map(c => [c.id, Date.parse(c.deletedAt || c.updatedAt || c.createdAt || '') || 0])
      );
      const hasAheadCustomCourses = localCustomCourses.some(c => {
        const localTs = Date.parse(c.deletedAt || c.updatedAt || c.createdAt || '') || 0;
        const srvTs = serverCourseTsMap.get(c.id);
        return srvTs === undefined || localTs > srvTs;
      });

      const localCoins = getCoinsValue(reconciled);
      const serverCoins = getCoinsValue(cleanServerUser);
      const localCoinTs = Number(reconciled?.coins_updated_at || reconciled?.gems_updated_at || 0);
      const serverCoinTs = Number(cleanServerUser.coins_updated_at || cleanServerUser.gems_updated_at || 0);
      const localCoinsAhead =
        (localCoinTs > serverCoinTs && localCoins !== serverCoins) ||
        (serverCoinTs === 0 && localCoins > serverCoins);

      const localAhead = !!(
        forcePush ||
        hasPendingCloudSyncForUser(reconciled) ||
        (reconciled && (
          (reconciled.xp || 0) > (cleanServerUser.xp || 0) ||
          (reconciled.streak || 0) > (cleanServerUser.streak || 0) ||
          (reconciled.longest_streak || 0) > (cleanServerUser.longest_streak || 0) ||
          (reconciled.levels_passed || 0) > (cleanServerUser.levels_passed || 0) ||
          (reconciled.verses_practiced || 0) > (cleanServerUser.verses_practiced || 0) ||
          (reconciled.verses_mastered || 0) > (cleanServerUser.verses_mastered || 0) ||
          (reconciled.total_time_seconds || 0) > (cleanServerUser.total_time_seconds || 0) ||
          (reconciled.duel_wins || 0) > (cleanServerUser.duel_wins || 0) ||
          (reconciled.accuracy_count || 0) > (cleanServerUser.accuracy_count || 0) ||
          (reconciled.streak_freezes || 0) > (cleanServerUser.streak_freezes || 0) ||
          (reconciled.last_active_date && reconciled.last_active_date > (cleanServerUser.last_active_date || '')) ||
          localCoinsAhead ||
          hasMissingServerLessons ||
          hasAheadVerseProgress ||
          hasMissingServerFriends ||
          hasAheadCustomCourses
        ))
      );

      let pushedUpdates = false;
      if (localAhead && reconciled) {
        const pushed = await this.pushLocalStatsToServer(reconciled, { retries: 1 });
        if (pushed) {
          reconciled = pushed;
          pushedUpdates = true;
        }
      } else {
        clearPendingCloudSync(reconciled || activeLocal);
        updateStoredSyncMeta({
          status: 'synced',
          lastSyncedAt: serverSyncedAt || new Date().toISOString(),
          storageMode,
          persistentStorage,
          lastError: null
        });
      }

      const finalMeta = getStoredSyncMeta();
      return {
        ok: true,
        user: reconciled,
        pulledUpdates,
        pushedUpdates,
        storageMode: finalMeta.storageMode,
        persistentStorage: finalMeta.persistentStorage,
        lastSyncedAt: finalMeta.lastSyncedAt
      };
    } catch (err) {
      updateStoredSyncMeta({
        status: err?.status === 401 || err?.status === 403 ? 'needs_auth' : 'error',
        lastError: err?.message || 'Cloud sync failed'
      });
      return {
        ok: false,
        needsAuth: err?.status === 401 || err?.status === 403,
        error: err?.message || 'Cloud sync failed',
        user: activeLocal,
        pulledUpdates: false,
        pushedUpdates: false
      };
    }
  },

  async getMe() {
    const result = await this.syncWithCloud({ forcePush: false, retries: 2 });
    return result?.user || this.syncStreak();
  },

  // ---------------- CURRICULUM, JOURNEYS & LESSONS (Instant Local Access) ----------------

  getActiveJourneyId() {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_JOURNEY) || 'soulwinning';
  },

  setActiveJourneyId(id) {
    if (id) localStorage.setItem(STORAGE_KEYS.ACTIVE_JOURNEY, id);
  },

  // ---------------- CUSTOM COURSES ----------------

  getCustomCourses() {
    const user = this.getUser();
    if (!user) return [];
    return getAllStoredCustomCoursesForUser(user)
      .filter(c => !c.deletedAt)
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  },

  getCustomCourseById(courseId) {
    if (!courseId) return null;
    return this.getCustomCourses().find(c => c.id === courseId) || null;
  },

  saveCustomCourse({
    id = null,
    title = '',
    selectedVerses = [],
    includeLearned = false,
    learnedVerses = [],
    includeHard = false,
    hardVerses = []
  } = {}) {
    const user = this.getUser();
    if (!user) throw new Error('Sign in first to save a Custom Course.');
    const cleanSelected = dedupeVerses(selectedVerses);
    if (cleanSelected.length === 0) {
      throw new Error('Please choose at least 1 Bible verse for your Custom Course.');
    }

    const ownerKey = getUserActivityKey(user);
    const stored = getLocalData(STORAGE_KEYS.CUSTOM_COURSES, []);
    const nowIso = new Date().toISOString();
    const courseId = id || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cleanTitle = (title || '').trim() || suggestCustomCourseTitle(cleanSelected);

    const existingIdx = stored.findIndex(
      c => c && c.id === courseId && String(c.owner_username || '').toLowerCase() === ownerKey
    );

    const record = {
      id: courseId,
      owner_username: ownerKey,
      title: cleanTitle,
      selectedVerses: cleanSelected,
      includeLearned: !!includeLearned,
      learnedVerses: includeLearned ? dedupeVerses(learnedVerses) : [],
      includeHard: !!includeHard,
      hardVerses: includeHard ? dedupeVerses(hardVerses) : [],
      createdAt: existingIdx >= 0 ? (stored[existingIdx].createdAt || nowIso) : nowIso,
      updatedAt: nowIso,
      deletedAt: null
    };

    if (existingIdx >= 0) {
      stored[existingIdx] = record;
    } else {
      stored.push(record);
    }

    setLocalData(STORAGE_KEYS.CUSTOM_COURSES, stored);
    markPendingCloudSync(user);
    this.pushLocalStatsToServer(user, { retries: 1 }).catch(() => {});
    return record;
  },

  deleteCustomCourse(courseId) {
    const user = this.getUser();
    if (!user || !courseId) return false;
    const ownerKey = getUserActivityKey(user);
    const stored = getLocalData(STORAGE_KEYS.CUSTOM_COURSES, []);
    const idx = stored.findIndex(
      c => c && c.id === courseId && String(c.owner_username || '').toLowerCase() === ownerKey
    );
    if (idx < 0) return false;

    const nowIso = new Date().toISOString();
    stored[idx] = {
      ...stored[idx],
      deletedAt: nowIso,
      updatedAt: nowIso
    };
    setLocalData(STORAGE_KEYS.CUSTOM_COURSES, stored);

    if (this.getActiveJourneyId() === courseId) {
      this.setActiveJourneyId('soulwinning');
    }

    markPendingCloudSync(user);
    this.pushLocalStatsToServer(user, { retries: 1 }).catch(() => {});
    return true;
  },

  async getUserVersePools() {
    const user = this.getUser();
    if (!user) return { learnedVerses: [], hardVerses: [] };
    migrateAndRecoverUserLocalData(user);

    // Ensure full KJV Bible lookup is available for any custom OT/NT verses in user_progress
    try {
      await loadKjvBible();
    } catch {}

    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []).filter(p => recordBelongsToUser(p, user));
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []).filter(
      c => recordBelongsToUser(c, user) && c.passed !== false && c.lesson_id !== 'review-session'
    );
    const customVerses = getAllCustomCourseVersesForUser(user);

    // Also harvest verses from any passed built-in or custom lessons so "Already Learned"
    // captures verses the user studied even if individual verse_progress rows weren't logged yet.
    const completedLessonIds = new Set(completed.map(c => c.lesson_id));
    const versesFromPassedLessons = [];
    const customJourneys = this.getCustomCourses().map(buildCustomJourney).filter(Boolean);
    for (const j of [...ALL_JOURNEYS, ...customJourneys]) {
      for (const u of j.units || []) {
        for (const l of u.lessons || []) {
          if (completedLessonIds.has(l.id) && Array.isArray(l.verses)) {
            versesFromPassedLessons.push(...l.verses);
          }
        }
      }
    }

    const extraPool = [...customVerses, ...versesFromPassedLessons];
    const progressById = new Map();
    for (const p of progress) {
      if (p?.verse_id) progressById.set(p.verse_id, p);
    }

    const hardMap = new Map();
    const learnedMap = new Map();

    // 1. Classify verses from user_progress
    for (const p of progress) {
      const v = resolveVerseByIdSync(p.verse_id, extraPool);
      if (!v || !v.reference || !v.text) continue;
      const refKey = normalizeRefKey(v.reference);
      const enriched = {
        ...v,
        timesCorrect: p.times_correct || 0,
        timesIncorrect: p.times_incorrect || 0,
        needsReview: !!p.needs_review,
        daysLearned: p.days_learned || 1
      };

      // Hard verses: flagged needs_review OR missed at least once
      if (p.needs_review || (p.times_incorrect || 0) > 0) {
        const prev = hardMap.get(refKey);
        if (!prev || (enriched.timesIncorrect > prev.timesIncorrect) || (enriched.needsReview && !prev.needsReview)) {
          hardMap.set(refKey, enriched);
        }
      }

      // Already learned verses: practiced correctly at least once & not currently stuck in needs_review
      if ((p.times_correct || 0) > 0 && !p.needs_review) {
        const prev = learnedMap.get(refKey);
        if (!prev || enriched.timesCorrect > prev.timesCorrect) {
          learnedMap.set(refKey, enriched);
        }
      }
    }

    // 2. Also include verses from passed lessons in Already Learned (if not currently flagged hard/needs_review)
    for (const v of versesFromPassedLessons) {
      if (!v || !v.reference || !v.text) continue;
      const refKey = normalizeRefKey(v.reference);
      const p = v.id ? progressById.get(v.id) : null;
      if (p?.needs_review) continue;
      if (!learnedMap.has(refKey)) {
        learnedMap.set(refKey, {
          ...v,
          timesCorrect: p ? (p.times_correct || 1) : 1,
          timesIncorrect: p ? (p.times_incorrect || 0) : 0,
          needsReview: false,
          daysLearned: p ? (p.days_learned || 1) : 1
        });
      }
    }

    const hardVerses = Array.from(hardMap.values()).sort((a, b) => {
      if (a.needsReview !== b.needsReview) return a.needsReview ? -1 : 1;
      if ((b.timesIncorrect || 0) !== (a.timesIncorrect || 0)) {
        return (b.timesIncorrect || 0) - (a.timesIncorrect || 0);
      }
      return String(a.reference).localeCompare(String(b.reference));
    });

    const learnedVerses = Array.from(learnedMap.values()).sort((a, b) => {
      const aMastered = (a.timesCorrect || 0) >= 3 ? 1 : 0;
      const bMastered = (b.timesCorrect || 0) >= 3 ? 1 : 0;
      if (bMastered !== aMastered) return bMastered - aMastered;
      if ((b.timesCorrect || 0) !== (a.timesCorrect || 0)) {
        return (b.timesCorrect || 0) - (a.timesCorrect || 0);
      }
      return String(a.reference).localeCompare(String(b.reference));
    });

    return { learnedVerses, hardVerses };
  },

  async getJourneys() {
    const customJourneys = this.getCustomCourses()
      .map(buildCustomJourney)
      .filter(Boolean)
      .map(j => ({
        id: j.id,
        title: j.title,
        shortName: j.shortName,
        category: j.category,
        description: j.description,
        icon: j.icon,
        isCustom: true,
        verseCount: j.verseCount,
        learnedRecapCount: j.learnedRecapCount,
        hardRecapCount: j.hardRecapCount,
        totalUnits: j.totalUnits,
        courseData: j.courseData
      }));

    const builtIn = ALL_JOURNEYS.map(j => ({
      id: j.id,
      title: j.title,
      shortName: j.shortName,
      category: j.category,
      description: j.description,
      icon: j.icon,
      isCustom: false,
      totalUnits: j.totalUnits || (j.units ? j.units.length : 0)
    }));

    return [...customJourneys, ...builtIn];
  },

  async getCurriculum(journeyId = null) {
    const targetId = journeyId || this.getActiveJourneyId();
    const customCourse = this.getCustomCourseById(targetId);
    const builtCustom = customCourse ? buildCustomJourney(customCourse) : null;
    const found = builtCustom || ALL_JOURNEYS.find(j => j.id === targetId) || SOULWINNING_JOURNEY;
    const units = found.units || CURRICULUM;
    const journeyMeta = {
      id: found.id,
      title: found.title,
      shortName: found.shortName,
      category: found.category,
      description: found.description,
      icon: found.icon,
      isCustom: !!found.isCustom,
      verseCount: found.verseCount,
      learnedRecapCount: found.learnedRecapCount || 0,
      hardRecapCount: found.hardRecapCount || 0,
      courseData: found.courseData || null
    };

    // Fetch server completion & verse progress to merge onto the authoritative bundled curriculum
    const serverLessonStatus = new Map();
    const serverVerseProgress = new Map();
    if (!found.isCustom) {
      try {
        const res = await this.request(`/curriculum?journeyId=${encodeURIComponent(targetId)}`);
        if (res && Array.isArray(res.units)) {
          for (const u of res.units) {
            for (const l of (u.lessons || [])) {
              if (l.isCompleted || l.score != null || l.passedByAttempts) {
                serverLessonStatus.set(l.id, {
                  isCompleted: !!l.isCompleted,
                  score: l.score ?? null,
                  passedByAttempts: !!l.passedByAttempts
                });
              }
              for (const v of (l.verses || [])) {
                if (v && v.id && (v.daysLearned || v.timesCorrect || v.timesIncorrect || v.needsReview)) {
                  serverVerseProgress.set(v.id, v);
                }
              }
            }
          }
        }
      } catch {}
    }

    // Always merge offline/local progress strictly for the currently signed-in account
    const currentUser = this.getUser();
    if (currentUser) migrateAndRecoverUserLocalData(currentUser);
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);

    const mergedUnits = units.map(unit => ({
      ...unit,
      lessons: (unit.lessons || []).map(lesson => {
        const completedRecord = currentUser
          ? completed.find(c => recordBelongsToUser(c, currentUser) && c.lesson_id === lesson.id)
          : null;
        const serverRecord = serverLessonStatus.get(lesson.id);
        const isLocallyCompleted = !!(completedRecord && completedRecord.passed !== false);
        const passedByAttempts = !!(
          completedRecord?.passed_by_attempts ||
          serverRecord?.passedByAttempts ||
          lesson.passedByAttempts
        );
        const isCompleted = !!(lesson.isCompleted || serverRecord?.isCompleted || isLocallyCompleted || passedByAttempts);
        const score = completedRecord ? completedRecord.score : (serverRecord?.score ?? lesson.score ?? null);
        return {
          ...lesson,
          isCompleted,
          passedByAttempts,
          score,
          verses: (lesson.verses || []).map(verse => {
            const p = currentUser ? progress.find(item => recordBelongsToUser(item, currentUser) && item.verse_id === verse.id) : null;
            const sv = serverVerseProgress.get(verse.id);
            return {
              ...verse,
              daysLearned: Math.max(p ? p.days_learned : 0, sv?.daysLearned || 0),
              timesCorrect: Math.max(p ? p.times_correct : 0, sv?.timesCorrect || 0),
              timesIncorrect: Math.max(p ? p.times_incorrect : 0, sv?.timesIncorrect || 0),
              needsReview: p ? p.needs_review : (sv?.needsReview || false)
            };
          })
        };
      })
    }));

    return { journey: journeyMeta, units: mergedUnits };
  },

  isLessonAlreadyCompleted(lessonId) {
    if (!lessonId || lessonId === 'review-session') return false;
    const user = this.getUser();
    if (!user) return false;
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    return completed.some(
      c => c.lesson_id === lessonId && c.passed !== false && recordBelongsToUser(c, user)
    );
  },

  async completeLesson(lessonId, score, verseResults, options = {}) {
    let user = this.getUser();
    if (user) migrateAndRecoverUserLocalData(user);
    const ownerKey = getUserActivityKey(user);
    const localDate = getLocalDateString();

    const isPassed = options.passed !== false;
    const passedByAttempts = !!options.passedByAttempts;
    const isReviewLesson = !!(options.isReviewLesson || lessonId === 'review-session');

    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const existingIdx = completed.findIndex(
      c => c.lesson_id === lessonId && recordBelongsToUser(c, user)
    );
    const wasAlreadyCompleted = isReviewLesson
      ? false
      : typeof options.wasAlreadyCompleted === 'boolean'
        ? options.wasAlreadyCompleted
        : (existingIdx >= 0 && completed[existingIdx].passed !== false);

    const isFirstLessonOfDay =
      typeof options.isFirstLessonOfDay === 'boolean'
        ? options.isFirstLessonOfDay
        : this.getLessonsCompletedToday(localDate) === 0;

    const elapsedSec =
      typeof options.elapsedSeconds === 'number' && options.elapsedSeconds > 0
        ? Math.round(options.elapsedSeconds)
        : 0;

    // Record daily active learning time & check for 10-minute daily milestone bonus
    const studyResult = options.skipDailyTimeRecord
      ? {
          totalSeconds: this.getDailyStudyStatus(localDate).secondsToday,
          hitTenMinBonus: !!options.hitDailyTenMinBonus
        }
      : this.recordDailyStudyTime(elapsedSec, localDate);

    const hitDailyTenMinBonus =
      typeof options.hitDailyTenMinBonus === 'boolean'
        ? options.hitDailyTenMinBonus
        : !!studyResult.hitTenMinBonus;

    // Record daily lesson count if caller hasn't already incremented it
    const dailyLessonResult = options.dailyCompletionSummary || this.recordLessonCompletedToday(localDate);
    const lessonsTodayCount = dailyLessonResult?.lessonsToday || this.getLessonsCompletedToday(localDate);
    const hitThreeLessonBonus =
      typeof options.hitThreeLessonBonus === 'boolean'
        ? options.hitThreeLessonBonus
        : !!dailyLessonResult?.hitThreeLessonBonus;

    const isSectionFinal = !!(options.isSectionFinal || options.isUnitCompletion);
    const reward = calculateLessonRewards({
      isFirstLessonOfDay,
      wasAlreadyCompleted,
      elapsedSeconds: elapsedSec,
      accuracy: score,
      isUnitCompletion: isSectionFinal,
      isSectionFinal,
      isPassed,
      hitDailyTenMinBonus,
      hitThreeLessonBonus,
      lessonsTodayCount
    });

    const xpBefore = user ? (user.xp || 0) : 0;
    const coinsBefore = user ? getCoinsValue(user) : 0;

    // 1. Instantly record locally so progress, XP, coins, study time, accuracy, and streak update in real time.
    // Even if a unit exam was failed, we still award XP & Coins while keeping passed=false until passed!
    if (!isReviewLesson) {
      if (existingIdx >= 0) {
        completed[existingIdx].owner_username = ownerKey;
        completed[existingIdx].score = Math.max(completed[existingIdx].score || 0, score);
        completed[existingIdx].passed = completed[existingIdx].passed !== false || isPassed;
        if (passedByAttempts) {
          completed[existingIdx].passed_by_attempts = true;
          completed[existingIdx].passed = true;
        }
        completed[existingIdx].elapsed_seconds = (completed[existingIdx].elapsed_seconds || 0) + elapsedSec;
        completed[existingIdx].xp_earned = (completed[existingIdx].xp_earned || 0) + reward.totalXp;
        completed[existingIdx].completed_at = new Date().toISOString();
      } else {
        completed.push({
          id: Date.now(),
          user_id: user ? user.id : 'local',
          owner_username: ownerKey,
          lesson_id: lessonId,
          score,
          passed: isPassed,
          passed_by_attempts: passedByAttempts,
          xp_earned: reward.totalXp,
          elapsed_seconds: elapsedSec,
          completed_at: new Date().toISOString()
        });
      }
      setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);
    }

    if (isPassed && lessonId) {
      this.clearUnitExamFailedAttempts(lessonId);
    }

    if (user) {
      const nextAccCount = (user.accuracy_count || 0) + 1;
      const nextAccSum = (user.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
      const nextCoins = coinsBefore + reward.totalCoins;
      const nowTs = Date.now();
      user = evaluateAndSaveStreak(
        {
          ...user,
          xp: xpBefore + reward.totalXp,
          coins: nextCoins,
          gems: nextCoins,
          coins_updated_at: nowTs,
          gems_updated_at: nowTs,
          total_time_seconds: (user.total_time_seconds || 0) + elapsedSec,
          accuracy_sum: nextAccSum,
          accuracy_count: nextAccCount,
          avg_accuracy: Math.round(nextAccSum / nextAccCount)
        },
        true,
        localDate
      );
    }

    const xpAfter = user ? user.xp : xpBefore + reward.totalXp;
    const coinsAfter = user ? getCoinsValue(user) : coinsBefore + reward.totalCoins;

    if (Array.isArray(verseResults)) {
      const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
      for (const vr of verseResults) {
        let p = progress.find(item => recordBelongsToUser(item, user) && item.verse_id === vr.verseId);
        if (!p) {
          p = {
            id: Date.now() + Math.random(),
            user_id: user ? user.id : 'local',
            owner_username: ownerKey,
            verse_id: vr.verseId,
            times_correct: vr.isCorrect ? 1 : 0,
            times_incorrect: vr.isCorrect ? 0 : 1,
            needs_review: !vr.isCorrect,
            days_learned: 1
          };
          progress.push(p);
        } else {
          p.owner_username = ownerKey;
          if (vr.isCorrect) {
            p.times_correct += 1;
            if (p.times_correct >= 3) p.needs_review = false;
          } else {
            p.times_incorrect += 1;
            p.needs_review = true;
          }
          p.days_learned = Math.max(2, (p.days_learned || 1) + 1);
        }
      }
      setLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, progress);
      if (user) {
        user = sanitizeUserForStorage(enrichUserWithLocalStats(user));
        this.setUser(user);
        syncUserToOfflineDb(user);
      }
    }

    const clientEventId = generateClientEventId();

    if (user && !user.isGuest) {
      markPendingCloudSync(user);
      enqueuePendingCompletion(ownerKey, {
        lessonId,
        score,
        localDate,
        elapsedSeconds: elapsedSec,
        isUnitCompletion: isSectionFinal,
        isSectionFinal,
        isPassed,
        passedByAttempts,
        isReviewLesson,
        clientEventId
      });
    }

    // 2. Sync to cloud server (with idempotent clientEventId & offline replay queue)
    try {
      const res = await this.requestWithColdStartRetry(
        '/lessons/complete',
        {
          method: 'POST',
          timeoutMs: 35000,
          body: JSON.stringify({
            lessonId,
            score,
            verseResults,
            localDate,
            elapsedSeconds: elapsedSec,
            isUnitCompletion: isSectionFinal,
            isSectionFinal,
            isPassed,
            passedByAttempts,
            isReviewLesson,
            clientEventId
          })
        },
        1
      );
      if (res && res.user && user) {
        removePendingCompletionIds([clientEventId]);
        // Only merge server user if it matches the currently signed-in username
        const serverMatchesActive =
          !res.user.username ||
          res.user.username.toLowerCase() === user.username.toLowerCase();
        const serverLagging =
          serverMatchesActive &&
          ((res.user.xp || 0) < (user.xp || 0) ||
            (res.user.levels_passed || 0) < (user.levels_passed || 0) ||
            (res.user.streak || 0) < (user.streak || 0));

        const reconciled = serverMatchesActive
          ? this.reconcileServerUser(res.user)
          : user;

        if (serverLagging) {
          // Server was missing prior history (e.g. restarted) — push complete local history up immediately
          this.pushLocalStatsToServer(reconciled || user, { retries: 1 }).catch(() => {});
        } else {
          clearPendingCloudSync(reconciled || user);
          updateStoredSyncMeta({ status: 'synced', lastSyncedAt: new Date().toISOString(), lastError: null });
        }

        return {
          ...res,
          reward,
          dailyStudySeconds: studyResult.totalSeconds,
          lessonsTodayCount,
          xpBefore,
          xpAfter: reconciled?.xp ?? xpAfter,
          coinsBefore,
          coinsAfter: reconciled ? getCoinsValue(reconciled) : coinsAfter,
          user: reconciled || user
        };
      }
    } catch (e) {
      console.warn('Syncing lesson complete to cloud deferred:', e);
    }

    return {
      message: 'Lesson completed successfully',
      reward,
      dailyStudySeconds: studyResult.totalSeconds,
      lessonsTodayCount,
      xpBefore,
      xpAfter,
      coinsBefore,
      coinsAfter,
      user: user || null
    };
  },

  async getReviewDeck() {
    const user = this.getUser();
    const customVerses = user ? getAllCustomCourseVersesForUser(user) : [];
    const byId = new Map();

    // Always include local weak verses first so newly missed custom OT/NT verses appear immediately
    if (user) {
      const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
      const userProg = progress.filter(p => recordBelongsToUser(p, user));
      for (const p of userProg.filter(item => item.needs_review)) {
        if (!p?.verse_id) continue;
        const v = resolveVerseByIdSync(p.verse_id, customVerses);
        if (!v) continue;
        byId.set(v.id, {
          ...v,
          timesCorrect: p.times_correct || 0,
          timesIncorrect: p.times_incorrect || 0,
          daysLearned: p.days_learned || 1
        });
      }
    }

    try {
      const res = await this.request('/progress/review-deck');
      if (res && Array.isArray(res.weakVerses)) {
        for (const sv of res.weakVerses) {
          if (sv?.id && !byId.has(sv.id)) {
            byId.set(sv.id, sv);
          }
        }
      }
    } catch {}

    const weakVerses = Array.from(byId.values());
    return { weakVerses, totalCount: weakVerses.length };
  },

  // ---------------- "WHAT'S YOUR RESPONSE?" ----------------

  async getResponseQuestions() {
    try {
      const res = await this.request('/responses/questions');
      if (res && Array.isArray(res)) return res;
    } catch {}

    // Offline Failover
    const localSubs = getLocalData(STORAGE_KEYS.OFFLINE_SUBMISSIONS, []);
    return RESPONSE_QUESTIONS.map(q => ({
      ...q,
      communitySubmissions: localSubs.filter(s => s.question_id === q.id)
    }));
  },

  async submitResponse(questionId, verseReference, verseText, explanation) {
    try {
      const res = await this.request('/responses/submit', {
        method: 'POST',
        body: JSON.stringify({ questionId, verseReference, verseText, explanation })
      });
      if (res) return res;
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    // Offline Failover
    const user = this.getUser();
    const localSubs = getLocalData(STORAGE_KEYS.OFFLINE_SUBMISSIONS, []);
    const newEntry = {
      id: Date.now(),
      user_id: user ? user.id : 1,
      author_username: user ? user.username : 'You',
      question_id: questionId,
      verse_reference: verseReference,
      verse_text: verseText,
      explanation: explanation || '',
      created_at: new Date().toISOString()
    };
    localSubs.push(newEntry);
    setLocalData(STORAGE_KEYS.OFFLINE_SUBMISSIONS, localSubs);

    if (user) {
      const nextCoins = getCoinsValue(user) + RESPONSE_SUBMISSION_COINS;
      user.coins = nextCoins;
      user.gems = nextCoins;
      user.coins_updated_at = Date.now();
      user.gems_updated_at = user.coins_updated_at;
      user.xp = (user.xp || 0) + RESPONSE_SUBMISSION_XP;
      this.setUser(user);
      syncUserToOfflineDb(user);
    }

    return {
      message: `Scripture response saved! +${RESPONSE_SUBMISSION_XP} XP & +${RESPONSE_SUBMISSION_COINS} Coins awarded!`,
      submission: newEntry
    };
  },

  // ---------------- POCKET WITNESS ----------------

  async getPocketWitness() {
    try {
      const res = await this.request('/pocket-witness');
      if (res && Array.isArray(res)) return res;
    } catch {}

    // Offline Failover
    const categories = {};
    for (const v of ALL_VERSES) {
      if (!categories[v.topic]) categories[v.topic] = [];
      categories[v.topic].push(v);
    }
    return Object.entries(categories).map(([topic, verses]) => ({ topic, verses }));
  },

  // ---------------- USER PROFILES & SEARCH ----------------

  async getProfile(username) {
    const trimmed = (username || '').trim();
    if (!trimmed) throw new Error('Username is required');

    const localDate = getLocalDateString();
    const currUser = this.syncStreak();
    const isOwnProfile = !!(currUser && currUser.username && currUser.username.toLowerCase() === trimmed.toLowerCase());

    try {
      const res = await this.request(`/users/profile/${encodeURIComponent(trimmed)}?localDate=${encodeURIComponent(localDate)}`);
      if (res && res.username) {
        if (isOwnProfile) {
          const bestStreak = Math.max(res.streak || 0, currUser.streak || 0);
          const updatedBadges = Array.isArray(res.badges)
            ? res.badges.map(b => {
                if (b.id === 'streak-3') return { ...b, earned: b.earned || bestStreak >= 3 };
                if (b.id === 'streak-7') return { ...b, earned: b.earned || bestStreak >= 7 };
                return b;
              })
            : res.badges;
          const localCoinTs = Number(currUser.coins_updated_at || currUser.gems_updated_at || 0);
          const serverCoinTs = Number(res.coins_updated_at || res.gems_updated_at || 0);
          const displayCoins =
            localCoinTs > serverCoinTs || (serverCoinTs === 0 && getCoinsValue(currUser) > getCoinsValue(res))
              ? getCoinsValue(currUser)
              : getCoinsValue(res);
          return {
            ...res,
            xp: Math.max(res.xp || 0, currUser.xp || 0),
            coins: displayCoins,
            gems: displayCoins,
            streak: bestStreak,
            longest_streak: Math.max(res.longest_streak || 0, currUser.longest_streak || 0, bestStreak),
            total_time_seconds: Math.max(res.total_time_seconds || 0, currUser.total_time_seconds || 0),
            levels_passed: Math.max(res.levels_passed || 0, currUser.levels_passed || 0),
            avg_accuracy: res.avg_accuracy || currUser.avg_accuracy || 0,
            verses_mastered: Math.max(res.verses_mastered || res.masteredVerses || 0, currUser.verses_mastered || 0),
            verses_practiced: Math.max(res.verses_practiced || res.totalVersesPracticed || 0, currUser.verses_practiced || 0),
            duel_wins: Math.max(res.duel_wins || 0, currUser.duel_wins || 0),
            badges: updatedBadges
          };
        }
        return { ...res, coins: getCoinsValue(res) };
      }
    } catch (e) {
      if (e.message && e.message.includes('404')) {
        // Fall through to offline check
      }
    }

    // Offline / Local lookup: only return if this user actually exists!
    if (isOwnProfile) {
      const enriched = enrichUserWithLocalStats(currUser);
      const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
      const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
      const userProg = progress.filter(p => recordBelongsToUser(p, currUser));
      const userComp = completed.filter(c => recordBelongsToUser(c, currUser));
      const currentStreak = enriched.streak || 0;

      return {
        ...enriched,
        totalVersesPracticed: enriched.verses_practiced,
        masteredVerses: enriched.verses_mastered,
        badges: [
          { id: 'first-verse', name: 'Scripture Seed', icon: 'Seedling', earned: userProg.length >= 1, desc: 'Memorized first Bible verse' },
          { id: 'streak-3', name: 'Faithful Witness', icon: 'Flame', earned: currentStreak >= 3, desc: '3-Day Daily Memory Streak' },
          { id: 'streak-7', name: 'Unwavering Heart', icon: 'Zap', earned: currentStreak >= 7, desc: '7-Day Daily Memory Streak' },
          { id: 'romans-road', name: 'Soulwinner', icon: 'Cross', earned: userComp.some(c => c.lesson_id.startsWith('lesson-1')), desc: 'Completed the Romans Road' },
          { id: 'deity-master', name: 'Defender of the Deity', icon: 'Shield', earned: userComp.some(c => c.lesson_id.startsWith('lesson-3')), desc: 'Completed Deity of Christ' }
        ]
      };
    }

    // R3-06: Never expose other local accounts from OFFLINE_USERS on shared devices
    throw new Error('User not found');
  },

  async searchUsers(q) {
    const trimmed = (q || '').trim();
    if (!trimmed) return [];
    if (trimmed.length < 2) {
      throw new Error('Type at least 2 characters to search for friends.');
    }

    const curr = this.getUser();
    try {
      const res = await this.request(`/users/search?q=${encodeURIComponent(trimmed)}`);
      if (res && Array.isArray(res)) {
        return res.filter(
          (u) => u && u.username && (!curr || u.username.toLowerCase() !== curr.username.toLowerCase())
        );
      }
      return [];
    } catch (err) {
      if (err?.status === 401) {
        throw new Error('Sign in to your account to search and add friends.');
      }
      if (err?.isServerError) {
        throw err;
      }
      throw new Error('Unable to reach the cloud server right now. Check your connection and try again.');
    }
  },

  // ---------------- FRIENDS & 1v1 CHALLENGES ----------------

  async getFriends() {
    const currUser = this.getUser();
    const ownerKey = getUserActivityKey(currUser);
    let serverFriends = [];
    try {
      const res = await this.request('/friends');
      if (res && Array.isArray(res)) {
        serverFriends = res
          .filter(f => f && f.username && f.username.toLowerCase() !== ownerKey)
          .map(f => ({ ...f, coins: getCoinsValue(f) }));
      }
    } catch {}

    const allLocalFriends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
    const localFriends = allLocalFriends.filter(
      lf =>
        lf &&
        lf.username &&
        lf.username.toLowerCase() !== ownerKey &&
        lf.owner_username &&
        lf.owner_username.toLowerCase() === ownerKey
    );

    const combined = [...serverFriends];
    for (const lf of localFriends) {
      if (!combined.some(f =>
        f.username && lf.username && f.username.toLowerCase() === lf.username.toLowerCase()
      )) {
        combined.push({
          ...lf,
          coins: getCoinsValue(lf),
          total_time_seconds: lf.total_time_seconds || 0,
          levels_passed: lf.levels_passed || 0,
          avg_accuracy: lf.avg_accuracy || 0,
          longest_streak: lf.longest_streak || lf.streak || 0,
          verses_mastered: lf.verses_mastered || 0,
          verses_practiced: lf.verses_practiced || 0,
          duel_wins: lf.duel_wins || 0
        });
      }
    }
    return combined;
  },

  async getFriendsLeaderboard() {
    const me = enrichUserWithLocalStats(this.syncStreak() || this.getUser());
    let serverBoard = [];
    try {
      const res = await this.request('/friends/leaderboard');
      if (res && Array.isArray(res)) {
        serverBoard = res.map(entry => ({
          ...entry,
          coins: getCoinsValue(entry),
          isCurrentUser: !!(me && entry.username?.toLowerCase() === me.username?.toLowerCase())
        }));
      }
    } catch {}

    const friends = await this.getFriends();
    const map = new Map();

    for (const entry of serverBoard) {
      if (entry?.username) map.set(entry.username.toLowerCase(), entry);
    }
    for (const f of friends) {
      if (!f?.username) continue;
      const key = f.username.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: f.id,
          username: f.username,
          streak: f.streak || 0,
          longest_streak: f.longest_streak || f.streak || 0,
          xp: f.xp || 0,
          coins: getCoinsValue(f),
          total_time_seconds: f.total_time_seconds || 0,
          levels_passed: f.levels_passed || 0,
          avg_accuracy: f.avg_accuracy || 0,
          verses_practiced: f.verses_practiced || 0,
          verses_mastered: f.verses_mastered || 0,
          duel_wins: f.duel_wins || 0,
          isCurrentUser: false
        });
      }
    }
    if (me?.username) {
      const key = me.username.toLowerCase();
      const existing = map.get(key) || {};
      map.set(key, {
        ...existing,
        ...me,
        xp: Math.max(me.xp || 0, existing.xp || 0),
        streak: Math.max(me.streak || 0, existing.streak || 0),
        longest_streak: Math.max(me.longest_streak || 0, existing.longest_streak || 0),
        total_time_seconds: Math.max(me.total_time_seconds || 0, existing.total_time_seconds || 0),
        levels_passed: Math.max(me.levels_passed || 0, existing.levels_passed || 0),
        avg_accuracy: me.avg_accuracy || existing.avg_accuracy || 0,
        verses_mastered: Math.max(me.verses_mastered || 0, existing.verses_mastered || 0),
        verses_practiced: Math.max(me.verses_practiced || 0, existing.verses_practiced || 0),
        duel_wins: Math.max(me.duel_wins || 0, existing.duel_wins || 0),
        isCurrentUser: true
      });
    }

    return Array.from(map.values()).sort((a, b) => (b.xp || 0) - (a.xp || 0));
  },

  async addFriend(friendUsername) {
    const trimmed = (friendUsername || '').trim();
    if (!trimmed) throw new Error('Username is required');
    const currUser = this.getUser();
    const ownerKey = getUserActivityKey(currUser);
    if (currUser && trimmed.toLowerCase() === ownerKey) {
      throw new Error('You cannot add yourself as a friend.');
    }

    // R3-06: Call server BEFORE committing local state; always propagate server rejections
    let serverRes = null;
    try {
      serverRes = await this.request('/friends/add', {
        method: 'POST',
        body: JSON.stringify({ friendUsername: trimmed })
      });
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    const friends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
    let existing = friends.find(
      f =>
        f.username &&
        f.username.toLowerCase() === trimmed.toLowerCase() &&
        f.owner_username &&
        f.owner_username.toLowerCase() === ownerKey
    );

    if (!existing) {
      existing = {
        id: Date.now(),
        owner_username: ownerKey,
        username: trimmed,
        streak: 0,
        longest_streak: 0,
        xp: 0,
        coins: 100,
        total_time_seconds: 0,
        levels_passed: 0,
        avg_accuracy: 0,
        verses_mastered: 0,
        verses_practiced: 0,
        duel_wins: 0
      };
      friends.push(existing);
    }

    if (serverRes && serverRes.friend) {
      Object.assign(existing, sanitizeUserForStorage(serverRes.friend), {
        owner_username: ownerKey,
        coins: getCoinsValue(serverRes.friend)
      });
      setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
      return serverRes;
    }

    setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
    if (serverRes) return serverRes;
    return { message: `Added ${trimmed} as a friend!`, friend: existing };
  },

  async getChallenges(username = null) {
    const uname = (username || (this.getUser() ? this.getUser().username : '')).trim();
    try {
      const endpoint = uname ? `/challenges?username=${encodeURIComponent(uname)}` : '/challenges';
      const res = await this.request(endpoint);
      if (res && Array.isArray(res)) return res;
    } catch {}
    const allLocal = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);
    if (!uname) return [];
    const uLower = uname.toLowerCase();
    return allLocal.filter(
      c =>
        (c.challenger_username && c.challenger_username.toLowerCase() === uLower) ||
        (c.opponent_username && c.opponent_username.toLowerCase() === uLower)
    );
  },

  async createChallenge(opponentUsername, category = 'soulwinning') {
    const currUser = this.getUser();
    try {
      const res = await this.request('/challenges/create', {
        method: 'POST',
        body: JSON.stringify({ 
          opponentUsername, 
          challengerUsername: currUser ? currUser.username : 'Challenger',
          category
        })
      });
      if (res) return res;
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    const journey = ALL_JOURNEYS.find(j => j.id === category) || SOULWINNING_JOURNEY;
    let pool = [];
    if (journey.id === 'soulwinning') {
      pool = ALL_VERSES.slice(0, 20);
    } else {
      pool = journey.units.flatMap(u => (u.lessons || []).flatMap(l => l.verses || []));
    }
    const shuffled = [...(pool.length >= 2 ? pool : ALL_VERSES)].sort(() => 0.5 - Math.random()).slice(0, 2);

    const challenges = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);
    const newChallenge = {
      id: Date.now(),
      challenger_username: this.getUser() ? this.getUser().username : 'You',
      opponent_username: opponentUsername,
      category_title: journey.shortName || journey.title,
      challenger_score: null,
      challenger_time: null,
      opponent_score: null,
      opponent_time: null,
      status: 'pending_acceptance', // Initial status: "Pending Acception"
      verses: shuffled
    };
    challenges.push(newChallenge);
    setLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, challenges);

    return {
      message: `Challenge sent to ${opponentUsername} in ${journey.shortName}! Waiting for them to accept.`,
      challenge: newChallenge
    };
  },

  async respondToChallenge(challengeId, action) {
    const currUser = this.getUser();
    try {
      const res = await this.request(`/challenges/${challengeId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action, username: currUser ? currUser.username : '' })
      });
      if (res) return res;
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    const challenges = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);
    const ch = challenges.find(c => c.id === challengeId);
    if (ch) {
      ch.status = action === 'accept' ? 'accepted' : 'declined';
      setLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, challenges);
    }
    return { message: `Challenge ${action}ed!`, challenge: ch };
  },

  async completeChallenge(challengeId, score, timeSeconds = 30) {
    const localDate = getLocalDateString();
    const safeTime = typeof timeSeconds === 'number' && timeSeconds > 0 ? Math.round(timeSeconds) : 30;
    const preUser = this.getUser();
    const username = preUser ? preUser.username : '';
    const studyPreview = this.previewDailyMilestones(safeTime, { includeLesson: false, dateOverride: localDate });

    // R3-06: Call server BEFORE mutating local state; always propagate server rejections
    let res = null;
    try {
      res = await this.request(`/challenges/${challengeId}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          score,
          timeSeconds: safeTime,
          username,
          localDate,
          hitDailyTenMinBonus: studyPreview.hitDailyTenMinBonus
        })
      });
    } catch (err) {
      if (err?.isServerError) throw err;
    }

    const studyResult = this.recordDailyStudyTime(safeTime, localDate);
    const dailyBonusXp = studyResult.hitTenMinBonus ? DAILY_STUDY_GOAL_BONUS_XP : 0;

    if (res) {
      let user = this.recordDailyActivity(localDate) || this.getUser();
      if (res.user && user && (!res.user.username || res.user.username.toLowerCase() === user.username.toLowerCase())) {
        const reconciled = this.reconcileServerUser(res.user);
        if ((res.user.xp || 0) < (user.xp || 0)) {
          this.pushLocalStatsToServer(reconciled || user, { retries: 1 }).catch(() => {});
        } else {
          clearPendingCloudSync(reconciled || user);
        }
      } else if (user) {
        const nextAccCount = (user.accuracy_count || 0) + 1;
        const nextAccSum = (user.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
        const nextCoins = getCoinsValue(user) + DUEL_REWARDS.PARTICIPATION_COINS;
        const nowTs = Date.now();
        user = sanitizeUserForStorage(
          enrichUserWithLocalStats({
            ...user,
            xp: (user.xp || 0) + DUEL_REWARDS.PARTICIPATION_XP + dailyBonusXp,
            coins: nextCoins,
            gems: nextCoins,
            coins_updated_at: nowTs,
            gems_updated_at: nowTs,
            total_time_seconds: (user.total_time_seconds || 0) + safeTime,
            accuracy_sum: nextAccSum,
            accuracy_count: nextAccCount,
            avg_accuracy: Math.round(nextAccSum / nextAccCount)
          })
        );
        this.setUser(user);
        syncUserToOfflineDb(user);
      }
      return {
        ...res,
        hitDailyTenMinBonus: studyResult.hitTenMinBonus
      };
    }

    // Offline fallback only when server is unreachable (res === null)
    let user = this.recordDailyActivity(localDate) || this.getUser();
    if (user) {
      const nextAccCount = (user.accuracy_count || 0) + 1;
      const nextAccSum = (user.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
      const nextCoins = getCoinsValue(user) + DUEL_REWARDS.PARTICIPATION_COINS;
      const nowTs = Date.now();
      user = sanitizeUserForStorage(
        enrichUserWithLocalStats({
          ...user,
          xp: (user.xp || 0) + DUEL_REWARDS.PARTICIPATION_XP + dailyBonusXp,
          coins: nextCoins,
          gems: nextCoins,
          coins_updated_at: nowTs,
          gems_updated_at: nowTs,
          total_time_seconds: (user.total_time_seconds || 0) + safeTime,
          accuracy_sum: nextAccSum,
          accuracy_count: nextAccCount,
          avg_accuracy: Math.round(nextAccSum / nextAccCount)
        })
      );
      this.setUser(user);
      syncUserToOfflineDb(user);
      markPendingCloudSync(user);
    }

    const challenges = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);
    const ch = challenges.find(c => c.id === challengeId);
    if (ch) {
      const uLower = (username || '').toLowerCase().trim();
      const matchesOpp = !!(uLower && ch.opponent_username && ch.opponent_username.toLowerCase() === uLower);
      const matchesChal = !!(uLower && ch.challenger_username && ch.challenger_username.toLowerCase() === uLower);
      const isOpponentTurn = matchesOpp || (!matchesChal && ch.opponent_score === null);

      if (isOpponentTurn) {
        ch.opponent_score = score;
        ch.opponent_time = safeTime;
      } else {
        ch.challenger_score = score;
        ch.challenger_time = safeTime;
      }

      if ((ch.challenger_score !== null && ch.opponent_score === null) ||
          (ch.opponent_score !== null && ch.challenger_score === null)) {
        ch.status = 'ready';
      }

      if (ch.challenger_score !== null && ch.opponent_score !== null) {
        ch.status = 'completed';
        if (ch.challenger_score > ch.opponent_score) {
          ch.winner_username = ch.challenger_username;
        } else if (ch.opponent_score > ch.challenger_score) {
          ch.winner_username = ch.opponent_username;
        } else {
          const cTime = typeof ch.challenger_time === 'number' ? ch.challenger_time : 999;
          const oTime = typeof ch.opponent_time === 'number' ? ch.opponent_time : 999;
          if (cTime < oTime) ch.winner_username = ch.challenger_username;
          else if (oTime < cTime) ch.winner_username = ch.opponent_username;
          else ch.winner_username = 'Tie';
        }

        // Award completion bonus locally (winner, tie, OR loser competitor bonus!)
        if (user) {
          let bonusXp = DUEL_REWARDS.LOSER_BONUS_XP;
          let bonusCoins = DUEL_REWARDS.LOSER_BONUS_COINS;
          let won = false;
          if (ch.winner_username === 'Tie') {
            bonusXp = DUEL_REWARDS.TIE_BONUS_XP;
            bonusCoins = DUEL_REWARDS.TIE_BONUS_COINS;
          } else if (ch.winner_username && ch.winner_username.toLowerCase() === uLower) {
            bonusXp = DUEL_REWARDS.WINNER_BONUS_XP;
            bonusCoins = DUEL_REWARDS.WINNER_BONUS_COINS;
            won = true;
          }
          const updatedCoins = getCoinsValue(user) + bonusCoins;
          const nowTs = Date.now();
          user = sanitizeUserForStorage(
            enrichUserWithLocalStats({
              ...user,
              xp: (user.xp || 0) + bonusXp,
              coins: updatedCoins,
              gems: updatedCoins,
              coins_updated_at: nowTs,
              gems_updated_at: nowTs,
              duel_wins: (user.duel_wins || 0) + (won ? 1 : 0)
            })
          );
          this.setUser(user);
          syncUserToOfflineDb(user);
        }
      }
      setLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, challenges);
    }
    return { message: 'Challenge completed!', challenge: ch, hitDailyTenMinBonus: studyResult.hitTenMinBonus };
  }
};
