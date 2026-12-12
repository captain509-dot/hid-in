import { CURRICULUM, RESPONSE_QUESTIONS, ALL_VERSES, ALL_JOURNEYS, SOULWINNING_JOURNEY } from './data/seedCurriculum';
import { calculateLessonRewards, STREAK_KEEP_COST } from './utils/rewards';

// Detect Capacitor Native environment vs Web
const IS_CAPACITOR = !!(
  (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) ||
  window.location.protocol === 'capacitor:' ||
  window.location.protocol === 'file:' ||
  (window.location.hostname === 'localhost' && (!window.location.port || window.location.port === '80' || window.location.port === '443'))
);

// If on web browser (dev or prod), use origin/api. If in native container, connect to cloud production backend
const API_BASE = IS_CAPACITOR
  ? 'https://hid-in.onrender.com/api'
  : (window.location.origin.includes('localhost:5173') ? 'http://localhost:4000/api' : '/api');

// Storage keys for permanent persistence across app updates
const STORAGE_KEYS = {
  TOKEN: 'kjv_persistent_auth_token_v1',
  USER: 'kjv_persistent_auth_user_v1',
  OFFLINE_USERS: 'kjv_offline_users_db',
  OFFLINE_PROGRESS: 'kjv_offline_progress_db',
  OFFLINE_COMPLETED: 'kjv_offline_completed_db',
  OFFLINE_SUBMISSIONS: 'kjv_offline_submissions_db',
  OFFLINE_FRIENDS: 'kjv_offline_friends_db',
  OFFLINE_CHALLENGES: 'kjv_offline_challenges_db',
  ACTIVE_JOURNEY: 'kjv_active_journey_v1',
  ACTIVITY_DATES: 'kjv_activity_dates_v1',
  DAILY_LESSONS: 'kjv_daily_lesson_counts_v1'
};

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

function getHarvestedDatesForUser(user) {
  const allMap = getLocalData(STORAGE_KEYS.ACTIVITY_DATES, {});
  const userKey = getUserActivityKey(user);
  const storedDates = Array.isArray(allMap[userKey]) ? allMap[userKey] : [];

  // Also include historical lesson completion timestamps stored on this device
  const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
  const completedDates = completed
    .filter(c => {
      if (!user) return true;
      return !c.user_id || c.user_id === 'local' || c.user_id === user.id || c.user_id === user.username;
    })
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
  const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
  const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
  const challenges = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);

  const userComp = completed.filter(
    c => !c.user_id || c.user_id === 'local' || c.user_id === user.id || c.user_id === user.username
  );
  const userProg = progress.filter(
    p => !p.user_id || p.user_id === 'local' || p.user_id === user.id || p.user_id === user.username
  );
  const uniqueLessons = new Set(userComp.map(c => c.lesson_id)).size;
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

  return {
    ...user,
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

function syncUserToOfflineDb(user) {
  if (!user || !user.username) return;
  const coins = getCoinsValue(user);
  const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
  const idx = offlineUsers.findIndex(
    u => u.username && u.username.toLowerCase() === user.username.toLowerCase()
  );
  if (idx >= 0) {
    offlineUsers[idx] = {
      ...offlineUsers[idx],
      streak: user.streak,
      longest_streak: Math.max(user.longest_streak || 0, offlineUsers[idx].longest_streak || 0, user.streak || 0),
      last_active_date: user.last_active_date,
      streak_freezes: user.streak_freezes ?? offlineUsers[idx].streak_freezes ?? 0,
      lost_streak: user.lost_streak ?? 0,
      lost_streak_date: user.lost_streak_date ?? null,
      streak_saved_date: user.streak_saved_date ?? offlineUsers[idx].streak_saved_date ?? null,
      coins_updated_at: user.coins_updated_at ?? user.gems_updated_at ?? offlineUsers[idx].coins_updated_at ?? 0,
      gems_updated_at: user.coins_updated_at ?? user.gems_updated_at ?? offlineUsers[idx].gems_updated_at ?? 0,
      xp: user.xp ?? offlineUsers[idx].xp ?? 0,
      coins,
      gems: coins,
      total_time_seconds: Math.max(user.total_time_seconds || 0, offlineUsers[idx].total_time_seconds || 0),
      levels_passed: Math.max(user.levels_passed || 0, offlineUsers[idx].levels_passed || 0),
      accuracy_sum: Math.max(user.accuracy_sum || 0, offlineUsers[idx].accuracy_sum || 0),
      accuracy_count: Math.max(user.accuracy_count || 0, offlineUsers[idx].accuracy_count || 0),
      avg_accuracy: user.avg_accuracy ?? offlineUsers[idx].avg_accuracy ?? 0,
      verses_practiced: Math.max(user.verses_practiced || 0, offlineUsers[idx].verses_practiced || 0),
      verses_mastered: Math.max(user.verses_mastered || 0, offlineUsers[idx].verses_mastered || 0),
      duel_wins: Math.max(user.duel_wins || 0, offlineUsers[idx].duel_wins || 0)
    };
    setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);
  }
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

  setLocalData(STORAGE_KEYS.USER, updatedUser);
  syncUserToOfflineDb(updatedUser);
  return updatedUser;
}

