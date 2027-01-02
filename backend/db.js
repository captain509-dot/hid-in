import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import {
  hashOpaqueToken,
  hmacScopedCode,
  timingSafeHexEqual
} from './utils/authTokens.js';
import {
  AUTO_HIDE_REPORT_THRESHOLD,
  MAX_DAILY_REWARDED_SUBMISSIONS,
  MAX_PENDING_SUBMISSIONS_PER_USER
} from './utils/moderation.js';
import { ALL_JOURNEYS, ALL_VERSES } from './seedData.js';
import { applyMigrationsAndCutover, createPgStore } from './pgStore.js';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const MIGRATION_FILE = path.join(__dirname, 'migrations', '001_normalized_schema.sql');
const MIGRATION_FILE_2 = path.join(__dirname, 'migrations', '002_round2_hardening.sql');
const MIGRATION_FILE_3 = path.join(__dirname, 'migrations', '003_cutover_columns.sql');
const MIGRATION_FILE_4 = path.join(__dirname, 'migrations', '004_drop_legacy_app_state.sql');
const MIGRATION_FILE_5 = path.join(__dirname, 'migrations', '005_submission_reward_deferral.sql');
const IS_PROD = process.env.NODE_ENV === 'production';

// R3-05: Economy & DB Bloat Integrity Constants
export const MAX_DAILY_LESSON_XP = 600;
export const MAX_DAILY_LESSON_COINS = 120;
export const MIN_DUEL_DURATION_MS = 3000;
export const UNIT_EXAM_REQUIRED_FAILS = 2;
export const MAX_SYNC_PROGRESS_DELTA = 25;
export const MAX_USER_PROGRESS_ROWS = 2000;

export const RFC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;
export const UUID_RFC4122_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KJV_VERSE_ID_REGEX = /^kjv-[a-z0-9]+-\d{1,3}-\d{1,3}$/i;

// Server-authoritative curriculum lesson & verse sets (R2-12, R3-05)
const SECTION_FINAL_LESSON_IDS = new Set();
const KNOWN_LESSON_IDS = new Set(['review-session']);
const KNOWN_VERSE_IDS = new Set();

for (const v of ALL_VERSES || []) {
  if (v?.id) KNOWN_VERSE_IDS.add(String(v.id));
}
for (const j of ALL_JOURNEYS || []) {
  for (const u of j.units || []) {
    if (u?.chapter !== undefined && u?.chapter !== null && j?.id) {
      KNOWN_LESSON_IDS.add(`chapter-recap-${j.id}-ch${u.chapter}-1`);
      KNOWN_LESSON_IDS.add(`chapter-recap-${j.id}-ch${u.chapter}-2`);
      KNOWN_LESSON_IDS.add(`chapter-recap-${j.id}-ch${u.chapter}-3`);
    }
    const lessons = u.lessons || [];
    for (let idx = 0; idx < lessons.length; idx++) {
      const l = lessons[idx];
      if (!l?.id) continue;
      KNOWN_LESSON_IDS.add(l.id);
      if (
        l.isUnitReview ||
        l.isExam ||
        idx === lessons.length - 1 ||
        /final|exam/i.test(l.id) ||
        /final|exam/i.test(l.title || '')
      ) {
        SECTION_FINAL_LESSON_IDS.add(l.id);
      }
      for (const v of l.verses || []) {
        if (v?.id) KNOWN_VERSE_IDS.add(String(v.id));
      }
    }
  }
}

function countCustomCourseSections(verseCount, target = 3, minSize = 2, maxSize = 4) {
  const total = Math.max(0, Number(verseCount) || 0);
  if (total === 0) return 0;
  if (total <= maxSize) return 1;
  let numUnits = Math.round(total / target);
  if (numUnits < 2) numUnits = 2;
  while (total / numUnits > maxSize) numUnits += 1;
  while (numUnits > 1 && Math.floor(total / numUnits) < minSize) numUnits -= 1;
  return numUnits;
}

export function isValidUuid(val) {
  return typeof val === 'string' && UUID_RFC4122_REGEX.test(val.trim());
}

export function resolveAuthorizedLessonFromCourses(activeCourses, cleanLessonId) {
  if (!cleanLessonId || typeof cleanLessonId !== 'string') {
    return { valid: false, isSectionFinal: false, isReviewLesson: false };
  }
  if (KNOWN_LESSON_IDS.has(cleanLessonId)) {
    return {
      valid: true,
      isSectionFinal: SECTION_FINAL_LESSON_IDS.has(cleanLessonId),
      isReviewLesson: cleanLessonId === 'review-session'
    };
  }
  for (const course of activeCourses || []) {
    if (!course || !course.id || course.deletedAt || course.deleted_at) continue;
    const cid = String(course.id);
    if (!cleanLessonId.startsWith(`${cid}-u`)) continue;
    const suffix = cleanLessonId.slice(cid.length);
    const m = suffix.match(/^-u(\d+)-(l[1-7]|review)$/);
    if (!m) continue;
    const unitNum = Number.parseInt(m[1], 10);
    const slot = m[2];
    const selectedVerses = Array.isArray(course.selectedVerses)
      ? course.selectedVerses
      : Array.isArray(course.payload?.selectedVerses)
        ? course.payload.selectedVerses
        : [];
    const numUnits = countCustomCourseSections(selectedVerses.length);
    if (unitNum >= 1 && unitNum <= numUnits) {
      return {
        valid: true,
        isSectionFinal: slot === 'review',
        isReviewLesson: false
      };
    }
  }
  return { valid: false, isSectionFinal: false, isReviewLesson: false };
}

export function isAuthorizedVerseFromCourses(activeCourses, cleanVerseId) {
  if (!cleanVerseId || typeof cleanVerseId !== 'string') return false;
  if (KNOWN_VERSE_IDS.has(cleanVerseId)) return true;
  if (KJV_VERSE_ID_REGEX.test(cleanVerseId)) return true;
  for (const course of activeCourses || []) {
    if (!course || course.deletedAt || course.deleted_at) continue;
    const pools = [
      course.selectedVerses || course.payload?.selectedVerses,
      course.learnedVerses || course.payload?.learnedVerses,
      course.hardVerses || course.payload?.hardVerses
    ];
    for (const pool of pools) {
      if (!Array.isArray(pool)) continue;
      if (pool.some((v) => v && String(v.id || '').trim() === cleanVerseId)) {
        return true;
      }
    }
  }
  return false;
}

// R3-07: Accept only valid RFC email or strict E.164 phone; return '' otherwise
export function normalizeContact(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (RFC_EMAIL_REGEX.test(s)) return s.toLowerCase();
  if (E164_PHONE_REGEX.test(s)) return s;
  return '';
}

const MAX_OTP_ATTEMPTS = 5;
const MAX_TRANSFER_ATTEMPTS = 5;

const defaultData = {
  users: [],
  user_progress: [],
  completed_lessons: [],
  lesson_failed_attempts: [],
  friends: [],
  challenges: [],
  submitted_responses: [],
  reset_tokens: [],
  device_transfers: [],
  custom_courses: [],
  refresh_tokens: [],
  user_blocks: [],
  abuse_reports: [],
  processed_client_events: []
};

function normalizeDbData(parsed) {
  const base = parsed && typeof parsed === 'object' ? parsed : {};
  return {
    users: Array.isArray(base.users) ? base.users : [],
    user_progress: Array.isArray(base.user_progress) ? base.user_progress : [],
    completed_lessons: Array.isArray(base.completed_lessons) ? base.completed_lessons : [],
    lesson_failed_attempts: Array.isArray(base.lesson_failed_attempts) ? base.lesson_failed_attempts : [],
    friends: Array.isArray(base.friends) ? base.friends : [],
    challenges: Array.isArray(base.challenges) ? base.challenges : [],
    submitted_responses: Array.isArray(base.submitted_responses) ? base.submitted_responses : [],
    reset_tokens: Array.isArray(base.reset_tokens) ? base.reset_tokens : [],
    device_transfers: Array.isArray(base.device_transfers) ? base.device_transfers : [],
    custom_courses: Array.isArray(base.custom_courses) ? base.custom_courses : [],
    refresh_tokens: Array.isArray(base.refresh_tokens) ? base.refresh_tokens : [],
    user_blocks: Array.isArray(base.user_blocks) ? base.user_blocks : [],
    abuse_reports: Array.isArray(base.abuse_reports) ? base.abuse_reports : [],
    processed_client_events: Array.isArray(base.processed_client_events) ? base.processed_client_events : []
  };
}

let pgPool = null;
let pgStore = null;
let stateCache = null;
let storageMode = 'ephemeral-json';
let storageReady = false;
let lastPersistedAt = null;
let lastStorageError = null;
let persistChain = Promise.resolve();

function readLocalFileDb() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      return normalizeDbData(defaultData);
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return normalizeDbData(JSON.parse(raw));
  } catch (err) {
    console.error('[DB] Error reading local dev database file, starting clean:', err.message);
    return normalizeDbData(defaultData);
  }
}

