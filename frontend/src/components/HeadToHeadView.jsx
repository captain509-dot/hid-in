import React, { useState, useEffect, useMemo } from 'react';
import {
  Swords,
  Search,
  Trophy,
  Clock,
  Flame,
  Play,
  X,
  Zap,
  Target,
  BookOpen,
  Award,
  BarChart3,
  Crown,
  Flag,
  Ban,
  Users
} from 'lucide-react';
import { api } from '../api';
import { sound } from '../utils/sound';
import { showToast } from '../utils/toast';
import { formatStudyTime } from '../utils/rewards';

const METRICS = [
  { id: 'xp', label: 'XP', icon: Zap, format: (u) => `${(u.xp || 0).toLocaleString()} XP`, value: (u) => u.xp || 0 },
  { id: 'time', label: 'Time Spent', icon: Clock, format: (u) => formatStudyTime(u.total_time_seconds || 0), value: (u) => u.total_time_seconds || 0 },
  { id: 'levels', label: 'Levels Passed', icon: Award, format: (u) => `${u.levels_passed || 0}`, value: (u) => u.levels_passed || 0 },
  { id: 'accuracy', label: 'Accuracy', icon: Target, format: (u) => `${u.avg_accuracy || 0}%`, value: (u) => u.avg_accuracy || 0 },
  { id: 'streak', label: 'Streak', icon: Flame, format: (u) => `${u.streak || 0}d`, value: (u) => u.streak || 0 },
  { id: 'verses', label: 'Verses', icon: BookOpen, format: (u) => `${u.verses_mastered || 0}`, value: (u) => u.verses_mastered || 0 },
  { id: 'duels', label: 'Duel Wins', icon: Swords, format: (u) => `${u.duel_wins || 0}`, value: (u) => u.duel_wins || 0 }
];

