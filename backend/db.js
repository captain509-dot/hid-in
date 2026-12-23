import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const defaultData = {
  users: [],
  user_progress: [],
  completed_lessons: [],
  friends: [],
  challenges: [],
  submitted_responses: [],
  reset_tokens: [],
  device_transfers: [],
  custom_courses: []
};

function normalizeDbData(parsed) {
  const base = parsed && typeof parsed === 'object' ? parsed : {};
  return {
    users: Array.isArray(base.users) ? base.users : [],
    user_progress: Array.isArray(base.user_progress) ? base.user_progress : [],
    completed_lessons: Array.isArray(base.completed_lessons) ? base.completed_lessons : [],
    friends: Array.isArray(base.friends) ? base.friends : [],
    challenges: Array.isArray(base.challenges) ? base.challenges : [],
    submitted_responses: Array.isArray(base.submitted_responses) ? base.submitted_responses : [],
    reset_tokens: Array.isArray(base.reset_tokens) ? base.reset_tokens : [],
    device_transfers: Array.isArray(base.device_transfers) ? base.device_transfers : [],
    custom_courses: Array.isArray(base.custom_courses) ? base.custom_courses : []
  };
}

let pgPool = null;
let stateCache = null;
let storageMode = 'ephemeral-json';
let storageReady = false;
let lastPersistedAt = null;
let lastStorageError = null;
let persistChain = Promise.resolve();

function readLocalFileDb() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      const fresh = normalizeDbData(defaultData);
      fs.writeFileSync(DB_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
      return fresh;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return normalizeDbData(JSON.parse(raw));
  } catch (err) {
    console.error('Error reading database file, resetting to default:', err);
    return normalizeDbData(defaultData);
  }
}

function writeLocalFileDb(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing database file:', err);
  }
}

function loadEnvFilesIfNeeded() {
  if (process.env.DATABASE_URL) return;
  const candidateFiles = [
    path.join(__dirname, '.env.local'),
    path.join(__dirname, '.env'),
    path.join(__dirname, '..', '.env.local'),
    path.join(__dirname, '..', '.env')
  ];
  for (const filePath of candidateFiles) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && !(key in process.env)) {
          process.env[key] = val;
        }
      }
      if (process.env.DATABASE_URL) return;
    } catch {}
  }
}

async function initDatabase() {
  loadEnvFilesIfNeeded();
  const connStr = (process.env.DATABASE_URL || '').trim();
  const localSeed = readLocalFileDb();

  if (!connStr) {
    stateCache = localSeed;
    storageMode = 'ephemeral-json';
    storageReady = true;
    console.log('[DB] Using local JSON storage (set DATABASE_URL for permanent PostgreSQL persistence).');
    return;
  }

  try {
    const isLocalHost =
      connStr.includes('localhost') ||
      connStr.includes('127.0.0.1') ||
      connStr.includes('sslmode=disable');

    pgPool = new Pool({
      connectionString: connStr,
      ssl: isLocalHost ? false : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000
    });

    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS app_state (
        id INTEGER PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existing = await pgPool.query('SELECT data, updated_at FROM app_state WHERE id = 1');
    if (existing.rows.length > 0 && existing.rows[0].data) {
      stateCache = normalizeDbData(existing.rows[0].data);
      lastPersistedAt = existing.rows[0].updated_at ? new Date(existing.rows[0].updated_at).toISOString() : new Date().toISOString();
      writeLocalFileDb(stateCache);
      console.log(`[DB] Connected to PostgreSQL — loaded ${stateCache.users.length} account(s).`);
    } else {
      stateCache = localSeed;
      await pgPool.query(
        'INSERT INTO app_state (id, data, updated_at) VALUES (1, $1::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
        [JSON.stringify(stateCache)]
      );
      lastPersistedAt = new Date().toISOString();
      console.log(`[DB] Connected to PostgreSQL — initialized with ${stateCache.users.length} seed account(s).`);
    }

    storageMode = 'postgres';
    storageReady = true;
    lastStorageError = null;
  } catch (err) {
    console.error('[DB] PostgreSQL initialization failed, falling back to local JSON:', err.message);
    lastStorageError = err.message;
    pgPool = null;
    stateCache = localSeed;
    storageMode = 'ephemeral-json';
    storageReady = true;
  }
}

function readDb() {
  if (pgPool && stateCache) {
    return stateCache;
  }
  const loaded = readLocalFileDb();
  stateCache = loaded;
  return loaded;
}

function writeDb(data) {
  const normalized = normalizeDbData(data);
  stateCache = normalized;
  writeLocalFileDb(normalized);

  if (pgPool) {
    const snapshot = JSON.stringify(normalized);
    persistChain = persistChain
      .then(async () => {
        await pgPool.query(
          'INSERT INTO app_state (id, data, updated_at) VALUES (1, $1::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
          [snapshot]
        );
        lastPersistedAt = new Date().toISOString();
        lastStorageError = null;
      })
      .catch((err) => {
        console.error('[DB] Error persisting to PostgreSQL:', err.message);
        lastStorageError = err.message;
      });
  } else {
    lastPersistedAt = new Date().toISOString();
  }
}

async function flushDatabase() {
  try {
    await persistChain;
  } catch {}
}

function getStorageInfo() {
  const data = readDb();
  return {
    mode: storageMode,
    persistent: storageMode === 'postgres',
    ready: storageReady,
    usersCount: Array.isArray(data.users) ? data.users.length : 0,
    lastPersistedAt,
    lastError: lastStorageError
  };
}

const STREAK_KEEP_COST = 100;
const DAILY_STUDY_GOAL_SECONDS = 600;
const DAILY_STUDY_GOAL_BONUS_XP = 25;
const DAILY_LESSON_MILESTONE_STEP = 3;
const DAILY_THREE_LESSON_BONUS_XP = 20;

const DUEL_REWARDS = {
  PARTICIPATION_XP: 15,
  PARTICIPATION_COINS: 4,
  WINNER_BONUS_XP: 25,
  WINNER_BONUS_COINS: 10,
  TIE_BONUS_XP: 15,
  TIE_BONUS_COINS: 6,
  LOSER_BONUS_XP: 10,
  LOSER_BONUS_COINS: 4
};

const RESPONSE_SUBMISSION_XP = 30;
const RESPONSE_SUBMISSION_COINS = 10;

function formatStudyTime(totalSeconds = 0) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function getEffectiveDate(localDate) {
  if (typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate.trim())) {
    return localDate.trim();
  }
  return new Date().toISOString().split('T')[0];
}