function writeLocalFileDb(data) {
  // Never mirror production PostgreSQL user hashes/PII to plaintext local disk
  if (pgPool || IS_PROD) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('[DB] Error writing local dev database file:', err.message);
  }
}

function loadEnvFilesIfNeeded() {
  if (process.env.DATABASE_URL && process.env.JWT_SECRET) return;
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
    } catch {}
  }
}

async function initDatabase({ memoryOnly = false, connectionString = null } = {}) {
  if (pgPool) {
    try {
      await pgPool.end();
    } catch {}
    pgPool = null;
    pgStore = null;
  }

  if (memoryOnly) {
    pgPool = null;
    pgStore = null;
    stateCache = normalizeDbData(defaultData);
    storageMode = 'memory-test';
    storageReady = true;
    lastStorageError = null;
    return;
  }

  loadEnvFilesIfNeeded();
  const connStr = (connectionString || process.env.DATABASE_URL || '').trim();

  if (!connStr) {
    if (IS_PROD) {
      throw new Error('FATAL: DATABASE_URL is required in production. Refusing to start with ephemeral storage.');
    }
    stateCache = readLocalFileDb();
    storageMode = 'local-dev-json';
    storageReady = true;
    console.log('[DB] Local dev mode (JSON). Set DATABASE_URL for Neon PostgreSQL.');
    return;
  }

  const isLocalHost = /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:|\/)/i.test(connStr);

  // Strict TLS verification for remote PostgreSQL (Neon / Render) — SEC-12
  const sslConfig = isLocalHost
    ? false
    : process.env.DATABASE_SSL_CA
      ? { rejectUnauthorized: true, ca: process.env.DATABASE_SSL_CA }
      : { rejectUnauthorized: true };

  try {
    pgPool = new Pool({
      connectionString: connStr,
      ssl: sslConfig,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    });

    const helpers = {
      normalizeContact,
      getEffectiveDate,
      getYesterdayDate,
      normalizeIsoToDate,
      diffCalendarDays,
      isValidLocalDate,
      getUserCoins,
      calculateLessonRewards,
      applyStreakExpiration,
      applyDailyActivity,
      SECTION_FINAL_LESSON_IDS,
      KNOWN_LESSON_IDS,
      KNOWN_VERSE_IDS,
      isValidUuid,
      resolveAuthorizedLessonFromCourses,
      isAuthorizedVerseFromCourses,
      MAX_DAILY_LESSON_XP,
      MAX_DAILY_LESSON_COINS,
      MIN_DUEL_DURATION_MS,
      UNIT_EXAM_REQUIRED_FAILS,
      MAX_SYNC_PROGRESS_DELTA,
      MAX_USER_PROGRESS_ROWS,
      STREAK_KEEP_COST,
      DAILY_STUDY_GOAL_SECONDS,
      DAILY_STUDY_GOAL_BONUS_XP,
      DAILY_LESSON_MILESTONE_STEP,
      DUEL_REWARDS,
      RESPONSE_SUBMISSION_XP,
      RESPONSE_SUBMISSION_COINS,
      MAX_OTP_ATTEMPTS,
      MAX_TRANSFER_ATTEMPTS
    };

    // R2-01, R3-08, R3-09: Apply pre-cutover schema migrations (001-003), run idempotent
    // app_state -> 13-table cutover (003_migrated_app_state_v1), then post-cutover (004-005).
    const cutoverInfo = await applyMigrationsAndCutover(
      pgPool,
      [MIGRATION_FILE, MIGRATION_FILE_2, MIGRATION_FILE_3],
      helpers,
      [MIGRATION_FILE_4, MIGRATION_FILE_5]
    );

    pgStore = createPgStore(pgPool, helpers);
    stateCache = null;
    storageMode = 'postgres';
    storageReady = true;
    lastPersistedAt = new Date().toISOString();
    lastStorageError = null;

    if (cutoverInfo.migrated) {
      console.log(
        `[DB] Migrated app_state -> normalized PostgreSQL tables (${cutoverInfo.userCount} account(s), zero data loss).`
      );
    } else {
      console.log(
        `[DB] Connected to normalized PostgreSQL with strict TLS — ${cutoverInfo.userCount} account(s).`
      );
    }
  } catch (err) {
    console.error('[DB] PostgreSQL initialization failed:', err.message);
    lastStorageError = err.message;
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {}
    }
    pgPool = null;
    pgStore = null;
    if (IS_PROD) {
      throw err;
    }
    stateCache = readLocalFileDb();
    storageMode = 'local-dev-json';
    storageReady = true;
  }
}

async function closeDatabase() {
  if (pgPool) {
    const p = pgPool;
    pgPool = null;
    pgStore = null;
    storageReady = false;
    await p.end();
  }
}

function readDb() {
  if (stateCache) {
    return stateCache;
  }
  stateCache = IS_PROD ? normalizeDbData(defaultData) : readLocalFileDb();
  return stateCache;
}

function writeDb(data) {
  const normalized = normalizeDbData(data);
  stateCache = normalized;

  if (storageMode === 'memory-test') {
    lastPersistedAt = new Date().toISOString();
    return;
  }

  // PostgreSQL mode writes directly through pgStore (never app_state)
  if (pgPool) {
    lastPersistedAt = new Date().toISOString();
    return;
  }

  writeLocalFileDb(normalized);
  lastPersistedAt = new Date().toISOString();
}

// R2-01: Never silently swallow PostgreSQL write failures
async function flushDatabase() {
  if (pgPool) {
    lastPersistedAt = new Date().toISOString();
    return;
  }
  const current = persistChain;
  try {
    await current;
  } catch (err) {
    persistChain = Promise.resolve();
    throw err;
  }
}

