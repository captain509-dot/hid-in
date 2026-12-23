import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from './db.js';
import { CURRICULUM, RESPONSE_QUESTIONS, ALL_VERSES, ALL_JOURNEYS, SOULWINNING_JOURNEY, ALL_CORE_VERSES } from './seedData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'sword-of-the-spirit-kjv-2026-secret-key';

app.use(cors());
app.use(express.json());

// Serve static frontend build if present
const frontendDist = path.join(__dirname, '../frontend/dist');
app.use(express.static(frontendDist));

function signUserToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      contact: user.contact || '',
      ph: user.password_hash || ''
    },
    JWT_SECRET,
    { expiresIn: '365d' } // Long-lived token so user doesn't need to sign in every day
  );
}

// Resolve a verified JWT strictly by username (never blindly by numeric id, which can
// shift across ephemeral restarts and otherwise cause cross-account hijacking).
function resolveJwtUser(decoded) {
  if (!decoded || !decoded.username) return null;
  let actual = db.findUserByUsername(decoded.username);
  if (!actual || (!actual.password_hash && decoded.ph)) {
    actual = db.rehydrateUserFromJwt({
      username: decoded.username,
      contact: decoded.contact || '',
      password_hash: decoded.ph || ''
    });
  }
  if (!actual) return null;
  return { id: actual.id, username: actual.username };
}

// Auth Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    const resolved = resolveJwtUser(decoded);
    if (!resolved) {
      return res.status(401).json({
        error: 'Account session needs to re-sync with the server. Please sign in again.',
        code: 'USER_NOT_ON_SERVER'
      });
    }
    req.user = resolved;
    next();
  });
}

// Optional Auth (for public routes that can personalize if logged in)
function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (token) {
    jwt.verify(token, JWT_SECRET, (err, decoded) => {
      if (!err) {
        const resolved = resolveJwtUser(decoded);
        if (resolved) req.user = resolved;
      }
      next();
    });
  } else {
    next();
  }
}

// ------------------- HEALTH & STORAGE STATUS -------------------

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    storage: db.getStorageInfo(),
    serverTime: new Date().toISOString()
  });
});

// ------------------- AUTH ROUTES -------------------

