import fs from 'fs';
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
import { ALL_VERSES } from './seedData.js';

const DEFAULT_MAX_USER_PROGRESS_ROWS = 2000;
const DEFAULT_MAX_DAILY_LESSON_XP = 600;
const DEFAULT_MAX_DAILY_LESSON_COINS = 120;
const DEFAULT_MIN_DUEL_DURATION_MS = 3000;
const DEFAULT_UNIT_EXAM_REQUIRED_FAILS = 2;
const DEFAULT_MAX_SYNC_PROGRESS_DELTA = 25;
const MAX_CUSTOM_COURSES_TOTAL = 20;
const MAX_CUSTOM_COURSE_BYTES = 64 * 1024;
const UUID_RFC4122_FALLBACK_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KJV_VERSE_ID_FALLBACK_REGEX = /^kjv-[a-z0-9]+-\d{1,3}-\d{1,3}$/i;

function pgDateToYmd(val) {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return val.toISOString().split('T')[0];
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function pgIso(val) {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toNum(val, fallback = 0) {
  if (val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeUserRow(row, dailyStudyMap = {}) {
  if (!row) return undefined;
  const coins = toNum(row.coins, 100);
  const coinsUpdatedAt = toNum(row.coins_updated_at, 0);
  return {
    id: toNum(row.id),
    username: row.username,
    contact: row.contact || '',
    contact_normalized: row.contact_normalized || '',
    password_hash: row.password_hash,
    token_version: toNum(row.token_version, 1),
    streak: toNum(row.streak, 0),
    longest_streak: toNum(row.longest_streak, 0),
    last_active_date: pgDateToYmd(row.last_active_date),
    streak_freezes: toNum(row.streak_freezes, 0),
    lost_streak: toNum(row.lost_streak, 0),
    lost_streak_date: pgDateToYmd(row.lost_streak_date),
    streak_saved_date: pgDateToYmd(row.streak_saved_date),
    coins,
    gems: coins,
    xp: toNum(row.xp, 0),
    total_time_seconds: toNum(row.total_time_seconds, 0),
    levels_passed: toNum(row.levels_passed, 0),
    accuracy_sum: toNum(row.accuracy_sum, 0),
    accuracy_count: toNum(row.accuracy_count, 0),
    duel_wins: toNum(row.duel_wins, 0),
    coins_updated_at: coinsUpdatedAt,
    gems_updated_at: coinsUpdatedAt,
    last_daily_bonus_utc: pgIso(row.last_daily_bonus_utc),
    last_study_bonus_utc: pgIso(row.last_study_bonus_utc),
    last_synced_at: pgIso(row.last_synced_at),
    created_at: pgIso(row.created_at),
    updated_at: pgIso(row.updated_at),
    daily_study_time: dailyStudyMap
  };
}

function normalizeProgressRow(row) {
  return {
    id: toNum(row.id),
    user_id: toNum(row.user_id),
    verse_id: row.verse_id,
    first_learned_date: pgDateToYmd(row.first_learned_date),
    last_reviewed_date: pgDateToYmd(row.last_reviewed_date),
    times_correct: toNum(row.times_correct, 0),
    times_incorrect: toNum(row.times_incorrect, 0),
    needs_review: row.needs_review ? 1 : 0,
    days_learned: toNum(row.days_learned, 1)
  };
}

function normalizeCompletedLessonRow(row) {
  return {
    id: toNum(row.id),
    user_id: toNum(row.user_id),
    lesson_id: row.lesson_id,
    client_event_id: row.client_event_id || null,
    score: toNum(row.score, 0),
    passed: row.passed !== false,
    passed_by_attempts: !!row.passed_by_attempts,
    elapsed_seconds: toNum(row.elapsed_seconds, 0),
    xp_earned: toNum(row.xp_earned, 0),
    coins_earned: toNum(row.coins_earned, 0),
    local_date: pgDateToYmd(row.local_date),
    completed_at: pgIso(row.completed_at)
  };
}

function normalizeCustomCourseRow(row) {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  return {
    id: row.id,
    user_id: toNum(row.user_id),
    title: row.title || 'Custom Course',
    selectedVerses: Array.isArray(payload.selectedVerses) ? payload.selectedVerses : [],
    includeLearned: !!payload.includeLearned,
    learnedVerses: Array.isArray(payload.learnedVerses) ? payload.learnedVerses : [],
    includeHard: !!payload.includeHard,
    hardVerses: Array.isArray(payload.hardVerses) ? payload.hardVerses : [],
    createdAt: pgIso(row.created_at),
    updatedAt: pgIso(row.updated_at),
    deletedAt: pgIso(row.deleted_at)
  };
}

function normalizeChallengeRow(row) {
  let verses = [];
  if (Array.isArray(row.verses_json)) {
    verses = row.verses_json;
  } else if (typeof row.verses_json === 'string') {
    try {
      verses = JSON.parse(row.verses_json);
    } catch {
      verses = [];
    }
  }
  return {
    id: toNum(row.id),
    challenger_id: toNum(row.challenger_id),
    opponent_id: toNum(row.opponent_id),
    challenger_username: row.challenger_uname || row.challenger_username || 'Unknown',
    opponent_username: row.opponent_uname || row.opponent_username || 'Unknown',
    category_title: row.category_title || 'Soul Winning',
    challenger_score: row.challenger_score !== null && row.challenger_score !== undefined ? Number(row.challenger_score) : null,
    challenger_time: row.challenger_time !== null && row.challenger_time !== undefined ? Number(row.challenger_time) : null,
    opponent_score: row.opponent_score !== null && row.opponent_score !== undefined ? Number(row.opponent_score) : null,
    opponent_time: row.opponent_time !== null && row.opponent_time !== undefined ? Number(row.opponent_time) : null,
    winner_id: row.winner_id !== null && row.winner_id !== undefined ? toNum(row.winner_id) : null,
    winner_username: row.winner_username || null,
    status: row.status,
    verses_json: JSON.stringify(verses),
    verses,
    accepted_at: pgIso(row.accepted_at),
    created_at: pgIso(row.created_at)
  };
}

async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {}
    throw err;
  } finally {
    client.release();
  }
}

export async function applyMigrationsAndCutover(pool, migrationFiles, helpers, postCutoverFiles = []) {
  // Partition any 004+/005+ files if passed inside migrationFiles so 003_migrated_app_state_v1
  // ALWAYS completes BEFORE 004_drop_legacy_app_state.sql runs.
  const preFiles = [];
  const postFiles = [];
  for (const mf of migrationFiles || []) {
    if (!mf) continue;
    if (/004_drop_legacy_app_state|005_submission_reward_deferral/i.test(mf)) {
      postFiles.push(mf);
    } else {
      preFiles.push(mf);
    }
  }
  for (const pf of postCutoverFiles || []) {
    if (pf && !postFiles.includes(pf)) {
      postFiles.push(pf);
    }
  }

  for (const mf of preFiles) {
    if (mf && fs.existsSync(mf)) {
      const ddl = fs.readFileSync(mf, 'utf-8');
      await pool.query(ddl);
    }
  }

  const MIGRATION_KEY = '003_migrated_app_state_v1';
  const already = await pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [MIGRATION_KEY]);
  if (already.rows.length > 0) {
    // Still run idempotent post-cutover migrations (004 drop app_state, 005 reward_granted)
    for (const pf of postFiles) {
      if (pf && fs.existsSync(pf)) {
        const ddl = fs.readFileSync(pf, 'utf-8');
        await pool.query(ddl);
      }
    }
    const cnt = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
    return { migrated: false, userCount: cnt.rows[0]?.cnt || 0 };
  }

  const reg = await pool.query("SELECT to_regclass('public.app_state') AS tbl");
  const hasAppState = Boolean(reg.rows[0]?.tbl);

  let migratedCounts = {
    users: 0,
    daily_study_log: 0,
    user_progress: 0,
    completed_lessons: 0,
    friends: 0,
    user_blocks: 0,
    challenges: 0,
    custom_courses: 0,
    submitted_responses: 0,
    abuse_reports: 0,
    skipped_orphan_challenges: 0
  };

  await withTransaction(pool, async (client) => {
    const existingUsers = await client.query('SELECT COUNT(*)::int AS cnt FROM users');
    const usersCount = existingUsers.rows[0]?.cnt || 0;

    if (usersCount === 0 && hasAppState) {
      const st = await client.query('SELECT data FROM app_state WHERE id = 1');
      const d = st.rows[0]?.data;
      if (d && typeof d === 'object') {
        const validUserIds = new Set();
        const usernameToId = new Map();

        // 1. Users + daily_study_log
        for (const u of Array.isArray(d.users) ? d.users : []) {
          if (!u || !u.username) continue;
          const uid = toNum(u.id);
          if (!uid) continue;
          const coins = typeof u.coins === 'number' ? u.coins : (typeof u.gems === 'number' ? u.gems : 100);
          const contact = String(u.contact || '').trim();
          const contactNorm = helpers.normalizeContact(contact);
          const coinsUpdatedAt = toNum(u.coins_updated_at || u.gems_updated_at, 0);

          await client.query(
            `INSERT INTO users (
              id, username, contact, contact_normalized, password_hash, token_version,
              streak, longest_streak, last_active_date, streak_freezes,
              lost_streak, lost_streak_date, streak_saved_date,
              coins, xp, total_time_seconds, levels_passed,
              accuracy_sum, accuracy_count, duel_wins,
              coins_updated_at, last_synced_at, last_daily_bonus_utc, last_study_bonus_utc,
              created_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6,
              $7, $8, $9, $10,
              $11, $12, $13,
              $14, $15, $16, $17,
              $18, $19, $20,
              $21, $22, $23, $24,
              COALESCE($25::timestamptz, NOW()), NOW()
            ) ON CONFLICT (id) DO NOTHING`,
            [
              uid,
              String(u.username).trim(),
              contact,
              contactNorm,
              String(u.password_hash || ''),
              toNum(u.token_version, 1),
              toNum(u.streak, 0),
              toNum(u.longest_streak, toNum(u.streak, 0)),
              pgDateToYmd(u.last_active_date),
              toNum(u.streak_freezes, 0),
              toNum(u.lost_streak, 0),
              pgDateToYmd(u.lost_streak_date),
              pgDateToYmd(u.streak_saved_date),
              coins,
              toNum(u.xp, 0),
              toNum(u.total_time_seconds, 0),
              toNum(u.levels_passed, 0),
              toNum(u.accuracy_sum, 0),
              toNum(u.accuracy_count, 0),
              toNum(u.duel_wins, 0),
              coinsUpdatedAt,
              pgIso(u.last_synced_at),
              pgIso(u.last_daily_bonus_utc),
              pgIso(u.last_study_bonus_utc),
              pgIso(u.created_at)
            ]
          );
          validUserIds.add(uid);
          usernameToId.set(String(u.username).trim().toLowerCase(), uid);
          migratedCounts.users += 1;

          if (u.daily_study_time && typeof u.daily_study_time === 'object') {
            for (const [dateStr, entry] of Object.entries(u.daily_study_time)) {
              const cleanDate = pgDateToYmd(dateStr);
              if (!cleanDate || !entry || typeof entry !== 'object') continue;
              await client.query(
                `INSERT INTO daily_study_log (user_id, study_date, seconds, ten_min_bonus_claimed)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (user_id, study_date) DO NOTHING`,
                [uid, cleanDate, Math.max(0, Math.min(86400, toNum(entry.seconds, 0))), !!entry.tenMinBonusClaimed]
              );
              migratedCounts.daily_study_log += 1;
            }
          }
        }

        // 2. user_progress
        for (const p of Array.isArray(d.user_progress) ? d.user_progress : []) {
          const uid = toNum(p?.user_id);
          if (!uid || !validUserIds.has(uid) || !p.verse_id) continue;
          const pid = toNum(p.id);
          await client.query(
            `INSERT INTO user_progress (
              id, user_id, verse_id, first_learned_date, last_reviewed_date,
              times_correct, times_incorrect, needs_review, days_learned
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (user_id, verse_id) DO NOTHING`,
            [
              pid || undefined,
              uid,
              String(p.verse_id).trim().slice(0, 80),
              pgDateToYmd(p.first_learned_date),
              pgDateToYmd(p.last_reviewed_date),
              toNum(p.times_correct, 0),
              toNum(p.times_incorrect, 0),
              Boolean(p.needs_review),
              Math.max(1, toNum(p.days_learned, 1))
            ]
          );
          migratedCounts.user_progress += 1;
        }

        // 3. completed_lessons
        for (const c of Array.isArray(d.completed_lessons) ? d.completed_lessons : []) {
          const uid = toNum(c?.user_id);
          if (!uid || !validUserIds.has(uid) || !c.lesson_id) continue;
          const cid = toNum(c.id);
          const evId = typeof c.client_event_id === 'string' && c.client_event_id.trim() ? c.client_event_id.trim().slice(0, 80) : null;
          await client.query(
            `INSERT INTO completed_lessons (
              id, user_id, lesson_id, client_event_id, score, passed,
              passed_by_attempts, elapsed_seconds, xp_earned, coins_earned,
              local_date, completed_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12::timestamptz, NOW()))
            ON CONFLICT DO NOTHING`,
            [
              cid || undefined,
              uid,
              String(c.lesson_id).trim().slice(0, 120),
              evId,
              toNum(c.score, 0),
              c.passed !== false,
              !!c.passed_by_attempts,
              toNum(c.elapsed_seconds, 0),
              toNum(c.xp_earned, 0),
              toNum(c.coins_earned, 0),
              pgDateToYmd(c.local_date) || pgDateToYmd(c.completed_at),
              pgIso(c.completed_at)
            ]
          );
          migratedCounts.completed_lessons += 1;
        }

        // 4. friends
        for (const f of Array.isArray(d.friends) ? d.friends : []) {
          const uid = toNum(f?.user_id);
          const fid = toNum(f?.friend_id);
          if (!uid || !fid || !validUserIds.has(uid) || !validUserIds.has(fid)) continue;
          await client.query(
            `INSERT INTO friends (id, user_id, friend_id, created_at)
             VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW()))
             ON CONFLICT (user_id, friend_id) DO NOTHING`,
            [toNum(f.id) || undefined, uid, fid, pgIso(f.created_at)]
          );
          migratedCounts.friends += 1;
        }

        // 5. user_blocks
        for (const b of Array.isArray(d.user_blocks) ? d.user_blocks : []) {
          const a = toNum(b?.blocker_id);
          const x = toNum(b?.blocked_id);
          if (!a || !x || !validUserIds.has(a) || !validUserIds.has(x)) continue;
          await client.query(
            `INSERT INTO user_blocks (blocker_id, blocked_id, created_at)
             VALUES ($1, $2, COALESCE($3::timestamptz, NOW()))
             ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
            [a, x, pgIso(b.created_at)]
          );
          migratedCounts.user_blocks += 1;
        }

        // 6. challenges (map legacy 'pending' -> 'pending_acceptance', skip orphan FKs cleanly)
        const allowedChallengeStatuses = new Set(['pending_acceptance', 'accepted', 'ready', 'completed', 'declined']);
        for (const ch of Array.isArray(d.challenges) ? d.challenges : []) {
          const cid = toNum(ch?.challenger_id);
          const oid = toNum(ch?.opponent_id);
          if (!cid || !oid || !validUserIds.has(cid) || !validUserIds.has(oid)) {
            migratedCounts.skipped_orphan_challenges += 1;
            continue;
          }
          let status = ch.status === 'pending' ? 'pending_acceptance' : String(ch.status || 'pending_acceptance');
          if (!allowedChallengeStatuses.has(status)) status = 'pending_acceptance';
          const winnerId =
            ch.winner_username && ch.winner_username !== 'Tie'
              ? usernameToId.get(String(ch.winner_username).toLowerCase()) || null
              : null;
          let versesJson = '[]';
          if (typeof ch.verses_json === 'string') {
            try {
              JSON.parse(ch.verses_json);
              versesJson = ch.verses_json;
            } catch {
              versesJson = '[]';
            }
          } else if (Array.isArray(ch.verses_json)) {
            versesJson = JSON.stringify(ch.verses_json);
          }

          await client.query(
            `INSERT INTO challenges (
              id, challenger_id, opponent_id, challenger_username, opponent_username,
              category_title, challenger_score, challenger_time, opponent_score, opponent_time,
              winner_id, winner_username, status, verses_json, accepted_at, created_at
            ) VALUES (
              $1, $2, $3, $4, $5,
              $6, $7, $8, $9, $10,
              $11, $12, $13, $14::jsonb, $15, COALESCE($16::timestamptz, NOW())
            ) ON CONFLICT (id) DO NOTHING`,
            [
              toNum(ch.id) || undefined,
              cid,
              oid,
              String(ch.challenger_username || ''),
              String(ch.opponent_username || ''),
              String(ch.category_title || 'Soul Winning'),
              ch.challenger_score !== null && ch.challenger_score !== undefined ? Number(ch.challenger_score) : null,
              ch.challenger_time !== null && ch.challenger_time !== undefined ? Math.round(Number(ch.challenger_time)) : null,
              ch.opponent_score !== null && ch.opponent_score !== undefined ? Number(ch.opponent_score) : null,
              ch.opponent_time !== null && ch.opponent_time !== undefined ? Math.round(Number(ch.opponent_time)) : null,
              winnerId,
              ch.winner_username || null,
              status,
              versesJson,
              pgIso(ch.accepted_at),
              pgIso(ch.created_at)
            ]
          );
          migratedCounts.challenges += 1;
        }

        // 7. custom_courses
        for (const cc of Array.isArray(d.custom_courses) ? d.custom_courses : []) {
          const uid = toNum(cc?.user_id);
          if (!uid || !validUserIds.has(uid) || !cc.id) continue;
          const payload = {
            selectedVerses: Array.isArray(cc.selectedVerses) ? cc.selectedVerses : [],
            includeLearned: !!cc.includeLearned,
            learnedVerses: Array.isArray(cc.learnedVerses) ? cc.learnedVerses : [],
            includeHard: !!cc.includeHard,
            hardVerses: Array.isArray(cc.hardVerses) ? cc.hardVerses : []
          };
          await client.query(
            `INSERT INTO custom_courses (id, user_id, title, payload, created_at, updated_at, deleted_at)
             VALUES ($1, $2, $3, $4::jsonb, COALESCE($5::timestamptz, NOW()), COALESCE($6::timestamptz, NOW()), $7)
             ON CONFLICT (user_id, id) DO NOTHING`,
            [
              String(cc.id).trim().slice(0, 80),
              uid,
              String(cc.title || 'Custom Course').trim().slice(0, 120),
              JSON.stringify(payload),
              pgIso(cc.createdAt),
              pgIso(cc.updatedAt),
              pgIso(cc.deletedAt)
            ]
          );
          migratedCounts.custom_courses += 1;
        }

        // 8. submitted_responses (pre-moderation legacy rows default to 'approved')
        const allowedRespStatuses = new Set(['pending_review', 'approved', 'rejected', 'hidden']);
        for (const r of Array.isArray(d.submitted_responses) ? d.submitted_responses : []) {
          const uid = toNum(r?.user_id);
          if (!uid || !validUserIds.has(uid) || !r.question_id) continue;
          const stVal = allowedRespStatuses.has(r.status) ? r.status : 'approved';
          await client.query(
            `INSERT INTO submitted_responses (
              id, user_id, question_id, verse_reference, verse_text, explanation, status, votes, created_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()))
            ON CONFLICT (id) DO NOTHING`,
            [
              toNum(r.id) || undefined,
              uid,
              String(r.question_id).trim().slice(0, 80),
              String(r.verse_reference || ''),
              String(r.verse_text || ''),
              String(r.explanation || ''),
              stVal,
              toNum(r.votes, 1),
              pgIso(r.created_at)
            ]
          );
          migratedCounts.submitted_responses += 1;
        }

        // 9. abuse_reports
        for (const rep of Array.isArray(d.abuse_reports) ? d.abuse_reports : []) {
          const uid = toNum(rep?.reporter_id);
          if (!uid || !validUserIds.has(uid) || !rep.target_type || !rep.target_id) continue;
          await client.query(
            `INSERT INTO abuse_reports (id, reporter_id, target_type, target_id, reason, details, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()))
             ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING`,
            [
              toNum(rep.id) || undefined,
              uid,
              String(rep.target_type),
              String(rep.target_id).slice(0, 80),
              String(rep.reason || 'other').slice(0, 100),
              String(rep.details || '').slice(0, 500),
              pgIso(rep.created_at)
            ]
          );
          migratedCounts.abuse_reports += 1;
        }

        // 10. Reset all BIGSERIAL sequences to MAX(id)
        const serialTables = [
          'users',
          'refresh_tokens',
          'reset_tokens',
          'device_transfers',
          'user_progress',
          'completed_lessons',
          'friends',
          'challenges',
          'submitted_responses',
          'abuse_reports'
        ];
        for (const tbl of serialTables) {
          await client.query(
            `SELECT setval(
               pg_get_serial_sequence($1, 'id'),
               COALESCE((SELECT MAX(id) FROM ${tbl}), 1),
               (SELECT COUNT(*) > 0 FROM ${tbl})
             )`,
            [tbl]
          );
        }
      }
    }

    await client.query(
      'INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING',
      [MIGRATION_KEY]
    );
  });

  // R3-08 & R3-09: Execute post-cutover migrations AFTER 003_migrated_app_state_v1 is committed
  for (const pf of postFiles) {
    if (pf && fs.existsSync(pf)) {
      const ddl = fs.readFileSync(pf, 'utf-8');
      await pool.query(ddl);
    }
  }

  const finalCnt = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
  return {
    migrated: migratedCounts.users > 0,
    counts: migratedCounts,
    userCount: finalCnt.rows[0]?.cnt || 0
  };
}

export function createPgStore(pool, helpers = {}) {
  const MAX_USER_PROGRESS_ROWS = helpers.MAX_USER_PROGRESS_ROWS || DEFAULT_MAX_USER_PROGRESS_ROWS;
  const MAX_DAILY_LESSON_XP = helpers.MAX_DAILY_LESSON_XP || DEFAULT_MAX_DAILY_LESSON_XP;
  const MAX_DAILY_LESSON_COINS = helpers.MAX_DAILY_LESSON_COINS || DEFAULT_MAX_DAILY_LESSON_COINS;
  const MIN_DUEL_DURATION_MS = helpers.MIN_DUEL_DURATION_MS || DEFAULT_MIN_DUEL_DURATION_MS;
  const UNIT_EXAM_REQUIRED_FAILS = helpers.UNIT_EXAM_REQUIRED_FAILS || DEFAULT_UNIT_EXAM_REQUIRED_FAILS;
  const MAX_SYNC_PROGRESS_DELTA = helpers.MAX_SYNC_PROGRESS_DELTA || DEFAULT_MAX_SYNC_PROGRESS_DELTA;

  const checkValidUuid = (val) =>
    typeof helpers.isValidUuid === 'function'
      ? helpers.isValidUuid(val)
      : typeof val === 'string' && UUID_RFC4122_FALLBACK_REGEX.test(val.trim());

  async function loadActiveCustomCourses(clientOrPool, uid) {
    const res = await clientOrPool.query(
      'SELECT id, payload, deleted_at FROM custom_courses WHERE user_id = $1 AND deleted_at IS NULL',
      [uid]
    );
    return res.rows.map((r) => ({
      id: r.id,
      payload: r.payload && typeof r.payload === 'object' ? r.payload : {},
      deleted_at: r.deleted_at
    }));
  }

  async function resolveAuthorizedLesson(clientOrPool, uid, cleanLessonId) {
    if (!cleanLessonId) return { valid: false, isSectionFinal: false, isReviewLesson: false };
    if (helpers.KNOWN_LESSON_IDS && helpers.KNOWN_LESSON_IDS.has(cleanLessonId)) {
      return {
        valid: true,
        isSectionFinal: Boolean(helpers.SECTION_FINAL_LESSON_IDS && helpers.SECTION_FINAL_LESSON_IDS.has(cleanLessonId)),
        isReviewLesson: cleanLessonId === 'review-session'
      };
    }
    const activeCourses = await loadActiveCustomCourses(clientOrPool, uid);
    if (typeof helpers.resolveAuthorizedLessonFromCourses === 'function') {
      return helpers.resolveAuthorizedLessonFromCourses(activeCourses, cleanLessonId);
    }
    return { valid: false, isSectionFinal: false, isReviewLesson: false };
  }

  async function isAuthorizedVerse(clientOrPool, uid, cleanVerseId, cachedCourses = null) {
    if (!cleanVerseId) return false;
    if (helpers.KNOWN_VERSE_IDS && helpers.KNOWN_VERSE_IDS.has(cleanVerseId)) return true;
    if (KJV_VERSE_ID_FALLBACK_REGEX.test(cleanVerseId)) return true;
    const activeCourses = cachedCourses || (await loadActiveCustomCourses(clientOrPool, uid));
    if (typeof helpers.isAuthorizedVerseFromCourses === 'function') {
      return helpers.isAuthorizedVerseFromCourses(activeCourses, cleanVerseId);
    }
    return false;
  }

  async function loadDailyStudyMap(clientOrPool, userId) {
    const res = await clientOrPool.query(
      'SELECT study_date, seconds, ten_min_bonus_claimed FROM daily_study_log WHERE user_id = $1',
      [userId]
    );
    const map = {};
    for (const r of res.rows) {
      const k = pgDateToYmd(r.study_date);
      if (k) {
        map[k] = {
          seconds: toNum(r.seconds, 0),
          tenMinBonusClaimed: !!r.ten_min_bonus_claimed
        };
      }
    }
    return map;
  }

  async function persistUserCore(client, user) {
    await client.query(
      `UPDATE users SET
         streak = $2,
         longest_streak = $3,
         last_active_date = $4,
         streak_freezes = $5,
         lost_streak = $6,
         lost_streak_date = $7,
         streak_saved_date = $8,
         coins = $9,
         xp = $10,
         total_time_seconds = $11,
         levels_passed = $12,
         accuracy_sum = $13,
         accuracy_count = $14,
         duel_wins = $15,
         coins_updated_at = $16,
         last_synced_at = $17,
         last_daily_bonus_utc = $18,
         last_study_bonus_utc = $19,
         updated_at = NOW()
       WHERE id = $1`,
      [
        user.id,
        toNum(user.streak, 0),
        toNum(user.longest_streak, 0),
        pgDateToYmd(user.last_active_date),
        toNum(user.streak_freezes, 0),
        toNum(user.lost_streak, 0),
        pgDateToYmd(user.lost_streak_date),
        pgDateToYmd(user.streak_saved_date),
        helpers.getUserCoins(user),
        toNum(user.xp, 0),
        toNum(user.total_time_seconds, 0),
        toNum(user.levels_passed, 0),
        toNum(user.accuracy_sum, 0),
        toNum(user.accuracy_count, 0),
        toNum(user.duel_wins, 0),
        toNum(user.coins_updated_at || user.gems_updated_at, 0),
        pgIso(user.last_synced_at),
        pgIso(user.last_daily_bonus_utc),
        pgIso(user.last_study_bonus_utc)
      ]
    );
  }

  async function computeUserStatsWithClient(clientOrPool, user) {
    if (!user) return null;
    const uid = toNum(user.id);

    const lessonAgg = await clientOrPool.query(
      `SELECT
         COUNT(DISTINCT CASE WHEN passed IS DISTINCT FROM FALSE AND lesson_id <> 'review-session' THEN lesson_id END)::int AS unique_passed,
         COALESCE(SUM(GREATEST(elapsed_seconds, 0)), 0)::int AS total_elapsed,
         COUNT(*)::int AS total_rows,
         COALESCE(AVG(score), 0)::float AS avg_score
       FROM completed_lessons
       WHERE user_id = $1`,
      [uid]
    );
    const progAgg = await clientOrPool.query(
      `SELECT
         COUNT(*)::int AS practiced,
         COUNT(*) FILTER (WHERE times_correct >= 3 AND needs_review = FALSE)::int AS mastered
       FROM user_progress
       WHERE user_id = $1`,
      [uid]
    );
    const duelAgg = await clientOrPool.query(
      `SELECT COUNT(*)::int AS wins
       FROM challenges
       WHERE status = 'completed'
         AND (winner_id = $1 OR LOWER(COALESCE(winner_username, '')) = LOWER($2))`,
      [uid, user.username || '']
    );

    const lRow = lessonAgg.rows[0] || {};
    const pRow = progAgg.rows[0] || {};
    const dRow = duelAgg.rows[0] || {};

    const levels_passed = Math.max(toNum(lRow.unique_passed, 0), toNum(user.levels_passed, 0));
    const total_time_seconds = Math.max(toNum(lRow.total_elapsed, 0), toNum(user.total_time_seconds, 0));

    let avg_accuracy = 0;
    if (toNum(user.accuracy_count, 0) > 0) {
      avg_accuracy = Math.round(toNum(user.accuracy_sum, 0) / toNum(user.accuracy_count, 1));
    } else if (toNum(lRow.total_rows, 0) > 0) {
      avg_accuracy = Math.round(toNum(lRow.avg_score, 0));
    }

    const verses_practiced = toNum(pRow.practiced, 0);
    const verses_mastered = toNum(pRow.mastered, 0);
    const duel_wins = Math.max(toNum(dRow.wins, 0), toNum(user.duel_wins, 0));
    const longest_streak = Math.max(toNum(user.longest_streak, 0), toNum(user.streak, 0));
    const coins = helpers.getUserCoins(user);

    return {
      id: uid,
      username: user.username,
      streak: toNum(user.streak, 0),
      longest_streak,
      xp: toNum(user.xp, 0),
      coins,
      gems: coins,
      total_time_seconds,
      levels_passed,
      accuracy_sum: toNum(user.accuracy_sum, 0),
      accuracy_count: toNum(user.accuracy_count, 0),
      avg_accuracy,
      verses_practiced,
      verses_mastered,
      duel_wins,
      last_active_date: pgDateToYmd(user.last_active_date),
      streak_freezes: toNum(user.streak_freezes, 0),
      lost_streak: toNum(user.lost_streak, 0),
      lost_streak_date: pgDateToYmd(user.lost_streak_date),
      streak_saved_date: pgDateToYmd(user.streak_saved_date),
      coins_updated_at: toNum(user.coins_updated_at || user.gems_updated_at, 0),
      last_synced_at: pgIso(user.last_synced_at)
    };
  }

  function stripToPublic(full) {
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

  async function recordCompletedLessonTx(client, userId, lessonId, score, localDate, options = {}) {
    const uid = toNum(userId);
    const today = helpers.getEffectiveDate(localDate);
    const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
    const cleanLessonId = String(lessonId || '').trim().slice(0, 120);
    const clientEventId =
      typeof options.clientEventId === 'string' && options.clientEventId.trim()
        ? options.clientEventId.trim().slice(0, 80)
        : null;

    // R3-05: Validate lessonId against KNOWN_LESSON_IDS or caller's active custom_courses
    const authLesson = await resolveAuthorizedLesson(client, uid, cleanLessonId);
    if (!authLesson.valid) {
      return {
        invalidLesson: true,
        error: 'Invalid or unauthorized lesson ID.'
      };
    }

    // Derive section final & review status strictly server-side (ignore client-asserted flags)
    const isSectionFinal = authLesson.isSectionFinal;
    const isReviewLesson = authLesson.isReviewLesson;
    const isPassed = options.isPassed === false ? false : (isSectionFinal ? safeScore >= 80 : true);
    const passedByAttempts = false;

    // Lock user row for ACID XP/coin/streak/idempotency update
    const uRes = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [uid]);
    const userRow = uRes.rows[0];
    if (!userRow) return { duplicate: false, entry: null, user: null, reward: { totalXp: 0, totalCoins: 0 } };
    const dailyMap = await loadDailyStudyMap(client, uid);
    const user = normalizeUserRow(userRow, dailyMap);

    if (clientEventId) {
      const existing = await client.query(
        'SELECT * FROM completed_lessons WHERE user_id = $1 AND client_event_id = $2',
        [uid, clientEventId]
      );
      if (existing.rows.length > 0) {
        const stats = await computeUserStatsWithClient(client, user);
        return {
          duplicate: true,
          entry: normalizeCompletedLessonRow(existing.rows[0]),
          user: stats,
          reward: { totalXp: 0, totalCoins: 0, baseLabel: 'Already Recorded' },
          xpBefore: user.xp,
          xpAfter: user.xp,
          coinsBefore: user.coins,
          coinsAfter: user.coins
        };
      }
    }

    const alreadyRes = isReviewLesson
      ? { rows: [] }
      : await client.query(
          `SELECT 1 FROM completed_lessons
           WHERE user_id = $1 AND lesson_id = $2 AND passed IS DISTINCT FROM FALSE
           LIMIT 1`,
          [uid, cleanLessonId]
        );
    const todayAggRes = await client.query(
      `SELECT
         COUNT(*)::int AS cnt,
         COALESCE(SUM(GREATEST(xp_earned, 0)), 0)::int AS xp_today,
         COALESCE(SUM(GREATEST(coins_earned, 0)), 0)::int AS coins_today
       FROM completed_lessons
       WHERE user_id = $1 AND COALESCE(local_date, (completed_at AT TIME ZONE 'UTC')::date) = $2::date`,
      [uid, today]
    );

    const wasAlreadyCompleted = alreadyRes.rows.length > 0;
    const completedTodayCount = toNum(todayAggRes.rows[0]?.cnt, 0);
    const xpEarnedToday = toNum(todayAggRes.rows[0]?.xp_today, 0);
    const coinsEarnedToday = toNum(todayAggRes.rows[0]?.coins_today, 0);
    const nowMs = Date.now();
    const COOLDOWN_18H_MS = 18 * 60 * 60 * 1000;

    const lastDailyBonusMs = user.last_daily_bonus_utc ? Date.parse(user.last_daily_bonus_utc) : 0;
    const isFirstLessonOfDay =
      completedTodayCount === 0 && (!lastDailyBonusMs || nowMs - lastDailyBonusMs >= COOLDOWN_18H_MS);

    const elapsedSec = Math.max(0, Math.min(1200, Math.round(Number(options.elapsedSeconds) || 0)));

    const prevDay = user.daily_study_time[today] || { seconds: 0, tenMinBonusClaimed: false };
    const nextSeconds = Math.min(86400, (prevDay.seconds || 0) + elapsedSec);
    const lastStudyBonusMs = user.last_study_bonus_utc ? Date.parse(user.last_study_bonus_utc) : 0;
    const studyCooldownOk = !lastStudyBonusMs || nowMs - lastStudyBonusMs >= COOLDOWN_18H_MS;
    const hitDailyTenMinBonus =
      studyCooldownOk && !prevDay.tenMinBonusClaimed && nextSeconds >= helpers.DAILY_STUDY_GOAL_SECONDS;

    if (hitDailyTenMinBonus) {
      user.last_study_bonus_utc = new Date(nowMs).toISOString();
    }
    if (isFirstLessonOfDay) {
      user.last_daily_bonus_utc = new Date(nowMs).toISOString();
    }
    const nextTenMinClaimed = !!(prevDay.tenMinBonusClaimed || hitDailyTenMinBonus);
    await client.query(
      `INSERT INTO daily_study_log (user_id, study_date, seconds, ten_min_bonus_claimed)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, study_date)
       DO UPDATE SET seconds = EXCLUDED.seconds, ten_min_bonus_claimed = EXCLUDED.ten_min_bonus_claimed`,
      [uid, today, nextSeconds, nextTenMinClaimed]
    );
    user.daily_study_time[today] = { seconds: nextSeconds, tenMinBonusClaimed: nextTenMinClaimed };

    const lessonsTodayCount = completedTodayCount + 1;
    const hitThreeLessonBonus =
      lessonsTodayCount > 0 &&
      lessonsTodayCount <= 12 &&
      lessonsTodayCount % helpers.DAILY_LESSON_MILESTONE_STEP === 0;

    const reward = helpers.calculateLessonRewards({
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

    // R3-05: Enforce daily XP (600) and Coin (120) caps per (user_id, local_date)
    const remainingXp = Math.max(0, MAX_DAILY_LESSON_XP - xpEarnedToday);
    const remainingCoins = Math.max(0, MAX_DAILY_LESSON_COINS - coinsEarnedToday);
    const grantedXp = Math.min(reward.totalXp, remainingXp);
    const grantedCoins = Math.min(reward.totalCoins, remainingCoins);
    reward.dailyCapApplied = grantedXp < reward.totalXp || grantedCoins < reward.totalCoins;
    reward.totalXp = grantedXp;
    reward.totalCoins = grantedCoins;

    const insRes = await client.query(
      `INSERT INTO completed_lessons (
         user_id, lesson_id, client_event_id, score, passed, passed_by_attempts,
         elapsed_seconds, xp_earned, coins_earned, local_date, completed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (client_event_id) DO NOTHING
       RETURNING *`,
      [
        uid,
        cleanLessonId,
        clientEventId,
        safeScore,
        isPassed,
        passedByAttempts,
        elapsedSec,
        reward.totalXp,
        reward.totalCoins,
        today
      ]
    );

    if (insRes.rows.length === 0 && clientEventId) {
      // Raced duplicate client_event_id
      const stats = await computeUserStatsWithClient(client, user);
      return {
        duplicate: true,
        entry: null,
        user: stats,
        reward: { totalXp: 0, totalCoins: 0, baseLabel: 'Already Recorded' },
        xpBefore: user.xp,
        xpAfter: user.xp,
        coinsBefore: user.coins,
        coinsAfter: user.coins
      };
    }

    // R3-05: Track failed attempts for server-enforced passUnitExamByAttempts gate
    if (!isPassed) {
      await client.query(
        `INSERT INTO lesson_failed_attempts (user_id, lesson_id, failed_count, updated_at)
         VALUES ($1, $2, 1, NOW())
         ON CONFLICT (user_id, lesson_id)
         DO UPDATE SET failed_count = lesson_failed_attempts.failed_count + 1, updated_at = NOW()`,
        [uid, cleanLessonId]
      );
    }

    const entry = normalizeCompletedLessonRow(insRes.rows[0]);
    const xpBefore = user.xp;
    const coinsBefore = helpers.getUserCoins(user);

    helpers.applyDailyActivity(user, today);
    user.xp = xpBefore + reward.totalXp;
    user.coins = coinsBefore + reward.totalCoins;
    user.gems = user.coins;
    user.coins_updated_at = Date.now();
    user.gems_updated_at = user.coins_updated_at;
    user.total_time_seconds = (user.total_time_seconds || 0) + elapsedSec;
    user.accuracy_sum = (user.accuracy_sum || 0) + safeScore;
    user.accuracy_count = (user.accuracy_count || 0) + 1;

    const uniqRes = await client.query(
      `SELECT COUNT(DISTINCT lesson_id)::int AS cnt
       FROM completed_lessons
       WHERE user_id = $1 AND passed IS DISTINCT FROM FALSE AND lesson_id <> 'review-session'`,
      [uid]
    );
    user.levels_passed = Math.max(user.levels_passed || 0, toNum(uniqRes.rows[0]?.cnt, 0));

    await persistUserCore(client, user);
    const stats = await computeUserStatsWithClient(client, user);

    return {
      duplicate: false,
      entry,
      user: stats,
      reward,
      xpBefore,
      xpAfter: user.xp,
      coinsBefore,
      coinsAfter: user.coins
    };
  }

  return {
    async computeUserStats(user) {
      return computeUserStatsWithClient(pool, user);
    },

    async computePublicUserStats(user) {
      const full = await computeUserStatsWithClient(pool, user);
      return stripToPublic(full);
    },

    async findUserByUsername(username) {
      const q = String(username || '').trim();
      if (!q) return undefined;
      const res = await pool.query('SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [q]);
      if (!res.rows[0]) return undefined;
      const dailyMap = await loadDailyStudyMap(pool, toNum(res.rows[0].id));
      return normalizeUserRow(res.rows[0], dailyMap);
    },

    async findUserById(id) {
      const numId = Number(id);
      if (!Number.isFinite(numId)) return undefined;
      const res = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [numId]);
      if (!res.rows[0]) return undefined;
      const dailyMap = await loadDailyStudyMap(pool, numId);
      return normalizeUserRow(res.rows[0], dailyMap);
    },

    async findUserByContact(contact) {
      const norm = helpers.normalizeContact(contact);
      if (!norm) return undefined;
      const res = await pool.query('SELECT * FROM users WHERE contact_normalized = $1 LIMIT 1', [norm]);
      if (!res.rows[0]) return undefined;
      const dailyMap = await loadDailyStudyMap(pool, toNum(res.rows[0].id));
      return normalizeUserRow(res.rows[0], dailyMap);
    },

    async createUser(user) {
      const contact = String(user.contact || '').trim();
      const contactNorm = helpers.normalizeContact(contact);
      const res = await pool.query(
        `INSERT INTO users (
           username, contact, contact_normalized, password_hash, token_version,
           streak, longest_streak, streak_freezes, lost_streak,
           coins, xp, total_time_seconds, levels_passed,
           accuracy_sum, accuracy_count, duel_wins, coins_updated_at
         ) VALUES ($1, $2, $3, $4, 1, 0, 0, 0, 0, 100, 0, 0, 0, 0, 0, 0, 0)
         RETURNING *`,
        [String(user.username).trim(), contact, contactNorm, String(user.password_hash)]
      );
      return normalizeUserRow(res.rows[0], {});
    },

    async bumpTokenVersion(userId) {
      const res = await pool.query(
        'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1 RETURNING *',
        [toNum(userId)]
      );
      if (!res.rows[0]) return null;
      return normalizeUserRow(res.rows[0], {});
    },

    async storeRefreshToken({ userId, familyId, rawToken, expiresAtIso }) {
      const uid = toNum(userId);
      await pool.query('DELETE FROM refresh_tokens WHERE expires_at <= NOW()');
      const res = await pool.query(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
         VALUES ($1, $2::uuid, $3, $4::timestamptz)
         RETURNING *`,
        [uid, familyId, hashOpaqueToken(rawToken), expiresAtIso]
      );
      const r = res.rows[0];
      return {
        id: toNum(r.id),
        user_id: toNum(r.user_id),
        family_id: r.family_id,
        token_hash: r.token_hash,
        expires_at: pgIso(r.expires_at),
        revoked_at: pgIso(r.revoked_at),
        created_at: pgIso(r.created_at)
      };
    },

    async consumeAndRotateRefreshToken({ rawToken, nextRawToken, nextExpiresAtIso }) {
      const incomingHash = hashOpaqueToken(rawToken);
      return withTransaction(pool, async (client) => {
        const res = await client.query(
          'SELECT * FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE',
          [incomingHash]
        );
        const match = res.rows[0];
        if (!match || !timingSafeHexEqual(match.token_hash, incomingHash)) {
          return { error: 'INVALID_REFRESH' };
        }

        const uid = toNum(match.user_id);
        if (match.revoked_at) {
          await client.query(
            'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE family_id = $1',
            [match.family_id]
          );
          await client.query(
            'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
            [uid]
          );
          return { error: 'TOKEN_REUSE_DETECTED' };
        }

        if (new Date(match.expires_at).getTime() <= Date.now()) {
          await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [match.id]);
          return { error: 'EXPIRED_REFRESH' };
        }

        const uRes = await client.query('SELECT * FROM users WHERE id = $1', [uid]);
        if (!uRes.rows[0]) return { error: 'USER_NOT_FOUND' };

        await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [match.id]);
        await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
           VALUES ($1, $2::uuid, $3, $4::timestamptz)`,
          [uid, match.family_id, hashOpaqueToken(nextRawToken), nextExpiresAtIso]
        );

        const dailyMap = await loadDailyStudyMap(client, uid);
        return { user: normalizeUserRow(uRes.rows[0], dailyMap), familyId: match.family_id };
      });
    },

    async revokeAllRefreshTokensForUser(userId) {
      await pool.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [toNum(userId)]
      );
    },

    async revokeRefreshTokenByRaw(rawToken) {
      if (!rawToken) return false;
      const incomingHash = hashOpaqueToken(rawToken);
      return withTransaction(pool, async (client) => {
        const res = await client.query(
          'SELECT id, user_id, family_id, token_hash FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE',
          [incomingHash]
        );
        const match = res.rows[0];
        if (!match || !timingSafeHexEqual(match.token_hash, incomingHash)) return false;
        const uid = toNum(match.user_id);
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE family_id = $1 OR user_id = $2`,
          [match.family_id, uid]
        );
        await client.query(
          'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
          [uid]
        );
        return true;
      });
    },

    // R2-01 & Apple 5.1.1(v): True ACID cascading deletion in PostgreSQL
    async deleteUserAccount(userId) {
      const uid = toNum(userId);
      const res = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [uid]);
      return res.rowCount > 0;
    },

    async syncUserStreak(userId, localDate) {
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const res = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [uid]);
        if (!res.rows[0]) return null;
        const dailyMap = await loadDailyStudyMap(client, uid);
        const user = normalizeUserRow(res.rows[0], dailyMap);
        const mutated = helpers.applyStreakExpiration(user, localDate);
        if (mutated) {
          await persistUserCore(client, user);
        }
        return user;
      });
    },

    async repairUserStreak(userId, localDate) {
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const res = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [uid]);
        if (!res.rows[0]) return { error: 'User not found' };
        const dailyMap = await loadDailyStudyMap(client, uid);
        const user = normalizeUserRow(res.rows[0], dailyMap);

        const today = helpers.getEffectiveDate(localDate);
        helpers.applyStreakExpiration(user, today);

        const lostStreak = user.lost_streak || 0;
        if (lostStreak <= 0 || lostStreak <= (user.streak || 0)) {
          return { error: 'No expired streak available to restore' };
        }
        const currentCoins = helpers.getUserCoins(user);
        if (currentCoins < helpers.STREAK_KEEP_COST) {
          return { error: `You need ${helpers.STREAK_KEEP_COST} coins to restore your streak` };
        }

        const activeToday = user.last_active_date === today && (user.streak || 0) > 0;
        user.coins = currentCoins - helpers.STREAK_KEEP_COST;
        user.gems = user.coins;
        user.streak = activeToday ? lostStreak + 1 : lostStreak;
        user.longest_streak = Math.max(user.longest_streak || 0, user.streak || 0);
        user.last_active_date = activeToday ? today : helpers.getYesterdayDate(today);
        user.lost_streak = 0;
        user.lost_streak_date = null;
        user.coins_updated_at = Date.now();
        user.gems_updated_at = user.coins_updated_at;

        await persistUserCore(client, user);
        return { user };
      });
    },

    async buyStreakFreeze(userId) {
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const res = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [uid]);
        if (!res.rows[0]) return { error: 'User not found' };
        const dailyMap = await loadDailyStudyMap(client, uid);
        const user = normalizeUserRow(res.rows[0], dailyMap);

        const currentCoins = helpers.getUserCoins(user);
        if (currentCoins < helpers.STREAK_KEEP_COST) {
          return { error: `You need ${helpers.STREAK_KEEP_COST} coins to get a Streak Freeze` };
        }

        user.coins = currentCoins - helpers.STREAK_KEEP_COST;
        user.gems = user.coins;
        user.streak_freezes = (user.streak_freezes || 0) + 1;
        user.coins_updated_at = Date.now();
        user.gems_updated_at = user.coins_updated_at;

        await persistUserCore(client, user);
        return { user };
      });
    },

    async dismissLostStreak(userId) {
      const uid = toNum(userId);
      const res = await pool.query(
        'UPDATE users SET lost_streak = 0, lost_streak_date = NULL, updated_at = NOW() WHERE id = $1 RETURNING *',
        [uid]
      );
      if (!res.rows[0]) return null;
      const dailyMap = await loadDailyStudyMap(pool, uid);
      return normalizeUserRow(res.rows[0], dailyMap);
    },

    async updateUser(id, updates = {}) {
      const uid = toNum(id);
      const allowed = [
        'password_hash',
        'token_version',
        'contact',
        'contact_normalized',
        'streak',
        'longest_streak',
        'last_active_date',
        'streak_freezes',
        'lost_streak',
        'lost_streak_date',
        'coins',
        'xp'
      ];
      const sets = [];
      const params = [uid];
      for (const key of allowed) {
        if (key in updates) {
          params.push(updates[key]);
          sets.push(`${key} = $${params.length}`);
        }
      }
      if ('contact' in updates && !('contact_normalized' in updates)) {
        params.push(helpers.normalizeContact(updates.contact));
        sets.push(`contact_normalized = $${params.length}`);
      }
      if (sets.length === 0) {
        return this.findUserById(uid);
      }
      sets.push('updated_at = NOW()');
      const res = await pool.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
        params
      );
      if (!res.rows[0]) return null;
      const dailyMap = await loadDailyStudyMap(pool, uid);
      return normalizeUserRow(res.rows[0], dailyMap);
    },

    async syncClientStats(userId, payload = {}) {
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const uRes = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [uid]);
        if (!uRes.rows[0]) return null;

        const localDate = helpers.getEffectiveDate(payload.localDate);
        let changed = false;

        // 1. Custom courses FIRST (capped at MAX_CUSTOM_COURSES_TOTAL including tombstones & <=64KB payload)
        // so pendingCompletions and verseProgress can authorize newly synced custom courses.
        if (Array.isArray(payload.customCourses) && payload.customCourses.length > 0) {
          const totalRes = await client.query(
            'SELECT COUNT(*)::int AS cnt FROM custom_courses WHERE user_id = $1',
            [uid]
          );
          let totalCourses = toNum(totalRes.rows[0]?.cnt, 0);

          for (const incoming of payload.customCourses.slice(0, MAX_CUSTOM_COURSES_TOTAL)) {
            if (!incoming || !incoming.id || typeof incoming.id !== 'string') continue;
            const cid = incoming.id.trim().slice(0, 80);
            const coursePayload = {
              selectedVerses: Array.isArray(incoming.selectedVerses) ? incoming.selectedVerses.slice(0, 50) : [],
              includeLearned: !!incoming.includeLearned,
              learnedVerses: Array.isArray(incoming.learnedVerses) ? incoming.learnedVerses.slice(0, 50) : [],
              includeHard: !!incoming.includeHard,
              hardVerses: Array.isArray(incoming.hardVerses) ? incoming.hardVerses.slice(0, 50) : []
            };
            const payloadStr = JSON.stringify(coursePayload);
            if (Buffer.byteLength(payloadStr, 'utf8') > MAX_CUSTOM_COURSE_BYTES) continue;

            const title = String(incoming.title || 'Custom Course').trim().slice(0, 120);
            const createdAt = pgIso(incoming.createdAt) || new Date().toISOString();
            const updatedAt = pgIso(incoming.updatedAt) || new Date().toISOString();
            const deletedAt = pgIso(incoming.deletedAt);
            const incomingTs = Date.parse(deletedAt || updatedAt || createdAt) || 0;

            const exRes = await client.query(
              'SELECT created_at, updated_at, deleted_at FROM custom_courses WHERE user_id = $1 AND id = $2',
              [uid, cid]
            );
            if (exRes.rows.length === 0) {
              if (totalCourses >= MAX_CUSTOM_COURSES_TOTAL) continue;
              await client.query(
                `INSERT INTO custom_courses (id, user_id, title, payload, created_at, updated_at, deleted_at)
                 VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz, $6::timestamptz, $7::timestamptz)`,
                [cid, uid, title, payloadStr, createdAt, updatedAt, deletedAt]
              );
              totalCourses += 1;
              changed = true;
            } else {
              const ex = exRes.rows[0];
              const exTs = Date.parse(pgIso(ex.deleted_at) || pgIso(ex.updated_at) || pgIso(ex.created_at) || '') || 0;
              if (incomingTs > exTs) {
                await client.query(
                  `UPDATE custom_courses
                   SET title = $3, payload = $4::jsonb, updated_at = $5::timestamptz, deleted_at = $6::timestamptz
                   WHERE user_id = $1 AND id = $2`,
                  [uid, cid, title, payloadStr, updatedAt, deletedAt]
                );
                changed = true;
              }
            }
          }
        }

        // 2. Bounded offline pendingCompletions (R3-05: skip non-UUID clientEventId & unauthorized lessonId)
        if (Array.isArray(payload.pendingCompletions) && payload.pendingCompletions.length > 0) {
          for (const item of payload.pendingCompletions.slice(0, 50)) {
            if (!item || !item.lessonId || !checkValidUuid(item.clientEventId)) continue;
            const res = await recordCompletedLessonTx(
              client,
              uid,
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

        // 3. Bounded verseProgress (validated verseId, capped at MAX_USER_PROGRESS_ROWS, <= +25 delta/sync)
        if (Array.isArray(payload.verseProgress) && payload.verseProgress.length > 0) {
          const activeCourses = await loadActiveCustomCourses(client, uid);
          const cntRes = await client.query('SELECT COUNT(*)::int AS cnt FROM user_progress WHERE user_id = $1', [uid]);
          let currentCount = toNum(cntRes.rows[0]?.cnt, 0);

          for (const vp of payload.verseProgress.slice(0, 500)) {
            if (!vp || typeof vp.verse_id !== 'string' || !vp.verse_id.trim()) continue;
            const vid = vp.verse_id.trim().slice(0, 80);
            if (!(await isAuthorizedVerse(client, uid, vid, activeCourses))) continue;
            const tc = Math.max(0, Math.min(1000, Math.round(Number(vp.times_correct) || 0)));
            const ti = Math.max(0, Math.min(1000, Math.round(Number(vp.times_incorrect) || 0)));
            const exRes = await client.query(
              'SELECT * FROM user_progress WHERE user_id = $1 AND verse_id = $2',
              [uid, vid]
            );
            if (exRes.rows.length === 0) {
              if (currentCount >= MAX_USER_PROGRESS_ROWS) continue;
              const clampedTc = Math.min(MAX_SYNC_PROGRESS_DELTA, Math.max(ti === 0 ? 1 : 0, tc));
              const clampedTi = Math.min(MAX_SYNC_PROGRESS_DELTA, ti);
              await client.query(
                `INSERT INTO user_progress (
                   user_id, verse_id, first_learned_date, last_reviewed_date,
                   times_correct, times_incorrect, needs_review, days_learned
                 ) VALUES ($1, $2, $3, $3, $4, $5, $6, 1)
                 ON CONFLICT (user_id, verse_id) DO NOTHING`,
                [uid, vid, localDate, clampedTc, clampedTi, Boolean(vp.needs_review)]
              );
              currentCount += 1;
              changed = true;
            } else {
              const ex = exRes.rows[0];
              const prevTc = toNum(ex.times_correct, 0);
              const prevTi = toNum(ex.times_incorrect, 0);
              const nextTc = Math.min(prevTc + MAX_SYNC_PROGRESS_DELTA, Math.max(prevTc, tc));
              const nextTi = Math.min(prevTi + MAX_SYNC_PROGRESS_DELTA, Math.max(prevTi, ti));
              const nextNeedsReview =
                vp.needs_review === false && ex.needs_review && nextTc >= 3 ? false : ex.needs_review;
              if (nextTc !== prevTc || nextTi !== prevTi || nextNeedsReview !== ex.needs_review) {
                await client.query(
                  `UPDATE user_progress
                   SET times_correct = $3, times_incorrect = $4, needs_review = $5, last_reviewed_date = $6
                   WHERE user_id = $1 AND verse_id = $2`,
                  [uid, vid, nextTc, nextTi, nextNeedsReview, localDate]
                );
                changed = true;
              }
            }
          }
        }

        // 4. Friendships (excluding blocked users, capped at 50)
        if (Array.isArray(payload.friendUsernames) && payload.friendUsernames.length > 0) {
          for (const fname of payload.friendUsernames.slice(0, 50)) {
            if (!fname || typeof fname !== 'string' || !fname.trim()) continue;
            const tRes = await client.query(
              'SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1',
              [fname.trim()]
            );
            const targetId = toNum(tRes.rows[0]?.id, 0);
            if (!targetId || targetId === uid) continue;
            const blk = await client.query(
              `SELECT 1 FROM user_blocks
               WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
               LIMIT 1`,
              [uid, targetId]
            );
            if (blk.rows.length > 0) continue;
            const exF = await client.query(
              `SELECT 1 FROM friends
               WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)
               LIMIT 1`,
              [uid, targetId]
            );
            if (exF.rows.length === 0) {
              await client.query(
                'INSERT INTO friends (user_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
                [uid, targetId]
              );
              changed = true;
            }
          }
        }

        if (changed) {
          await client.query('UPDATE users SET last_synced_at = NOW(), updated_at = NOW() WHERE id = $1', [uid]);
        }

        const latestRes = await client.query('SELECT * FROM users WHERE id = $1', [uid]);
        const dailyMap = await loadDailyStudyMap(client, uid);
        const user = normalizeUserRow(latestRes.rows[0], dailyMap);
        return computeUserStatsWithClient(client, user);
      });
    },

    async getUserCustomCourses(userId) {
      const res = await pool.query(
        'SELECT * FROM custom_courses WHERE user_id = $1 ORDER BY created_at ASC',
        [toNum(userId)]
      );
      return res.rows.map(normalizeCustomCourseRow);
    },

    async searchUsers(query, excludeUserId) {
      const q = String(query || '').trim().toLowerCase();
      if (q.length < 2) return [];
      const uid = toNum(excludeUserId, 0);
      const escaped = q.replace(/[\\%_]/g, '\\$&');
      const res = await pool.query(
        `SELECT u.* FROM users u
         WHERE u.id <> $1
           AND LOWER(u.username) LIKE $2 ESCAPE '\\'
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                OR (b.blocker_id = u.id AND b.blocked_id = $1)
           )
         ORDER BY u.xp DESC
         LIMIT 15`,
        [uid, `%${escaped}%`]
      );
      const results = [];
      for (const row of res.rows) {
        const u = normalizeUserRow(row, {});
        results.push(stripToPublic(await computeUserStatsWithClient(pool, u)));
      }
      return results;
    },

    async getUserProgress(userId) {
      const res = await pool.query(
        'SELECT * FROM user_progress WHERE user_id = $1 ORDER BY id ASC',
        [toNum(userId)]
      );
      return res.rows.map(normalizeProgressRow);
    },

    async recordVerseResult(userId, verseId, isCorrect, localDate) {
      const uid = toNum(userId);
      const today = helpers.getEffectiveDate(localDate);
      const vid = String(verseId || '').trim().slice(0, 80);

      return withTransaction(pool, async (client) => {
        // R3-05: Validate verseId against KNOWN_VERSE_IDS, kjv-* pattern, or caller's custom_courses
        if (!(await isAuthorizedVerse(client, uid, vid))) {
          return { invalidVerse: true, error: 'Invalid or unrecognized verse ID.' };
        }

        const exRes = await client.query(
          'SELECT * FROM user_progress WHERE user_id = $1 AND verse_id = $2 FOR UPDATE',
          [uid, vid]
        );
        if (exRes.rows.length === 0) {
          const cntRes = await client.query(
            'SELECT COUNT(*)::int AS cnt FROM user_progress WHERE user_id = $1',
            [uid]
          );
          if (toNum(cntRes.rows[0]?.cnt, 0) >= MAX_USER_PROGRESS_ROWS) {
            return { limitReached: true, error: 'Maximum verse progress limit reached.' };
          }
          const ins = await client.query(
            `INSERT INTO user_progress (
               user_id, verse_id, first_learned_date, last_reviewed_date,
               times_correct, times_incorrect, needs_review, days_learned
             ) VALUES ($1, $2, $3, $3, $4, $5, $6, 1)
             RETURNING *`,
            [uid, vid, today, isCorrect ? 1 : 0, isCorrect ? 0 : 1, !isCorrect]
          );
          return normalizeProgressRow(ins.rows[0]);
        }

        const rec = normalizeProgressRow(exRes.rows[0]);
        let tc = rec.times_correct;
        let ti = rec.times_incorrect;
        let nr = rec.needs_review === 1;
        if (isCorrect) {
          tc += 1;
          if (tc >= 3 && tc > ti * 2) nr = false;
        } else {
          ti += 1;
          nr = true;
        }
        const days = Math.max(1, (helpers.diffCalendarDays(rec.first_learned_date, today) || 0) + 1);
        const upd = await client.query(
          `UPDATE user_progress
           SET last_reviewed_date = $3, times_correct = $4, times_incorrect = $5,
               needs_review = $6, days_learned = $7
           WHERE user_id = $1 AND verse_id = $2
           RETURNING *`,
          [uid, vid, today, tc, ti, nr, days]
        );
        return normalizeProgressRow(upd.rows[0]);
      });
    },

    async recordCompletedLesson(userId, lessonId, score, localDate, options = {}) {
      return withTransaction(pool, (client) =>
        recordCompletedLessonTx(client, userId, lessonId, score, localDate, options)
      );
    },

    async passUnitExamByAttempts(userId, lessonId, score = 0, localDate) {
      const uid = toNum(userId);
      const today = helpers.getEffectiveDate(localDate);
      const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
      const cleanLessonId = String(lessonId || '').trim().slice(0, 120);

      return withTransaction(pool, async (client) => {
        // R3-05: Require valid unit/section final exam AND failed_count >= 2 in lesson_failed_attempts
        const authLesson = await resolveAuthorizedLesson(client, uid, cleanLessonId);
        if (!authLesson.valid || !authLesson.isSectionFinal) {
          return {
            forbidden: true,
            error: 'Only valid unit or section final exams can be passed by attempts.'
          };
        }

        const failRes = await client.query(
          'SELECT failed_count FROM lesson_failed_attempts WHERE user_id = $1 AND lesson_id = $2 FOR UPDATE',
          [uid, cleanLessonId]
        );
        const failedCount = toNum(failRes.rows[0]?.failed_count, 0);
        if (failedCount < UNIT_EXAM_REQUIRED_FAILS) {
          return {
            forbidden: true,
            error: `You must fail this unit exam at least ${UNIT_EXAM_REQUIRED_FAILS} times before advancing by attempts.`
          };
        }

        const ex = await client.query(
          'SELECT id, score FROM completed_lessons WHERE user_id = $1 AND lesson_id = $2 ORDER BY id DESC LIMIT 1 FOR UPDATE',
          [uid, cleanLessonId]
        );
        if (ex.rows.length > 0) {
          await client.query(
            `UPDATE completed_lessons
             SET passed = TRUE, passed_by_attempts = TRUE, score = GREATEST(score, $2), completed_at = NOW()
             WHERE id = $1`,
            [ex.rows[0].id, safeScore]
          );
        } else {
          await client.query(
            `INSERT INTO completed_lessons (
               user_id, lesson_id, score, passed, passed_by_attempts,
               elapsed_seconds, xp_earned, coins_earned, local_date, completed_at
             ) VALUES ($1, $2, $3, TRUE, TRUE, 0, 0, 0, $4, NOW())`,
            [uid, cleanLessonId, safeScore, today]
          );
        }

        const uniqRes = await client.query(
          `SELECT COUNT(DISTINCT lesson_id)::int AS cnt
           FROM completed_lessons
           WHERE user_id = $1 AND passed IS DISTINCT FROM FALSE AND lesson_id <> 'review-session'`,
          [uid]
        );
        const uRes = await client.query(
          `UPDATE users SET levels_passed = GREATEST(levels_passed, $2), updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [uid, toNum(uniqRes.rows[0]?.cnt, 0)]
        );
        if (!uRes.rows[0]) return { ok: true, user: null };
        const dailyMap = await loadDailyStudyMap(client, uid);
        return { ok: true, user: await computeUserStatsWithClient(client, normalizeUserRow(uRes.rows[0], dailyMap)) };
      });
    },

    async getUserCompletedLessons(userId) {
      const res = await pool.query(
        'SELECT * FROM completed_lessons WHERE user_id = $1 ORDER BY id ASC',
        [toNum(userId)]
      );
      return res.rows.map(normalizeCompletedLessonRow);
    },

    async isBlockedBetween(userIdA, userIdB) {
      const a = toNum(userIdA);
      const b = toNum(userIdB);
      if (!a || !b) return false;
      const res = await pool.query(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
         LIMIT 1`,
        [a, b]
      );
      return res.rows.length > 0;
    },

    async blockUser(blockerId, blockedId) {
      const a = toNum(blockerId);
      const b = toNum(blockedId);
      if (!a || !b || a === b) return false;
      await withTransaction(pool, async (client) => {
        await client.query(
          'INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [a, b]
        );
        await client.query(
          'DELETE FROM friends WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)',
          [a, b]
        );
        await client.query(
          `UPDATE challenges SET status = 'declined'
           WHERE status <> 'completed'
             AND ((challenger_id = $1 AND opponent_id = $2) OR (challenger_id = $2 AND opponent_id = $1))`,
          [a, b]
        );
      });
      return true;
    },

    async unblockUser(blockerId, blockedId) {
      const res = await pool.query(
        'DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2',
        [toNum(blockerId), toNum(blockedId)]
      );
      return res.rowCount > 0;
    },

    async getBlockedUsers(blockerId) {
      const res = await pool.query(
        `SELECT u.username
         FROM user_blocks b
         JOIN users u ON u.id = b.blocked_id
         WHERE b.blocker_id = $1
         ORDER BY u.username ASC`,
        [toNum(blockerId)]
      );
      return res.rows.map((r) => ({ username: r.username }));
    },

    async addFriend(userId, friendId) {
      const uid = toNum(userId);
      const fid = toNum(friendId);
      if (await this.isBlockedBetween(uid, fid)) {
        return { blocked: true };
      }
      if (uid === fid) return { alreadyFriends: true };
      const ex = await pool.query(
        `SELECT id FROM friends
         WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)
         LIMIT 1`,
        [uid, fid]
      );
      if (ex.rows.length > 0) return { alreadyFriends: true };
      const ins = await pool.query(
        'INSERT INTO friends (user_id, friend_id) VALUES ($1, $2) RETURNING *',
        [uid, fid]
      );
      return {
        friendship: {
          id: toNum(ins.rows[0].id),
          user_id: uid,
          friend_id: fid,
          created_at: pgIso(ins.rows[0].created_at)
        }
      };
    },

    async getFriends(userId) {
      const uid = toNum(userId);
      const res = await pool.query(
        `SELECT DISTINCT u.*
         FROM friends f
         JOIN users u ON u.id = CASE WHEN f.user_id = $1 THEN f.friend_id ELSE f.user_id END
         WHERE (f.user_id = $1 OR f.friend_id = $1)
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                OR (b.blocker_id = u.id AND b.blocked_id = $1)
           )`,
        [uid]
      );
      const list = [];
      for (const r of res.rows) {
        list.push(stripToPublic(await computeUserStatsWithClient(pool, normalizeUserRow(r, {}))));
      }
      return list;
    },

    async getFriendsLeaderboard(userId) {
      const uid = toNum(userId);
      const res = await pool.query(
        `SELECT DISTINCT u.*
         FROM users u
         WHERE u.id = $1
            OR (
              EXISTS (
                SELECT 1 FROM friends f
                WHERE (f.user_id = $1 AND f.friend_id = u.id)
                   OR (f.friend_id = $1 AND f.user_id = u.id)
              )
              AND NOT EXISTS (
                SELECT 1 FROM user_blocks b
                WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                   OR (b.blocker_id = u.id AND b.blocked_id = $1)
              )
            )`,
        [uid]
      );
      const list = [];
      for (const r of res.rows) {
        const u = normalizeUserRow(r, {});
        const pub = stripToPublic(await computeUserStatsWithClient(pool, u));
        list.push({ ...pub, isCurrentUser: u.id === uid });
      }
      return list.sort((a, b) => (b.xp || 0) - (a.xp || 0));
    },

    async createChallenge(challengerId, opponentId, challengerUsername, opponentUsername, versesJson, categoryTitle = 'Soul Winning') {
      const cid = toNum(challengerId);
      const oid = toNum(opponentId);
      if (await this.isBlockedBetween(cid, oid)) {
        return { error: 'Cannot challenge this user.' };
      }
      const res = await pool.query(
        `INSERT INTO challenges (
           challenger_id, opponent_id, challenger_username, opponent_username,
           category_title, status, verses_json
         ) VALUES ($1, $2, $3, $4, $5, 'pending_acceptance', $6::jsonb)
         RETURNING *`,
        [cid, oid, challengerUsername, opponentUsername, categoryTitle, typeof versesJson === 'string' ? versesJson : JSON.stringify(versesJson || [])]
      );
      return { challenge: normalizeChallengeRow(res.rows[0]) };
    },

    async getUserChallenges(userId) {
      const uid = toNum(userId);
      const res = await pool.query(
        `SELECT c.*, u1.username AS challenger_uname, u2.username AS opponent_uname
         FROM challenges c
         LEFT JOIN users u1 ON u1.id = c.challenger_id
         LEFT JOIN users u2 ON u2.id = c.opponent_id
         WHERE (c.challenger_id = $1 OR c.opponent_id = $1)
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_id = $1 AND b.blocked_id = CASE WHEN c.challenger_id = $1 THEN c.opponent_id ELSE c.challenger_id END)
                OR (b.blocked_id = $1 AND b.blocker_id = CASE WHEN c.challenger_id = $1 THEN c.opponent_id ELSE c.challenger_id END)
           )
         ORDER BY c.id DESC`,
        [uid]
      );
      return res.rows.map(normalizeChallengeRow);
    },

    async respondToChallenge(challengeId, userId, action) {
      const chId = toNum(challengeId);
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const res = await client.query('SELECT * FROM challenges WHERE id = $1 FOR UPDATE', [chId]);
        const row = res.rows[0];
        if (!row) return { status: 404, error: 'Challenge not found' };
        if (toNum(row.opponent_id) !== uid) {
          return { status: 403, error: 'Only the challenged opponent can accept or decline this duel.' };
        }
        if (row.status !== 'pending_acceptance') {
          return { status: 409, error: `Challenge is already ${row.status} and cannot be changed.` };
        }
        const nextStatus = action === 'accept' ? 'accepted' : 'declined';
        const upd = await client.query(
          `UPDATE challenges
           SET status = $2, accepted_at = CASE WHEN $2 = 'accepted' THEN NOW() ELSE accepted_at END
           WHERE id = $1 RETURNING *`,
          [chId, nextStatus]
        );
        return { status: 200, challenge: normalizeChallengeRow(upd.rows[0]) };
      });
    },

    async updateChallengeScore(challengeId, userId, score, timeSeconds, localDate) {
      const chId = toNum(challengeId);
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const chRes = await client.query(
          `SELECT c.*, u1.username AS challenger_uname, u2.username AS opponent_uname
           FROM challenges c
           LEFT JOIN users u1 ON u1.id = c.challenger_id
           LEFT JOIN users u2 ON u2.id = c.opponent_id
           WHERE c.id = $1 FOR UPDATE OF c`,
          [chId]
        );
        const row = chRes.rows[0];
        if (!row) return { status: 404, error: 'Challenge not found' };
        const ch = normalizeChallengeRow(row);

        const isChallenger = ch.challenger_id === uid;
        const isOpponent = ch.opponent_id === uid;
        if (!isChallenger && !isOpponent) {
          return { status: 403, error: 'You are not a participant in this challenge.' };
        }
        if (ch.status === 'pending_acceptance' || ch.status === 'declined') {
          return { status: 409, error: 'Challenge must be accepted before submitting scores.' };
        }
        if (ch.status === 'completed') {
          return { status: 409, error: 'This challenge is already completed.' };
        }
        if (isOpponent && ch.opponent_score !== null) {
          return { status: 409, error: 'You have already submitted your score for this challenge.' };
        }
        if (isChallenger && ch.challenger_score !== null) {
          return { status: 409, error: 'You have already submitted your score for this challenge.' };
        }

        // R3-05: Minimum duel elapsed duration check (>= 3000ms after accepted_at / created_at)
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
        const today = helpers.getEffectiveDate(localDate);

        // Lock both users in deterministic ID order to avoid deadlocks
        const pairIds = [ch.challenger_id, ch.opponent_id].sort((a, b) => a - b);
        const usersRes = await client.query(
          'SELECT * FROM users WHERE id = ANY($1::bigint[]) ORDER BY id ASC FOR UPDATE',
          [pairIds]
        );
        const userMap = new Map();
        for (const r of usersRes.rows) {
          const idNum = toNum(r.id);
          const dm = await loadDailyStudyMap(client, idNum);
          userMap.set(idNum, normalizeUserRow(r, dm));
        }

        const player = userMap.get(uid);
        if (player) {
          helpers.applyDailyActivity(player, today);
          const prevDay = player.daily_study_time[today] || { seconds: 0, tenMinBonusClaimed: false };
          const nextSeconds = Math.min(86400, (prevDay.seconds || 0) + safeTime);
          const nowMs = Date.now();
          const COOLDOWN_18H_MS = 18 * 60 * 60 * 1000;
          const lastStudyBonusMs = player.last_study_bonus_utc ? Date.parse(player.last_study_bonus_utc) : 0;
          const studyCooldownOk = !lastStudyBonusMs || nowMs - lastStudyBonusMs >= COOLDOWN_18H_MS;
          const hitTenMinBonus =
            studyCooldownOk && !prevDay.tenMinBonusClaimed && nextSeconds >= helpers.DAILY_STUDY_GOAL_SECONDS;
          if (hitTenMinBonus) {
            player.last_study_bonus_utc = new Date(nowMs).toISOString();
          }
          const nextClaimed = !!(prevDay.tenMinBonusClaimed || hitTenMinBonus);
          await client.query(
            `INSERT INTO daily_study_log (user_id, study_date, seconds, ten_min_bonus_claimed)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, study_date)
             DO UPDATE SET seconds = EXCLUDED.seconds, ten_min_bonus_claimed = EXCLUDED.ten_min_bonus_claimed`,
            [uid, today, nextSeconds, nextClaimed]
          );
          player.daily_study_time[today] = { seconds: nextSeconds, tenMinBonusClaimed: nextClaimed };
          player.total_time_seconds = (player.total_time_seconds || 0) + safeTime;
          player.accuracy_sum = (player.accuracy_sum || 0) + safeScore;
          player.accuracy_count = (player.accuracy_count || 0) + 1;
          player.xp = (player.xp || 0) + helpers.DUEL_REWARDS.PARTICIPATION_XP + (hitTenMinBonus ? helpers.DAILY_STUDY_GOAL_BONUS_XP : 0);
          player.coins = helpers.getUserCoins(player) + helpers.DUEL_REWARDS.PARTICIPATION_COINS;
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
          ch.winner_id = winnerId;

          const challengerUser = userMap.get(ch.challenger_id);
          const opponentUser = userMap.get(ch.opponent_id);

          if (winnerUsername === 'Tie') {
            for (const u of [challengerUser, opponentUser]) {
              if (!u) continue;
              u.xp = (u.xp || 0) + helpers.DUEL_REWARDS.TIE_BONUS_XP;
              u.coins = helpers.getUserCoins(u) + helpers.DUEL_REWARDS.TIE_BONUS_COINS;
              u.gems = u.coins;
              u.coins_updated_at = Date.now();
            }
          } else {
            const winner = userMap.get(winnerId);
            const loser = winner && challengerUser && winner.id === challengerUser.id ? opponentUser : challengerUser;
            if (winner) {
              winner.xp = (winner.xp || 0) + helpers.DUEL_REWARDS.WINNER_BONUS_XP;
              winner.coins = helpers.getUserCoins(winner) + helpers.DUEL_REWARDS.WINNER_BONUS_COINS;
              winner.gems = winner.coins;
              winner.coins_updated_at = Date.now();
              winner.duel_wins = (winner.duel_wins || 0) + 1;
            }
            if (loser && (!winner || loser.id !== winner.id)) {
              loser.xp = (loser.xp || 0) + helpers.DUEL_REWARDS.LOSER_BONUS_XP;
              loser.coins = helpers.getUserCoins(loser) + helpers.DUEL_REWARDS.LOSER_BONUS_COINS;
              loser.gems = loser.coins;
              loser.coins_updated_at = Date.now();
            }
          }
        }

        for (const u of userMap.values()) {
          await persistUserCore(client, u);
        }

        await client.query(
          `UPDATE challenges
           SET challenger_score = $2, challenger_time = $3,
               opponent_score = $4, opponent_time = $5,
               winner_id = $6, winner_username = $7, status = $8
           WHERE id = $1`,
          [
            ch.id,
            ch.challenger_score,
            ch.challenger_time,
            ch.opponent_score,
            ch.opponent_time,
            ch.winner_id,
            ch.winner_username,
            ch.status
          ]
        );

        const stats = player ? await computeUserStatsWithClient(client, player) : null;
        return { status: 200, challenge: ch, user: stats };
      });
    },

    async getSubmittedResponses(questionId, viewerUserId = null) {
      const vid = viewerUserId ? toNum(viewerUserId) : 0;
      const res = await pool.query(
        `SELECT r.*, u.username AS author_username
         FROM submitted_responses r
         LEFT JOIN users u ON u.id = r.user_id
         WHERE ($1::text IS NULL OR r.question_id = $1)
           AND (r.status = 'approved' OR (r.status = 'pending_review' AND $2 > 0 AND r.user_id = $2))
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE $2 > 0 AND ((b.blocker_id = $2 AND b.blocked_id = r.user_id) OR (b.blocked_id = $2 AND b.blocker_id = r.user_id))
           )
         ORDER BY r.id ASC`,
        [questionId || null, vid]
      );
      return res.rows.map((r) => ({
        id: toNum(r.id),
        question_id: r.question_id,
        verse_reference: r.verse_reference,
        verse_text: r.verse_text,
        explanation: r.explanation || '',
        status: r.status || 'approved',
        votes: toNum(r.votes, 1),
        created_at: pgIso(r.created_at),
        author_username: r.author_username || 'Member'
      }));
    },

    async submitResponse(userId, questionId, verseReference, verseText, explanation) {
      const uid = toNum(userId);
      return withTransaction(pool, async (client) => {
        const pendingRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM submitted_responses
           WHERE user_id = $1 AND status = 'pending_review'`,
          [uid]
        );
        if (toNum(pendingRes.rows[0]?.cnt, 0) >= MAX_PENDING_SUBMISSIONS_PER_USER) {
          return {
            error: `You already have ${MAX_PENDING_SUBMISSIONS_PER_USER} submissions awaiting review. Please wait for moderation before submitting more.`
          };
        }

        // R3-09: Defer XP/Coin grant until moderator approves (reward_granted = FALSE, 0 XP/Coins now)
        const ins = await client.query(
          `INSERT INTO submitted_responses (
             user_id, question_id, verse_reference, verse_text, explanation, status, reward_granted, votes
           ) VALUES ($1, $2, $3, $4, $5, 'pending_review', FALSE, 1)
           RETURNING *`,
          [uid, String(questionId).slice(0, 80), verseReference, verseText, explanation || '']
        );

        const r = ins.rows[0];
        return {
          submission: {
            id: toNum(r.id),
            user_id: uid,
            question_id: r.question_id,
            verse_reference: r.verse_reference,
            verse_text: r.verse_text,
            explanation: r.explanation || '',
            status: r.status,
            reward_granted: Boolean(r.reward_granted),
            votes: toNum(r.votes, 1),
            created_at: pgIso(r.created_at)
          },
          rewarded: false
        };
      });
    },

    async reportContent(reporterId, targetType, targetId, reason, details = '') {
      const uid = toNum(reporterId);
      const cleanTargetId = String(targetId).trim().slice(0, 80);

      return withTransaction(pool, async (client) => {
        if (targetType === 'response') {
          const ex = await client.query('SELECT 1 FROM submitted_responses WHERE id::text = $1 LIMIT 1', [cleanTargetId]);
          if (ex.rows.length === 0) return { notFound: true, error: 'Reported submission not found.' };
        } else if (targetType === 'user') {
          const ex = await client.query(
            'SELECT 1 FROM users WHERE id::text = $1 OR LOWER(username) = LOWER($1) LIMIT 1',
            [cleanTargetId]
          );
          if (ex.rows.length === 0) return { notFound: true, error: 'Reported user not found.' };
        } else if (targetType === 'challenge') {
          const ex = await client.query('SELECT 1 FROM challenges WHERE id::text = $1 LIMIT 1', [cleanTargetId]);
          if (ex.rows.length === 0) return { notFound: true, error: 'Reported challenge not found.' };
        }

        await client.query(
          `INSERT INTO abuse_reports (reporter_id, target_type, target_id, reason, details)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING`,
          [uid, targetType, cleanTargetId, String(reason).trim().slice(0, 100), String(details || '').trim().slice(0, 500)]
        );

        let autoHidden = false;
        if (targetType === 'response') {
          const cnt = await client.query(
            `SELECT COUNT(DISTINCT reporter_id)::int AS cnt FROM abuse_reports
             WHERE target_type = 'response' AND target_id = $1`,
            [cleanTargetId]
          );
          if (toNum(cnt.rows[0]?.cnt, 0) >= AUTO_HIDE_REPORT_THRESHOLD) {
            const upd = await client.query(
              `UPDATE submitted_responses SET status = 'hidden'
               WHERE id::text = $1 AND status <> 'hidden'`,
              [cleanTargetId]
            );
            autoHidden = upd.rowCount > 0;
          }
        }
        return { recorded: true, autoHidden };
      });
    },

    async adminListUsers(query = '') {
      const q = String(query || '').trim().toLowerCase();
      let res;
      if (q) {
        const escaped = q.replace(/[\\%_]/g, '\\$&');
        res = await pool.query(
          `SELECT id, username, contact, xp, streak, longest_streak, coins, levels_passed,
                  duel_wins, last_active_date, created_at
           FROM users
           WHERE LOWER(username) LIKE $1 ESCAPE '\\'
              OR LOWER(COALESCE(contact, '')) LIKE $1 ESCAPE '\\'
           ORDER BY xp DESC, id ASC
           LIMIT 200`,
          [`%${escaped}%`]
        );
      } else {
        res = await pool.query(
          `SELECT id, username, contact, xp, streak, longest_streak, coins, levels_passed,
                  duel_wins, last_active_date, created_at
           FROM users
           ORDER BY xp DESC, id ASC
           LIMIT 200`
        );
      }
      return res.rows.map((r) => ({
        id: toNum(r.id),
        username: r.username,
        contact: r.contact || '',
        xp: toNum(r.xp, 0),
        streak: toNum(r.streak, 0),
        longest_streak: toNum(r.longest_streak, 0),
        coins: toNum(r.coins, 0),
        levels_passed: toNum(r.levels_passed, 0),
        duel_wins: toNum(r.duel_wins, 0),
        last_active_date: pgDateToYmd(r.last_active_date),
        created_at: pgIso(r.created_at)
      }));
    },

    async adminUpdateUserEmail(userId, rawEmail) {
      const uid = toNum(userId);
      const email = String(rawEmail || '').trim().toLowerCase();
      const contactNorm = helpers.normalizeContact(email);
      try {
        return await withTransaction(pool, async (client) => {
          const existing = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [uid]);
          if (!existing.rows[0]) return { notFound: true };

          const dup = await client.query(
            'SELECT id FROM users WHERE contact_normalized = $1 AND id <> $2 LIMIT 1',
            [contactNorm, uid]
          );
          if (dup.rows[0]) {
            return { conflict: true, error: 'That email address is already linked to another account.' };
          }

          const upd = await client.query(
            `UPDATE users
             SET contact = $2, contact_normalized = $3
             WHERE id = $1
             RETURNING id, username, contact, xp, streak, longest_streak, coins, levels_passed,
                       duel_wins, last_active_date, created_at`,
            [uid, email, contactNorm]
          );
          const r = upd.rows[0];
          return {
            ok: true,
            user: {
              id: toNum(r.id),
              username: r.username,
              contact: r.contact || '',
              xp: toNum(r.xp, 0),
              streak: toNum(r.streak, 0),
              longest_streak: toNum(r.longest_streak, 0),
              coins: toNum(r.coins, 0),
              levels_passed: toNum(r.levels_passed, 0),
              duel_wins: toNum(r.duel_wins, 0),
              last_active_date: pgDateToYmd(r.last_active_date),
              created_at: pgIso(r.created_at)
            }
          };
        });
      } catch (err) {
        if (err?.code === '23505') {
          return { conflict: true, error: 'That email address is already linked to another account.' };
        }
        throw err;
      }
    },

    async adminGetModerationQueue() {
      const [pending, reports] = await Promise.all([
        pool.query(
          `SELECT * FROM submitted_responses
           WHERE status IN ('pending_review', 'hidden')
           ORDER BY created_at DESC LIMIT 100`
        ),
        pool.query('SELECT * FROM abuse_reports ORDER BY id DESC LIMIT 100')
      ]);
      return {
        pendingResponses: pending.rows.map((r) => ({
          id: toNum(r.id),
          user_id: toNum(r.user_id),
          question_id: r.question_id,
          verse_reference: r.verse_reference,
          verse_text: r.verse_text,
          explanation: r.explanation || '',
          status: r.status,
          votes: toNum(r.votes, 1),
          created_at: pgIso(r.created_at)
        })),
        reports: reports.rows.map((r) => ({
          id: toNum(r.id),
          reporter_id: toNum(r.reporter_id),
          target_type: r.target_type,
          target_id: r.target_id,
          reason: r.reason,
          details: r.details,
          created_at: pgIso(r.created_at)
        }))
      };
    },

    async adminSetResponseStatus(responseId, status) {
      return withTransaction(pool, async (client) => {
        const sel = await client.query(
          'SELECT * FROM submitted_responses WHERE id::text = $1 FOR UPDATE',
          [String(responseId)]
        );
        const existing = sel.rows[0];
        if (!existing) return null;

        let shouldGrantReward = false;
        if (status === 'approved' && !existing.reward_granted) {
          const subDate = pgDateToYmd(existing.created_at) || helpers.getEffectiveDate();
          const capRes = await client.query(
            `SELECT COUNT(*)::int AS cnt FROM submitted_responses
             WHERE user_id = $1 AND reward_granted = TRUE
               AND (created_at AT TIME ZONE 'UTC')::date = $2::date`,
            [toNum(existing.user_id), subDate]
          );
          if (toNum(capRes.rows[0]?.cnt, 0) < MAX_DAILY_REWARDED_SUBMISSIONS) {
            shouldGrantReward = true;
          }
        }

        const upd = await client.query(
          `UPDATE submitted_responses
           SET status = $2, reward_granted = CASE WHEN $3 THEN TRUE ELSE reward_granted END
           WHERE id = $1
           RETURNING *`,
          [toNum(existing.id), status, shouldGrantReward]
        );

        if (shouldGrantReward) {
          await client.query(
            `UPDATE users
             SET xp = xp + $2, coins = coins + $3, coins_updated_at = $4, updated_at = NOW()
             WHERE id = $1`,
            [
              toNum(existing.user_id),
              helpers.RESPONSE_SUBMISSION_XP || 30,
              helpers.RESPONSE_SUBMISSION_COINS || 10,
              Date.now()
            ]
          );
        }

        const r = upd.rows[0];
        return {
          id: toNum(r.id),
          user_id: toNum(r.user_id),
          question_id: r.question_id,
          verse_reference: r.verse_reference,
          verse_text: r.verse_text,
          explanation: r.explanation || '',
          status: r.status,
          reward_granted: Boolean(r.reward_granted),
          votes: toNum(r.votes, 1),
          created_at: pgIso(r.created_at)
        };
      });
    },

    async createResetToken(userId, contact, rawCode) {
      const uid = toNum(userId);
      const contactNorm = helpers.normalizeContact(contact);
      if (!contactNorm) return false;
      await withTransaction(pool, async (client) => {
        await client.query('DELETE FROM reset_tokens WHERE user_id = $1', [uid]);
        await client.query(
          `INSERT INTO reset_tokens (user_id, contact_lower, code_hmac, attempts, expires_at)
           VALUES ($1, $2, $3, 0, NOW() + INTERVAL '15 minutes')`,
          [uid, contactNorm, hmacScopedCode('reset', contactNorm, rawCode)]
        );
      });
      return true;
    },

    async verifyAndConsumeResetToken(contact, rawCode) {
      const contactNorm = helpers.normalizeContact(contact);
      if (!contactNorm) return { ok: false, locked: false };
      return withTransaction(pool, async (client) => {
        const res = await client.query(
          'SELECT * FROM reset_tokens WHERE contact_lower = $1 ORDER BY id DESC LIMIT 1 FOR UPDATE',
          [contactNorm]
        );
        const rec = res.rows[0];
        if (!rec) return { ok: false, locked: false };
        if (new Date(rec.expires_at).getTime() <= Date.now()) {
          await client.query('DELETE FROM reset_tokens WHERE id = $1', [rec.id]);
          return { ok: false, expired: true };
        }
        const expectedHmac = hmacScopedCode('reset', contactNorm, rawCode);
        if (timingSafeHexEqual(rec.code_hmac, expectedHmac)) {
          await client.query('DELETE FROM reset_tokens WHERE id = $1', [rec.id]);
          return { ok: true, userId: toNum(rec.user_id) };
        }
        const nextAttempts = toNum(rec.attempts, 0) + 1;
        const locked = nextAttempts >= helpers.MAX_OTP_ATTEMPTS;
        if (locked) {
          await client.query('DELETE FROM reset_tokens WHERE id = $1', [rec.id]);
        } else {
          await client.query('UPDATE reset_tokens SET attempts = $2 WHERE id = $1', [rec.id, nextAttempts]);
        }
        return { ok: false, locked };
      });
    },

    async createDeviceTransferCode(userId, username, rawCode, ttlMinutes = 10) {
      const uid = toNum(userId);
      const cleanLower = String(username || '').trim().toLowerCase();
      return withTransaction(pool, async (client) => {
        await client.query(
          'DELETE FROM device_transfers WHERE expires_at <= NOW() OR user_id = $1 OR username_lower = $2',
          [uid, cleanLower]
        );
        const expiresAtIso = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
        const ins = await client.query(
          `INSERT INTO device_transfers (user_id, username_lower, code_hmac, attempts, expires_at)
           VALUES ($1, $2, $3, 0, $4::timestamptz)
           RETURNING *`,
          [uid, cleanLower, hmacScopedCode('transfer', cleanLower, rawCode), expiresAtIso]
        );
        return {
          user_id: uid,
          username: String(username || '').trim(),
          expires_at: pgIso(ins.rows[0].expires_at)
        };
      });
    },

    async consumeDeviceTransferCode(username, rawCode) {
      const cleanLower = String(username || '').trim().toLowerCase();
      if (!cleanLower || !rawCode) return { user: null, locked: false };
      return withTransaction(pool, async (client) => {
        const res = await client.query(
          'SELECT * FROM device_transfers WHERE username_lower = $1 ORDER BY id DESC LIMIT 1 FOR UPDATE',
          [cleanLower]
        );
        const rec = res.rows[0];
        if (!rec) return { user: null, locked: false };
        if (new Date(rec.expires_at).getTime() <= Date.now()) {
          await client.query('DELETE FROM device_transfers WHERE id = $1', [rec.id]);
          return { user: null, expired: true };
        }
        const expectedHmac = hmacScopedCode('transfer', cleanLower, rawCode);
        if (timingSafeHexEqual(rec.code_hmac, expectedHmac)) {
          await client.query('DELETE FROM device_transfers WHERE id = $1', [rec.id]);
          const uRes = await client.query('SELECT * FROM users WHERE id = $1', [toNum(rec.user_id)]);
          const uRow = uRes.rows[0];
          if (!uRow) return { user: null, locked: false };
          const dm = await loadDailyStudyMap(client, toNum(uRow.id));
          return { user: normalizeUserRow(uRow, dm), locked: false };
        }
        const nextAttempts = toNum(rec.attempts, 0) + 1;
        const locked = nextAttempts >= helpers.MAX_TRANSFER_ATTEMPTS;
        if (locked) {
          await client.query('DELETE FROM device_transfers WHERE id = $1', [rec.id]);
        } else {
          await client.query('UPDATE device_transfers SET attempts = $2 WHERE id = $1', [rec.id, nextAttempts]);
        }
        return { user: null, locked };
      });
    },

    async ensureReviewerDemoAccounts() {
      if (process.env.SEED_REVIEWER_ACCOUNTS !== 'true') return;
      const demoPass = (process.env.REVIEWER_DEMO_PASSWORD || '').trim();
      if (!demoPass || Buffer.byteLength(demoPass, 'utf8') < 10) return;

      const ensureUser = async (username, contact, xp, streak) => {
        const existing = await this.findUserByUsername(username);
        if (existing) return existing;
        const hash = await bcrypt.hash(demoPass, 12);
        const res = await pool.query(
          `INSERT INTO users (
             username, contact, contact_normalized, password_hash, token_version,
             streak, longest_streak, last_active_date, streak_freezes, coins, xp,
             total_time_seconds, levels_passed, accuracy_sum, accuracy_count, duel_wins
           ) VALUES ($1, $2, $3, $4, 1, $5, $5, $6, 1, 160, $7, 920, 3, 285, 3, 1)
           ON CONFLICT (username) DO NOTHING
           RETURNING *`,
          [username, contact, helpers.normalizeContact(contact), hash, streak, helpers.getEffectiveDate(), xp]
        );
        return res.rows[0] ? normalizeUserRow(res.rows[0], {}) : this.findUserByUsername(username);
      };

      const demo = await ensureUser('reviewer_demo', 'reviewer_demo@hidin.app', 180, 4);
      const friend = await ensureUser('reviewer_friend', 'reviewer_friend@hidin.app', 145, 3);
      if (!demo || !friend) return;

      await this.addFriend(demo.id, friend.id);

      const ch = await pool.query(
        `SELECT 1 FROM challenges
         WHERE (challenger_id = $1 AND opponent_id = $2) OR (challenger_id = $2 AND opponent_id = $1)
         LIMIT 1`,
        [friend.id, demo.id]
      );
      if (ch.rows.length === 0 && ALL_VERSES.length >= 2) {
        await this.createChallenge(
          friend.id,
          demo.id,
          friend.username,
          demo.username,
          JSON.stringify(ALL_VERSES.slice(0, 2)),
          'Soul Winning'
        );
      }
    }
  };
}