function getStorageInfo() {
  return {
    mode: storageMode,
    persistent: storageMode === 'postgres',
    ready: storageReady,
    lastPersistedAt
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

// SEC-21: Clamp client-supplied localDate to within +-1 calendar day of server UTC
export function getEffectiveDate(localDate) {
  const utcToday = new Date().toISOString().split('T')[0];
  if (isValidLocalDate(localDate)) {
    const candidate = localDate.trim();
    const drift = diffCalendarDays(utcToday, candidate);
    if (drift !== null && Math.abs(drift) <= 1) {
      return candidate;
    }
  }
  return utcToday;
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

  let baseXp = 5;
  let baseLabel = isPassed ? 'Lesson Complete' : 'Lesson Effort & Practice';
  if (wasAlreadyCompleted && isPassed) {
    baseXp = 3;
    baseLabel = 'Lesson Replay';
  } else if (isFirstLessonOfDay) {
    baseXp = 10;
    baseLabel = 'First Lesson Today';
  }

  const safeSec = Math.max(0, Math.min(3600, Math.round(Number(elapsedSeconds) || 0)));
  const studyTimeBonus = Math.min(45, Math.floor(safeSec / 20));
  const studyTimeLabel = studyTimeBonus > 0 ? `Study Time Bonus (${formatStudyTime(safeSec)})` : null;

  let accuracyBonus = 0;
  let accuracyLabel = null;
  const safeAcc = Math.max(0, Math.min(100, Number(accuracy) || 0));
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

function applyStreakExpiration(user, localDate) {
  if (!user) return false;
  if (!isValidLocalDate(localDate)) return false;
  const today = getEffectiveDate(localDate);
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
  // R2-23: Monotonic last_active_date prevents yesterday/today/tomorrow oscillation streak fabrication
  if (user.last_active_date && today < user.last_active_date) {
    return false;
  }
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
      (c.challenger_id === user.id || c.opponent_id === user.id)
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
    gems: coins,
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

// SEC-17: Strip private/internal fields (id, coins, streak_freezes, contact) when showing another user's profile
function computePublicUserStats(data, user) {
  const full = computeUserStats(data, user);
  if (!full) return null;
  return {
    username: full.username,
    streak: full.streak,
    longest_streak: full.longest_streak,
    xp: full.xp,
    total_time_seconds: full.total_time_seconds,
    levels_passed: full.levels_passed,
    avg_accuracy: full.avg_accuracy,
    verses_practiced: full.verses_practiced,
    verses_mastered: full.verses_mastered,
    duel_wins: full.duel_wins
  };
}

function isBlockedBetweenData(data, userIdA, userIdB) {
  if (!userIdA || !userIdB) return false;
  return data.user_blocks.some(
    b =>
      (b.blocker_id === userIdA && b.blocked_id === userIdB) ||
      (b.blocker_id === userIdB && b.blocked_id === userIdA)
  );
}

function getBlockedUserIdSet(data, userId) {
  const blocked = new Set();
  if (!userId) return blocked;
  for (const b of data.user_blocks) {
    if (b.blocker_id === userId) blocked.add(b.blocked_id);
    if (b.blocked_id === userId) blocked.add(b.blocker_id);
  }
  return blocked;
}

function recordCompletedLessonInternal(data, userId, lessonId, score, localDate, options = {}) {
  const today = getEffectiveDate(localDate);
  const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
  const cleanLessonId = String(lessonId || '').trim().slice(0, 120);
  const clientEventId =
    typeof options.clientEventId === 'string' && options.clientEventId.trim()
      ? options.clientEventId.trim().slice(0, 80)
      : null;

  // R3-05: Validate lessonId against server curriculum or caller's active custom_courses
  const activeCourses = (data.custom_courses || []).filter(
    (c) => c.user_id === userId && !c.deletedAt
  );
  const authLesson = resolveAuthorizedLessonFromCourses(activeCourses, cleanLessonId);
  if (!authLesson.valid) {
    return {
      invalidLesson: true,
      error: 'Invalid or unauthorized lesson ID.'
    };
  }

  // Derive section final & review status strictly from server metadata (ignore client flags)
  const isSectionFinal = authLesson.isSectionFinal;
  const isReviewLesson = authLesson.isReviewLesson;
  const isPassed = options.isPassed === false ? false : (isSectionFinal ? safeScore >= 80 : true);
  // Never allow /lessons/complete to set passed_by_attempts directly (must go through passUnitExamByAttempts)
  const passedByAttempts = false;

  // Idempotency guard (SEC-10, R3-05): prevent duplicate reward farming on offline replay
  if (clientEventId) {
    const existingEvent = data.completed_lessons.find(
      c => c.user_id === userId && c.client_event_id === clientEventId
    );
    if (existingEvent) {
      const user = data.users.find(u => u.id === userId);
      return {
        duplicate: true,
        entry: existingEvent,
        user: user ? computeUserStats(data, user) : null,
        reward: { totalXp: 0, totalCoins: 0, baseLabel: 'Already Recorded' },
        xpBefore: user ? user.xp || 0 : 0,
        xpAfter: user ? user.xp || 0 : 0,
        coinsBefore: user ? getUserCoins(user) : 0,
        coinsAfter: user ? getUserCoins(user) : 0
      };
    }
  }

  // Strictly server-authoritative bonus calculations (R2-12, R2-23, R3-05)
  const userCompleted = data.completed_lessons.filter(c => c.user_id === userId);
  const wasAlreadyCompleted = isReviewLesson
    ? false
    : userCompleted.some(c => c.lesson_id === cleanLessonId && c.passed !== false);

  const completedTodayRows = userCompleted.filter(
    c => (c.local_date || normalizeIsoToDate(c.completed_at)) === today
  );
  const completedTodayCount = completedTodayRows.length;
  const xpEarnedToday = completedTodayRows.reduce((acc, c) => acc + Math.max(0, Number(c.xp_earned) || 0), 0);
  const coinsEarnedToday = completedTodayRows.reduce((acc, c) => acc + Math.max(0, Number(c.coins_earned) || 0), 0);

  const nowMs = Date.now();
  const COOLDOWN_18H_MS = 18 * 60 * 60 * 1000;
  const user = data.users.find(u => u.id === userId);

  const lastDailyBonusMs = user?.last_daily_bonus_utc ? Date.parse(user.last_daily_bonus_utc) : 0;
  const isFirstLessonOfDay =
    completedTodayCount === 0 && (!lastDailyBonusMs || nowMs - lastDailyBonusMs >= COOLDOWN_18H_MS);

  const elapsedSec = Math.max(0, Math.min(1200, Math.round(Number(options.elapsedSeconds) || 0)));

  let hitDailyTenMinBonus = false;
  if (user) {
    if (!user.daily_study_time || typeof user.daily_study_time !== 'object') {
      user.daily_study_time = {};
    }
    const prevDay = user.daily_study_time[today] || { seconds: 0, tenMinBonusClaimed: false };
    const nextSeconds = Math.min(86400, (prevDay.seconds || 0) + elapsedSec);
    const lastStudyBonusMs = user.last_study_bonus_utc ? Date.parse(user.last_study_bonus_utc) : 0;
    const studyCooldownOk = !lastStudyBonusMs || nowMs - lastStudyBonusMs >= COOLDOWN_18H_MS;
    hitDailyTenMinBonus =
      studyCooldownOk && !prevDay.tenMinBonusClaimed && nextSeconds >= DAILY_STUDY_GOAL_SECONDS;
    if (hitDailyTenMinBonus) {
      user.last_study_bonus_utc = new Date(nowMs).toISOString();
    }
    if (isFirstLessonOfDay) {
      user.last_daily_bonus_utc = new Date(nowMs).toISOString();
    }
    user.daily_study_time[today] = {
      seconds: nextSeconds,
      tenMinBonusClaimed: !!(prevDay.tenMinBonusClaimed || hitDailyTenMinBonus)
    };
  }

  const lessonsTodayCount = completedTodayCount + 1;
  const hitThreeLessonBonus =
    lessonsTodayCount > 0 && lessonsTodayCount <= 12 && lessonsTodayCount % DAILY_LESSON_MILESTONE_STEP === 0;

  const reward = calculateLessonRewards({
    isFirstLessonOfDay,
    wasAlreadyCompleted,
    elapsedSeconds: elapsedSec,
    accuracy: safeScore,
    isUnitCompletion: isSectionFinal,
    isSectionFinal,
    isPassed,
    hitDailyTenMinBonus,
    hitThreeLessonBonus,
    lessonsTodayCount
  });

  // R3-05: Enforce daily XP (600) and Coin (120) earning caps per (user_id, local_date)
  const remainingXp = Math.max(0, MAX_DAILY_LESSON_XP - xpEarnedToday);
  const remainingCoins = Math.max(0, MAX_DAILY_LESSON_COINS - coinsEarnedToday);
  const grantedXp = Math.min(reward.totalXp, remainingXp);
  const grantedCoins = Math.min(reward.totalCoins, remainingCoins);
  reward.dailyCapApplied = grantedXp < reward.totalXp || grantedCoins < reward.totalCoins;
  reward.totalXp = grantedXp;
  reward.totalCoins = grantedCoins;

  // R3-05: Record failed attempts in lesson_failed_attempts when isPassed === false
  if (!Array.isArray(data.lesson_failed_attempts)) {
    data.lesson_failed_attempts = [];
  }
  if (!isPassed) {
    const failRow = data.lesson_failed_attempts.find(
      (f) => f.user_id === userId && f.lesson_id === cleanLessonId
    );
    if (failRow) {
      failRow.failed_count = (Number(failRow.failed_count) || 0) + 1;
      failRow.updated_at = new Date().toISOString();
    } else {
      data.lesson_failed_attempts.push({
        user_id: userId,
        lesson_id: cleanLessonId,
        failed_count: 1,
        updated_at: new Date().toISOString()
      });
    }
  }

  const entry = {
    id: data.completed_lessons.length > 0 ? Math.max(...data.completed_lessons.map(c => c.id || 0)) + 1 : 1,
    user_id: userId,
    lesson_id: cleanLessonId,
    client_event_id: clientEventId,
    score: safeScore,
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
    applyDailyActivity(user, today);
    user.xp = xpBefore + reward.totalXp;
    user.coins = coinsBefore + reward.totalCoins;
    user.gems = user.coins;
    user.coins_updated_at = Date.now();
    user.gems_updated_at = user.coins_updated_at;
    user.total_time_seconds = (user.total_time_seconds || 0) + elapsedSec;
    user.accuracy_sum = (user.accuracy_sum || 0) + safeScore;
    user.accuracy_count = (user.accuracy_count || 0) + 1;
    const uniqueIds = new Set(
      data.completed_lessons
        .filter(c => c.user_id === userId && c.passed !== false && c.lesson_id !== 'review-session')
        .map(c => c.lesson_id)
    );
    user.levels_passed = Math.max(user.levels_passed || 0, uniqueIds.size);
  }

  return {
    duplicate: false,
    entry,
    user: user ? computeUserStats(data, user) : null,
    reward,
    xpBefore,
    xpAfter: user ? user.xp : xpBefore + reward.totalXp,
    coinsBefore,
    coinsAfter: user ? user.coins : coinsBefore + reward.totalCoins
  };
}

const memoryDb = {
  init: initDatabase,
  close: closeDatabase,
  flush: flushDatabase,
  getStorageInfo,
  getEffectiveDate,
  computeUserStats(user) {
    const data = readDb();
    return computeUserStats(data, user);
  },
  computePublicUserStats(user) {
    const data = readDb();
    return computePublicUserStats(data, user);
  },

  findUserByUsername(username) {
    const data = readDb();
    const q = (username || '').trim().toLowerCase();
    if (!q) return undefined;
    return data.users.find(u => u.username && u.username.toLowerCase() === q);
  },

  findUserById(id) {
    const data = readDb();
    const numId = Number(id);
    if (!Number.isFinite(numId)) return undefined;
    return data.users.find(u => u.id === numId);
  },

  findUserByContact(contact) {
    const data = readDb();
    const norm = normalizeContact(contact);
    if (!norm) return undefined;
    return data.users.find(
      u => (u.contact_normalized || normalizeContact(u.contact)) === norm
    );
  },

  createUser(user) {
    const data = readDb();
    const contact_normalized = normalizeContact(user.contact);
    const newUser = {
      id: data.users.length > 0 ? Math.max(...data.users.map(u => u.id)) + 1 : 1,
      token_version: 1,
      contact_normalized,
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

  bumpTokenVersion(userId) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return null;
    user.token_version = (Number(user.token_version) || 1) + 1;
    writeDb(data);
    return user;
  },

  // Rotating Refresh Tokens with Family Reuse Detection (SEC-01)
  storeRefreshToken({ userId, familyId, rawToken, expiresAtIso }) {
    const data = readDb();
    const now = Date.now();
    data.refresh_tokens = data.refresh_tokens.filter(
      t => t && new Date(t.expires_at).getTime() > now
    );
    const entry = {
      id: data.refresh_tokens.length > 0 ? Math.max(...data.refresh_tokens.map(t => t.id || 0)) + 1 : 1,
      user_id: userId,
      family_id: familyId,
      token_hash: hashOpaqueToken(rawToken),
      expires_at: expiresAtIso,
      revoked_at: null,
      created_at: new Date(now).toISOString()
    };
    data.refresh_tokens.push(entry);
    writeDb(data);
    return entry;
  },

  consumeAndRotateRefreshToken({ rawToken, nextRawToken, nextExpiresAtIso }) {
    const data = readDb();
    const incomingHash = hashOpaqueToken(rawToken);
    const match = data.refresh_tokens.find(t => timingSafeHexEqual(t.token_hash, incomingHash));
    if (!match) return { error: 'INVALID_REFRESH' };

    const now = Date.now();
    // Reuse detection: if a previously rotated/revoked token is replayed, revoke the entire family!
    if (match.revoked_at) {
      for (const t of data.refresh_tokens) {
        if (t.family_id === match.family_id) {
          t.revoked_at = t.revoked_at || new Date(now).toISOString();
        }
      }
      const user = data.users.find(u => u.id === match.user_id);
      if (user) {
        user.token_version = (Number(user.token_version) || 1) + 1;
      }
      writeDb(data);
      return { error: 'TOKEN_REUSE_DETECTED' };
    }

    if (new Date(match.expires_at).getTime() <= now) {
      match.revoked_at = new Date(now).toISOString();
      writeDb(data);
      return { error: 'EXPIRED_REFRESH' };
    }

    const user = data.users.find(u => u.id === match.user_id);
    if (!user) return { error: 'USER_NOT_FOUND' };

    match.revoked_at = new Date(now).toISOString();
    data.refresh_tokens.push({
      id: data.refresh_tokens.length > 0 ? Math.max(...data.refresh_tokens.map(t => t.id || 0)) + 1 : 1,
      user_id: user.id,
      family_id: match.family_id,
      token_hash: hashOpaqueToken(nextRawToken),
      expires_at: nextExpiresAtIso,
      revoked_at: null,
      created_at: new Date(now).toISOString()
    });
    writeDb(data);
    return { user, familyId: match.family_id };
  },

  revokeAllRefreshTokensForUser(userId) {
    const data = readDb();
    const nowIso = new Date().toISOString();
    for (const t of data.refresh_tokens) {
      if (t.user_id === userId && !t.revoked_at) {
        t.revoked_at = nowIso;
      }
    }
    writeDb(data);
  },

  // R2-11: Revoke refresh token family & bump token_version when logging out after access token expiry
  revokeRefreshTokenByRaw(rawToken) {
    if (!rawToken) return false;
    const data = readDb();
    const incomingHash = hashOpaqueToken(rawToken);
    const match = data.refresh_tokens.find(t => timingSafeHexEqual(t.token_hash, incomingHash));
    if (!match) return false;
    const nowIso = new Date().toISOString();
    for (const t of data.refresh_tokens) {
      if (t.family_id === match.family_id || t.user_id === match.user_id) {
        t.revoked_at = t.revoked_at || nowIso;
      }
    }
    const user = data.users.find(u => u.id === match.user_id);
    if (user) {
      user.token_version = (Number(user.token_version) || 1) + 1;
    }
    writeDb(data);
    return true;
  },

  // SEC-05: Full transactional account & data erasure (Apple 5.1.1(v) & Google Play)
  deleteUserAccount(userId) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return false;
    const unameLower = (user.username || '').toLowerCase();
    const contactLower = (user.contact || '').toLowerCase();

    data.users = data.users.filter(u => u.id !== userId);
    data.user_progress = data.user_progress.filter(p => p.user_id !== userId);
    data.completed_lessons = data.completed_lessons.filter(c => c.user_id !== userId);
    data.lesson_failed_attempts = (data.lesson_failed_attempts || []).filter(f => f.user_id !== userId);
    data.friends = data.friends.filter(f => f.user_id !== userId && f.friend_id !== userId);
    data.challenges = data.challenges.filter(
      c =>
        c.challenger_id !== userId &&
        c.opponent_id !== userId &&
        (c.challenger_username || '').toLowerCase() !== unameLower &&
        (c.opponent_username || '').toLowerCase() !== unameLower
    );
    data.submitted_responses = data.submitted_responses.filter(r => r.user_id !== userId);
    // R2-08: Only purge tokens belonging to this user_id (never another user's contact)
    data.reset_tokens = data.reset_tokens.filter(t => t.user_id !== userId);
    data.device_transfers = data.device_transfers.filter(t => t.user_id !== userId);
    data.custom_courses = data.custom_courses.filter(c => c.user_id !== userId);
    data.refresh_tokens = data.refresh_tokens.filter(t => t.user_id !== userId);
    data.user_blocks = data.user_blocks.filter(
      b => b.blocker_id !== userId && b.blocked_id !== userId
    );
    data.abuse_reports = data.abuse_reports.filter(r => r.reporter_id !== userId);

    writeDb(data);
    return true;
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

  // SEC-10: Strictly server-authoritative sync!
  // Never overwrites xp, coins, streak, duel_wins, or levels_passed from untrusted client fields.
  // Processes bounded idempotent pendingCompletions, bounded verseProgress, customCourses, and friends.
  syncClientStats(userId, payload = {}) {
    const data = readDb();
    const user = data.users.find(u => u.id === userId);
    if (!user) return null;

    const localDate = getEffectiveDate(payload.localDate);
    let changed = false;

    // 1. Merge bounded custom courses FIRST (max 20 per user, max 50 verses per course)
    // so pendingCompletions & verseProgress can authorize newly synced custom course IDs.
    if (Array.isArray(payload.customCourses) && payload.customCourses.length > 0) {
      if (!Array.isArray(data.custom_courses)) data.custom_courses = [];
      const userExistingCourses = data.custom_courses.filter(c => c.user_id === userId && !c.deletedAt);
      for (const incoming of payload.customCourses.slice(0, 20)) {
        if (!incoming || !incoming.id || typeof incoming.id !== 'string') continue;
        const cid = incoming.id.trim().slice(0, 80);
        const existingIdx = data.custom_courses.findIndex(
          c => c.user_id === userId && c.id === cid
        );
        if (existingIdx < 0 && userExistingCourses.length >= 20) continue;
        const incomingTs = Date.parse(incoming.deletedAt || incoming.updatedAt || incoming.createdAt || '') || 0;
        const normalizedCourse = {
          id: cid,
          user_id: userId,
          title: String(incoming.title || 'Custom Course').trim().slice(0, 120),
          selectedVerses: Array.isArray(incoming.selectedVerses) ? incoming.selectedVerses.slice(0, 50) : [],
          includeLearned: !!incoming.includeLearned,
          learnedVerses: Array.isArray(incoming.learnedVerses) ? incoming.learnedVerses.slice(0, 50) : [],
          includeHard: !!incoming.includeHard,
          hardVerses: Array.isArray(incoming.hardVerses) ? incoming.hardVerses.slice(0, 50) : [],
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

    // 2. Apply bounded offline pendingCompletions through server-authoritative reward engine
    // R3-05: Skip entries missing a valid RFC 4122 UUID clientEventId or unauthorized lessonId
    if (Array.isArray(payload.pendingCompletions) && payload.pendingCompletions.length > 0) {
      const capped = payload.pendingCompletions.slice(0, 50);
      for (const item of capped) {
        if (!item || !item.lessonId || !isValidUuid(item.clientEventId)) continue;
        const res = recordCompletedLessonInternal(
          data,
          userId,
          item.lessonId,
          item.score,
          item.localDate || localDate,
          {
            elapsedSeconds: item.elapsedSeconds,
            isPassed: item.isPassed !== false,
            clientEventId: item.clientEventId.trim()
          }
        );
        if (!res.duplicate && !res.invalidLesson) changed = true;
      }
    }

    // 3. Merge bounded verse progress (validated verseId, 2000-row cap, <= +25 delta per sync)
    if (Array.isArray(payload.verseProgress) && payload.verseProgress.length > 0) {
      const activeCourses = (data.custom_courses || []).filter(c => c.user_id === userId && !c.deletedAt);
      let currentUserProgCount = data.user_progress.filter(p => p.user_id === userId).length;
      let nextProgId = data.user_progress.length > 0
        ? Math.max(...data.user_progress.map(p => p.id || 0)) + 1
        : 1;
      for (const vp of payload.verseProgress.slice(0, 500)) {
        if (!vp || typeof vp.verse_id !== 'string' || !vp.verse_id.trim()) continue;
        const vid = vp.verse_id.trim().slice(0, 80);
        if (!isAuthorizedVerseFromCourses(activeCourses, vid)) continue;
        const tc = Math.max(0, Math.min(1000, Math.round(Number(vp.times_correct) || 0)));
        const ti = Math.max(0, Math.min(1000, Math.round(Number(vp.times_incorrect) || 0)));
        const existing = data.user_progress.find(
          p => p.user_id === userId && p.verse_id === vid
        );
        if (!existing) {
          if (currentUserProgCount >= MAX_USER_PROGRESS_ROWS) continue;
          const clampedTc = Math.min(MAX_SYNC_PROGRESS_DELTA, Math.max(ti === 0 ? 1 : 0, tc));
          const clampedTi = Math.min(MAX_SYNC_PROGRESS_DELTA, ti);
          data.user_progress.push({
            id: nextProgId++,
            user_id: userId,
            verse_id: vid,
            first_learned_date: localDate,
            last_reviewed_date: localDate,
            times_correct: clampedTc,
            times_incorrect: clampedTi,
            needs_review: vp.needs_review ? 1 : 0,
            days_learned: 1
          });
          currentUserProgCount += 1;
          changed = true;
        } else {
          const prevTc = existing.times_correct || 0;
          const prevTi = existing.times_incorrect || 0;
          const nextTc = Math.min(prevTc + MAX_SYNC_PROGRESS_DELTA, Math.max(prevTc, tc));
          const nextTi = Math.min(prevTi + MAX_SYNC_PROGRESS_DELTA, Math.max(prevTi, ti));
          if (nextTc > prevTc) {
            existing.times_correct = nextTc;
            changed = true;
          }
          if (nextTi > prevTi) {
            existing.times_incorrect = nextTi;
            changed = true;
          }
          if (vp.needs_review === false && existing.needs_review === 1 && (existing.times_correct || 0) >= 3) {
            existing.needs_review = 0;
            changed = true;
          }
        }
      }
    }

    // 4. Restore friendships (excluding blocked users, capped at 50)
    if (Array.isArray(payload.friendUsernames) && payload.friendUsernames.length > 0) {
      let nextFriendId = data.friends.length > 0 ? Math.max(...data.friends.map(f => f.id || 0)) + 1 : 1;
      for (const fname of payload.friendUsernames.slice(0, 50)) {
        if (!fname || typeof fname !== 'string') continue;
        const target = data.users.find(u => u.username && u.username.toLowerCase() === fname.trim().toLowerCase());
        if (!target || target.id === userId) continue;
        if (isBlockedBetweenData(data, userId, target.id)) continue;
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

  // SEC-17: Min 2 chars, capped at 15 results, excludes blocked users, strips private fields
  searchUsers(query, excludeUserId) {
    const data = readDb();
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 2) return [];
    const blocked = getBlockedUserIdSet(data, excludeUserId);
    return data.users
      .filter(
        u =>
          u.id !== excludeUserId &&
          !blocked.has(u.id) &&
          u.username &&
          u.username.toLowerCase().includes(q)
      )
      .slice(0, 15)
      .map(u => computePublicUserStats(data, u));
  },

  getUserProgress(userId) {
    const data = readDb();
    return data.user_progress.filter(p => p.user_id === userId);
  },

  recordVerseResult(userId, verseId, isCorrect, localDate) {
    const data = readDb();
    const today = getEffectiveDate(localDate);
    const vid = String(verseId || '').trim().slice(0, 80);
    const activeCourses = (data.custom_courses || []).filter(c => c.user_id === userId && !c.deletedAt);
    if (!isAuthorizedVerseFromCourses(activeCourses, vid)) {
      return { invalidVerse: true, error: 'Invalid or unrecognized verse ID.' };
    }

    let record = data.user_progress.find(p => p.user_id === userId && p.verse_id === vid);

    if (!record) {
      const existingCount = data.user_progress.filter(p => p.user_id === userId).length;
      if (existingCount >= MAX_USER_PROGRESS_ROWS) {
        return { limitReached: true, error: 'Maximum verse progress limit reached.' };
      }
      record = {
        id: data.user_progress.length > 0 ? Math.max(...data.user_progress.map(p => p.id)) + 1 : 1,
        user_id: userId,
        verse_id: vid,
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

  recordCompletedLesson(userId, lessonId, score, localDate, options = {}) {
    const data = readDb();
    const result = recordCompletedLessonInternal(data, userId, lessonId, score, localDate, options);
    if (!result.duplicate && !result.invalidLesson) {
      writeDb(data);
    }
    return result;
  },

  passUnitExamByAttempts(userId, lessonId, score = 0, localDate) {
    const data = readDb();
    const today = getEffectiveDate(localDate);
    const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
    const cleanLessonId = String(lessonId || '').trim().slice(0, 120);

    // R3-05: Require valid unit/section final exam AND >= 2 recorded failures
    const activeCourses = (data.custom_courses || []).filter(c => c.user_id === userId && !c.deletedAt);
    const authLesson = resolveAuthorizedLessonFromCourses(activeCourses, cleanLessonId);
    if (!authLesson.valid || !authLesson.isSectionFinal) {
      return { forbidden: true, error: 'Only valid unit or section final exams can be passed by attempts.' };
    }

    const failRec = (data.lesson_failed_attempts || []).find(
      (f) => f.user_id === userId && f.lesson_id === cleanLessonId
    );
    if (!failRec || (Number(failRec.failed_count) || 0) < UNIT_EXAM_REQUIRED_FAILS) {
      return {
        forbidden: true,
        error: `You must fail this unit exam at least ${UNIT_EXAM_REQUIRED_FAILS} times before advancing by attempts.`
      };
    }

    const existing = data.completed_lessons.find(
      c => c.user_id === userId && c.lesson_id === cleanLessonId
    );
    if (existing) {
      existing.passed = true;
      existing.passed_by_attempts = true;
      existing.score = Math.max(existing.score || 0, safeScore);
      existing.completed_at = new Date().toISOString();
    } else {
      data.completed_lessons.push({
        id: data.completed_lessons.length > 0 ? Math.max(...data.completed_lessons.map(c => c.id)) + 1 : 1,
        user_id: userId,
        lesson_id: cleanLessonId,
        score: safeScore,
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
    return { ok: true, user: user ? computeUserStats(data, user) : null };
  },

  getUserCompletedLessons(userId) {
    const data = readDb();
    return data.completed_lessons.filter(c => c.user_id === userId);
  },

  // Friends & Blocking (SEC-09)
  isBlockedBetween(userIdA, userIdB) {
    const data = readDb();
    return isBlockedBetweenData(data, userIdA, userIdB);
  },

  blockUser(blockerId, blockedId) {
    const data = readDb();
    if (!blockerId || !blockedId || blockerId === blockedId) return false;
    const exists = data.user_blocks.some(
      b => b.blocker_id === blockerId && b.blocked_id === blockedId
    );
    if (!exists) {
      data.user_blocks.push({
        blocker_id: blockerId,
        blocked_id: blockedId,
        created_at: new Date().toISOString()
      });
    }
    // Sever any friendship and auto-decline active challenges between the two users
    data.friends = data.friends.filter(
      f =>
        !(
          (f.user_id === blockerId && f.friend_id === blockedId) ||
          (f.user_id === blockedId && f.friend_id === blockerId)
        )
    );
    for (const ch of data.challenges) {
      const involvesPair =
        (ch.challenger_id === blockerId && ch.opponent_id === blockedId) ||
        (ch.challenger_id === blockedId && ch.opponent_id === blockerId);
      if (involvesPair && ch.status !== 'completed') {
        ch.status = 'declined';
      }
    }
    writeDb(data);
    return true;
  },

  unblockUser(blockerId, blockedId) {
    const data = readDb();
    const before = data.user_blocks.length;
    data.user_blocks = data.user_blocks.filter(
      b => !(b.blocker_id === blockerId && b.blocked_id === blockedId)
    );
    if (data.user_blocks.length !== before) {
      writeDb(data);
      return true;
    }
    return false;
  },

  getBlockedUsers(blockerId) {
    const data = readDb();
    const ids = new Set(
      data.user_blocks.filter(b => b.blocker_id === blockerId).map(b => b.blocked_id)
    );
    return data.users
      .filter(u => ids.has(u.id))
      .map(u => ({ username: u.username }));
  },

  addFriend(userId, friendId) {
    const data = readDb();
    if (isBlockedBetweenData(data, userId, friendId)) {
      return { blocked: true };
    }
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
      return { friendship: newFriendship };
    }
    return { alreadyFriends: true };
  },

  getFriends(userId) {
    const data = readDb();
    const blocked = getBlockedUserIdSet(data, userId);
    const friendRelations = data.friends.filter(f => f.user_id === userId || f.friend_id === userId);
    const friendIds = friendRelations
      .map(f => (f.user_id === userId ? f.friend_id : f.user_id))
      .filter(id => !blocked.has(id));
    return data.users
      .filter(u => friendIds.includes(u.id))
      .map(u => computePublicUserStats(data, u));
  },

  getFriendsLeaderboard(userId) {
    const data = readDb();
    const blocked = getBlockedUserIdSet(data, userId);
    const me = data.users.find(u => u.id === userId);
    const friendRelations = data.friends.filter(f => f.user_id === userId || f.friend_id === userId);
    const friendIds = new Set(
      friendRelations
        .map(f => (f.user_id === userId ? f.friend_id : f.user_id))
        .filter(id => !blocked.has(id))
    );
    if (me) friendIds.add(me.id);

    return data.users
      .filter(u => friendIds.has(u.id))
      .map(u => ({
        ...computePublicUserStats(data, u),
        isCurrentUser: u.id === userId
      }))
      .sort((a, b) => (b.xp || 0) - (a.xp || 0));
  },

  // SEC-04: Hardened 1v1 Challenges with strict ownership & state machine
  createChallenge(challengerId, opponentId, challengerUsername, opponentUsername, versesJson, categoryTitle = 'Soul Winning') {
    const data = readDb();
    if (isBlockedBetweenData(data, challengerId, opponentId)) {
      return { error: 'Cannot challenge this user.' };
    }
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
    return { challenge: newChallenge };
  },

  getUserChallenges(userId) {
    const data = readDb();
    const blocked = getBlockedUserIdSet(data, userId);
    return data.challenges
      .filter(c => {
        if (c.challenger_id !== userId && c.opponent_id !== userId) return false;
        const otherId = c.challenger_id === userId ? c.opponent_id : c.challenger_id;
        return !blocked.has(otherId);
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
          challenger_username: challenger ? challenger.username : (c.challenger_username || 'Unknown'),
          opponent_username: opponent ? opponent.username : (c.opponent_username || 'Unknown'),
          verses
        };
      })
      .reverse();
  },

  respondToChallenge(challengeId, userId, action) {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return { status: 404, error: 'Challenge not found' };

    if (ch.opponent_id !== userId) {
      return { status: 403, error: 'Only the challenged opponent can accept or decline this duel.' };
    }
    if (ch.status !== 'pending_acceptance') {
      return { status: 409, error: `Challenge is already ${ch.status} and cannot be changed.` };
    }

    ch.status = action === 'accept' ? 'accepted' : 'declined';
    if (action === 'accept') {
      ch.accepted_at = new Date().toISOString();
    }
    writeDb(data);
    return { status: 200, challenge: ch };
  },

  updateChallengeScore(challengeId, userId, score, timeSeconds, localDate) {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return { status: 404, error: 'Challenge not found' };

    const isChallenger = ch.challenger_id === userId;
    const isOpponent = ch.opponent_id === userId;
    if (!isChallenger && !isOpponent) {
      return { status: 403, error: 'You are not a participant in this challenge.' };
    }

    if (ch.status === 'pending_acceptance' || ch.status === 'declined') {
      return { status: 409, error: 'Challenge must be accepted before submitting scores.' };
    }
    if (ch.status === 'completed') {
      return { status: 409, error: 'This challenge is already completed.' };
    }

    // Reject duplicate score submissions (SEC-04)
    if (isOpponent && ch.opponent_score !== null && ch.opponent_score !== undefined) {
      return { status: 409, error: 'You have already submitted your score for this challenge.' };
    }
    if (isChallenger && ch.challenger_score !== null && ch.challenger_score !== undefined) {
      return { status: 409, error: 'You have already submitted your score for this challenge.' };
    }

    // R3-05: Minimum duel duration check (>= 3000ms after accepted_at / created_at)
    const startAnchorIso = ch.accepted_at || ch.created_at;
    const startAnchorMs = startAnchorIso ? Date.parse(startAnchorIso) : 0;
    if (startAnchorMs && Date.now() - startAnchorMs < MIN_DUEL_DURATION_MS) {
      return {
        status: 400,
        tooFast: true,
        error: 'Duel score submitted too quickly. Please complete the duel before submitting.'
      };
    }

    const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
    const safeTime = Math.max(1, Math.min(3600, Math.round(Number(timeSeconds) || 30)));
    const today = getEffectiveDate(localDate);
    const player = data.users.find(u => u.id === userId);

    if (player) {
      applyDailyActivity(player, today);
      if (!player.daily_study_time || typeof player.daily_study_time !== 'object') {
        player.daily_study_time = {};
      }
      const prevDay = player.daily_study_time[today] || { seconds: 0, tenMinBonusClaimed: false };
      const nextSeconds = Math.min(86400, (prevDay.seconds || 0) + safeTime);
      const nowMs = Date.now();
      const COOLDOWN_18H_MS = 18 * 60 * 60 * 1000;
      const lastStudyBonusMs = player.last_study_bonus_utc ? Date.parse(player.last_study_bonus_utc) : 0;
      const studyCooldownOk = !lastStudyBonusMs || nowMs - lastStudyBonusMs >= COOLDOWN_18H_MS;
      const hitTenMinBonus =
        studyCooldownOk && !prevDay.tenMinBonusClaimed && nextSeconds >= DAILY_STUDY_GOAL_SECONDS;
      if (hitTenMinBonus) {
        player.last_study_bonus_utc = new Date(nowMs).toISOString();
      }
      player.daily_study_time[today] = {
        seconds: nextSeconds,
        tenMinBonusClaimed: !!(prevDay.tenMinBonusClaimed || hitTenMinBonus)
      };

      player.total_time_seconds = (player.total_time_seconds || 0) + safeTime;
      player.accuracy_sum = (player.accuracy_sum || 0) + safeScore;
      player.accuracy_count = (player.accuracy_count || 0) + 1;
      player.xp = (player.xp || 0) + DUEL_REWARDS.PARTICIPATION_XP + (hitTenMinBonus ? DAILY_STUDY_GOAL_BONUS_XP : 0);
      player.coins = getUserCoins(player) + DUEL_REWARDS.PARTICIPATION_COINS;
      player.gems = player.coins;
      player.coins_updated_at = Date.now();
      player.gems_updated_at = player.coins_updated_at;
    }

    if (isOpponent) {
      ch.opponent_score = safeScore;
      ch.opponent_time = safeTime;
    } else {
      ch.challenger_score = safeScore;
      ch.challenger_time = safeTime;
    }

    if (
      (ch.challenger_score !== null && ch.opponent_score === null) ||
      (ch.opponent_score !== null && ch.challenger_score === null)
    ) {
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
      const challengerUser = data.users.find(u => u.id === ch.challenger_id);
      const opponentUser = data.users.find(u => u.id === ch.opponent_id);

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
        const winner = data.users.find(u => u.id === winnerId);
        const loser = winner && challengerUser && winner.id === challengerUser.id ? opponentUser : challengerUser;
        if (winner) {
          winner.xp = (winner.xp || 0) + DUEL_REWARDS.WINNER_BONUS_XP;
          winner.coins = getUserCoins(winner) + DUEL_REWARDS.WINNER_BONUS_COINS;
          winner.gems = winner.coins;
          winner.coins_updated_at = Date.now();
          winner.gems_updated_at = winner.coins_updated_at;
          winner.duel_wins = (winner.duel_wins || 0) + 1;
        }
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
      status: 200,
      challenge: ch,
      user: player ? computeUserStats(data, player) : null
    };
  },

  // SEC-09: Community Submissions with moderation status, block filtering, and daily reward cap
  getSubmittedResponses(questionId, viewerUserId = null) {
    const data = readDb();
    const blocked = getBlockedUserIdSet(data, viewerUserId);
    return data.submitted_responses
      .filter(r => {
        if (questionId && r.question_id !== questionId) return false;
        if (blocked.has(r.user_id)) return false;
        const st = r.status || 'approved';
        if (st === 'approved') return true;
        // Let the submitting author see their own pending_review submission
        if (st === 'pending_review' && viewerUserId && r.user_id === viewerUserId) return true;
        return false;
      })
      .map(r => {
        const author = data.users.find(u => u.id === r.user_id);
        return {
          id: r.id,
          question_id: r.question_id,
          verse_reference: r.verse_reference,
          verse_text: r.verse_text,
          explanation: r.explanation || '',
          status: r.status || 'approved',
          votes: r.votes || 1,
          created_at: r.created_at,
          author_username: author ? author.username : 'Member'
        };
      });
  },

  submitResponse(userId, questionId, verseReference, verseText, explanation) {
    const data = readDb();
    const pendingCount = data.submitted_responses.filter(
      r => r.user_id === userId && r.status === 'pending_review'
    ).length;
    if (pendingCount >= MAX_PENDING_SUBMISSIONS_PER_USER) {
      return {
        error: `You already have ${MAX_PENDING_SUBMISSIONS_PER_USER} submissions awaiting review. Please wait for moderation before submitting more.`
      };
    }

    // R3-09: Defer XP/Coin reward until moderator approves (0 XP / 0 Coins on pending_review)
    const newEntry = {
      id: data.submitted_responses.length > 0 ? Math.max(...data.submitted_responses.map(r => r.id)) + 1 : 1,
      user_id: userId,
      question_id: String(questionId).slice(0, 80),
      verse_reference: verseReference,
      verse_text: verseText,
      explanation: explanation || '',
      status: 'pending_review',
      reward_granted: false,
      votes: 1,
      created_at: new Date().toISOString()
    };
    data.submitted_responses.push(newEntry);

    writeDb(data);
    return { submission: newEntry, rewarded: false };
  },

  // R2-16: Verify target existence before recording abuse report
  reportContent(reporterId, targetType, targetId, reason, details = '') {
    const data = readDb();
    const cleanTargetId = String(targetId).trim().slice(0, 80);

    if (targetType === 'response') {
      const exists = data.submitted_responses.some(s => String(s.id) === cleanTargetId);
      if (!exists) return { notFound: true, error: 'Reported submission not found.' };
    } else if (targetType === 'user') {
      const exists = data.users.some(
        u => String(u.id) === cleanTargetId || (u.username || '').toLowerCase() === cleanTargetId.toLowerCase()
      );
      if (!exists) return { notFound: true, error: 'Reported user not found.' };
    } else if (targetType === 'challenge') {
      const exists = data.challenges.some(c => String(c.id) === cleanTargetId);
      if (!exists) return { notFound: true, error: 'Reported challenge not found.' };
    }

    const already = data.abuse_reports.some(
      r =>
        r.reporter_id === reporterId &&
        r.target_type === targetType &&
        r.target_id === cleanTargetId
    );
    if (!already) {
      data.abuse_reports.push({
        id: data.abuse_reports.length > 0 ? Math.max(...data.abuse_reports.map(r => r.id || 0)) + 1 : 1,
        reporter_id: reporterId,
        target_type: targetType,
        target_id: cleanTargetId,
        reason: String(reason).trim().slice(0, 100),
        details: String(details || '').trim().slice(0, 500),
        created_at: new Date().toISOString()
      });
    }

    let autoHidden = false;
    if (targetType === 'response') {
      const uniqueReporters = new Set(
        data.abuse_reports
          .filter(r => r.target_type === 'response' && r.target_id === cleanTargetId)
          .map(r => r.reporter_id)
      ).size;
      if (uniqueReporters >= AUTO_HIDE_REPORT_THRESHOLD) {
        const sub = data.submitted_responses.find(s => String(s.id) === cleanTargetId);
        if (sub && sub.status !== 'hidden') {
          sub.status = 'hidden';
          autoHidden = true;
        }
      }
    }

    writeDb(data);
    return { recorded: true, autoHidden };
  },

  // R2-16: Admin moderation queue & status management
  adminListUsers(query = '') {
    const data = readDb();
    const q = String(query || '').trim().toLowerCase();
    const filtered = q
      ? data.users.filter(
          (u) =>
            String(u.username || '').toLowerCase().includes(q) ||
            String(u.contact || '').toLowerCase().includes(q)
        )
      : data.users;
    return [...filtered]
      .sort((a, b) => (Number(b.xp) || 0) - (Number(a.xp) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0))
      .slice(0, 200)
      .map((u) => ({
        id: Number(u.id),
        username: u.username,
        contact: u.contact || '',
        xp: Number(u.xp) || 0,
        streak: Number(u.streak) || 0,
        longest_streak: Number(u.longest_streak) || 0,
        coins: Number(u.coins ?? u.gems) || 0,
        levels_passed: Number(u.levels_passed) || 0,
        duel_wins: Number(u.duel_wins) || 0,
        last_active_date: u.last_active_date || null,
        created_at: u.created_at || null
      }));
  },

  adminUpdateUserEmail(userId, rawEmail) {
    const data = readDb();
    const uid = Number(userId);
    const email = String(rawEmail || '').trim().toLowerCase();
    const contactNorm = normalizeContact(email);
    const user = data.users.find((u) => Number(u.id) === uid);
    if (!user) return { notFound: true };

    const dup = data.users.find(
      (u) => Number(u.id) !== uid && normalizeContact(u.contact) === contactNorm
    );
    if (dup) {
      return { conflict: true, error: 'That email address is already linked to another account.' };
    }

    user.contact = email;
    writeDb(data);
    return {
      ok: true,
      user: {
        id: Number(user.id),
        username: user.username,
        contact: user.contact || '',
        xp: Number(user.xp) || 0,
        streak: Number(user.streak) || 0,
        longest_streak: Number(user.longest_streak) || 0,
        coins: Number(user.coins ?? user.gems) || 0,
        levels_passed: Number(user.levels_passed) || 0,
        duel_wins: Number(user.duel_wins) || 0,
        last_active_date: user.last_active_date || null,
        created_at: user.created_at || null
      }
    };
  },

  adminGetModerationQueue() {
    const data = readDb();
    return {
      pendingResponses: data.submitted_responses.filter(
        r => r.status === 'pending_review' || r.status === 'hidden'
      ),
      reports: data.abuse_reports.slice(-100).reverse()
    };
  },

  adminSetResponseStatus(responseId, status) {
    const data = readDb();
    const sub = data.submitted_responses.find(r => String(r.id) === String(responseId));
    if (!sub) return null;
    sub.status = status;

    // R3-09: Grant deferred +30 XP / +10 Coins once upon first approval (respecting daily cap)
    if (status === 'approved' && !sub.reward_granted) {
      const subDate = normalizeIsoToDate(sub.created_at) || getEffectiveDate();
      const rewardedSameDay = data.submitted_responses.filter(
        r =>
          r.user_id === sub.user_id &&
          Boolean(r.reward_granted) &&
          (normalizeIsoToDate(r.created_at) || getEffectiveDate()) === subDate
      ).length;
      if (rewardedSameDay < MAX_DAILY_REWARDED_SUBMISSIONS) {
        const user = data.users.find(u => u.id === sub.user_id);
        if (user) {
          user.xp = (user.xp || 0) + RESPONSE_SUBMISSION_XP;
          user.coins = getUserCoins(user) + RESPONSE_SUBMISSION_COINS;
          user.gems = user.coins;
          user.coins_updated_at = Date.now();
          user.gems_updated_at = user.coins_updated_at;
        }
        sub.reward_granted = true;
      }
    }

    writeDb(data);
    return sub;
  },

  // SEC-02, R2-08, R3-07: Scope reset tokens strictly by user_id & non-empty normalized contact
  createResetToken(userId, contact, rawCode) {
    const contactNorm = normalizeContact(contact);
    if (!contactNorm) return false;
    const data = readDb();
    data.reset_tokens = data.reset_tokens.filter(t => t.user_id !== userId);
    data.reset_tokens.push({
      user_id: userId,
      contact: contactNorm,
      code_hmac: hmacScopedCode('reset', contactNorm, rawCode),
      attempts: 0,
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      created_at: new Date().toISOString()
    });
    writeDb(data);
    return true;
  },

  verifyAndConsumeResetToken(contact, rawCode) {
    const contactNorm = normalizeContact(contact);
    if (!contactNorm) return { ok: false, locked: false };
    const data = readDb();
    const now = Date.now();
    const idx = data.reset_tokens.findIndex(
      t => normalizeContact(t.contact) === contactNorm
    );
    if (idx === -1) return { ok: false, locked: false };

    const rec = data.reset_tokens[idx];
    if (new Date(rec.expires_at).getTime() <= now) {
      data.reset_tokens.splice(idx, 1);
      writeDb(data);
      return { ok: false, expired: true };
    }

    const expectedHmac = hmacScopedCode('reset', contactNorm, rawCode);
    if (timingSafeHexEqual(rec.code_hmac, expectedHmac)) {
      data.reset_tokens.splice(idx, 1);
      writeDb(data);
      return { ok: true, userId: rec.user_id };
    }

    rec.attempts = (Number(rec.attempts) || 0) + 1;
    const locked = rec.attempts >= MAX_OTP_ATTEMPTS;
    if (locked) {
      data.reset_tokens.splice(idx, 1);
    }
    writeDb(data);
    return { ok: false, locked };
  },

  // SEC-03: Hardened Device Transfer Codes (HMAC-SHA256 + timingSafeEqual + 5-attempt lockout + 10m TTL)
  createDeviceTransferCode(userId, username, rawCode, ttlMinutes = 10) {
    const data = readDb();
    const now = Date.now();
    const cleanUser = String(username || '').trim();
    const cleanLower = cleanUser.toLowerCase();
    data.device_transfers = (data.device_transfers || []).filter(
      t =>
        t &&
        new Date(t.expires_at).getTime() > now &&
        t.user_id !== userId &&
        (t.username || '').toLowerCase() !== cleanLower
    );
    const entry = {
      user_id: userId,
      username: cleanUser,
      code_hmac: hmacScopedCode('transfer', cleanLower, rawCode),
      attempts: 0,
      expires_at: new Date(now + ttlMinutes * 60 * 1000).toISOString(),
      created_at: new Date(now).toISOString()
    };
    data.device_transfers.push(entry);
    writeDb(data);
    return entry;
  },

  consumeDeviceTransferCode(username, rawCode) {
    const data = readDb();
    const now = Date.now();
    const cleanLower = String(username || '').trim().toLowerCase();
    if (!cleanLower || !rawCode) return { user: null, locked: false };

    const transfers = data.device_transfers || [];
    const idx = transfers.findIndex(
      t => t && (t.username || '').toLowerCase() === cleanLower
    );
    if (idx === -1) return { user: null, locked: false };

    const rec = transfers[idx];
    if (new Date(rec.expires_at).getTime() <= now) {
      transfers.splice(idx, 1);
      writeDb(data);
      return { user: null, expired: true };
    }

    const expectedHmac = hmacScopedCode('transfer', cleanLower, rawCode);
    if (timingSafeHexEqual(rec.code_hmac, expectedHmac)) {
      transfers.splice(idx, 1);
      writeDb(data);
      const user = data.users.find(u => u.id === rec.user_id) || null;
      return { user, locked: false };
    }

    rec.attempts = (Number(rec.attempts) || 0) + 1;
    const locked = rec.attempts >= MAX_TRANSFER_ATTEMPTS;
    if (locked) {
      transfers.splice(idx, 1);
    }
    writeDb(data);
    return { user: null, locked };
  },

  // SEC-19: Optional idempotent seeding for App Store / Play Store demo reviewer accounts
  async ensureReviewerDemoAccounts() {
    if (process.env.SEED_REVIEWER_ACCOUNTS !== 'true') return;
    const demoPass = (process.env.REVIEWER_DEMO_PASSWORD || '').trim();
    if (!demoPass || Buffer.byteLength(demoPass, 'utf8') < 10) return;
    const data = readDb();
    let changed = false;

    const ensure = async (username, contact, xp, streak) => {
      let u = data.users.find(x => x.username.toLowerCase() === username.toLowerCase());
      if (!u) {
        const hash = await bcrypt.hash(demoPass, 12);
        u = {
          id: data.users.length > 0 ? Math.max(...data.users.map(x => x.id)) + 1 : 1,
          username,
          contact,
          password_hash: hash,
          token_version: 1,
          streak,
          longest_streak: streak,
          last_active_date: getEffectiveDate(),
          streak_freezes: 1,
          lost_streak: 0,
          lost_streak_date: null,
          coins: 160,
          gems: 160,
          xp,
          total_time_seconds: 920,
          levels_passed: 3,
          accuracy_sum: 285,
          accuracy_count: 3,
          duel_wins: 1,
          created_at: new Date().toISOString()
        };
        data.users.push(u);
        changed = true;
      }
      return u;
    };

    const demo = await ensure('reviewer_demo', 'reviewer_demo@hidin.app', 180, 4);
    const friend = await ensure('reviewer_friend', 'reviewer_friend@hidin.app', 145, 3);

    const alreadyFriends = data.friends.some(
      f =>
        (f.user_id === demo.id && f.friend_id === friend.id) ||
        (f.user_id === friend.id && f.friend_id === demo.id)
    );
    if (!alreadyFriends) {
      data.friends.push({
        id: data.friends.length > 0 ? Math.max(...data.friends.map(f => f.id)) + 1 : 1,
        user_id: demo.id,
        friend_id: friend.id,
        created_at: new Date().toISOString()
      });
      changed = true;
    }

    const alreadyHasChallenge = data.challenges.some(
      c =>
        (c.challenger_id === friend.id && c.opponent_id === demo.id) ||
        (c.challenger_id === demo.id && c.opponent_id === friend.id)
    );
    if (!alreadyHasChallenge && ALL_VERSES.length >= 2) {
      data.challenges.push({
        id: data.challenges.length > 0 ? Math.max(...data.challenges.map(c => c.id || 0)) + 1 : 1,
        challenger_id: friend.id,
        opponent_id: demo.id,
        challenger_username: friend.username,
        opponent_username: demo.username,
        category_title: 'Soul Winning',
        challenger_score: null,
        challenger_time: null,
        opponent_score: null,
        opponent_time: null,
        winner_username: null,
        status: 'pending_acceptance',
        verses_json: JSON.stringify(ALL_VERSES.slice(0, 2)),
        created_at: new Date().toISOString()
      });
      changed = true;
    }

    if (changed) {
      writeDb(data);
      await flushDatabase();
    }
  }
};

function dispatch(methodName) {
  return async (...args) => {
    if (pgStore && typeof pgStore[methodName] === 'function') {
      return pgStore[methodName](...args);
    }
    return memoryDb[methodName](...args);
  };
}

export const db = {
  init: initDatabase,
  close: closeDatabase,
  flush: flushDatabase,
  getStorageInfo,
  getEffectiveDate,
  computeUserStats: dispatch('computeUserStats'),
  computePublicUserStats: dispatch('computePublicUserStats'),
  findUserByUsername: dispatch('findUserByUsername'),
  findUserById: dispatch('findUserById'),
  findUserByContact: dispatch('findUserByContact'),
  createUser: dispatch('createUser'),
  bumpTokenVersion: dispatch('bumpTokenVersion'),
  storeRefreshToken: dispatch('storeRefreshToken'),
  consumeAndRotateRefreshToken: dispatch('consumeAndRotateRefreshToken'),
  revokeAllRefreshTokensForUser: dispatch('revokeAllRefreshTokensForUser'),
  revokeRefreshTokenByRaw: dispatch('revokeRefreshTokenByRaw'),
  deleteUserAccount: dispatch('deleteUserAccount'),
  syncUserStreak: dispatch('syncUserStreak'),
  repairUserStreak: dispatch('repairUserStreak'),
  buyStreakFreeze: dispatch('buyStreakFreeze'),
  dismissLostStreak: dispatch('dismissLostStreak'),
  updateUser: dispatch('updateUser'),
  syncClientStats: dispatch('syncClientStats'),
  getUserCustomCourses: dispatch('getUserCustomCourses'),
  searchUsers: dispatch('searchUsers'),
  getUserProgress: dispatch('getUserProgress'),
  recordVerseResult: dispatch('recordVerseResult'),
  recordCompletedLesson: dispatch('recordCompletedLesson'),
  passUnitExamByAttempts: dispatch('passUnitExamByAttempts'),
  getUserCompletedLessons: dispatch('getUserCompletedLessons'),
  isBlockedBetween: dispatch('isBlockedBetween'),
  blockUser: dispatch('blockUser'),
  unblockUser: dispatch('unblockUser'),
  getBlockedUsers: dispatch('getBlockedUsers'),
  addFriend: dispatch('addFriend'),
  getFriends: dispatch('getFriends'),
  getFriendsLeaderboard: dispatch('getFriendsLeaderboard'),
  createChallenge: dispatch('createChallenge'),
  getUserChallenges: dispatch('getUserChallenges'),
  respondToChallenge: dispatch('respondToChallenge'),
  updateChallengeScore: dispatch('updateChallengeScore'),
  getSubmittedResponses: dispatch('getSubmittedResponses'),
  submitResponse: dispatch('submitResponse'),
  reportContent: dispatch('reportContent'),
  adminListUsers: dispatch('adminListUsers'),
  adminUpdateUserEmail: dispatch('adminUpdateUserEmail'),
  adminGetModerationQueue: dispatch('adminGetModerationQueue'),
  adminSetResponseStatus: dispatch('adminSetResponseStatus'),
  createResetToken: dispatch('createResetToken'),
  verifyAndConsumeResetToken: dispatch('verifyAndConsumeResetToken'),
  createDeviceTransferCode: dispatch('createDeviceTransferCode'),
  consumeDeviceTransferCode: dispatch('consumeDeviceTransferCode'),
  ensureReviewerDemoAccounts: dispatch('ensureReviewerDemoAccounts')
};
