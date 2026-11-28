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
  reset_tokens: []
};

function readDb() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2), 'utf-8');
      return defaultData;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return JSON.parse(raw);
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

export const db = {
  get: readDb,
  save: writeDb,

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
    return data.users.find(u => u.contact.toLowerCase() === contact.toLowerCase());
  },

  createUser(user) {
    const data = readDb();
    const newUser = {
      id: data.users.length > 0 ? Math.max(...data.users.map(u => u.id)) + 1 : 1,
      streak: 1,
      last_active_date: new Date().toISOString().split('T')[0],
      gems: 100,
      xp: 0,
      created_at: new Date().toISOString(),
      ...user
    };
    data.users.push(newUser);
    writeDb(data);
    return newUser;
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

  searchUsers(query, excludeUserId) {
    const data = readDb();
    const q = query.toLowerCase();
    return data.users
      .filter(u => u.id !== excludeUserId && u.username.toLowerCase().includes(q))
      .map(u => ({
        id: u.id,
        username: u.username,
        streak: u.streak,
        xp: u.xp,
        gems: u.gems
      }));
  },

  // User Progress
  getUserProgress(userId) {
    const data = readDb();
    return data.user_progress.filter(p => p.user_id === userId);
  },

  recordVerseResult(userId, verseId, isCorrect) {
    const data = readDb();
    const today = new Date().toISOString().split('T')[0];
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
        // If they get it right multiple times, mark as not needing review
        if (record.times_correct >= 3 && record.times_correct > record.times_incorrect * 2) {
          record.needs_review = 0;
        }
      } else {
        record.times_incorrect += 1;
        record.needs_review = 1; // Mark as weak verse
      }

      // Calculate days difference
      const d1 = new Date(record.first_learned_date);
      const d2 = new Date(today);
      const diffDays = Math.max(1, Math.floor((d2 - d1) / (1000 * 60 * 60 * 24)) + 1);
      record.days_learned = diffDays;
    }

    writeDb(data);
    return record;
  },

  // Completed Lessons
  recordCompletedLesson(userId, lessonId, score) {
    const data = readDb();
    const entry = {
      id: data.completed_lessons.length > 0 ? Math.max(...data.completed_lessons.map(c => c.id)) + 1 : 1,
      user_id: userId,
      lesson_id: lessonId,
      score,
      completed_at: new Date().toISOString()
    };
    data.completed_lessons.push(entry);

    // Update streak and XP
    const user = data.users.find(u => u.id === userId);
    if (user) {
      const today = new Date().toISOString().split('T')[0];
      if (user.last_active_date !== today) {
        const lastActive = user.last_active_date ? new Date(user.last_active_date) : null;
        const now = new Date(today);
        if (lastActive) {
          const diffDays = Math.floor((now - lastActive) / (1000 * 60 * 60 * 24));
          if (diffDays === 1) {
            user.streak = (user.streak || 0) + 1;
          } else if (diffDays > 1) {
            user.streak = 1;
          }
        } else {
          user.streak = 1;
        }
        user.last_active_date = today;
      }
      user.xp = (user.xp || 0) + 20;
      user.gems = (user.gems || 0) + 5;
    }

    writeDb(data);
    return { entry, user };
  },

  getUserCompletedLessons(userId) {
    const data = readDb();
    return data.completed_lessons.filter(c => c.user_id === userId);
  },

  // Friends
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
      .map(u => ({
        id: u.id,
        username: u.username,
        streak: u.streak,
        xp: u.xp,
        gems: u.gems
      }));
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
      status: 'pending_acceptance', // Initial status: "Pending Acception" for challenger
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
        const matchUser = uLower && (
          (c.opponent_username && c.opponent_username.toLowerCase() === uLower) ||
          (c.challenger_username && c.challenger_username.toLowerCase() === uLower)
        );
        const matchId = userId && (c.challenger_id === userId || c.opponent_id === userId);
        return matchUser || matchId;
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

  updateChallengeScore(challengeId, userId, username, score, timeSeconds) {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return null;

    const uLower = (username || '').toLowerCase().trim();
    const isChallenger = (userId && ch.challenger_id === userId) ||
      (uLower && ch.challenger_username && ch.challenger_username.toLowerCase() === uLower);
    const isOpponent = (userId && ch.opponent_id === userId) ||
      (uLower && ch.opponent_username && ch.opponent_username.toLowerCase() === uLower);

    const safeTime = typeof timeSeconds === 'number' && timeSeconds > 0 ? timeSeconds : 30;

    if (isChallenger) {
      ch.challenger_score = score;
      ch.challenger_time = safeTime;
    } else if (isOpponent) {
      ch.opponent_score = score;
      ch.opponent_time = safeTime;
    } else {
      // Fallback: fill first open slot
      if (ch.opponent_score === null && ch.challenger_score !== null) {
        ch.opponent_score = score;
        ch.opponent_time = safeTime;
      } else {
        ch.challenger_score = score;
        ch.challenger_time = safeTime;
      }
    }

    // Lifecycle state transitions:
    // If only one player has submitted, the duel is "ready" for the other player to respond!
    if ((ch.challenger_score !== null && ch.opponent_score === null) ||
        (ch.opponent_score !== null && ch.challenger_score === null)) {
      ch.status = 'ready';
    }

    // Both players have submitted: compute winner and mark completed
    if (ch.challenger_score !== null && ch.opponent_score !== null) {
      ch.status = 'completed';

      // 1. Accuracy is primary (% correct)
      // 2. If tied in accuracy, tie-breaker is elapsed time (lower seconds wins)
      let winnerUsername = null;
      let winnerId = null;

      if (ch.challenger_score > ch.opponent_score) {
        winnerUsername = ch.challenger_username;
        winnerId = ch.challenger_id;
      } else if (ch.opponent_score > ch.challenger_score) {
        winnerUsername = ch.opponent_username;
        winnerId = ch.opponent_id;
      } else {
        // Accuracy tie: check completion time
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

      // Award Gems to the victor
      if (winnerId) {
        const winner = data.users.find(u => u.id === winnerId);
        if (winner) winner.gems = (winner.gems || 0) + 25;
      } else if (winnerUsername && winnerUsername !== 'Tie') {
        const winner = data.users.find(u => u.username.toLowerCase() === winnerUsername.toLowerCase());
        if (winner) winner.gems = (winner.gems || 0) + 25;
      }
    }

    writeDb(data);
    return ch;
  },

  respondToChallenge(challengeId, userId, action) {
    const data = readDb();
    const ch = data.challenges.find(c => c.id === challengeId);
    if (!ch) return null;

    if (userId && ch.opponent_id && ch.opponent_id !== userId) {
      return { error: 'Only the challenged opponent can accept or decline' };
    }

    if (action === 'accept') {
      ch.status = 'accepted'; // Accepted -> receiver immediately starts challenge; sender sees "Pending"
    } else if (action === 'decline') {
      ch.status = 'declined'; // Declined -> sender notified, can challenge again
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
    
    // Reward user for contributing scripture
    const user = data.users.find(u => u.id === userId);
    if (user) {
      user.gems = (user.gems || 0) + 15;
      user.xp = (user.xp || 0) + 30;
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
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString() // 15 mins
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
  }
};