export const api = {
  getToken() {
    return localStorage.getItem(STORAGE_KEYS.TOKEN);
  },

  setToken(token) {
    if (token) {
      localStorage.setItem(STORAGE_KEYS.TOKEN, token);
    } else {
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
    }
  },

  getUser() {
    return getLocalData(STORAGE_KEYS.USER, null);
  },

  setUser(user) {
    if (user) {
      setLocalData(STORAGE_KEYS.USER, user);
    } else {
      localStorage.removeItem(STORAGE_KEYS.USER);
    }
  },

  logout() {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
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

    // Also count today's entries in OFFLINE_COMPLETED in case lessons were finished before DAILY_LESSONS existed
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const offlineTodayCount = completed.filter(c => {
      const matchesUser = !user || !c.user_id || c.user_id === 'local' || c.user_id === user.id || c.user_id === user.username;
      return matchesUser && normalizeDateString(c.completed_at) === todayStr;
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

    const nextCount = alreadyActiveToday ? Math.max(prevCount + 1, 2) : Math.max(prevCount + 1, 1);

    const allCounts = getLocalData(STORAGE_KEYS.DAILY_LESSONS, {});
    if (!allCounts[userKey] || typeof allCounts[userKey] !== 'object') {
      allCounts[userKey] = {};
    }
    allCounts[userKey][todayStr] = nextCount;
    setLocalData(STORAGE_KEYS.DAILY_LESSONS, allCounts);

    return {
      lessonsToday: nextCount,
      streakContinuedEarlierToday: alreadyActiveToday
    };
  },

  reconcileServerUser(serverUser) {
    if (!serverUser) return this.syncStreak();
    const localUser = this.getUser();
    const isSameUser = !!(
      localUser &&
      localUser.username &&
      serverUser.username &&
      localUser.username.toLowerCase() === serverUser.username.toLowerCase()
    );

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

      // Respect local coin spends / streak freeze updates if newer than server
      const localCoins = getCoinsValue(localUser);
      const serverCoins = getCoinsValue(serverUser);
      const localCoinTs = localUser.coins_updated_at || localUser.gems_updated_at || 0;
      const serverCoinTs = serverUser.coins_updated_at || serverUser.gems_updated_at || 0;
      if (localCoinTs > serverCoinTs) {
        merged.coins = localCoins;
        merged.gems = localCoins;
        merged.streak_freezes = localUser.streak_freezes ?? merged.streak_freezes ?? 0;
        merged.lost_streak = localUser.lost_streak ?? 0;
        merged.lost_streak_date = localUser.lost_streak_date ?? null;
        merged.coins_updated_at = localCoinTs;
        merged.gems_updated_at = localCoinTs;
      } else {
        merged.coins = serverCoins;
        merged.gems = serverCoins;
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

    const dates = getHarvestedDatesForUser(user);
    for (let i = 0; i < restoredStreak; i++) {
      dates.push(addCalendarDays(restoredLastActive, -i));
    }
    saveActivityDatesForUser(user, dates);

    const nextCoins = currentCoins - STREAK_KEEP_COST;
    const nowTs = Date.now();
    user = enrichUserWithLocalStats({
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
    });
    setLocalData(STORAGE_KEYS.USER, user);
    syncUserToOfflineDb(user);

    try {
      const res = await this.request('/streak/repair', {
        method: 'POST',
        body: JSON.stringify({ localDate })
      });
      if (res?.user) {
        const synced = enrichUserWithLocalStats({ ...user, ...res.user, coins_updated_at: Date.now() });
        setLocalData(STORAGE_KEYS.USER, synced);
        syncUserToOfflineDb(synced);
        return { message: res.message, user: synced };
      }
    } catch {}

    return { message: `Your ${user.streak}-day streak has been restored!`, user };
  },

  async buyStreakFreeze() {
    let user = this.syncStreak() || this.getUser();
    if (!user) throw new Error('Please sign in first');

    const currentCoins = getCoinsValue(user);
    if (currentCoins < STREAK_KEEP_COST) {
      throw new Error(`You need ${STREAK_KEEP_COST} coins to get a Streak Freeze.`);
    }

    const nextCoins = currentCoins - STREAK_KEEP_COST;
    const nowTs = Date.now();
    user = enrichUserWithLocalStats({
      ...user,
      coins: nextCoins,
      gems: nextCoins,
      streak_freezes: (user.streak_freezes || 0) + 1,
      coins_updated_at: nowTs,
      gems_updated_at: nowTs
    });
    setLocalData(STORAGE_KEYS.USER, user);
    syncUserToOfflineDb(user);

    try {
      const res = await this.request('/streak/buy-freeze', {
        method: 'POST',
        body: JSON.stringify({})
      });
      if (res?.user) {
        const synced = enrichUserWithLocalStats({ ...user, ...res.user, coins_updated_at: Date.now() });
        setLocalData(STORAGE_KEYS.USER, synced);
        syncUserToOfflineDb(synced);
        return { message: res.message, user: synced };
      }
    } catch {}

    return { message: 'Streak Freeze equipped! Your streak is protected if you miss a day.', user };
  },

  async dismissLostStreak() {
    let user = this.getUser();
    if (!user) return null;
    user = { ...user, lost_streak: 0, lost_streak_date: null };
    setLocalData(STORAGE_KEYS.USER, user);
    syncUserToOfflineDb(user);
    try {
      await this.request('/streak/dismiss-lost', { method: 'POST', body: JSON.stringify({}) });
    } catch {}
    return user;
  },

  // Network request with automatic failover to offline database
  async request(endpoint, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers
    };

    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s timeout for cloud/cellular network latency

      const res = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        // Returned HTML (e.g. index.html) instead of API JSON response
        return null;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Server error');
      }
      return data;
    } catch (err) {
      // If it's a JSON parse error (HTML doctype) or connection/network error, failover to offline
      if (
        err instanceof SyntaxError ||
        err.message?.includes('JSON') ||
        err.message?.includes('doctype') ||
        err.message?.includes('token') ||
        err.message?.includes('fetch') ||
        err.message?.includes('abort') ||
        err.message?.includes('NetworkError')
      ) {
        return null;
      }
      throw err;
    }
  },

  // ---------------- AUTHENTICATION (Online + Complete Offline Failover) ----------------

  async register(username, contact, password) {
    const trimmedUsername = username.trim();
    const trimmedContact = contact.trim();

    if (!trimmedUsername || !trimmedContact || !password) {
      throw new Error('Username, contact, and password are required');
    }

    const localDate = getLocalDateString();

    // Try server first
    try {
      const serverRes = await this.request('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username: trimmedUsername, contact: trimmedContact, password, localDate })
      });

      if (serverRes && serverRes.token) {
        this.setToken(serverRes.token);
        const synced = this.reconcileServerUser(serverRes.user);
        return { ...serverRes, user: synced || serverRes.user };
      }
    } catch (err) {
      // If it's an explicit taken username error from server, throw it
      if (err.message && err.message.includes('already taken')) throw err;
    }

    // Offline / Local registration failover
    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    const existing = offlineUsers.find(u => u.username.toLowerCase() === trimmedUsername.toLowerCase());
    if (existing) {
      throw new Error('That username is already taken. Please choose another.');
    }

    const newUser = {
      id: Date.now(),
      username: trimmedUsername,
      contact: trimmedContact,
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

    offlineUsers.push(newUser);
    setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);

    const token = 'local-jwt-' + Date.now();
    this.setToken(token);
    this.setUser(newUser);

    return {
      message: 'Account created successfully (Local Storage)',
      token,
      user: newUser
    };
  },

  async login(username, password) {
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      throw new Error('Username and password are required');
    }

    const localDate = getLocalDateString();

    // Try server first
    try {
      const serverRes = await this.request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: trimmedUsername, password, localDate })
      });

      if (serverRes) {
        this.setToken(serverRes.token);
        const synced = this.reconcileServerUser(serverRes.user);
        return { ...serverRes, user: synced || serverRes.user };
      }
    } catch (err) {
      if (!err.message.includes('fetch')) throw err;
    }

    // Offline / Local login failover
    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    let user = offlineUsers.find(u => u.username.toLowerCase() === trimmedUsername.toLowerCase());

    if (!user) {
      // Auto-create local profile if logging in locally
      user = {
        id: Date.now(),
        username: trimmedUsername,
        contact: 'offline@user',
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
      offlineUsers.push(user);
      setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);
    }

    const token = 'local-jwt-' + user.id;
    this.setToken(token);
    user = evaluateAndSaveStreak(user, false);

    return {
      message: 'Login successful',
      token,
      user
    };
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
        contact: 'guest@local',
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

    // Clear any stale JWT so background API calls don't fail with 403 for a local guest
    this.setToken(null);
    guest = evaluateAndSaveStreak(guest, false);
    return guest;
  },

  async forgotPassword(contact) {
    const res = await this.request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ contact })
    });

    if (res) return res;

    // Local fallback
    const code = '777888';
    return {
      message: `Password reset instructions dispatched to ${contact}`,
      resetCode: code,
      note: 'Use code 777888 to reset password.'
    };
  },

  async resetPassword(contact, resetCode, newPassword) {
    const res = await this.request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ contact, resetCode, newPassword })
    });
    if (res) return res;
    return { message: 'Password has been successfully updated.' };
  },

  async getMe() {
    if (!this.getToken()) return this.syncStreak();
    const localDate = getLocalDateString();
    try {
      const serverUser = await this.request(`/auth/me?localDate=${encodeURIComponent(localDate)}`);
      if (serverUser) {
        return this.reconcileServerUser(serverUser);
      }
    } catch {}
    return this.syncStreak();
  },

  // ---------------- CURRICULUM, JOURNEYS & LESSONS (Instant Local Access) ----------------

  getActiveJourneyId() {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_JOURNEY) || 'soulwinning';
  },

  setActiveJourneyId(id) {
    if (id) localStorage.setItem(STORAGE_KEYS.ACTIVE_JOURNEY, id);
  },

  async getJourneys() {
    return ALL_JOURNEYS.map(j => ({
      id: j.id,
      title: j.title,
      shortName: j.shortName,
      category: j.category,
      description: j.description,
      icon: j.icon,
      totalUnits: j.totalUnits || (j.units ? j.units.length : 0)
    }));
  },

  async getCurriculum(journeyId = null) {
    const targetId = journeyId || this.getActiveJourneyId();
    const found = ALL_JOURNEYS.find(j => j.id === targetId) || SOULWINNING_JOURNEY;
    const units = found.units || CURRICULUM;
    const journeyMeta = {
      id: found.id,
      title: found.title,
      shortName: found.shortName,
      category: found.category,
      description: found.description,
      icon: found.icon
    };

    // Fetch server completion & verse progress to merge onto the authoritative bundled curriculum
    const serverLessonStatus = new Map();
    const serverVerseProgress = new Map();
    try {
      const res = await this.request(`/curriculum?journeyId=${encodeURIComponent(targetId)}`);
      if (res && Array.isArray(res.units)) {
        for (const u of res.units) {
          for (const l of (u.lessons || [])) {
            if (l.isCompleted || l.score != null) {
              serverLessonStatus.set(l.id, { isCompleted: !!l.isCompleted, score: l.score ?? null });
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

    // Always merge offline/local progress so completed lessons never reset or lag
    const currentUser = this.getUser();
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);

    const mergedUnits = units.map(unit => ({
      ...unit,
      lessons: (unit.lessons || []).map(lesson => {
        const completedRecord = currentUser
          ? completed.find(c => (!c.user_id || c.user_id === currentUser.id || c.user_id === currentUser.username) && c.lesson_id === lesson.id)
          : completed.find(c => c.lesson_id === lesson.id);
        const serverRecord = serverLessonStatus.get(lesson.id);
        const isLocallyCompleted = !!completedRecord;
        const isCompleted = !!(lesson.isCompleted || serverRecord?.isCompleted || isLocallyCompleted);
        const score = completedRecord ? completedRecord.score : (serverRecord?.score ?? lesson.score ?? null);
        return {
          ...lesson,
          isCompleted,
          score,
          verses: (lesson.verses || []).map(verse => {
            const p = currentUser ? progress.find(item => item.verse_id === verse.id) : null;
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
    const user = this.getUser();
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    return completed.some(
      c => c.lesson_id === lessonId && (!user || !c.user_id || c.user_id === 'local' || c.user_id === user.id || c.user_id === user.username)
    );
  },

  async completeLesson(lessonId, score, verseResults, options = {}) {
    let user = this.getUser();
    const localDate = getLocalDateString();

    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const existingIdx = completed.findIndex(
      c => c.lesson_id === lessonId && (!user || !c.user_id || c.user_id === 'local' || c.user_id === user.id || c.user_id === user.username)
    );
    const wasAlreadyCompleted =
      typeof options.wasAlreadyCompleted === 'boolean'
        ? options.wasAlreadyCompleted
        : existingIdx >= 0;
    const isFirstLessonOfDay =
      typeof options.isFirstLessonOfDay === 'boolean'
        ? options.isFirstLessonOfDay
        : this.getLessonsCompletedToday(localDate) === 0;

    const isSectionFinal = !!(options.isSectionFinal || options.isUnitCompletion);
    const reward = calculateLessonRewards({
      isFirstLessonOfDay,
      wasAlreadyCompleted,
      elapsedSeconds: options.elapsedSeconds,
      accuracy: score,
      isUnitCompletion: isSectionFinal,
      isSectionFinal
    });

    const xpBefore = user ? (user.xp || 0) : 0;
    const coinsBefore = user ? getCoinsValue(user) : 0;
    const elapsedSec =
      typeof options.elapsedSeconds === 'number' && options.elapsedSeconds > 0
        ? Math.round(options.elapsedSeconds)
        : 0;

    // 1. Instantly record locally so progress, XP, coins, study time, accuracy, and streak update in real time
    if (existingIdx >= 0) {
      completed[existingIdx].score = Math.max(completed[existingIdx].score, score);
      completed[existingIdx].elapsed_seconds = (completed[existingIdx].elapsed_seconds || 0) + elapsedSec;
      completed[existingIdx].completed_at = new Date().toISOString();
    } else {
      completed.push({
        id: Date.now(),
        user_id: user ? user.id : 'local',
        lesson_id: lessonId,
        score,
        elapsed_seconds: elapsedSec,
        completed_at: new Date().toISOString()
      });
    }
    setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);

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
        let p = progress.find(item => item.verse_id === vr.verseId);
        if (!p) {
          p = {
            id: Date.now() + Math.random(),
            user_id: user ? user.id : 'local',
            verse_id: vr.verseId,
            times_correct: vr.isCorrect ? 1 : 0,
            times_incorrect: vr.isCorrect ? 0 : 1,
            needs_review: !vr.isCorrect,
            days_learned: 1
          };
          progress.push(p);
        } else {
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
        user = enrichUserWithLocalStats(user);
        setLocalData(STORAGE_KEYS.USER, user);
        syncUserToOfflineDb(user);
      }
    }

    // 2. Sync to cloud server in background
    try {
      const res = await this.request('/lessons/complete', {
        method: 'POST',
        body: JSON.stringify({
          lessonId,
          score,
          verseResults,
          localDate,
          elapsedSeconds: options.elapsedSeconds,
          isUnitCompletion: isSectionFinal,
          isSectionFinal,
          wasAlreadyCompleted,
          isFirstLessonOfDay
        })
      });
      if (res && res.user && user) {
        const reconciled = this.reconcileServerUser({ ...user, ...res.user });
        return {
          ...res,
          reward,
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
      xpBefore,
      xpAfter,
      coinsBefore,
      coinsAfter,
      user: user || null
    };
  },

  async getReviewDeck() {
    try {
      const res = await this.request('/progress/review-deck');
      if (res && res.weakVerses) return res;
    } catch {}

    // Offline Failover
    const user = this.getUser();
    if (!user) return { weakVerses: [], totalCount: 0 };

    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
    const weakVerseIds = progress
      .filter(p => p.user_id === user.id && p.needs_review)
      .map(p => p.verse_id);

    const weakVerses = ALL_VERSES.filter(v => weakVerseIds.includes(v.id)).map(v => {
      const p = progress.find(item => item.verse_id === v.id);
      return {
        ...v,
        timesCorrect: p ? p.times_correct : 0,
        timesIncorrect: p ? p.times_incorrect : 0,
        daysLearned: p ? p.days_learned : 1
      };
    });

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
    } catch {}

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
      const nextCoins = getCoinsValue(user) + 5;
      user.coins = nextCoins;
      user.gems = nextCoins;
      user.xp = (user.xp || 0) + 30;
      this.setUser(user);
      syncUserToOfflineDb(user);
    }

    return { message: 'Scripture response saved! +30 XP & +5 Coins awarded!', submission: newEntry };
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
          return {
            ...res,
            coins: getCoinsValue(res),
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
      const userProg = progress.filter(p => p.user_id === currUser.id || !p.user_id);
      const userComp = completed.filter(c => c.user_id === currUser.id || !c.user_id);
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

    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    const match = offlineUsers.find(u => u.username && u.username.toLowerCase() === trimmed.toLowerCase());
    if (match) {
      const coins = getCoinsValue(match);
      return {
        id: match.id,
        username: match.username,
        streak: match.streak || 0,
        longest_streak: match.longest_streak || match.streak || 0,
        xp: match.xp || 0,
        coins,
        gems: coins,
        total_time_seconds: match.total_time_seconds || 0,
        levels_passed: match.levels_passed || 0,
        avg_accuracy: match.avg_accuracy || 0,
        verses_practiced: match.verses_practiced || 0,
        verses_mastered: match.verses_mastered || 0,
        duel_wins: match.duel_wins || 0,
        totalVersesPracticed: match.verses_practiced || 0,
        masteredVerses: match.verses_mastered || 0,
        badges: []
      };
    }

    throw new Error('User not found');
  },

  async searchUsers(q) {
    const trimmed = (q || '').trim();
    if (!trimmed) return [];

    try {
      const res = await this.request(`/users/search?q=${encodeURIComponent(trimmed)}`);
      if (res && Array.isArray(res) && res.length > 0) return res;
    } catch {}

    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    const curr = this.getUser();
    return offlineUsers
      .filter(u => (!curr || u.username.toLowerCase() !== curr.username.toLowerCase()) && u.username.toLowerCase().includes(trimmed.toLowerCase()))
      .map(u => ({ id: u.id, username: u.username, streak: u.streak || 0, xp: u.xp || 0, gems: u.gems || 0 }));
  },

  // ---------------- FRIENDS & 1v1 CHALLENGES ----------------

  async getFriends() {
    let serverFriends = [];
    try {
      const res = await this.request('/friends');
      if (res && Array.isArray(res)) {
        serverFriends = res.map(f => ({ ...f, coins: getCoinsValue(f) }));
      }
    } catch {}

    const localFriends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);

    const combined = [...serverFriends];
    for (const lf of localFriends) {
      if (!combined.some(f =>
        (f.id && lf.id && f.id === lf.id) ||
        (f.username && lf.username && f.username.toLowerCase() === lf.username.toLowerCase())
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

    const friends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
    let existing = friends.find(f => f.username && f.username.toLowerCase() === trimmed.toLowerCase());

    if (!existing) {
      existing = {
        id: Date.now(),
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
      setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
    }

    try {
      const res = await this.request('/friends/add', {
        method: 'POST',
        body: JSON.stringify({ friendUsername: trimmed })
      });
      if (res && res.friend) {
        Object.assign(existing, res.friend, { coins: getCoinsValue(res.friend) });
        setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
        return res;
      }
    } catch (err) {
      console.log('Server friend add error, local friend preserved:', err);
    }

    return { message: `Added ${trimmed} as a friend!`, friend: existing };
  },

  async getChallenges(username = null) {
    const uname = username || (this.getUser() ? this.getUser().username : '');
    try {
      const endpoint = uname ? `/challenges?username=${encodeURIComponent(uname)}` : '/challenges';
      const res = await this.request(endpoint);
      if (res && Array.isArray(res)) return res;
    } catch {}
    return getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);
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
    } catch {}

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
    try {
      const res = await this.request(`/challenges/${challengeId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action })
      });
      if (res) return res;
    } catch {}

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
    let user = this.recordDailyActivity(localDate) || this.getUser();
    if (user) {
      const nextAccCount = (user.accuracy_count || 0) + 1;
      const nextAccSum = (user.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
      user = enrichUserWithLocalStats({
        ...user,
        xp: (user.xp || 0) + 10,
        total_time_seconds: (user.total_time_seconds || 0) + safeTime,
        accuracy_sum: nextAccSum,
        accuracy_count: nextAccCount,
        avg_accuracy: Math.round(nextAccSum / nextAccCount)
      });
      setLocalData(STORAGE_KEYS.USER, user);
      syncUserToOfflineDb(user);
    }
    const username = user ? user.username : '';
    try {
      const res = await this.request(`/challenges/${challengeId}/complete`, {
        method: 'POST',
        body: JSON.stringify({ score, timeSeconds: safeTime, username, localDate })
      });
      if (res) return res;
    } catch {}

    const challenges = getLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, []);
    const ch = challenges.find(c => c.id === challengeId);
    if (ch) {
      const isChallenger = ch.challenger_username === username;
      if (isChallenger) {
        ch.challenger_score = score;
        ch.challenger_time = timeSeconds;
      } else {
        ch.opponent_score = score;
        ch.opponent_time = timeSeconds;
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
          ch.winner_username = (ch.challenger_time || 999) <= (ch.opponent_time || 999) 
            ? ch.challenger_username 
            : ch.opponent_username;
        }
      }
      setLocalData(STORAGE_KEYS.OFFLINE_CHALLENGES, challenges);
    }
    return { message: 'Challenge completed!', challenge: ch };
  }
};