function getYesterdayDate(dateStr) {
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return getEffectiveDate();
  const prev = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}-${String(prev.getUTCDate()).padStart(2, '0')}`;
}

function normalizeIsoToDate(val) {
  if (!val || typeof val !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

function getUserCoins(user) {
  if (!user) return 0;
  if (typeof user.coins === 'number') return user.coins;
  if (typeof user.gems === 'number') return user.gems;
  return 0;
}

function calculateLessonRewards({
  isFirstLessonOfDay = false,
  wasAlreadyCompleted = false,
  elapsedSeconds = 60,
  accuracy = 100,
  isUnitCompletion = false,
  isSectionFinal = false,
  isPassed = true,
  hitDailyTenMinBonus = false,
  hitThreeLessonBonus = false,
  lessonsTodayCount = 0
} = {}) {
  const sectionFinal = !!(isSectionFinal || isUnitCompletion);

  // XP (accumulates forever to rank vs Friends — awarded whether passed or failed)
  let baseXp = 5;
  let baseLabel = isPassed ? 'Lesson Complete' : 'Lesson Effort & Practice';
  if (wasAlreadyCompleted && isPassed) {
    baseXp = 3;
    baseLabel = 'Lesson Replay';
  } else if (isFirstLessonOfDay) {
    baseXp = 10;
    baseLabel = 'First Lesson Today';
  }

  // More points the longer the user actively studies with app open & screen on (+1 XP / 20s, cap +45 XP)
  const safeSec = typeof elapsedSeconds === 'number' && elapsedSeconds > 0 ? Math.round(elapsedSeconds) : 0;
  const studyTimeBonus = Math.min(45, Math.floor(safeSec / 20));
  const studyTimeLabel = studyTimeBonus > 0 ? `Study Time Bonus (${formatStudyTime(safeSec)})` : null;

  let accuracyBonus = 0;
  let accuracyLabel = null;
  const safeAcc = typeof accuracy === 'number' ? accuracy : 0;
  if (safeAcc >= 100) {
    accuracyBonus = 10;
    accuracyLabel = 'Perfect 100% Accuracy';
  } else if (safeAcc >= 90) {
    accuracyBonus = 5;
    accuracyLabel = '90%+ Accuracy Bonus';
  } else if (safeAcc >= 80) {
    accuracyBonus = 3;
    accuracyLabel = '80%+ Accuracy Bonus';
  }

  const subtotal = baseXp + studyTimeBonus + accuracyBonus;
  const earnedUnitMultiplier = !!(sectionFinal && isPassed);
  const multiplier = earnedUnitMultiplier ? 2 : 1;
  const unitPrizeBonus = earnedUnitMultiplier ? subtotal : 0;

  const dailyStudyTimeBonus = hitDailyTenMinBonus ? DAILY_STUDY_GOAL_BONUS_XP : 0;
  const dailyStudyTimeLabel = hitDailyTenMinBonus ? '10-Min Daily Study Bonus' : null;

  const threeLessonBonus = hitThreeLessonBonus ? DAILY_THREE_LESSON_BONUS_XP : 0;
  const threeLessonLabel = hitThreeLessonBonus
    ? `3-Lesson Daily Bonus${lessonsTodayCount > 0 ? ` (${lessonsTodayCount} Today)` : ''}`
    : null;

  const totalXp = subtotal * multiplier + dailyStudyTimeBonus + threeLessonBonus;

  // Coins (DOUBLED: 2 per lesson, 10 for first of day, 20 for final in section when passed, 30 if both)
  const earnedSectionFinalCoins = !!(sectionFinal && isPassed);
  const firstOfDayCoins = isFirstLessonOfDay ? 10 : 0;
  const sectionFinalCoins = earnedSectionFinalCoins ? 20 : 0;
  const specialSum = firstOfDayCoins + sectionFinalCoins;
  const totalCoins = specialSum > 0 ? specialSum : 2;

  let coinLabel = isPassed ? 'Lesson Completed' : 'Lesson Effort Reward';
  if (isFirstLessonOfDay && earnedSectionFinalCoins) {
    coinLabel = 'First Lesson Today + Section Final';
  } else if (earnedSectionFinalCoins) {
    coinLabel = 'Section Final Lesson';
  } else if (isFirstLessonOfDay) {
    coinLabel = 'First Lesson Today';
  }

  return {
    baseXp,
    baseLabel,
    studyTimeBonus,
    studyTimeLabel,
    speedBonus: 0,
    speedLabel: null,
    accuracyBonus,
    accuracyLabel,
    subtotal,
    isUnitCompletion: earnedUnitMultiplier,
    isSectionFinal: earnedSectionFinalCoins,
    multiplier,
    unitPrizeBonus,
    dailyStudyTimeBonus,
    dailyStudyTimeLabel,
    threeLessonBonus,
    threeLessonLabel,
    totalXp,
    baseCoins: specialSum > 0 ? 0 : 2,
    firstOfDayCoins,
    sectionFinalCoins,
    totalCoins,
    coinLabel
  };
}

function diffCalendarDays(earlierDateStr, laterDateStr) {
  if (!earlierDateStr || !laterDateStr) return null;
  const eMatch = String(earlierDateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const lMatch = String(laterDateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!eMatch || !lMatch) return null;
  const utc1 = Date.UTC(Number(eMatch[1]), Number(eMatch[2]) - 1, Number(eMatch[3]));
  const utc2 = Date.UTC(Number(lMatch[1]), Number(lMatch[2]) - 1, Number(lMatch[3]));
  return Math.round((utc2 - utc1) / (1000 * 60 * 60 * 24));
}

function isValidLocalDate(localDate) {
  return typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate.trim());
}

function applyStreakExpiration(user, localDate) {
  if (!user) return false;
  // Never expire a user's streak using UTC server time when the client did not pass
  // their local calendar date — otherwise US users lose streaks every evening at 00:00 UTC!
  if (!isValidLocalDate(localDate)) return false;
  const today = localDate.trim();
  if (!user.last_active_date) return false;
  const diffDays = diffCalendarDays(user.last_active_date, today);
  if (diffDays !== null && diffDays > 1 && (user.streak || 0) > 0) {
    const missedDays = diffDays - 1;
    const freezes = user.streak_freezes || 0;
    if (freezes >= missedDays) {
      user.streak_freezes = freezes - missedDays;
      user.last_active_date = getYesterdayDate(today);
      user.streak_saved_date = today;
      return true;
    }
    // Preserve expired streak so user can restore it for 100 coins
    user.lost_streak = user.streak;
    user.lost_streak_date = user.last_active_date;
    user.streak = 0;
    return true;
  }
  return false;
}

function applyDailyActivity(user, localDate) {
  if (!user) return false;
  const today = getEffectiveDate(localDate);
  applyStreakExpiration(user, today);
  let changed = false;
  if (!user.last_active_date) {
    user.streak = 1;
    user.last_active_date = today;
    changed = true;
  } else {
    const diffDays = diffCalendarDays(user.last_active_date, today);
    if (diffDays === null || diffDays > 1) {
      user.streak = 1;
      user.last_active_date = today;
      changed = true;
    } else if (diffDays === 1) {
      user.streak = (user.streak || 0) + 1;
      user.last_active_date = today;
      changed = true;
    } else {
      const nextStreak = Math.max(1, user.streak || 0);
      if (user.streak !== nextStreak) {
        user.streak = nextStreak;
        changed = true;
      }
    }
  }
  user.longest_streak = Math.max(user.longest_streak || 0, user.streak || 0);
  return changed;
}

function computeUserStats(data, user) {
  if (!user) return null;
  const userLessons = data.completed_lessons.filter(c => c.user_id === user.id);
  const userProgress = data.user_progress.filter(p => p.user_id === user.id);
  const userChallenges = data.challenges.filter(
    c =>
      c.status === 'completed' &&
      (c.challenger_id === user.id ||
        c.opponent_id === user.id ||
        (user.username &&
          ((c.challenger_username && c.challenger_username.toLowerCase() === user.username.toLowerCase()) ||
            (c.opponent_username && c.opponent_username.toLowerCase() === user.username.toLowerCase()))))
  );

  const uniqueLessonsPassed = new Set(
    userLessons
      .filter(c => c.passed !== false && c.lesson_id !== 'review-session')
      .map(c => c.lesson_id)
  ).size;
  const levels_passed = Math.max(uniqueLessonsPassed, user.levels_passed || 0);

  const recordedLessonTime = userLessons.reduce(
    (sum, c) => sum + (typeof c.elapsed_seconds === 'number' && c.elapsed_seconds > 0 ? c.elapsed_seconds : 0),
    0
  );
  const total_time_seconds = Math.max(recordedLessonTime, user.total_time_seconds || 0);

  let avg_accuracy = 0;
  if ((user.accuracy_count || 0) > 0) {
    avg_accuracy = Math.round((user.accuracy_sum || 0) / user.accuracy_count);
  } else if (userLessons.length > 0) {
    const sum = userLessons.reduce((acc, c) => acc + (typeof c.score === 'number' ? c.score : 0), 0);
    avg_accuracy = Math.round(sum / userLessons.length);
  }

  const verses_practiced = userProgress.length;
  const verses_mastered = userProgress.filter(p => p.times_correct >= 3 && p.needs_review === 0).length;

  const uLower = (user.username || '').toLowerCase();
  const duelWinsComputed = userChallenges.filter(
    c => c.winner_username && c.winner_username.toLowerCase() === uLower
  ).length;
  const duel_wins = Math.max(duelWinsComputed, user.duel_wins || 0);
  const longest_streak = Math.max(user.longest_streak || 0, user.streak || 0);
  const coins = getUserCoins(user);

  return {
    id: user.id,
    username: user.username,
    streak: user.streak || 0,
    longest_streak,
    xp: user.xp || 0,
    coins,
    gems: coins, // backwards-compatible alias
    total_time_seconds,
    levels_passed,
    accuracy_sum: user.accuracy_sum || 0,
    accuracy_count: user.accuracy_count || 0,
    avg_accuracy,
    verses_practiced,
    verses_mastered,
    duel_wins,
    last_active_date: user.last_active_date || null,
    streak_freezes: user.streak_freezes || 0,
    lost_streak: user.lost_streak || 0,
    lost_streak_date: user.lost_streak_date || null,
    streak_saved_date: user.streak_saved_date || null,
    coins_updated_at: user.coins_updated_at || user.gems_updated_at || 0,
    last_synced_at: user.last_synced_at || null
  };
}

export const db = {
  init: initDatabase,
  flush: flushDatabase,
  getStorageInfo,
  get: readDb,
  save: writeDb,
  computeUserStats(user) {
    const data = readDb();
    return computeUserStats(data, user);
  },

  // User queries
  findUserByUsername(username) {
    const data = readDb();
    return data.users.find(u => u.username.toLowerCase() === username.toLowerCase());
  },

  findUserById(id) {
    const data = readDb();
    return data.users.find(u => u.id === id);
  },

  findUserByContact(contact) {
    const data = readDb();
    const q = (contact || '').trim().toLowerCase();
    if (!q) return undefined;
    return data.users.find(u => u.contact && u.contact.toLowerCase() === q);
  },

  createUser(user) {
    const data = readDb();
    const newUser = {
      id: data.users.length > 0 ? Math.max(...data.users.map(u => u.id)) + 1 : 1,
      streak: 0,
      longest_streak: 0,
      last_active_date: null,
      streak_freezes: 0,
      lost_streak: 0,
      lost_streak_date: null,
      coins: 100,
      gems: 100,
      xp: 0,
      total_time_seconds: 0,
      levels_passed: 0,
      accuracy_sum: 0,
      accuracy_count: 0,
      duel_wins: 0,
      created_at: new Date().toISOString(),
      ...user
    };
    data.users.push(newUser);
    writeDb(data);
    return newUser;
  },

  rehydrateUserFromJwt({ username, contact = '', password_hash = '' }) {
    const cleanName = (username || '').trim();
    if (!cleanName) return null;
    const data = readDb();
    const existing = data.users.find(u => u.username && u.username.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      let updated = false;
      if (!existing.password_hash && password_hash) {
        existing.password_hash = password_hash;
        updated = true;
      }
      if (!existing.contact && contact && contact.trim()) {
        existing.contact = contact.trim();
        updated = true;
      }
      if (updated) writeDb(data);
      return existing;
    }
    const newUser = {
      id: data.users.length > 0 ? Math.max(...data.users.map(u => u.id)) + 1 : 1,
      username: cleanName,
      contact: (contact || '').trim(),
      password_hash: password_hash || '',
      streak: 0,
      longest_streak: 0,
      last_active_date: null,
      streak_freezes: 0,
      lost_streak: 0,
      lost_streak_date: null,
      coins: 100,
      gems: 100,
      xp: 0,
      total_time_seconds: 0,
      levels_passed: 0,
      accuracy_sum: 0,
      accuracy_count: 0,
      duel_wins: 0,
      created_at: new Date().toISOString()
    };
    data.users.push(newUser);
    writeDb(data);
    return newUser;
  },

  syncUserStreak(userId, localDate) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return null;
    let mutated = false;
    if (typeof user.coins !== 'number') {
      user.coins = typeof user.gems === 'number' ? user.gems : 100;
      mutated = true;
    }
    if (applyStreakExpiration(user, localDate)) {
      mutated = true;
    }
    if (mutated) writeDb(data);
    return user;
  },

  repairUserStreak(userId, localDate) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return { error: 'User not found' };

    const today = getEffectiveDate(localDate);
    applyStreakExpiration(user, today);

    const lostStreak = user.lost_streak || 0;
    if (lostStreak <= 0 || lostStreak <= (user.streak || 0)) {
      return { error: 'No expired streak available to restore' };
    }
    const currentCoins = getUserCoins(user);
    if (currentCoins < STREAK_KEEP_COST) {
      return { error: `You need ${STREAK_KEEP_COST} coins to restore your streak` };
    }

    const activeToday = user.last_active_date === today && (user.streak || 0) > 0;
    user.coins = currentCoins - STREAK_KEEP_COST;
    user.gems = user.coins;
    user.streak = activeToday ? lostStreak + 1 : lostStreak;
    user.longest_streak = Math.max(user.longest_streak || 0, user.streak || 0);
    user.last_active_date = activeToday ? today : getYesterdayDate(today);
    user.lost_streak = 0;
    user.lost_streak_date = null;
    user.coins_updated_at = Date.now();
    user.gems_updated_at = user.coins_updated_at;

    writeDb(data);
    return { user };
  },

  buyStreakFreeze(userId) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return { error: 'User not found' };

    const currentCoins = getUserCoins(user);
    if (currentCoins < STREAK_KEEP_COST) {
      return { error: `You need ${STREAK_KEEP_COST} coins to get a Streak Freeze` };
    }

    user.coins = currentCoins - STREAK_KEEP_COST;
    user.gems = user.coins;
    user.streak_freezes = (user.streak_freezes || 0) + 1;
    user.coins_updated_at = Date.now();
    user.gems_updated_at = user.coins_updated_at;

    writeDb(data);
    return { user };
  },

  dismissLostStreak(userId) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return null;
    user.lost_streak = 0;
    user.lost_streak_date = null;
    writeDb(data);
    return user;
  },

  updateUser(id, updates) {
    const data = readDb();
    const idx = data.users.findIndex(u => u.id === id);
    if (idx !== -1) {
      data.users[idx] = { ...data.users[idx], ...updates };
      writeDb(data);
      return data.users[idx];
    }
    return null;
  },

  // Merge higher client-side stats, completed lessons, and verse progress into the cloud DB
  // so other accounts on other devices always see up-to-date stats, streaks, XP, and progress.
  syncClientStats(userId, payload = {}) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return null;

    const stats = payload.stats || {};
    const localDate = getEffectiveDate(payload.localDate);
    let changed = false;

    const numMax = (field, incoming) => {
      if (typeof incoming === 'number' && Number.isFinite(incoming) && incoming > (user[field] || 0)) {
        user[field] = incoming;
        changed = true;
      }
    };

    numMax('xp', stats.xp);
    numMax('longest_streak', Math.max(stats.longest_streak || 0, stats.streak || 0));
    numMax('total_time_seconds', stats.total_time_seconds);
    numMax('levels_passed', stats.levels_passed);
    numMax('duel_wins', stats.duel_wins);

    if (typeof stats.accuracy_count === 'number' && stats.accuracy_count > (user.accuracy_count || 0)) {
      user.accuracy_count = stats.accuracy_count;
      user.accuracy_sum = typeof stats.accuracy_sum === 'number'
        ? Math.max(user.accuracy_sum || 0, stats.accuracy_sum)
        : (user.accuracy_sum || 0);
      changed = true;
    }

    // Preserve active streak if client's streak is valid for today/yesterday and higher or newer
    if (typeof stats.streak === 'number' && stats.streak > 0) {
      const clientLast = normalizeIsoToDate(stats.last_active_date) || localDate;
      const clientGap = diffCalendarDays(clientLast, localDate);
      const serverLast = normalizeIsoToDate(user.last_active_date);
      const serverGap = diffCalendarDays(serverLast, localDate);
      const clientValid = clientGap !== null && clientGap <= 1;
      const serverValid = serverGap !== null && serverGap <= 1;

      if (clientValid && (!serverValid || stats.streak > (user.streak || 0) || (clientLast > (serverLast || '')))) {
        user.streak = Math.max(user.streak || 0, stats.streak);
        user.last_active_date = clientLast;
        user.longest_streak = Math.max(user.longest_streak || 0, user.streak);
        if (user.streak > 0 && (user.lost_streak || 0) > 0) {
          user.lost_streak = 0;
          user.lost_streak_date = null;
        }
        changed = true;
      }
    }

    // Respect genuinely newer coin / streak freeze timestamp without inflating timestamp with Date.now()
    // (Inflating with Date.now() would let a stale device overwrite a newer device's coins!)
    const incomingCoins = typeof stats.coins === 'number' ? stats.coins : stats.gems;
    const incomingTs = Number(stats.coins_updated_at || stats.gems_updated_at || 0);
    const serverTs = Number(user.coins_updated_at || user.gems_updated_at || 0);
    if (typeof incomingCoins === 'number' && Number.isFinite(incomingCoins)) {
      const incomingIsNewer = incomingTs > 0 && incomingTs > serverTs;
      const serverUnstampedHigher = serverTs === 0 && incomingCoins > getUserCoins(user);
      if (incomingIsNewer || serverUnstampedHigher) {
        user.coins = incomingCoins;
        user.gems = incomingCoins;
        if (incomingTs > 0) {
          user.coins_updated_at = incomingTs;
          user.gems_updated_at = incomingTs;
        }
        if (typeof stats.streak_freezes === 'number') {
          user.streak_freezes = incomingIsNewer
            ? Math.max(0, stats.streak_freezes)
            : Math.max(user.streak_freezes || 0, stats.streak_freezes);
        }
        changed = true;
      }
    }
    if (
      typeof stats.streak_freezes === 'number' &&
      stats.streak_freezes > (user.streak_freezes || 0) &&
      incomingTs >= serverTs
    ) {
      user.streak_freezes = stats.streak_freezes;
      changed = true;
    }

    // Merge daily study time map (taking max seconds & claimed flag per date)
    if (payload.dailyStudyTime && typeof payload.dailyStudyTime === 'object') {
      if (!user.daily_study_time || typeof user.daily_study_time !== 'object') {
        user.daily_study_time = {};
      }
      for (const [dateKey, rec] of Object.entries(payload.dailyStudyTime)) {
        if (!isValidLocalDate(dateKey) || !rec || typeof rec !== 'object') continue;
        const prev = user.daily_study_time[dateKey] || { seconds: 0, tenMinBonusClaimed: false };
        const nextSec = Math.max(prev.seconds || 0, Math.round(Number(rec.seconds) || 0));
        const nextClaimed = !!(prev.tenMinBonusClaimed || rec.tenMinBonusClaimed);
        if (nextSec !== prev.seconds || nextClaimed !== prev.tenMinBonusClaimed) {
          user.daily_study_time[dateKey] = { seconds: nextSec, tenMinBonusClaimed: nextClaimed };
          changed = true;
        }
      }
    }

    // Merge completed lessons missing from server
    if (Array.isArray(payload.completedLessons) && payload.completedLessons.length > 0) {
      let nextLessonRowId = data.completed_lessons.length > 0
        ? Math.max(...data.completed_lessons.map(c => c.id || 0)) + 1
        : 1;
      for (const item of payload.completedLessons) {
        if (!item || !item.lesson_id) continue;
        const existing = data.completed_lessons.find(
          c => c.user_id === userId && c.lesson_id === item.lesson_id
        );
        if (!existing) {
          data.completed_lessons.push({
            id: nextLessonRowId++,
            user_id: userId,
            lesson_id: item.lesson_id,
            score: typeof item.score === 'number' ? item.score : 100,
            passed: item.passed !== false,
            passed_by_attempts: !!(item.passed_by_attempts || item.passedByAttempts),
            elapsed_seconds: typeof item.elapsed_seconds === 'number' ? item.elapsed_seconds : 0,
            local_date: normalizeIsoToDate(item.completed_at) || localDate,
            completed_at: item.completed_at || new Date().toISOString()
          });
          changed = true;
        } else {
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
      const uniqueIds = new Set(
        data.completed_lessons
          .filter(c => c.user_id === userId && c.passed !== false && c.lesson_id !== 'review-session')
          .map(c => c.lesson_id)
      );
      if (uniqueIds.size > (user.levels_passed || 0)) {
        user.levels_passed = uniqueIds.size;
        changed = true;
      }
    }

    // Merge verse progress missing from server
    if (Array.isArray(payload.verseProgress) && payload.verseProgress.length > 0) {
      let nextProgId = data.user_progress.length > 0
        ? Math.max(...data.user_progress.map(p => p.id || 0)) + 1
        : 1;
      for (const vp of payload.verseProgress) {
        if (!vp || !vp.verse_id) continue;
        const existing = data.user_progress.find(
          p => p.user_id === userId && p.verse_id === vp.verse_id
        );
        if (!existing) {
          data.user_progress.push({
            id: nextProgId++,
            user_id: userId,
            verse_id: vp.verse_id,
            first_learned_date: localDate,
            last_reviewed_date: localDate,
            times_correct: vp.times_correct || 1,
            times_incorrect: vp.times_incorrect || 0,
            needs_review: vp.needs_review ? 1 : 0,
            days_learned: vp.days_learned || 1
          });
          changed = true;
        } else {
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
          if (vp.needs_review === false && existing.needs_review === 1 && (existing.times_correct || 0) >= 3) {
            existing.needs_review = 0;
            changed = true;
          }
        }
      }
    }

    // Restore friendships if friend usernames are provided and exist on server
    if (Array.isArray(payload.friendUsernames) && payload.friendUsernames.length > 0) {
      let nextFriendId = data.friends.length > 0 ? Math.max(...data.friends.map(f => f.id || 0)) + 1 : 1;
      for (const fname of payload.friendUsernames) {
        if (!fname || typeof fname !== 'string') continue;
        const target = data.users.find(u => u.username && u.username.toLowerCase() === fname.trim().toLowerCase());
        if (!target || target.id === userId) continue;
        const exists = data.friends.some(
          f => (f.user_id === userId && f.friend_id === target.id) || (f.user_id === target.id && f.friend_id === userId)
        );
        if (!exists) {
          data.friends.push({
            id: nextFriendId++,
            user_id: userId,
            friend_id: target.id,
            created_at: new Date().toISOString()
          });
          changed = true;
        }
      }
    }

    // Merge user's custom courses (by course id + latest updatedAt/deletedAt timestamp)
    if (Array.isArray(payload.customCourses) && payload.customCourses.length > 0) {
      if (!Array.isArray(data.custom_courses)) data.custom_courses = [];
      for (const incoming of payload.customCourses) {
        if (!incoming || !incoming.id || typeof incoming.id !== 'string') continue;
        const existingIdx = data.custom_courses.findIndex(
          c => c.user_id === userId && c.id === incoming.id
        );
        const incomingTs = Date.parse(incoming.deletedAt || incoming.updatedAt || incoming.createdAt || '') || 0;
        const normalizedCourse = {
          id: incoming.id,
          user_id: userId,
          title: String(incoming.title || 'Custom Course').slice(0, 120),
          selectedVerses: Array.isArray(incoming.selectedVerses) ? incoming.selectedVerses : [],
          includeLearned: !!incoming.includeLearned,
          learnedVerses: Array.isArray(incoming.learnedVerses) ? incoming.learnedVerses : [],
          includeHard: !!incoming.includeHard,
          hardVerses: Array.isArray(incoming.hardVerses) ? incoming.hardVerses : [],
          createdAt: incoming.createdAt || new Date().toISOString(),
          updatedAt: incoming.updatedAt || new Date().toISOString(),
          deletedAt: incoming.deletedAt || null
        };
        if (existingIdx < 0) {
          data.custom_courses.push(normalizedCourse);
          changed = true;
        } else {
          const existing = data.custom_courses[existingIdx];
          const existingTs = Date.parse(existing.deletedAt || existing.updatedAt || existing.createdAt || '') || 0;
          if (incomingTs > existingTs) {
            data.custom_courses[existingIdx] = normalizedCourse;
            changed = true;
          }
        }
      }
    }

    if (changed) {
      user.last_synced_at = new Date().toISOString();
      writeDb(data);
    }
    return computeUserStats(data, user);
  },

  getUserCustomCourses(userId) {
    const data = readDb();
    if (!Array.isArray(data.custom_courses)) return [];
    return data.custom_courses.filter(c => c.user_id === userId);
  },

  searchUsers(query, excludeUserId) {
    const data = readDb();
    const q = query.toLowerCase();
    return data.users
      .filter(u => u.id !== excludeUserId && u.username.toLowerCase().includes(q))
      .map(u => computeUserStats(data, u));
  },

  // User Progress
  getUserProgress(userId) {
    const data = readDb();
    return data.user_progress.filter(p => p.user_id === userId);
  },

  recordVerseResult(userId, verseId, isCorrect, localDate) {
    const data = readDb();
    const today = getEffectiveDate(localDate);
    let record = data.user_progress.find(p => p.user_id === userId && p.verse_id === verseId);

    if (!record) {
      record = {
        id: data.user_progress.length > 0 ? Math.max(...data.user_progress.map(p => p.id)) + 1 : 1,
        user_id: userId,
        verse_id: verseId,
        first_learned_date: today,
        last_reviewed_date: today,
        times_correct: isCorrect ? 1 : 0,
        times_incorrect: isCorrect ? 0 : 1,
        needs_review: isCorrect ? 0 : 1,
        days_learned: 1
      };
      data.user_progress.push(record);
    } else {
      record.last_reviewed_date = today;
      if (isCorrect) {
        record.times_correct += 1;
        if (record.times_correct >= 3 && record.times_correct > record.times_incorrect * 2) {
          record.needs_review = 0;
        }
      } else {
        record.times_incorrect += 1;
        record.needs_review = 1;
      }

      const diffDays = Math.max(1, (diffCalendarDays(record.first_learned_date, today) || 0) + 1);
      record.days_learned = diffDays;
    }

    writeDb(data);
    return record;
  },

  // Completed Lessons
  recordCompletedLesson(userId, lessonId, score, localDate, options = {}) {
    const data = readDb();
    const today = getEffectiveDate(localDate);
    const isPassed = options.isPassed !== false;
    const passedByAttempts = !!options.passedByAttempts;
    const isReviewLesson = !!(options.isReviewLesson || lessonId === 'review-session');

    const userCompleted = data.completed_lessons.filter(c => c.user_id === userId);
    const wasAlreadyCompleted = isReviewLesson
      ? false
      : typeof options.wasAlreadyCompleted === 'boolean'
        ? options.wasAlreadyCompleted
        : userCompleted.some(c => c.lesson_id === lessonId && c.passed !== false);

    const completedTodayCount = userCompleted.filter(
      c => (c.local_date || normalizeIsoToDate(c.completed_at)) === today
    ).length;
    const isFirstLessonOfDay =
      typeof options.isFirstLessonOfDay === 'boolean'
        ? options.isFirstLessonOfDay
        : completedTodayCount === 0;
    const isSectionFinal = !!(options.isSectionFinal || options.isUnitCompletion);

    const elapsedSec =
      typeof options.elapsedSeconds === 'number' && options.elapsedSeconds > 0
        ? Math.round(options.elapsedSeconds)
        : 0;

    const user = data.users.find(u => u.id === userId);
    let hitDailyTenMinBonus = typeof options.hitDailyTenMinBonus === 'boolean' ? options.hitDailyTenMinBonus : false;
    if (user) {
      if (!user.daily_study_time || typeof user.daily_study_time !== 'object') {
        user.daily_study_time = {};
      }
      const prevDay = user.daily_study_time[today] || { seconds: 0, tenMinBonusClaimed: false };
      const nextSeconds = (prevDay.seconds || 0) + elapsedSec;
      if (typeof options.hitDailyTenMinBonus !== 'boolean') {
        hitDailyTenMinBonus = !prevDay.tenMinBonusClaimed && nextSeconds >= DAILY_STUDY_GOAL_SECONDS;
      }
      user.daily_study_time[today] = {
        seconds: nextSeconds,
        tenMinBonusClaimed: !!(prevDay.tenMinBonusClaimed || hitDailyTenMinBonus)
      };
    }

    const lessonsTodayCount =
      typeof options.lessonsTodayCount === 'number' && options.lessonsTodayCount > 0
        ? options.lessonsTodayCount
        : completedTodayCount + 1;
    const hitThreeLessonBonus =
      typeof options.hitThreeLessonBonus === 'boolean'
        ? options.hitThreeLessonBonus
        : (lessonsTodayCount > 0 && lessonsTodayCount % DAILY_LESSON_MILESTONE_STEP === 0);

    const reward = calculateLessonRewards({
      isFirstLessonOfDay,
      wasAlreadyCompleted,
      elapsedSeconds: elapsedSec,
      accuracy: score,
      isUnitCompletion: sectionFinalFlag(options),
      isSectionFinal,
      isPassed,
      hitDailyTenMinBonus,
      hitThreeLessonBonus,
      lessonsTodayCount
    });

    const entry = {
      id: data.completed_lessons.length > 0 ? Math.max(...data.completed_lessons.map(c => c.id)) + 1 : 1,
      user_id: userId,
      lesson_id: lessonId,
      score,
      passed: isPassed,
      passed_by_attempts: passedByAttempts,
      elapsed_seconds: elapsedSec,
      xp_earned: reward.totalXp,
      coins_earned: reward.totalCoins,
      local_date: today,
      completed_at: new Date().toISOString()
    };
    data.completed_lessons.push(entry);

    const xpBefore = user ? (user.xp || 0) : 0;
    const coinsBefore = user ? getUserCoins(user) : 0;

    if (user) {
      applyDailyActivity(user, localDate);
      user.xp = xpBefore + reward.totalXp;
      user.coins = coinsBefore + reward.totalCoins;
      user.gems = user.coins;
      user.coins_updated_at = Date.now();
      user.gems_updated_at = user.coins_updated_at;
      user.total_time_seconds = (user.total_time_seconds || 0) + elapsedSec;
      user.accuracy_sum = (user.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
      user.accuracy_count = (user.accuracy_count || 0) + 1;
      const uniqueIds = new Set(
        data.completed_lessons
          .filter(c => c.user_id === userId && c.passed !== false && c.lesson_id !== 'review-session')
          .map(c => c.lesson_id)
      );
      user.levels_passed = Math.max(user.levels_passed || 0, uniqueIds.size);
    }

    writeDb(data);
    const userStats = user ? computeUserStats(data, user) : null;
    return {
      entry,
      user: userStats || user,
      reward,
      xpBefore,
      xpAfter: user ? user.xp : xpBefore + reward.totalXp,
      coinsBefore,
      coinsAfter: user ? user.coins : coinsBefore + reward.totalCoins
    };
  },

  passUnitExamByAttempts(userId, lessonId, score = 0, localDate) {
    const data = readDb();
    const today = getEffectiveDate(localDate);
    const existing = data.completed_lessons.find(
      c => c.user_id === userId && c.lesson_id === lessonId
    );
    if (existing) {
      existing.passed = true;
      existing.passed_by_attempts = true;
      existing.score = Math.max(existing.score || 0, typeof score === 'number' ? score : 0);
      existing.completed_at = new Date().toISOString();
    } else {
      data.completed_lessons.push({
        id: data.completed_lessons.length > 0 ? Math.max(...data.completed_lessons.map(c => c.id)) + 1 : 1,
        user_id: userId,
        lesson_id: lessonId,
        score: typeof score === 'number' ? score : 0,
        passed: true,
        passed_by_attempts: true,
        elapsed_seconds: 0,
        xp_earned: 0,
        coins_earned: 0,
        local_date: today,
        completed_at: new Date().toISOString()
      });
    }

    const user = data.users.find(u => u.id === userId);
    if (user) {
      const uniqueIds = new Set(
        data.completed_lessons
          .filter(c => c.user_id === userId && c.passed !== false && c.lesson_id !== 'review-session')
          .map(c => c.lesson_id)
      );
      user.levels_passed = Math.max(user.levels_passed || 0, uniqueIds.size);
    }
    writeDb(data);
    return user ? computeUserStats(data, user) : null;
  },

  getUserCompletedLessons(userId) {
    const data = readDb();
    return data.completed_lessons.filter(c => c.user_id === userId);
  },

  // Friends & Leaderboard
  addFriend(userId, friendId) {
    const data = readDb();
    const exists = data.friends.some(f =>
      (f.user_id === userId && f.friend_id === friendId) ||
      (f.user_id === friendId && f.friend_id === userId)
    );
    if (!exists && userId !== friendId) {
      const newFriendship = {
        id: data.friends.length > 0 ? Math.max(...data.friends.map(f => f.id)) + 1 : 1,
        user_id: userId,
        friend_id: friendId,
        created_at: new Date().toISOString()
      };
      data.friends.push(newFriendship);
      writeDb(data);
      return newFriendship;
    }
    return null;
  },

  getFriends(userId) {
    const data = readDb();
    const friendRelations = data.friends.filter(f => f.user_id === userId || f.friend_id === userId);
    const friendIds = friendRelations.map(f => f.user_id === userId ? f.friend_id : f.user_id);
    return data.users
      .filter(u => friendIds.includes(u.id))
      .map(u => computeUserStats(data, u));
  },

  getFriendsLeaderboard(userId) {
    const data = readDb();
    const me = data.users.find(u => u.id === userId);
    const friendRelations = data.friends.filter(f => f.user_id === userId || f.friend_id === userId);
    const friendIds = new Set(friendRelations.map(f => f.user_id === userId ? f.friend_id : f.user_id));
    if (me) friendIds.add(me.id);

    return data.users
      .filter(u => friendIds.has(u.id))
      .map(u => ({
        ...computeUserStats(data, u),
        isCurrentUser: u.id === userId
      }))
      .sort((a, b) => (b.xp || 0) - (a.xp || 0));
  },

  // 1v1 Challenges
  createChallenge(challengerId, opponentId, challengerUsername, opponentUsername, versesJson, categoryTitle = 'Soul Winning') {
    const data = readDb();
    const newChallenge = {
      id: data.challenges.length > 0 ? Math.max(...data.challenges.map(c => c.id)) + 1 : 1,
      challenger_id: challengerId,
      opponent_id: opponentId,
      challenger_username: challengerUsername,
      opponent_username: opponentUsername,
      category_title: categoryTitle,
      challenger_score: null,
      challenger_time: null,
      opponent_score: null,
      opponent_time: null,
      winner_username: null,
      status: 'pending_acceptance',
      verses_json: versesJson,
      created_at: new Date().toISOString()
    };
    data.challenges.push(newChallenge);
    writeDb(data);
    return newChallenge;
  },

  getUserChallenges(username, userId) {
    const data = readDb();
    const uLower = (username || '').toLowerCase().trim();
    return data.challenges
      .filter(c => {
        if (uLower) {
          return (
            (c.opponent_username && c.opponent_username.toLowerCase() === uLower) ||
            (c.challenger_username && c.challenger_username.toLowerCase() === uLower)
          );
        }
        return !!(userId && (c.challenger_id === userId || c.opponent_id === userId));
      })
      .map(c => {
        const challenger = data.users.find(u => u.id === c.challenger_id);
        const opponent = data.users.find(u => u.id === c.opponent_id);
        let verses = [];
        try {
          verses = typeof c.verses_json === 'string' ? JSON.parse(c.verses_json) : (c.verses_json || []);
        } catch {
          verses = [];
        }
        return {
          ...c,
          challenger_username: c.challenger_username || (challenger ? challenger.username : 'Unknown'),
          opponent_username: c.opponent_username || (opponent ? opponent.username : 'Unknown'),
          verses
        };
      })
      .reverse();
  },

  updateChallengeScore(challengeId, userId, username, score, timeSeconds, localDate, options = {}) {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return null;

    const uLower = (username || '').toLowerCase().trim();
    const safeTime = typeof timeSeconds === 'number' && timeSeconds > 0 ? Math.round(timeSeconds) : 30;
    const today = getEffectiveDate(localDate);

    // Resolve player strictly by username first so stale numeric IDs across server restarts
    // can NEVER credit XP/stats or assign a duel turn to another account.
    const player =
      (uLower ? data.users.find(u => u.username && u.username.toLowerCase() === uLower) : null) ||
      (!uLower && userId ? data.users.find(u => u.id === userId) : null);
    if (player) {
      applyDailyActivity(player, localDate);
      if (!player.daily_study_time || typeof player.daily_study_time !== 'object') {
        player.daily_study_time = {};
      }
      const prevDay = player.daily_study_time[today] || { seconds: 0, tenMinBonusClaimed: false };
      const nextSeconds = (prevDay.seconds || 0) + safeTime;
      const hitTenMinBonus =
        typeof options.hitDailyTenMinBonus === 'boolean'
          ? options.hitDailyTenMinBonus
          : (!prevDay.tenMinBonusClaimed && nextSeconds >= DAILY_STUDY_GOAL_SECONDS);
      player.daily_study_time[today] = {
        seconds: nextSeconds,
        tenMinBonusClaimed: !!(prevDay.tenMinBonusClaimed || hitTenMinBonus)
      };

      player.total_time_seconds = (player.total_time_seconds || 0) + safeTime;
      player.accuracy_sum = (player.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
      player.accuracy_count = (player.accuracy_count || 0) + 1;
      player.xp = (player.xp || 0) + DUEL_REWARDS.PARTICIPATION_XP + (hitTenMinBonus ? DAILY_STUDY_GOAL_BONUS_XP : 0);
      player.coins = getUserCoins(player) + DUEL_REWARDS.PARTICIPATION_COINS;
      player.gems = player.coins;
      player.coins_updated_at = Date.now();
      player.gems_updated_at = player.coins_updated_at;
    }

    const matchesOpponentName = !!(
      uLower && ch.opponent_username && ch.opponent_username.toLowerCase() === uLower
    );
    const matchesChallengerName = !!(
      uLower && ch.challenger_username && ch.challenger_username.toLowerCase() === uLower
    );

    // Match by username FIRST so stale numeric IDs across server restarts can never assign
    // the opponent's score to the challenger (or vice versa).
    let role = null;
    if (matchesOpponentName && !matchesChallengerName) {
      role = 'opponent';
    } else if (matchesChallengerName && !matchesOpponentName) {
      role = 'challenger';
    } else if (userId && ch.opponent_id === userId && ch.challenger_id !== userId) {
      role = 'opponent';
    } else if (userId && ch.challenger_id === userId && ch.opponent_id !== userId) {
      role = 'challenger';
    } else {
      // Opponent always plays first after accepting; challenger plays second once opponent_score is set
      role = (ch.opponent_score === null || ch.opponent_score === undefined) ? 'opponent' : 'challenger';
    }

    if (role === 'opponent') {
      ch.opponent_score = score;
      ch.opponent_time = safeTime;
      if (player) ch.opponent_id = player.id;
    } else {
      ch.challenger_score = score;
      ch.challenger_time = safeTime;
      if (player) ch.challenger_id = player.id;
    }

    if ((ch.challenger_score !== null && ch.opponent_score === null) ||
        (ch.opponent_score !== null && ch.challenger_score === null)) {
      ch.status = 'ready';
    }

    if (ch.challenger_score !== null && ch.opponent_score !== null) {
      ch.status = 'completed';

      let winnerUsername = null;
      let winnerId = null;

      if (ch.challenger_score > ch.opponent_score) {
        winnerUsername = ch.challenger_username;
        winnerId = ch.challenger_id;
      } else if (ch.opponent_score > ch.challenger_score) {
        winnerUsername = ch.opponent_username;
        winnerId = ch.opponent_id;
      } else {
        const cTime = typeof ch.challenger_time === 'number' ? ch.challenger_time : 999;
        const oTime = typeof ch.opponent_time === 'number' ? ch.opponent_time : 999;

        if (cTime < oTime) {
          winnerUsername = ch.challenger_username;
          winnerId = ch.challenger_id;
        } else if (oTime < cTime) {
          winnerUsername = ch.opponent_username;
          winnerId = ch.opponent_id;
        } else {
          winnerUsername = 'Tie';
        }
      }

      ch.winner_username = winnerUsername;

      const findByNameOrId = (uname, uid) => {
        if (uname) {
          const byName = data.users.find(u => u.username && u.username.toLowerCase() === uname.toLowerCase());
          if (byName) return byName;
        }
        return uid ? data.users.find(u => u.id === uid) : null;
      };

      const challengerUser = findByNameOrId(ch.challenger_username, ch.challenger_id);
      const opponentUser = findByNameOrId(ch.opponent_username, ch.opponent_id);

      if (winnerUsername === 'Tie') {
        for (const u of [challengerUser, opponentUser]) {
          if (!u) continue;
          u.xp = (u.xp || 0) + DUEL_REWARDS.TIE_BONUS_XP;
          u.coins = getUserCoins(u) + DUEL_REWARDS.TIE_BONUS_COINS;
          u.gems = u.coins;
          u.coins_updated_at = Date.now();
          u.gems_updated_at = u.coins_updated_at;
        }
      } else {
        const winner = findByNameOrId(winnerUsername, winnerId);
        const loser =
          challengerUser && winner && challengerUser.id === winner.id
            ? opponentUser
            : challengerUser;

        if (winner) {
          winner.xp = (winner.xp || 0) + DUEL_REWARDS.WINNER_BONUS_XP;
          winner.coins = getUserCoins(winner) + DUEL_REWARDS.WINNER_BONUS_COINS;
          winner.gems = winner.coins;
          winner.coins_updated_at = Date.now();
          winner.gems_updated_at = winner.coins_updated_at;
          winner.duel_wins = (winner.duel_wins || 0) + 1;
        }
        // Award runner-up / loser XP & Coins for competing in the duel!
        if (loser && (!winner || loser.id !== winner.id)) {
          loser.xp = (loser.xp || 0) + DUEL_REWARDS.LOSER_BONUS_XP;
          loser.coins = getUserCoins(loser) + DUEL_REWARDS.LOSER_BONUS_COINS;
          loser.gems = loser.coins;
          loser.coins_updated_at = Date.now();
          loser.gems_updated_at = loser.coins_updated_at;
        }
      }
    }

    writeDb(data);
    return {
      challenge: ch,
      user: player ? computeUserStats(data, player) : null
    };
  },

  respondToChallenge(challengeId, userId, action, username = '') {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return null;

    const uLower = (username || '').toLowerCase().trim();
    const isOpponentByName = !!(uLower && ch.opponent_username && ch.opponent_username.toLowerCase() === uLower);
    const isChallengerByName = !!(uLower && ch.challenger_username && ch.challenger_username.toLowerCase() === uLower);

    if (isChallengerByName && !isOpponentByName) {
      return { error: 'Only the challenged opponent can accept or decline' };
    }
    if (!isOpponentByName && userId && ch.opponent_id && ch.opponent_id !== userId) {
      return { error: 'Only the challenged opponent can accept or decline' };
    }

    if (action === 'accept') {
      ch.status = 'accepted';
    } else if (action === 'decline') {
      ch.status = 'declined';
    }

    writeDb(data);
    return ch;
  },

  // Community Submitted Verses for Responses
  getSubmittedResponses(questionId) {
    const data = readDb();
    return data.submitted_responses
      .filter(r => !questionId || r.question_id === questionId)
      .map(r => {
        const author = data.users.find(u => u.id === r.user_id);
        return {
          ...r,
          author_username: author ? author.username : 'Anonymous'
        };
      });
  },

  submitResponse(userId, questionId, verseReference, verseText, explanation) {
    const data = readDb();
    const newEntry = {
      id: data.submitted_responses.length > 0 ? Math.max(...data.submitted_responses.map(r => r.id)) + 1 : 1,
      user_id: userId,
      question_id: questionId,
      verse_reference: verseReference,
      verse_text: verseText,
      explanation: explanation || '',
      votes: 1,
      created_at: new Date().toISOString()
    };
    data.submitted_responses.push(newEntry);

    const user = data.users.find(u => u.id === userId);
    if (user) {
      user.xp = (user.xp || 0) + RESPONSE_SUBMISSION_XP;
      user.coins = getUserCoins(user) + RESPONSE_SUBMISSION_COINS;
      user.gems = user.coins;
      user.coins_updated_at = Date.now();
      user.gems_updated_at = user.coins_updated_at;
    }

    writeDb(data);
    return newEntry;
  },

  // Password reset tokens
  createResetToken(contact, token) {
    const data = readDb();
    data.reset_tokens = data.reset_tokens.filter(t => t.contact !== contact);
    data.reset_tokens.push({
      contact,
      token,
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
    });
    writeDb(data);
  },

  verifyResetToken(contact, token) {
    const data = readDb();
    const record = data.reset_tokens.find(t =>
      t.contact.toLowerCase() === contact.toLowerCase() &&
      t.token === token &&
      new Date(t.expires_at) > new Date()
    );
    return !!record;
  },

  clearResetToken(contact) {
    const data = readDb();
    data.reset_tokens = data.reset_tokens.filter(t => t.contact.toLowerCase() !== contact.toLowerCase());
    writeDb(data);
  },

  // Cross-device 6-digit Sign-In / Transfer Codes (15-minute expiry, single-use)
  createDeviceTransferCode(userId, username, code, ttlMinutes = 15) {
    const data = readDb();
    const now = Date.now();
    const cleanUser = (username || '').trim();
    data.device_transfers = (data.device_transfers || []).filter(
      t =>
        t &&
        new Date(t.expires_at).getTime() > now &&
        t.username &&
        t.username.toLowerCase() !== cleanUser.toLowerCase()
    );
    const entry = {
      user_id: userId,
      username: cleanUser,
      code: String(code).trim(),
      expires_at: new Date(now + ttlMinutes * 60 * 1000).toISOString(),
      created_at: new Date(now).toISOString()
    };
    data.device_transfers.push(entry);
    writeDb(data);
    return entry;
  },

  consumeDeviceTransferCode(username, code) {
    const data = readDb();
    const now = Date.now();
    const cleanUser = (username || '').trim().toLowerCase();
    const cleanCode = String(code || '').replace(/\s+/g, '').trim();
    if (!cleanUser || !cleanCode) return null;

    const transfers = data.device_transfers || [];
    const matchIdx = transfers.findIndex(
      t =>
        t &&
        t.username &&
        t.username.toLowerCase() === cleanUser &&
        String(t.code) === cleanCode &&
        new Date(t.expires_at).getTime() > now
    );
    if (matchIdx === -1) return null;

    const match = transfers[matchIdx];
    data.device_transfers = transfers.filter((_, idx) => idx !== matchIdx);
    writeDb(data);

    return (
      data.users.find(u => u.username && u.username.toLowerCase() === match.username.toLowerCase()) ||
      data.users.find(u => u.id === match.user_id) ||
      null
    );
  }
};

function sectionFinalFlag(options) {
  return !!(options.isSectionFinal || options.isUnitCompletion);
}
