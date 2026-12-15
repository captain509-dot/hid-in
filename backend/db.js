import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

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
  device_transfers: []
};

function readDb() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2), 'utf-8');
      return defaultData;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.device_transfers)) parsed.device_transfers = [];
    if (!Array.isArray(parsed.reset_tokens)) parsed.reset_tokens = [];
    return parsed;
  } catch (err) {
    console.error('Error reading database file, resetting to default:', err);
    return defaultData;
  }
}

function writeDb(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing database file:', err);
  }
}

const STREAK_KEEP_COST = 100;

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
  isSectionFinal = false
} = {}) {
  const sectionFinal = !!(isSectionFinal || isUnitCompletion);

  // XP (replaces old Diamonds performance formula — adds up forever to rank vs Friends)
  let baseXp = 5;
  let baseLabel = 'Lesson Complete';
  if (wasAlreadyCompleted) {
    baseXp = 3;
    baseLabel = 'Lesson Replay';
  } else if (isFirstLessonOfDay) {
    baseXp = 10;
    baseLabel = 'First Lesson Today';
  }

  let speedBonus = 0;
  let speedLabel = null;
  const safeSec = typeof elapsedSeconds === 'number' && elapsedSeconds >= 0 ? elapsedSeconds : 300;
  if (safeSec < 60) {
    speedBonus = 10;
    speedLabel = 'Speed Bonus (< 1 min)';
  } else if (safeSec < 120) {
    speedBonus = 5;
    speedLabel = 'Speed Bonus (< 2 min)';
  } else if (safeSec < 300) {
    speedBonus = 1;
    speedLabel = 'Speed Bonus (< 5 min)';
  }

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

  const subtotal = baseXp + speedBonus + accuracyBonus;
  const multiplier = sectionFinal ? 2 : 1;
  const unitPrizeBonus = sectionFinal ? subtotal : 0;
  const totalXp = subtotal * multiplier;

  // Coins (separate rule: 1 per lesson, 5 for first of day, 10 for final in section, 15 if both)
  const firstOfDayCoins = isFirstLessonOfDay ? 5 : 0;
  const sectionFinalCoins = sectionFinal ? 10 : 0;
  const specialSum = firstOfDayCoins + sectionFinalCoins;
  const totalCoins = specialSum > 0 ? specialSum : 1;

  let coinLabel = 'Lesson Completed';
  if (isFirstLessonOfDay && sectionFinal) {
    coinLabel = 'First Lesson Today + Section Final';
  } else if (sectionFinal) {
    coinLabel = 'Section Final Lesson';
  } else if (isFirstLessonOfDay) {
    coinLabel = 'First Lesson Today';
  }

  return {
    baseXp,
    baseLabel,
    speedBonus,
    speedLabel,
    accuracyBonus,
    accuracyLabel,
    subtotal,
    isUnitCompletion: sectionFinal,
    isSectionFinal: sectionFinal,
    multiplier,
    unitPrizeBonus,
    totalXp,
    baseCoins: specialSum > 0 ? 0 : 1,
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

function applyStreakExpiration(user, localDate) {
  if (!user) return false;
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

  const uniqueLessonsPassed = new Set(userLessons.map(c => c.lesson_id)).size;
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
    avg_accuracy,
    verses_practiced,
    verses_mastered,
    duel_wins,
    last_active_date: user.last_active_date || null,
    streak_freezes: user.streak_freezes || 0,
    lost_streak: user.lost_streak || 0,
    lost_streak_date: user.lost_streak_date || null,
    streak_saved_date: user.streak_saved_date || null,
    coins_updated_at: user.coins_updated_at || user.gems_updated_at || 0
  };
}

export const db = {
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

    // Respect newer coin / streak freeze timestamp
    const incomingCoins = typeof stats.coins === 'number' ? stats.coins : stats.gems;
    const incomingTs = stats.coins_updated_at || stats.gems_updated_at || 0;
    const serverTs = user.coins_updated_at || user.gems_updated_at || 0;
    if (typeof incomingCoins === 'number' && Number.isFinite(incomingCoins)) {
      if (incomingTs > serverTs || (serverTs === 0 && incomingCoins > getUserCoins(user))) {
        user.coins = incomingCoins;
        user.gems = incomingCoins;
        user.coins_updated_at = Math.max(incomingTs, Date.now());
        user.gems_updated_at = user.coins_updated_at;
        if (typeof stats.streak_freezes === 'number') {
          user.streak_freezes = Math.max(user.streak_freezes || 0, stats.streak_freezes);
        }
        changed = true;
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
            elapsed_seconds: typeof item.elapsed_seconds === 'number' ? item.elapsed_seconds : 0,
            local_date: normalizeIsoToDate(item.completed_at) || localDate,
            completed_at: item.completed_at || new Date().toISOString()
          });
          changed = true;
        } else if (typeof item.score === 'number' && item.score > (existing.score || 0)) {
          existing.score = item.score;
          changed = true;
        }
      }
      const uniqueIds = new Set(data.completed_lessons.filter(c => c.user_id === userId).map(c => c.lesson_id));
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
          if ((vp.days_learned || 0) > (existing.days_learned || 0)) {
            existing.days_learned = vp.days_learned;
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

    if (changed) {
      writeDb(data);
    }
    return computeUserStats(data, user);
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
    const userCompleted = data.completed_lessons.filter(c => c.user_id === userId);
    const wasAlreadyCompleted =
      typeof options.wasAlreadyCompleted === 'boolean'
        ? options.wasAlreadyCompleted
        : userCompleted.some(c => c.lesson_id === lessonId);
    const completedTodayCount = userCompleted.filter(
      c => (c.local_date || normalizeIsoToDate(c.completed_at)) === today
    ).length;
    const isFirstLessonOfDay =
      typeof options.isFirstLessonOfDay === 'boolean'
        ? options.isFirstLessonOfDay
        : completedTodayCount === 0;
    const isSectionFinal = !!(options.isSectionFinal || options.isUnitCompletion);

    const reward = calculateLessonRewards({
      isFirstLessonOfDay,
      wasAlreadyCompleted,
      elapsedSeconds: options.elapsedSeconds,
      accuracy: score,
      isUnitCompletion: sectionFinalFlag(options),
      isSectionFinal
    });

    const elapsedSec =
      typeof options.elapsedSeconds === 'number' && options.elapsedSeconds > 0
        ? Math.round(options.elapsedSeconds)
        : 0;

    const entry = {
      id: data.completed_lessons.length > 0 ? Math.max(...data.completed_lessons.map(c => c.id)) + 1 : 1,
      user_id: userId,
      lesson_id: lessonId,
      score,
      elapsed_seconds: elapsedSec,
      xp_earned: reward.totalXp,
      coins_earned: reward.totalCoins,
      local_date: today,
      completed_at: new Date().toISOString()
    };
    data.completed_lessons.push(entry);

    const user = data.users.find(u => u.id === userId);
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
      const uniqueIds = new Set(data.completed_lessons.filter(c => c.user_id === userId).map(c => c.lesson_id));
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

  updateChallengeScore(challengeId, userId, username, score, timeSeconds, localDate) {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return null;

    const uLower = (username || '').toLowerCase().trim();
    const safeTime = typeof timeSeconds === 'number' && timeSeconds > 0 ? Math.round(timeSeconds) : 30;

    // Resolve player strictly by username first so stale numeric IDs across server restarts
    // can NEVER credit XP/stats or assign a duel turn to another account.
    const player =
      (uLower ? data.users.find(u => u.username && u.username.toLowerCase() === uLower) : null) ||
      (!uLower && userId ? data.users.find(u => u.id === userId) : null);
    if (player) {
      applyDailyActivity(player, localDate);
      player.total_time_seconds = (player.total_time_seconds || 0) + safeTime;
      player.accuracy_sum = (player.accuracy_sum || 0) + (typeof score === 'number' ? score : 0);
      player.accuracy_count = (player.accuracy_count || 0) + 1;
      player.xp = (player.xp || 0) + 10;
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

      // Award +25 XP and +5 Coins to the victor (resolve strictly by username first)
      let winner = null;
      if (winnerUsername && winnerUsername !== 'Tie') {
        winner = data.users.find(u => u.username && u.username.toLowerCase() === winnerUsername.toLowerCase());
      } else if (winnerId) {
        winner = data.users.find(u => u.id === winnerId);
      }
      if (winner) {
        winner.xp = (winner.xp || 0) + 25;
        winner.coins = getUserCoins(winner) + 5;
        winner.gems = winner.coins;
        winner.duel_wins = (winner.duel_wins || 0) + 1;
      }
    }

    writeDb(data);
    return ch;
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
      user.xp = (user.xp || 0) + 30;
      user.coins = getUserCoins(user) + 5;
      user.gems = user.coins;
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
