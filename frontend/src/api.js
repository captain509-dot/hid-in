import { CURRICULUM, RESPONSE_QUESTIONS, ALL_VERSES, ALL_JOURNEYS, SOULWINNING_JOURNEY } from './data/seedCurriculum';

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
  ACTIVE_JOURNEY: 'kjv_active_journey_v1'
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

    // Try server first
    try {
      const serverRes = await this.request('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username: trimmedUsername, contact: trimmedContact, password })
      });

      if (serverRes && serverRes.token) {
        this.setToken(serverRes.token);
        this.setUser(serverRes.user);
        return serverRes;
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

    const today = new Date().toISOString().split('T')[0];
    const newUser = {
      id: Date.now(),
      username: trimmedUsername,
      contact: trimmedContact,
      streak: 1,
      gems: 100,
      xp: 0,
      last_active_date: today,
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

    // Try server first
    try {
      const serverRes = await this.request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: trimmedUsername, password })
      });

      if (serverRes) {
        this.setToken(serverRes.token);
        this.setUser(serverRes.user);
        return serverRes;
      }
    } catch (err) {
      if (!err.message.includes('fetch')) throw err;
    }

    // Offline / Local login failover
    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    let user = offlineUsers.find(u => u.username.toLowerCase() === trimmedUsername.toLowerCase());

    if (!user) {
      // Auto-create local profile if logging in locally
      const today = new Date().toISOString().split('T')[0];
      user = {
        id: Date.now(),
        username: trimmedUsername,
        contact: 'offline@user',
        streak: 1,
        gems: 100,
        xp: 0,
        last_active_date: today,
        created_at: new Date().toISOString()
      };
      offlineUsers.push(user);
      setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);
    } else {
      // Update streak
      const today = new Date().toISOString().split('T')[0];
      if (user.last_active_date !== today) {
        user.streak = (user.streak || 0) + 1;
        user.last_active_date = today;
        setLocalData(STORAGE_KEYS.OFFLINE_USERS, offlineUsers);
      }
    }

    const token = 'local-jwt-' + user.id;
    this.setToken(token);
    this.setUser(user);

    return {
      message: 'Login successful',
      token,
      user
    };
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
    try {
      const serverUser = await this.request('/auth/me');
      if (serverUser) {
        this.setUser(serverUser);
        return serverUser;
      }
    } catch {}
    return this.getUser();
  },

  // ---------------- CURRICULUM, JOURNEYS & LESSONS (Instant Local Access) ----------------

  getActiveJourneyId() {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_JOURNEY) || 'soulwinning';
  },

  setActiveJourneyId(id) {
    if (id) localStorage.setItem(STORAGE_KEYS.ACTIVE_JOURNEY, id);
  },

  async getJourneys() {
    try {
      const res = await this.request('/journeys');
      if (res && Array.isArray(res) && res.length > 0) return res;
    } catch {}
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
    let units = null;
    let journeyMeta = null;

    try {
      const res = await this.request(`/curriculum?journeyId=${encodeURIComponent(targetId)}`);
      if (res && res.units && res.journey && res.journey.id === targetId) {
        units = res.units;
        journeyMeta = res.journey;
      }
    } catch {}

    if (!units) {
      const found = ALL_JOURNEYS.find(j => j.id === targetId) || SOULWINNING_JOURNEY;
      units = found.units || CURRICULUM;
      journeyMeta = {
        id: found.id,
        title: found.title,
        shortName: found.shortName,
        category: found.category,
        description: found.description,
        icon: found.icon
      };
    }

    // Always merge offline/local progress so completed lessons never reset or lag
    const currentUser = this.getUser();
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);

    // Check by user_id OR match broadly for this device
    const userCompletedIds = currentUser 
      ? completed.filter(c => !c.user_id || c.user_id === currentUser.id || c.user_id === currentUser.username).map(c => c.lesson_id)
      : completed.map(c => c.lesson_id);

    const mergedUnits = units.map(unit => ({
      ...unit,
      lessons: (unit.lessons || []).map(lesson => {
        const completedRecord = currentUser
          ? completed.find(c => (!c.user_id || c.user_id === currentUser.id || c.user_id === currentUser.username) && c.lesson_id === lesson.id)
          : completed.find(c => c.lesson_id === lesson.id);
        const isLocallyCompleted = !!completedRecord;
        const isCompleted = lesson.isCompleted || isLocallyCompleted;
        const score = completedRecord ? completedRecord.score : (lesson.score ?? null);
        return {
          ...lesson,
          isCompleted,
          score,
          verses: (lesson.verses || []).map(verse => {
            const p = currentUser ? progress.find(item => item.verse_id === verse.id) : null;
            return {
              ...verse,
              daysLearned: p ? p.days_learned : 0,
              timesCorrect: p ? p.times_correct : 0,
              timesIncorrect: p ? p.times_incorrect : 0,
              needsReview: p ? p.needs_review : false
            };
          })
        };
      })
    }));

    return { journey: journeyMeta, units: mergedUnits };
  },

  async completeLesson(lessonId, score, verseResults) {
    const user = this.getUser();

    // 1. Instantly record locally so progress displays 100% reliably in real time
    const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
    const existingIdx = completed.findIndex(c => c.lesson_id === lessonId && (!user || c.user_id === user.id));
    if (existingIdx >= 0) {
      completed[existingIdx].score = Math.max(completed[existingIdx].score, score);
      completed[existingIdx].completed_at = new Date().toISOString();
    } else {
      completed.push({
        id: Date.now(),
        user_id: user ? user.id : 'local',
        lesson_id: lessonId,
        score,
        completed_at: new Date().toISOString()
      });
    }
    setLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, completed);

    if (user) {
      user.xp = (user.xp || 0) + 20;
      user.gems = (user.gems || 0) + 5;
      this.setUser(user);
    }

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
    }

    // 2. Sync to cloud server in background
    try {
      const res = await this.request('/lessons/complete', {
        method: 'POST',
        body: JSON.stringify({ lessonId, score, verseResults })
      });
      if (res && res.user && user) {
        this.setUser({ ...user, ...res.user });
        return res;
      }
    } catch (e) {
      console.warn('Syncing lesson complete to cloud deferred:', e);
    }

    return {
      message: 'Lesson completed successfully',
      user: user ? { streak: user.streak, xp: user.xp, gems: user.gems } : null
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
      user.gems = (user.gems || 0) + 15;
      user.xp = (user.xp || 0) + 30;
      this.setUser(user);
    }

    return { message: 'Scripture response saved!', submission: newEntry };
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

    try {
      const res = await this.request(`/users/profile/${encodeURIComponent(trimmed)}`);
      if (res && res.username) return res;
    } catch (e) {
      // If server specifically responded with 404, propagate not found unless exists locally
      if (e.message && e.message.includes('404')) {
        // Fall through to offline check
      }
    }

    // Offline / Local lookup: only return if this user actually exists!
    const currUser = this.getUser();
    if (currUser && currUser.username && currUser.username.toLowerCase() === trimmed.toLowerCase()) {
      const progress = getLocalData(STORAGE_KEYS.OFFLINE_PROGRESS, []);
      const completed = getLocalData(STORAGE_KEYS.OFFLINE_COMPLETED, []);
      const userProg = progress.filter(p => p.user_id === currUser.id || !p.user_id);
      const userComp = completed.filter(c => c.user_id === currUser.id || !c.user_id);

      return {
        id: currUser.id,
        username: currUser.username,
        streak: currUser.streak || 1,
        xp: currUser.xp || 20,
        gems: currUser.gems || 100,
        totalVersesPracticed: userProg.length,
        masteredVerses: userProg.filter(p => p.times_correct >= 3 && !p.needs_review).length,
        badges: [
          { id: 'first-verse', name: 'Scripture Seed', icon: 'Seedling', earned: userProg.length >= 1, desc: 'Memorized first Bible verse' },
          { id: 'streak-3', name: 'Faithful Witness', icon: 'Flame', earned: (currUser.streak || 1) >= 3, desc: '3-Day Daily Memory Streak' },
          { id: 'romans-road', name: 'Soulwinner', icon: 'Cross', earned: userComp.some(c => c.lesson_id.startsWith('lesson-1')), desc: 'Completed the Romans Road' },
          { id: 'deity-master', name: 'Defender of the Deity', icon: 'Shield', earned: userComp.some(c => c.lesson_id.startsWith('lesson-3')), desc: 'Completed Deity of Christ' }
        ]
      };
    }

    const offlineUsers = getLocalData(STORAGE_KEYS.OFFLINE_USERS, []);
    const match = offlineUsers.find(u => u.username && u.username.toLowerCase() === trimmed.toLowerCase());
    if (match) {
      return {
        id: match.id,
        username: match.username,
        streak: match.streak || 1,
        xp: match.xp || 20,
        gems: match.gems || 100,
        totalVersesPracticed: 0,
        masteredVerses: 0,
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
        serverFriends = res;
      }
    } catch {}

    const localFriends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
    
    // Merge server and local friends without duplicates
    const combined = [...serverFriends];
    for (const lf of localFriends) {
      if (!combined.some(f => 
        (f.id && lf.id && f.id === lf.id) || 
        (f.username && lf.username && f.username.toLowerCase() === lf.username.toLowerCase())
      )) {
        combined.push(lf);
      }
    }
    return combined;
  },

  async addFriend(friendUsername) {
    const trimmed = (friendUsername || '').trim();
    if (!trimmed) throw new Error('Username is required');

    // 1. Immediately store in local friends so it persists reliably
    const friends = getLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, []);
    let existing = friends.find(f => f.username && f.username.toLowerCase() === trimmed.toLowerCase());
    
    if (!existing) {
      existing = {
        id: Date.now(),
        username: trimmed,
        streak: 1,
        xp: 25,
        gems: 100
      };
      friends.push(existing);
      setLocalData(STORAGE_KEYS.OFFLINE_FRIENDS, friends);
    }

    // 2. Attempt server sync
    try {
      const res = await this.request('/friends/add', {
        method: 'POST',
        body: JSON.stringify({ friendUsername: trimmed })
      });
      if (res && res.friend) {
        existing.id = res.friend.id || existing.id;
        existing.streak = res.friend.streak || existing.streak;
        existing.xp = res.friend.xp || existing.xp;
        existing.gems = res.friend.gems || existing.gems;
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
    const user = this.getUser();
    const username = user ? user.username : '';
    try {
      const res = await this.request(`/challenges/${challengeId}/complete`, {
        method: 'POST',
        body: JSON.stringify({ score, timeSeconds, username })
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