export default function HeadToHeadView({ user, onOpenAuth, onStartDuelLesson, duelVersion = 0 }) {
  const [leaderboard, setLeaderboard] = useState([]);
  const [friends, setFriends] = useState([]);
  const [challenges, setChallenges] = useState([]);
  const [activeMetric, setActiveMetric] = useState('xp');
  const [comparedFriend, setComparedFriend] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState(null);
  const [challengeTargetUser, setChallengeTargetUser] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('soulwinning');
  const [journeys, setJourneys] = useState([]);

  useEffect(() => {
    if (user) {
      loadData();
      const interval = setInterval(loadData, 8000);
      return () => clearInterval(interval);
    } else {
      setLoading(false);
    }
  }, [user, duelVersion]);

  const loadData = async () => {
    try {
      const [boardData, friendsData, challengesData, journeysData] = await Promise.all([
        api.getFriendsLeaderboard(),
        api.getFriends(),
        api.getChallenges(),
        api.getJourneys()
      ]);
      setLeaderboard(boardData || []);
      setFriends(friendsData || []);
      setChallenges(challengesData || []);
      setJourneys(journeysData || []);
    } catch (err) {
      console.error('Error loading friends/leaderboard:', err);
    } finally {
      setLoading(false);
    }
  };

  const activeMetricObj = METRICS.find(m => m.id === activeMetric) || METRICS[0];

  const sortedLeaderboard = useMemo(() => {
    return [...leaderboard].sort((a, b) => {
      const diff = activeMetricObj.value(b) - activeMetricObj.value(a);
      if (diff !== 0) return diff;
      return (b.xp || 0) - (a.xp || 0);
    });
  }, [leaderboard, activeMetricObj]);

  const myStats = useMemo(() => {
    return leaderboard.find(e => e.isCurrentUser) || user || {};
  }, [leaderboard, user]);

  const handleSearch = async (e) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    if (query.length < 2) {
      setHasSearched(false);
      setSearchResults([]);
      setSearchError('Type at least 2 characters to search for friends.');
      return;
    }
    setIsSearching(true);
    setHasSearched(true);
    setSearchError(null);
    try {
      const results = await api.searchUsers(query);
      setSearchResults(results);
    } catch (err) {
      console.error(err);
      setSearchResults([]);
      setSearchError(err?.message || 'Unable to search right now. Check your connection and try again.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddFriend = async (username) => {
    try {
      await api.addFriend(username);
      setActionMsg(`Added ${username} as a friend!`);
      showToast(`Added ${username} as a friend!`, 'success');
      await loadData();
      setTimeout(() => setActionMsg(null), 3000);
    } catch (err) {
      showToast(err.message || 'Unable to add friend', 'error');
    }
  };

  const handleOpenChallengeModal = (opponentUsername) => {
    sound.tap();
    setChallengeTargetUser(opponentUsername);
    setSelectedCategory('soulwinning');
  };

  const handleConfirmSendChallenge = async () => {
    if (!challengeTargetUser) return;
    sound.tap();
    try {
      const res = await api.createChallenge(challengeTargetUser, selectedCategory);
      setActionMsg(res.message || `Challenge sent to ${challengeTargetUser}! Waiting for them to accept.`);
      showToast(res.message || `Challenge sent to ${challengeTargetUser}!`, 'success');
      setChallengeTargetUser(null);
      loadData();
      setTimeout(() => setActionMsg(null), 5000);
    } catch (err) {
      showToast(err.message || 'Unable to send challenge', 'error');
    }
  };

  const handleAcceptChallenge = async (c) => {
    try {
      await api.respondToChallenge(c.id, 'accept');
      loadData();
      if (onStartDuelLesson) {
        onStartDuelLesson({
          id: `challenge-${c.id}`,
          title: `1v1 Duel vs ${c.challenger_username}`,
          verses: c.verses && c.verses.length > 0 ? c.verses : null
        }, c.id);
      }
    } catch (err) {
      showToast(err.message || 'Unable to accept challenge', 'error');
    }
  };

  const handleDeclineChallenge = async (challengeId) => {
    try {
      await api.respondToChallenge(challengeId, 'decline');
      loadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleBlockUser = async (targetUsername) => {
    try {
      await api.blockUser(targetUsername);
      setSearchResults((prev) => prev.filter((u) => u.username.toLowerCase() !== targetUsername.toLowerCase()));
      setComparedFriend((prev) =>
        prev && prev.username?.toLowerCase() === targetUsername.toLowerCase() ? null : prev
      );
      showToast(`Blocked @${targetUsername}.`, 'info');
      loadData();
    } catch (err) {
      showToast(err.message || 'Unable to block user.', 'error');
    }
  };

  const handleReportUser = async (targetUsername, reason = 'Inappropriate behavior in Friends / Duels') => {
    try {
      await api.reportContent('user', targetUsername, reason);
      showToast(`Reported @${targetUsername} for moderation review.`, 'success');
    } catch (err) {
      showToast(err.message || 'Unable to submit report.', 'error');
    }
  };

  const handlePlayMyRound = (c) => {
    const myName = (user?.username || '').toLowerCase();
    const isOpp = !!(myName && c.opponent_username?.toLowerCase() === myName);
    const isChallenger = !isOpp && (
      (myName && c.challenger_username?.toLowerCase() === myName) ||
      c.challenger_id === user.id
    );
    const opponentName = isChallenger ? c.opponent_username : c.challenger_username;
    if (onStartDuelLesson) {
      onStartDuelLesson({
        id: `challenge-${c.id}`,
        title: `1v1 Duel vs ${opponentName}`,
        verses: c.verses && c.verses.length > 0 ? c.verses : null
      }, c.id);
    }
  };

  if (!user) {
    return (
      <div className="p-8 text-center card-heirloom rounded-2xl space-y-3">
        <Trophy className="w-10 h-10 text-brass-600 mx-auto" />
        <h3 className="font-display font-bold text-ink-900 text-lg">Friends Leaderboard &amp; Duels</h3>
        <p className="text-xs text-ink-600 max-w-xs mx-auto">
          Sign in to rank your XP against friends, compare study time, levels passed, accuracy, and challenge others to 1v1 scripture duels.
        </p>
        <button
          onClick={onOpenAuth}
          className="px-5 py-2.5 btn-sanctuary rounded-xl font-bold text-xs"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pt-2 pb-24">
      {/* Header Banner */}
      <div className="bg-sanctuary-800 text-parchment-50 rounded-2xl p-4 shadow-md border border-brass-400/35">
        <div className="flex items-center gap-2 mb-1">
          <Trophy className="w-4 h-4 text-brass-400" />
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-brass-200">
            Fellowship &amp; Rankings
          </span>
        </div>
        <h2 className="text-xl font-display font-bold">Friends Leaderboard &amp; Duels</h2>
        <p className="text-xs text-sanctuary-200 mt-1">
          Earn cumulative XP to climb the ranks. Tap any friend to compare study time, levels passed, accuracy, streaks, and more.
        </p>
      </div>

      {actionMsg && (
        <div className="p-3 bg-sanctuary-50 border border-sanctuary-200 text-sanctuary-900 text-xs rounded-xl font-bold">
          {actionMsg}
        </div>
      )}

      {/* FRIENDS RANKINGS & MULTI-STAT LEADERBOARD */}
      <div className="card-heirloom rounded-2xl p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-sanctuary-700" />
            <h3 className="text-sm font-display font-bold text-ink-900">
              Rankings by {activeMetricObj.label}
            </h3>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-ink-400">
            {sortedLeaderboard.length} {sortedLeaderboard.length === 1 ? 'Believer' : 'Believers'}
          </span>
        </div>

        {/* Stat Category Selector Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {METRICS.map((m) => {
            const Icon = m.icon;
            const isSelected = activeMetric === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  sound.tap();
                  setActiveMetric(m.id);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap flex items-center gap-1 border transition shrink-0 ${
                  isSelected
                    ? 'bg-sanctuary-700 border-sanctuary-700 text-parchment-50 shadow-sm'
                    : 'bg-parchment-100 border-parchment-300 text-ink-600 hover:bg-parchment-200'
                }`}
              >
                <Icon className={`w-3 h-3 ${isSelected ? 'text-brass-200' : 'text-ink-400'}`} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Ranked Rows */}
        {loading ? (
          <div className="py-6 text-center text-xs text-ink-400">Loading rankings...</div>
        ) : (
          <div className="space-y-2">
            {sortedLeaderboard.map((entry, idx) => {
              const rank = idx + 1;
              const isMe = !!entry.isCurrentUser;
              const rankBadgeStyle =
                rank === 1
                  ? 'bg-brass-400 text-ink-900'
                  : rank === 2
                    ? 'bg-stone-300 text-ink-900'
                    : rank === 3
                      ? 'bg-amber-700/80 text-white'
                      : 'bg-parchment-200 text-ink-600';

              return (
                <div
                  key={entry.username}
                  onClick={() => {
                    if (!isMe) {
                      sound.tap();
                      setComparedFriend(entry);
                    }
                  }}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 transition ${
                    isMe
                      ? 'bg-sanctuary-50 border-sanctuary-500 ring-1 ring-sanctuary-500/25'
                      : 'bg-parchment-50 border-parchment-200 hover:border-brass-400 cursor-pointer active:scale-[0.99]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-7 h-7 rounded-lg font-black text-xs flex items-center justify-center shrink-0 ${rankBadgeStyle}`}>
                      {rank === 1 ? <Crown className="w-3.5 h-3.5" /> : `#${rank}`}
                    </div>

                    <div className={`w-8 h-8 rounded-lg font-display font-bold text-xs uppercase flex items-center justify-center shrink-0 ${
                      isMe ? 'bg-sanctuary-700 text-brass-200' : 'bg-parchment-200 text-ink-800'
                    }`}>
                      {entry.username.charAt(0)}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-ink-900 truncate">
                          {entry.username}
                        </span>
                        {isMe && (
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-sanctuary-700 text-parchment-50">
                            You
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-ink-400 font-medium mt-0.5 flex-wrap">
                        <span>{entry.levels_passed || 0} lvls</span>
                        <span>• {entry.avg_accuracy || 0}% acc</span>
                        <span>• {formatStudyTime(entry.total_time_seconds || 0)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="text-sm font-black text-sanctuary-800 tabular-nums block">
                        {activeMetricObj.format(entry)}
                      </span>
                      {!isMe && (
                        <span className="text-[9px] font-bold text-brass-700 uppercase">
                          Compare &rarr;
                        </span>
                      )}
                    </div>
                    {!isMe && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleReportUser(entry.username, 'Inappropriate behavior on Friends leaderboard');
                          }}
                          title={`Report @${entry.username}`}
                          aria-label={`Report @${entry.username}`}
                          className="p-1.5 bg-parchment-200/80 hover:bg-wax-50 text-ink-500 hover:text-wax-700 rounded-lg"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleBlockUser(entry.username);
                          }}
                          title={`Block @${entry.username}`}
                          aria-label={`Block @${entry.username}`}
                          className="p-1.5 bg-parchment-200/80 hover:bg-wax-50 text-ink-500 hover:text-wax-700 rounded-lg"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {friends.length === 0 && (
          <p className="text-[11px] text-ink-400 text-center pt-1">
            Add friends below to compare XP, study time, levels passed, accuracy, and more!
          </p>
        )}
      </div>

      {/* Add Friends by Username */}
      <div className="card-heirloom rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-sanctuary-700" />
          <span className="text-xs font-bold uppercase tracking-wider text-ink-600">
            Find &amp; Add Friends
          </span>
        </div>
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-ink-400" />
            <input
              type="text"
              placeholder="Search username (2+ characters)..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (searchError) setSearchError(null);
              }}
              className="w-full pl-9 pr-3 py-2 border border-parchment-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-sanctuary-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching}
            className="px-4 py-2 btn-sanctuary rounded-xl text-xs font-bold disabled:opacity-50"
          >
            {isSearching ? '...' : 'Search'}
          </button>
        </form>

        {searchError && !isSearching && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium rounded-xl text-center">
            {searchError}
          </div>
        )}

        {hasSearched && !isSearching && !searchError && searchResults.length === 0 && (
          <div className="p-3 bg-parchment-100 border border-parchment-200 text-ink-600 text-xs rounded-xl text-center">
            No believers found matching "{searchQuery}".
          </div>
        )}

        {searchResults.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-parchment-200">
            {searchResults.map((result) => {
              const isAlreadyFriend = friends.some(
                f => f.id === result.id || f.username.toLowerCase() === result.username.toLowerCase()
              );
              return (
                <div key={result.id} className="p-3 bg-parchment-100/80 border border-parchment-200/80 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-sanctuary-700 text-brass-200 font-display font-bold flex items-center justify-center text-sm uppercase shrink-0">
                        {result.username.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-sm font-extrabold text-ink-900 block truncate">
                          {result.username}
                        </span>
                        <span className="text-[11px] text-ink-500 block">
                          {(result.xp || 0).toLocaleString()} XP • {result.streak || 0}d streak
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleReportUser(result.username)}
                        title={`Report @${result.username}`}
                        className="p-1.5 bg-parchment-200/80 hover:bg-wax-50 text-ink-500 hover:text-wax-700 rounded-lg"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBlockUser(result.username)}
                        title={`Block @${result.username}`}
                        className="p-1.5 bg-parchment-200/80 hover:bg-wax-50 text-ink-500 hover:text-wax-700 rounded-lg"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setComparedFriend(result)}
                      className="flex-1 px-2.5 py-2 bg-parchment-200 hover:bg-parchment-300 text-ink-800 font-bold text-xs rounded-lg text-center"
                    >
                      Compare
                    </button>
                    {!isAlreadyFriend && (
                      <button
                        onClick={() => handleAddFriend(result.username)}
                        className="flex-1 px-2.5 py-2 btn-sanctuary font-bold text-xs rounded-lg text-center"
                      >
                        Add Friend
                      </button>
                    )}
                    <button
                      onClick={() => handleOpenChallengeModal(result.username)}
                      className="flex-1 px-2.5 py-2 btn-brass font-black text-xs rounded-lg flex items-center justify-center gap-1"
                    >
                      <Swords className="w-3.5 h-3.5" /> Duel
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Challenge a Friend Bar */}
      {friends.length > 0 && (
        <div className="bg-parchment-100 border border-parchment-300 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sanctuary-700 text-brass-200 flex items-center justify-center shrink-0">
              <Swords className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-display font-bold text-ink-900">1v1 Scripture Duel</h3>
              <p className="text-[11px] text-ink-600">Win +40 XP &amp; +14 Coins • Earn +25 XP &amp; +8 Coins even in defeat</p>
            </div>
          </div>
          <select
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                handleOpenChallengeModal(e.target.value);
                e.target.value = '';
              }
            }}
            className="font-bold text-xs px-3 py-2 rounded-xl border border-parchment-300 focus:outline-none w-full sm:w-auto cursor-pointer"
          >
            <option value="" disabled>Challenge a Friend...</option>
            {friends.map((f) => (
              <option key={f.id || f.username} value={f.username}>
                ⚔️ {f.username} ({(f.xp || 0).toLocaleString()} XP)
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Active & Past 1v1 Duels */}
      <div className="space-y-3">
        <span className="text-[11px] font-bold uppercase tracking-widest text-ink-400 block px-1">
          1v1 Duel History
        </span>

        {challenges.length === 0 ? (
          <div className="p-4 card-heirloom rounded-2xl text-center text-xs text-ink-400">
            No duels yet. Pick a friend above to start a 1v1 Scripture Memory Duel!
          </div>
        ) : (
          <div className="space-y-2.5">
            {challenges.map((c) => {
              const myName = (user?.username || '').toLowerCase();
              const isOpponentByName = !!(myName && c.opponent_username?.toLowerCase() === myName);
              const isChallengerByName = !!(myName && c.challenger_username?.toLowerCase() === myName);
              const isChallenger = isChallengerByName || (!isOpponentByName && c.challenger_id === user.id);
              const opponentName = isChallenger ? c.opponent_username : c.challenger_username;
              const myScore = isChallenger ? c.challenger_score : c.opponent_score;
              const myTime = isChallenger ? c.challenger_time : c.opponent_time;
              const theirScore = isChallenger ? c.opponent_score : c.challenger_score;
              const theirTime = isChallenger ? c.opponent_time : c.challenger_time;

              const isPendingAcceptance = c.status === 'pending_acceptance' || c.status === 'pending';
              const isNeedsMyResponse = !isChallenger && isPendingAcceptance;

              let statusLabel = '';
              let badgeColor = '';
              let canPlay = false;

              if (isPendingAcceptance) {
                if (isChallenger) {
                  statusLabel = 'Pending';
                  badgeColor = 'bg-brass-100 text-brass-700 border border-brass-300';
                } else {
                  statusLabel = 'Invite';
                  badgeColor = 'bg-brass-100 text-brass-700 border border-brass-300';
                }
              } else if (c.status === 'accepted') {
                if (!isChallenger && myScore === null) {
                  statusLabel = 'Your Turn';
                  badgeColor = 'bg-sanctuary-700 text-parchment-50 animate-pulse';
                  canPlay = true;
                } else {
                  statusLabel = `Waiting on ${opponentName}`;
                  badgeColor = 'bg-sanctuary-100 text-sanctuary-800 border border-sanctuary-200';
                }
              } else if (c.status === 'ready') {
                if (myScore === null) {
                  statusLabel = 'Your Turn';
                  badgeColor = 'bg-sanctuary-700 text-parchment-50 animate-pulse';
                  canPlay = true;
                } else {
                  statusLabel = `Waiting on ${opponentName}`;
                  badgeColor = 'bg-parchment-200 text-ink-600';
                }
              } else if (c.status === 'completed') {
                statusLabel = 'Completed';
                badgeColor = 'bg-parchment-200 text-ink-800';
              } else if (c.status === 'declined') {
                statusLabel = 'Declined';
                badgeColor = 'bg-wax-100 text-wax-700';
              }

              const isCompleted = c.status === 'completed';
              const isIWon = isCompleted && c.winner_username && (
                c.winner_username.toLowerCase() === user.username.toLowerCase() ||
                (isChallenger && c.winner_username === c.challenger_username) ||
                (!isChallenger && c.winner_username === c.opponent_username)
              );
              const isTie = isCompleted && c.winner_username === 'Tie';

              return (
                <div key={c.id} className="p-4 card-heirloom rounded-2xl text-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <Swords className="w-4 h-4 text-sanctuary-700 shrink-0" />
                      <span className="font-display font-bold text-ink-900 text-sm truncate">
                        vs {opponentName}
                      </span>
                      {c.category_title && (
                        <span className="px-2 py-0.5 rounded bg-parchment-100 text-ink-600 text-[10px] font-bold border border-parchment-300">
                          {c.category_title}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`px-2 py-0.5 rounded-md font-bold uppercase text-[9px] ${badgeColor}`}>
                        {statusLabel || c.status}
                      </span>
                      {opponentName && opponentName.toLowerCase() !== myName && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReportUser(opponentName, `Inappropriate conduct in 1v1 duel #${c.id}`)}
                            title={`Report @${opponentName}`}
                            aria-label={`Report @${opponentName}`}
                            className="p-1.5 bg-parchment-100 hover:bg-wax-50 text-ink-500 hover:text-wax-700 rounded-lg border border-parchment-200"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBlockUser(opponentName)}
                            title={`Block @${opponentName}`}
                            aria-label={`Block @${opponentName}`}
                            className="p-1.5 bg-parchment-100 hover:bg-wax-50 text-ink-500 hover:text-wax-700 rounded-lg border border-parchment-200"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isCompleted && (
                    <div>
                      {isIWon ? (
                        <div className="p-2.5 bg-sanctuary-50 border border-sanctuary-200 rounded-xl flex items-center justify-between">
                          <span className="font-black text-sanctuary-900 text-xs flex items-center gap-1.5">
                            <Trophy className="w-4 h-4 text-brass-500" /> Victory! +40 XP &amp; +14 Coins
                          </span>
                          <span className="text-[10px] text-sanctuary-700 font-bold">
                            {myScore === theirScore ? 'Faster time' : 'Higher accuracy'}
                          </span>
                        </div>
                      ) : isTie ? (
                        <div className="p-2 bg-parchment-100 border border-parchment-200 rounded-xl text-center text-xs font-bold text-ink-700">
                          Draw — +30 XP &amp; +10 Coins each!
                        </div>
                      ) : (
                        <div className="p-2.5 bg-wax-50 border border-wax-500/30 rounded-xl flex items-center justify-between gap-2">
                          <span className="font-bold text-wax-700 text-xs">
                            {opponentName} won — +25 XP &amp; +8 Coins for competing!
                          </span>
                          <span className="text-[10px] text-wax-600 font-semibold shrink-0">
                            {myScore === theirScore ? 'Faster speed' : 'Higher accuracy'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {isNeedsMyResponse && (
                    <div className="p-2.5 bg-brass-50 rounded-xl border border-brass-200 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] text-ink-900 font-bold">
                          {c.challenger_username} challenged you!
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleAcceptChallenge(c)}
                            className="px-3 py-1 btn-sanctuary font-bold text-xs rounded-lg"
                          >
                            Accept
                          </button>
                          <button
                            onClick={() => handleDeclineChallenge(c.id)}
                            className="px-2 py-1 bg-parchment-200 text-ink-600 font-bold text-xs rounded-lg"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-brass-200/70">
                        <button
                          type="button"
                          onClick={() => handleReportUser(c.challenger_username, `Unwanted or abusive duel invite #${c.id}`)}
                          className="px-2 py-1 bg-white/80 hover:bg-wax-50 text-ink-600 hover:text-wax-700 border border-parchment-300 rounded-lg text-[10px] font-bold flex items-center gap-1"
                        >
                          <Flag className="w-3 h-3" /> Report Invite
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBlockUser(c.challenger_username)}
                          className="px-2 py-1 bg-wax-50 hover:bg-wax-100 text-wax-700 border border-wax-500/30 rounded-lg text-[10px] font-bold flex items-center gap-1"
                        >
                          <Ban className="w-3 h-3" /> Block User
                        </button>
                      </div>
                    </div>
                  )}

                  {canPlay && (
                    <button
                      onClick={() => handlePlayMyRound(c)}
                      className="w-full py-2.5 btn-sanctuary rounded-xl font-black text-xs flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Play Your Turn
                    </button>
                  )}

                  <div className="flex items-center justify-between text-ink-400 text-[11px] pt-1.5 border-t border-parchment-200">
                    <span>
                      You: <strong className="text-ink-900">{myScore !== null ? `${myScore}% (${myTime || 0}s)` : 'Not Played'}</strong>
                    </span>
                    <span>
                      {opponentName}: <strong className="text-ink-900">{theirScore !== null ? `${theirScore}% (${theirTime || 0}s)` : 'Pending'}</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SIDE-BY-SIDE STAT COMPARISON MODAL */}
      {comparedFriend && (
        <div className="fixed inset-0 z-50 bg-ink-900/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in">
          <div className="bg-parchment-50 w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl border border-parchment-300 space-y-4 max-h-[90vh] overflow-y-auto animate-in slide-in-from-bottom-6">
            <div className="flex items-center justify-between pb-3 border-b border-parchment-200">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-sanctuary-700 block">
                  Head-to-Head Comparison
                </span>
                <h3 className="text-base font-display font-bold text-ink-900">
                  {myStats.username} vs {comparedFriend.username}
                </h3>
              </div>
              <button
                onClick={() => setComparedFriend(null)}
                className="p-1.5 rounded-lg hover:bg-parchment-200 text-ink-400 hover:text-ink-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Player Header Badges */}
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="p-3 rounded-xl bg-sanctuary-50 border border-sanctuary-200">
                <div className="w-10 h-10 rounded-xl bg-sanctuary-700 text-brass-200 font-display font-bold text-sm uppercase flex items-center justify-center mx-auto mb-1">
                  {(myStats.username || 'Y').charAt(0)}
                </div>
                <span className="text-xs font-extrabold text-ink-900 block truncate">{myStats.username} (You)</span>
              </div>
              <div className="p-3 rounded-xl bg-brass-50 border border-brass-200">
                <div className="w-10 h-10 rounded-xl bg-brass-500 text-ink-900 font-display font-bold text-sm uppercase flex items-center justify-center mx-auto mb-1">
                  {(comparedFriend.username || 'F').charAt(0)}
                </div>
                <span className="text-xs font-extrabold text-ink-900 block truncate">{comparedFriend.username}</span>
              </div>
            </div>

            {/* Multi-Stat Bars */}
            <div className="space-y-2.5">
              {METRICS.map((m) => {
                const Icon = m.icon;
                const myVal = m.value(myStats);
                const theirVal = m.value(comparedFriend);
                const maxVal = Math.max(myVal, theirVal, 1);
                const myPct = Math.round((myVal / maxVal) * 100);
                const theirPct = Math.round((theirVal / maxVal) * 100);
                const iLead = myVal > theirVal;
                const theyLead = theirVal > myVal;

                return (
                  <div key={m.id} className="p-2.5 rounded-xl bg-white border border-parchment-200 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className={`font-black tabular-nums ${iLead ? 'text-sanctuary-700' : 'text-ink-600'}`}>
                        {m.format(myStats)} {iLead ? '★' : ''}
                      </span>
                      <span className="font-bold uppercase tracking-wider text-[10px] text-ink-400 flex items-center gap-1">
                        <Icon className="w-3 h-3" /> {m.label}
                      </span>
                      <span className={`font-black tabular-nums ${theyLead ? 'text-brass-700' : 'text-ink-600'}`}>
                        {theyLead ? '★ ' : ''}{m.format(comparedFriend)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="h-2 rounded-full bg-parchment-200 overflow-hidden flex justify-end">
                        <div className="h-full bg-sanctuary-600 rounded-full" style={{ width: `${myPct}%` }} />
                      </div>
                      <div className="h-2 rounded-full bg-parchment-200 overflow-hidden">
                        <div className="h-full bg-brass-500 rounded-full" style={{ width: `${theirPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    const target = comparedFriend.username;
                    setComparedFriend(null);
                    handleOpenChallengeModal(target);
                  }}
                  className="flex-1 py-3 btn-sanctuary rounded-xl font-black text-xs flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-4 h-4 text-brass-200" /> Challenge to 1v1 Duel
                </button>
                <button
                  onClick={() => setComparedFriend(null)}
                  className="px-4 py-3 bg-parchment-200 text-ink-800 rounded-xl font-bold text-xs"
                >
                  Close
                </button>
              </div>
              {comparedFriend.username &&
                comparedFriend.username.toLowerCase() !== (user?.username || '').toLowerCase() && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleReportUser(comparedFriend.username, 'Reported from Head-to-Head Compare modal')}
                      className="flex-1 py-2 bg-parchment-100 hover:bg-parchment-200 text-ink-600 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5"
                    >
                      <Flag className="w-3.5 h-3.5" /> Report User
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBlockUser(comparedFriend.username)}
                      className="flex-1 py-2 bg-wax-50 hover:bg-wax-100 text-wax-700 border border-wax-500/30 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" /> Block User
                    </button>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {/* Category Selection Modal for 1v1 Challenge */}
      {challengeTargetUser && (
        <div className="fixed inset-0 z-50 bg-ink-900/65 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-parchment-50 w-full max-w-md rounded-2xl p-5 shadow-2xl border border-parchment-300 space-y-4 animate-in zoom-in-95 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-parchment-200">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-sanctuary-700 text-brass-200 flex items-center justify-center">
                  <Swords className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-ink-900 leading-tight">
                    Challenge @{challengeTargetUser}
                  </h3>
                  <p className="text-[11px] text-ink-600 font-medium">
                    Pick the Scripture Track for this Duel
                  </p>
                </div>
              </div>
              <button
                onClick={() => setChallengeTargetUser(null)}
                className="p-1.5 text-ink-400 hover:text-ink-800 rounded-lg hover:bg-parchment-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {journeys.map((j) => {
                const isSelected = selectedCategory === j.id;
                return (
                  <div
                    key={j.id}
                    onClick={() => setSelectedCategory(j.id)}
                    className={`p-3 rounded-xl border cursor-pointer transition flex items-center justify-between ${
                      isSelected
                        ? 'bg-sanctuary-50 border-sanctuary-600 shadow-sm'
                        : 'bg-white border-parchment-300 hover:border-sanctuary-500/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-base">{j.category?.includes('Soul') ? '✝' : '📜'}</span>
                      <div>
                        <span className="text-xs font-extrabold text-ink-900 block leading-tight">{j.title}</span>
                        <span className="text-[10px] text-ink-400 font-medium">{j.category}</span>
                      </div>
                    </div>
                    {isSelected && (
                      <div className="w-5 h-5 rounded-full bg-sanctuary-700 text-parchment-50 flex items-center justify-center text-xs font-bold">
                        ✓
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-2 flex gap-2">
              <button
                onClick={handleConfirmSendChallenge}
                className="flex-1 py-3 btn-sanctuary rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2"
              >
                <Swords className="w-4 h-4 text-brass-200" /> Send Challenge
              </button>
              <button
                onClick={() => setChallengeTargetUser(null)}
                className="px-4 py-3 bg-parchment-200 text-ink-800 rounded-xl font-bold text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