// Register: username, contact (email or SMS), password
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, contact, password } = req.body;

    if (!username || !contact || !password) {
      return res.status(400).json({ error: 'Username, contact (email/SMS), and password are required' });
    }

    const trimmedUsername = username.trim();
    const trimmedContact = contact.trim();

    if (trimmedUsername.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters long' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    // Check if username already exists (case-insensitive)
    const existingUser = db.findUserByUsername(trimmedUsername);
    if (existingUser) {
      return res.status(409).json({ error: 'That username is already taken. Please choose another.' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    const newUser = db.createUser({
      username: trimmedUsername,
      contact: trimmedContact,
      password_hash
    });
    await db.flush();

    const token = signUserToken(newUser);
    const storageInfo = db.getStorageInfo();

    const stats = db.computeUserStats(newUser);
    res.status(201).json({
      message: 'Account created successfully',
      token,
      storageMode: storageInfo.mode,
      persistentStorage: storageInfo.persistent,
      user: {
        ...stats,
        contact: newUser.contact
      },
      completedLessons: [],
      verseProgress: [],
      friends: [],
      customCourses: []
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Internal server error during registration' });
  }
});

// Login: username, password
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const identifier = username.trim();
    const user = db.findUserByUsername(identifier) || db.findUserByContact(identifier);
    if (!user) {
      return res.status(401).json({
        error: 'Account not found on the cloud server (the free server resets after sleep). Open Hid In on your phone to sync, or use a 6-digit Sign-In Code from your phone.',
        code: 'USER_NOT_FOUND'
      });
    }

    if (!user.password_hash) {
      return res.status(401).json({
        error: 'Your account synced from your phone, but your password has not been synced yet. Open Profile on your phone and tap "Sign In on Another Device" to sync your password or get a 6-digit code.',
        code: 'NEEDS_PASSWORD_SYNC'
      });
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({
        error: 'Incorrect password. Please try again or tap "Forgot password?".',
        code: 'INVALID_PASSWORD'
      });
    }

    // Sync streak expiration only when client supplies its local calendar date
    const syncedUser = db.syncUserStreak(user.id, req.body.localDate) || user;
    await db.flush();

    const token = signUserToken(syncedUser);
    const storageInfo = db.getStorageInfo();

    const stats = db.computeUserStats(syncedUser);
    res.json({
      message: 'Login successful',
      token,
      storageMode: storageInfo.mode,
      persistentStorage: storageInfo.persistent,
      user: {
        ...stats,
        contact: syncedUser.contact,
        needsPasswordSync: !syncedUser.password_hash
      },
      dailyStudyTime: syncedUser.daily_study_time || {},
      completedLessons: db.getUserCompletedLessons(syncedUser.id),
      verseProgress: db.getUserProgress(syncedUser.id),
      friends: db.getFriends(syncedUser.id),
      customCourses: db.getUserCustomCourses(syncedUser.id)
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error during login' });
  }
});

// Forgot Password: enter email or SMS phone number
app.post('/api/auth/forgot-password', (req, res) => {
  try {
    const { contact } = req.body;
    if (!contact) {
      return res.status(400).json({ error: 'Email or phone number is required' });
    }

    const user = db.findUserByContact(contact.trim());
    if (!user) {
      return res.status(404).json({ error: 'No account found with that email or phone number' });
    }

    // Generate a 6-digit numeric reset code
    const resetCode = Math.floor(100000 + Math.random() * 900000).toString();
    db.createResetToken(contact.trim(), resetCode);

    // In a live production environment with Twilio/Sendgrid, this sends the SMS/Email.
    // For this deployment, we return the resetCode in the response for convenience/testing.
    res.json({
      message: `Password reset instructions dispatched to ${contact}`,
      resetCode: resetCode, // Included so user can test and reset immediately
      note: 'Enter this 6-digit reset code along with your new password.'
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Error generating reset code' });
  }
});

// Reset Password
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { contact, resetCode, newPassword } = req.body;
    if (!contact || !resetCode || !newPassword) {
      return res.status(400).json({ error: 'Contact, reset code, and new password are required' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    const isValid = db.verifyResetToken(contact.trim(), resetCode.trim());
    if (!isValid) {
      return res.status(400).json({ error: 'Invalid or expired reset code' });
    }

    const user = db.findUserByContact(contact.trim());
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(newPassword, salt);
    db.updateUser(user.id, { password_hash });
    db.clearResetToken(contact.trim());

    res.json({ message: 'Password has been successfully updated. You may now log in.' });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Error resetting password' });
  }
});

// Current User Me (Persistent login verify)
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  const user = db.syncUserStreak(req.user.id, req.query.localDate);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  await db.flush();

  const stats = db.computeUserStats(user);
  const storageInfo = db.getStorageInfo();
  res.json({
    ...stats,
    contact: user.contact,
    needsPasswordSync: !user.password_hash,
    refreshedToken: user.password_hash ? signUserToken(user) : undefined,
    storageMode: storageInfo.mode,
    persistentStorage: storageInfo.persistent,
    serverSyncedAt: new Date().toISOString(),
    dailyStudyTime: user.daily_study_time || {},
    completedLessons: db.getUserCompletedLessons(user.id),
    verseProgress: db.getUserProgress(user.id),
    friends: db.getFriends(user.id),
    customCourses: db.getUserCustomCourses(user.id)
  });
});

// Sync active device account to cloud & generate a 6-digit single-use Sign-In Code for another device
app.post('/api/auth/device-transfer/create', optionalAuth, async (req, res) => {
  try {
    const {
      username,
      contact = '',
      password = '',
      localDate,
      stats = {},
      dailyStudyTime = {},
      completedLessons = [],
      verseProgress = [],
      friendUsernames = [],
      customCourses = []
    } = req.body || {};

    const requestedUsername = (req.user ? req.user.username : (username || '')).trim();
    if (!requestedUsername || requestedUsername.length < 3) {
      return res.status(400).json({ error: 'A valid username (at least 3 characters) is required.' });
    }

    if (password && password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    let user = db.findUserByUsername(requestedUsername);

    // Security guard: never allow unauthenticated callers to touch an existing password-protected user
    if (user && user.password_hash) {
      if (!req.user || req.user.username.toLowerCase() !== user.username.toLowerCase()) {
        return res.status(401).json({
          error: 'Please sign in on your phone first to generate a transfer code for this account.'
        });
      }
    }

    let passwordHashToSet = null;
    if (password) {
      const salt = await bcrypt.genSalt(10);
      passwordHashToSet = await bcrypt.hash(password, salt);
    }

    if (!user) {
      user = db.rehydrateUserFromJwt({
        username: requestedUsername,
        contact: (contact || '').trim(),
        password_hash: passwordHashToSet || ''
      });
    } else {
      const updates = {};
      if (passwordHashToSet) updates.password_hash = passwordHashToSet;
      if (contact && contact.trim() && !user.contact) updates.contact = contact.trim();
      if (Object.keys(updates).length > 0) {
        user = db.updateUser(user.id, updates) || user;
      }
    }

    // Push all local stats, completed lessons, verse progress, and friends up to the server
    db.syncClientStats(user.id, {
      localDate,
      stats,
      dailyStudyTime,
      completedLessons,
      verseProgress,
      friendUsernames,
      customCourses
    });

    const refreshedRaw = db.findUserById(user.id) || user;
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const ttlMinutes = 15;
    db.createDeviceTransferCode(refreshedRaw.id, refreshedRaw.username, code, ttlMinutes);
    await db.flush();

    const token = signUserToken(refreshedRaw);
    const computed = db.computeUserStats(refreshedRaw);
    const storageInfo = db.getStorageInfo();

    res.json({
      message: 'Account synced to cloud! Use this 6-digit code on your other device within 15 minutes.',
      code,
      expiresInMinutes: ttlMinutes,
      hasPassword: !!refreshedRaw.password_hash,
      token,
      storageMode: storageInfo.mode,
      persistentStorage: storageInfo.persistent,
      user: {
        ...computed,
        contact: refreshedRaw.contact,
        needsPasswordSync: !refreshedRaw.password_hash
      },
      dailyStudyTime: refreshedRaw.daily_study_time || {},
      completedLessons: db.getUserCompletedLessons(refreshedRaw.id),
      verseProgress: db.getUserProgress(refreshedRaw.id),
      friends: db.getFriends(refreshedRaw.id),
      customCourses: db.getUserCustomCourses(refreshedRaw.id)
    });
  } catch (err) {
    console.error('Device transfer create error:', err);
    res.status(500).json({ error: 'Could not create transfer code.' });
  }
});

// Claim a 6-digit Device Sign-In Code on another device/browser
app.post('/api/auth/device-transfer/claim', async (req, res) => {
  try {
    const { username, code, newPassword = '', localDate } = req.body || {};
    const cleanUsername = (username || '').trim();
    const cleanCode = String(code || '').replace(/\s+/g, '').trim();

    if (!cleanUsername || !cleanCode) {
      return res.status(400).json({ error: 'Username and 6-digit code are required.' });
    }

    if (newPassword && newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    let user = db.consumeDeviceTransferCode(cleanUsername, cleanCode);
    if (!user) {
      return res.status(401).json({
        error: 'Invalid or expired 6-digit code. Generate a fresh code on your phone in Profile → Sign In on Another Device.'
      });
    }

    if (newPassword) {
      const salt = await bcrypt.genSalt(10);
      const password_hash = await bcrypt.hash(newPassword, salt);
      user = db.updateUser(user.id, { password_hash }) || user;
    }

    const syncedUser = db.syncUserStreak(user.id, localDate) || user;
    await db.flush();
    const token = signUserToken(syncedUser);
    const stats = db.computeUserStats(syncedUser);
    const storageInfo = db.getStorageInfo();

    res.json({
      message: `Signed in as ${syncedUser.username}! All your progress has been synced.`,
      token,
      storageMode: storageInfo.mode,
      persistentStorage: storageInfo.persistent,
      user: {
        ...stats,
        contact: syncedUser.contact,
        needsPasswordSync: !syncedUser.password_hash
      },
      dailyStudyTime: syncedUser.daily_study_time || {},
      completedLessons: db.getUserCompletedLessons(syncedUser.id),
      verseProgress: db.getUserProgress(syncedUser.id),
      friends: db.getFriends(syncedUser.id),
      customCourses: db.getUserCustomCourses(syncedUser.id)
    });
  } catch (err) {
    console.error('Device transfer claim error:', err);
    res.status(500).json({ error: 'Could not complete device sign-in.' });
  }
});

// Sync client-side stats, completed lessons & verse progress up to the cloud DB
app.post('/api/auth/sync-stats', authenticateToken, async (req, res) => {
  try {
    const synced = db.syncClientStats(req.user.id, req.body || {});
    if (!synced) {
      return res.status(404).json({ error: 'User not found' });
    }
    await db.flush();
    const rawUser = db.findUserById(req.user.id);
    const storageInfo = db.getStorageInfo();
    res.json({
      message: 'Stats synced to cloud',
      storageMode: storageInfo.mode,
      persistentStorage: storageInfo.persistent,
      serverSyncedAt: new Date().toISOString(),
      user: {
        ...synced,
        contact: rawUser ? rawUser.contact : '',
        needsPasswordSync: rawUser ? !rawUser.password_hash : false
      },
      dailyStudyTime: rawUser?.daily_study_time || {},
      completedLessons: db.getUserCompletedLessons(req.user.id),
      verseProgress: db.getUserProgress(req.user.id),
      friends: db.getFriends(req.user.id),
      customCourses: db.getUserCustomCourses(req.user.id)
    });
  } catch (err) {
    console.error('Sync stats error:', err);
    res.status(500).json({ error: 'Error syncing stats' });
  }
});

// ------------------- STREAK PROTECTION (100 COINS) -------------------

app.post('/api/streak/repair', authenticateToken, async (req, res) => {
  const { localDate } = req.body || {};
  const result = db.repairUserStreak(req.user.id, localDate);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  await db.flush();
  const u = db.computeUserStats(result.user);
  res.json({
    message: `Your ${u.streak}-day streak has been restored!`,
    user: u
  });
});

app.post('/api/streak/buy-freeze', authenticateToken, async (req, res) => {
  const result = db.buyStreakFreeze(req.user.id);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  await db.flush();
  const u = db.computeUserStats(result.user);
  res.json({
    message: 'Streak Freeze equipped! Your streak is protected if you miss a day.',
    user: u
  });
});

app.post('/api/streak/dismiss-lost', authenticateToken, async (req, res) => {
  const raw = db.dismissLostStreak(req.user.id);
  if (!raw) return res.status(404).json({ error: 'User not found' });
  await db.flush();
  const u = db.computeUserStats(raw);
  res.json({
    user: {
      ...u,
      lost_streak: 0,
      lost_streak_date: null
    }
  });
});

// ------------------- USER PROFILE & SEARCH -------------------

// Search users by username (to add friends or challenge)
app.get('/api/users/search', optionalAuth, (req, res) => {
  const query = req.query.q || '';
  if (!query) return res.json([]);
  const excludeId = req.user ? req.user.id : null;
  const results = db.searchUsers(query, excludeId);
  res.json(results);
});

// Public Profile by Username (Duolingo style stats)
app.get('/api/users/profile/:username', optionalAuth, async (req, res) => {
  const { username } = req.params;
  const foundUser = db.findUserByUsername(username);
  if (!foundUser) {
    return res.status(404).json({ error: 'User not found' });
  }
  // Never mutate another user's streak from a public profile lookup (avoids UTC/cross-timezone wipes).
  // Only evaluate streak expiration if the authenticated user is viewing their own profile with localDate.
  const isSelf = !!(req.user && req.user.id === foundUser.id);
  const user = isSelf && req.query.localDate
    ? (db.syncUserStreak(foundUser.id, req.query.localDate) || foundUser)
    : foundUser;
  if (isSelf && req.query.localDate) {
    await db.flush();
  }

  const progress = db.getUserProgress(user.id);
  const completedLessons = db.getUserCompletedLessons(user.id);
  const totalVersesPracticed = progress.length;
  const masteredVerses = progress.filter(p => p.times_correct >= 3 && p.needs_review === 0).length;
  const weakVersesCount = progress.filter(p => p.needs_review === 1).length;

  let isFriend = false;
  if (req.user) {
    const friends = db.getFriends(req.user.id);
    isFriend = friends.some(f => f.id === user.id);
  }

  // Calculate Badges
  const badges = [
    { id: 'first-verse', name: 'Scripture Seed', icon: 'Seedling', earned: totalVersesPracticed >= 1, desc: 'Memorized first Bible verse' },
    { id: 'streak-3', name: 'Faithful Witness', icon: 'Flame', earned: user.streak >= 3, desc: '3-Day Daily Memory Streak' },
    { id: 'streak-7', name: 'Unwavering Heart', icon: 'Zap', earned: user.streak >= 7, desc: '7-Day Daily Memory Streak' },
    { id: 'romans-road', name: 'Soulwinner', icon: 'Cross', earned: completedLessons.some(c => c.lesson_id.startsWith('lesson-1')), desc: 'Completed the Romans Road' },
    { id: 'deity-master', name: 'Defender of the Deity', icon: 'Shield', earned: completedLessons.some(c => c.lesson_id.startsWith('lesson-5') || c.lesson_id.startsWith('lesson-6') || c.lesson_id.startsWith('lesson-3')), desc: 'Completed Deity of Christ' },
    { id: 'verse-10', name: 'Sword Drill Novice', icon: 'Sword', earned: totalVersesPracticed >= 10, desc: 'Learned 10 or more KJV verses' }
  ];

  const stats = db.computeUserStats(user);

  res.json({
    ...stats,
    memberSince: user.created_at,
    totalVersesPracticed,
    masteredVerses,
    weakVersesCount,
    badges,
    isFriend
  });
});

// ------------------- FRIENDS & HEAD-TO-HEAD -------------------

// Add friend
app.post('/api/friends/add', authenticateToken, async (req, res) => {
  const { friendUsername } = req.body;
  if (!friendUsername) {
    return res.status(400).json({ error: 'Username is required' });
  }

  const targetUser = db.findUserByUsername(friendUsername.trim());
  if (!targetUser) {
    return res.status(404).json({ error: 'User does not exist' });
  }

  if (targetUser.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot add yourself as a friend' });
  }

  const added = db.addFriend(req.user.id, targetUser.id);
  if (!added) {
    return res.status(400).json({ error: 'Friend already added or error adding friend' });
  }
  await db.flush();

  res.json({ message: `Successfully added ${targetUser.username} as a friend!`, friend: db.computeUserStats(targetUser) });
});

// List friends
app.get('/api/friends', authenticateToken, (req, res) => {
  const friends = db.getFriends(req.user.id);
  res.json(friends);
});

// Friends Leaderboard & Multi-Stat Comparison (includes current user + friends)
app.get('/api/friends/leaderboard', authenticateToken, (req, res) => {
  const leaderboard = db.getFriendsLeaderboard(req.user.id);
  res.json(leaderboard);
});

// Create 1v1 Challenge
app.post('/api/challenges/create', optionalAuth, (req, res) => {
  const { opponentUsername, challengerUsername, category } = req.body;
  const oppName = (opponentUsername || '').trim();
  if (!oppName) {
    return res.status(400).json({ error: 'Opponent username is required' });
  }

  const opponent = db.findUserByUsername(oppName);
  const currentUserId = req.user ? req.user.id : null;
  const cUsername = (req.user ? req.user.username : (challengerUsername || 'Challenger')).trim();

  if (cUsername.toLowerCase() === oppName.toLowerCase()) {
    return res.status(400).json({ error: 'You cannot challenge yourself' });
  }

  // Find candidate verses from the selected category / journey
  const categoryId = (category || 'soulwinning').trim();
  const selectedJourney = ALL_JOURNEYS.find(j => j.id === categoryId) || SOULWINNING_JOURNEY;

  let candidateVerses = [];
  if (selectedJourney.id === 'soulwinning') {
    candidateVerses = ALL_CORE_VERSES;
  } else {
    candidateVerses = selectedJourney.units.flatMap(u => (u.lessons || []).flatMap(l => l.verses || []));
  }

  // Deduplicate candidates
  const uniquePool = [];
  const seenIds = new Set();
  for (const v of candidateVerses) {
    if (v && v.id && !seenIds.has(v.id)) {
      seenIds.add(v.id);
      uniquePool.push(v);
    }
  }

  const shuffled = [...(uniquePool.length >= 2 ? uniquePool : ALL_VERSES)].sort(() => 0.5 - Math.random());
  const selectedVerses = shuffled.slice(0, 2);

  const challenge = db.createChallenge(
    currentUserId,
    opponent ? opponent.id : null,
    cUsername,
    opponent ? opponent.username : oppName,
    JSON.stringify(selectedVerses),
    selectedJourney.shortName || selectedJourney.title
  );

  res.status(201).json({
    message: `Challenge sent to ${oppName} in ${selectedJourney.shortName || selectedJourney.title}! Waiting for them to accept.`,
    challenge: {
      ...challenge,
      challenger_username: cUsername,
      opponent_username: opponent ? opponent.username : oppName,
      category_title: selectedJourney.shortName || selectedJourney.title,
      verses: selectedVerses
    }
  });
});

// Get user challenges (Pull Notifications)
app.get('/api/challenges', optionalAuth, (req, res) => {
  const username = (req.user ? req.user.username : (req.query.username || '')).trim();
  const userId = req.user ? req.user.id : null;
  if (!username && !userId) return res.json([]);
  const challenges = db.getUserChallenges(username, userId);
  res.json(challenges);
});

// Respond to Challenge (Accept / Decline)
app.post('/api/challenges/:id/respond', optionalAuth, (req, res) => {
  const challengeId = parseInt(req.params.id);
  const { action, username } = req.body; // 'accept' or 'decline'
  if (!['accept', 'decline'].includes(action)) {
    return res.status(400).json({ error: 'Action must be accept or decline' });
  }

  const userId = req.user ? req.user.id : null;
  const uname = (req.user ? req.user.username : (username || '')).trim();
  const result = db.respondToChallenge(challengeId, userId, action, uname);
  if (!result || result.error) {
    return res.status(400).json({ error: result?.error || 'Challenge not found' });
  }

  res.json({ message: `Challenge ${action}ed!`, challenge: result });
});

// Submit challenge score
app.post('/api/challenges/:id/complete', optionalAuth, async (req, res) => {
  const challengeId = parseInt(req.params.id);
  const { score, timeSeconds, username, localDate, hitDailyTenMinBonus } = req.body;

  if (typeof score !== 'number') {
    return res.status(400).json({ error: 'Numeric score is required' });
  }

  const userId = req.user ? req.user.id : null;
  const uname = (req.user ? req.user.username : (username || '')).trim();
  const updated = db.updateChallengeScore(challengeId, userId, uname, score, timeSeconds, localDate, {
    hitDailyTenMinBonus: typeof hitDailyTenMinBonus === 'boolean' ? hitDailyTenMinBonus : undefined
  });
  if (!updated) {
    return res.status(404).json({ error: 'Challenge not found' });
  }
  await db.flush();

  res.json({ message: 'Score recorded!', challenge: updated.challenge, user: updated.user });
});

// ------------------- CURRICULUM, LESSONS, & PROGRESS -------------------

// List all available whole-book and doctrinal journeys
app.get('/api/journeys', optionalAuth, (req, res) => {
  const journeysList = ALL_JOURNEYS.map(j => ({
    id: j.id,
    title: j.title,
    shortName: j.shortName,
    category: j.category,
    description: j.description,
    icon: j.icon,
    totalUnits: j.totalUnits || (j.units ? j.units.length : 0)
  }));
  res.json(journeysList);
});

// Get curriculum with completion status (supports ?journeyId=...)
app.get('/api/curriculum', optionalAuth, (req, res) => {
  const journeyId = (req.query.journeyId || 'soulwinning').trim();
  const journey = ALL_JOURNEYS.find(j => j.id === journeyId) || SOULWINNING_JOURNEY;
  const targetUnits = journey.units || [];

  let completedMap = new Map();
  let userProgress = [];

  if (req.user) {
    const completed = db.getUserCompletedLessons(req.user.id);
    for (const c of completed) {
      const prev = completedMap.get(c.lesson_id);
      const isRowPassed = c.passed !== false;
      const isRowMercy = !!c.passed_by_attempts;
      if (!prev) {
        completedMap.set(c.lesson_id, {
          isCompleted: isRowPassed,
          passedByAttempts: isRowMercy,
          score: typeof c.score === 'number' ? c.score : null
        });
      } else {
        completedMap.set(c.lesson_id, {
          isCompleted: prev.isCompleted || isRowPassed,
          passedByAttempts: prev.passedByAttempts || isRowMercy,
          score: Math.max(prev.score ?? 0, typeof c.score === 'number' ? c.score : 0)
        });
      }
    }
    userProgress = db.getUserProgress(req.user.id);
  }

  const curriculumWithStatus = targetUnits.map(unit => ({
    ...unit,
    lessons: (unit.lessons || []).map(lesson => {
      const rec = completedMap.get(lesson.id);
      const isCompleted = !!(rec && (rec.isCompleted || rec.passedByAttempts));
      return {
        ...lesson,
        isCompleted,
        passedByAttempts: !!(rec && rec.passedByAttempts),
        score: rec ? rec.score : null,
        verses: (lesson.verses || []).map(verse => {
          const p = userProgress.find(item => item.verse_id === verse.id);
          return {
            ...verse,
            daysLearned: p ? p.days_learned : 0,
            timesCorrect: p ? p.times_correct : 0,
            timesIncorrect: p ? p.times_incorrect : 0,
            needsReview: p ? p.needs_review === 1 : false
          };
        })
      };
    })
  }));

  res.json({
    journey: {
      id: journey.id,
      title: journey.title,
      shortName: journey.shortName,
      category: journey.category,
      description: journey.description,
      icon: journey.icon
    },
    units: curriculumWithStatus
  });
});

// Record completed lesson
app.post('/api/lessons/complete', authenticateToken, async (req, res) => {
  const {
    lessonId,
    score,
    verseResults,
    localDate,
    elapsedSeconds,
    isUnitCompletion,
    isSectionFinal,
    isPassed,
    passedByAttempts,
    isReviewLesson,
    wasAlreadyCompleted,
    isFirstLessonOfDay,
    hitDailyTenMinBonus,
    hitThreeLessonBonus,
    lessonsTodayCount
  } = req.body;

  if (!lessonId || typeof score !== 'number') {
    return res.status(400).json({ error: 'Lesson ID and score are required' });
  }

  const result = db.recordCompletedLesson(req.user.id, lessonId, score, localDate, {
    elapsedSeconds,
    isUnitCompletion: !!isUnitCompletion,
    isSectionFinal: !!(isSectionFinal || isUnitCompletion),
    isPassed: isPassed !== false,
    passedByAttempts: !!passedByAttempts,
    isReviewLesson: !!isReviewLesson,
    wasAlreadyCompleted: typeof wasAlreadyCompleted === 'boolean' ? wasAlreadyCompleted : undefined,
    isFirstLessonOfDay: typeof isFirstLessonOfDay === 'boolean' ? isFirstLessonOfDay : undefined,
    hitDailyTenMinBonus: typeof hitDailyTenMinBonus === 'boolean' ? hitDailyTenMinBonus : undefined,
    hitThreeLessonBonus: typeof hitThreeLessonBonus === 'boolean' ? hitThreeLessonBonus : undefined,
    lessonsTodayCount: typeof lessonsTodayCount === 'number' ? lessonsTodayCount : undefined
  });

  // Record individual verse results if provided
  if (Array.isArray(verseResults)) {
    for (const vr of verseResults) {
      if (vr.verseId) {
        db.recordVerseResult(req.user.id, vr.verseId, !!vr.isCorrect, localDate);
      }
    }
  }
  await db.flush();

  res.json({
    message: 'Lesson completed successfully! XP and Coins awarded.',
    reward: result.reward,
    xpBefore: result.xpBefore,
    xpAfter: result.xpAfter,
    coinsBefore: result.coinsBefore,
    coinsAfter: result.coinsAfter,
    user: result.user
  });
});

// Allow passing a unit exam after 3 failed attempts when user chooses to advance
app.post('/api/lessons/pass-by-attempts', authenticateToken, async (req, res) => {
  const { lessonId, score = 0, localDate } = req.body || {};
  if (!lessonId) {
    return res.status(400).json({ error: 'Lesson ID is required' });
  }
  const user = db.passUnitExamByAttempts(req.user.id, lessonId, score, localDate);
  await db.flush();
  res.json({ message: 'Unit exam marked as passed so you can advance.', user });
});

// Record individual verse practice result (for review deck or quick practice)
app.post('/api/progress/verse-result', authenticateToken, (req, res) => {
  const { verseId, isCorrect, localDate } = req.body;
  if (!verseId) {
    return res.status(400).json({ error: 'Verse ID is required' });
  }

  const record = db.recordVerseResult(req.user.id, verseId, isCorrect, localDate);
  res.json({ message: 'Verse progress updated', record });
});

// Get user's custom review deck (Weak verses & Spaced Repetition pool)
app.get('/api/progress/review-deck', authenticateToken, (req, res) => {
  const progress = db.getUserProgress(req.user.id);
  const weakProgress = progress.filter(p => p.needs_review === 1);
  const weakVerseIds = new Set(weakProgress.map(p => p.verse_id));

  // Include verses from built-in tracks AND the user's custom courses
  const customCourseVerses = db.getUserCustomCourses(req.user.id)
    .filter(c => !c.deletedAt)
    .flatMap(c => [...(c.selectedVerses || []), ...(c.hardVerses || []), ...(c.learnedVerses || [])]);

  const verseLookup = new Map();
  for (const v of ALL_VERSES) {
    if (v?.id && !verseLookup.has(v.id)) verseLookup.set(v.id, v);
  }
  for (const v of customCourseVerses) {
    if (v?.id && !verseLookup.has(v.id)) verseLookup.set(v.id, v);
  }

  const weakVerses = [];
  for (const vid of weakVerseIds) {
    const v = verseLookup.get(vid);
    if (!v) continue;
    const p = weakProgress.find(item => item.verse_id === vid);
    weakVerses.push({
      ...v,
      timesCorrect: p ? p.times_correct : 0,
      timesIncorrect: p ? p.times_incorrect : 0,
      daysLearned: p ? p.days_learned : 1
    });
  }

  res.json({
    weakVerses,
    totalCount: weakVerses.length
  });
});

// ------------------- "WHAT'S YOUR RESPONSE?" & COMMUNITY VERSES -------------------

// Get questions for "What's Your Response?"
app.get('/api/responses/questions', (req, res) => {
  // Combine official options with community submissions
  const questions = RESPONSE_QUESTIONS.map(q => {
    const communitySubs = db.getSubmittedResponses(q.id);
    return {
      ...q,
      communitySubmissions: communitySubs
    };
  });
  res.json(questions);
});

// Submit a new verse recommendation for a response question
app.post('/api/responses/submit', authenticateToken, (req, res) => {
  const { questionId, verseReference, verseText, explanation } = req.body;

  if (!questionId || !verseReference || !verseText) {
    return res.status(400).json({ error: 'Question ID, verse reference, and verse text are required' });
  }

  const submission = db.submitResponse(
    req.user.id,
    questionId,
    verseReference.trim(),
    verseText.trim(),
    explanation ? explanation.trim() : ''
  );

  res.status(201).json({
    message: 'Scripture response submitted successfully! +30 XP & +10 Coins awarded!',
    submission
  });
});

// ------------------- POCKET WITNESS (QUICK REFERENCE) -------------------
app.get('/api/pocket-witness', (req, res) => {
  // Group verses by soulwinning topic
  const categories = {};
  for (const v of ALL_VERSES) {
    if (!categories[v.topic]) {
      categories[v.topic] = [];
    }
    categories[v.topic].push(v);
  }

  const structured = Object.entries(categories).map(([topic, verses]) => ({
    topic,
    verses
  }));

  res.json(structured);
});

// Fallback to frontend index.html for Single Page App routing
app.get('*', (req, res) => {
  res.sendFile(path.join(frontendDist, 'index.html'));
});

// Start Server after initializing persistent database (if configured)
db.init().then(() => {
  const storage = db.getStorageInfo();
  app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(`  KJV Bible Memory & Soul Winning API Running on port ${PORT}`);
    console.log(`  Storage Mode: ${storage.mode} (${storage.usersCount} user(s))`);
    console.log(`  Fundamental Independent Bible Believing Baptist Heritage`);
    console.log(`=======================================================`);
  });
});
