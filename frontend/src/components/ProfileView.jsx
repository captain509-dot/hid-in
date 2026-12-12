import React, { useState, useEffect } from 'react';
import {
  User,
  Flame,
  Coins,
  Zap,
  Shield,
  Trophy,
  LogOut,
  CheckCircle,
  Swords,
  UserPlus,
  X,
  Clock,
  Target,
  Award
} from 'lucide-react';
import { api } from '../api';
import { formatStudyTime, STREAK_KEEP_COST } from '../utils/rewards';

export default function ProfileView({ user, onLogout, onOpenAuth, onStartDuelLesson, onOpenStreakShop }) {
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchedUser, setSearchedUser] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchError, setSearchError] = useState(null);
  const [profileActionMsg, setProfileActionMsg] = useState(null);
  const [challengeTargetUser, setChallengeTargetUser] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('soulwinning');
  const [journeys, setJourneys] = useState([]);

  useEffect(() => {
    if (user) {
      loadProfile(user.username);
    } else {
      setLoading(false);
    }
    api.getJourneys().then(j => setJourneys(j || []));
  }, [user]);

  const loadProfile = async (uname) => {
    try {
      const data = await api.getProfile(uname);
      setProfileData(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSearchProfile = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchError(null);
    try {
      const data = await api.getProfile(searchQuery.trim());
      setSearchedUser(data);
    } catch (err) {
      setSearchError('User not found');
      setSearchedUser(null);
    }
  };

  const handleDuelFromProfile = (targetUsername) => {
    setChallengeTargetUser(targetUsername);
    setSelectedCategory('soulwinning');
  };

  const handleConfirmProfileChallenge = async () => {
    if (!challengeTargetUser) return;
    try {
      const res = await api.createChallenge(challengeTargetUser, selectedCategory);
      setProfileActionMsg(res.message || `Challenge sent to ${challengeTargetUser}!`);
      setChallengeTargetUser(null);
      setTimeout(() => setProfileActionMsg(null), 5000);
    } catch (err) {
      alert(err.message || 'Unable to send 1v1 challenge');
    }
  };

  const handleAddFriendFromProfile = async (targetUsername) => {
    try {
      await api.addFriend(targetUsername);
      setProfileActionMsg(`Added ${targetUsername} as a friend!`);
      setTimeout(() => setProfileActionMsg(null), 3000);
    } catch (err) {
      alert(err.message || 'Unable to add friend');
    }
  };

  if (!user && !searchedUser) {
    return (
      <div className="p-8 text-center card-heirloom rounded-2xl space-y-3">
        <User className="w-12 h-12 text-ink-400 mx-auto" />
        <h3 className="font-display font-bold text-ink-900 text-lg">Your Study Profile</h3>
        <p className="text-xs text-ink-600 max-w-xs mx-auto">
          Sign in to track your XP, Coins, study time, accuracy, badges, and compare progress with friends.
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

  const activeDisplay = searchedUser || profileData;
  const displayCoins = activeDisplay ? (activeDisplay.coins ?? activeDisplay.gems ?? 0) : 0;
  const isViewingOther = !!(searchedUser && user && searchedUser.username.toLowerCase() !== user.username.toLowerCase());

  return (
    <div className="space-y-5 pb-24">
      {/* Search Another Believer's Profile */}
      <div className="card-heirloom p-3 rounded-2xl">
        <form onSubmit={handleSearchProfile} className="flex gap-2">
          <input
            type="text"
            placeholder="Find & compare believer by username..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 px-3 py-1.5 text-xs border border-parchment-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sanctuary-600"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 btn-sanctuary rounded-xl text-xs font-bold"
          >
            Find
          </button>
          {searchedUser && (
            <button
              type="button"
              onClick={() => { setSearchedUser(null); setSearchQuery(''); }}
              className="px-2.5 py-1 bg-parchment-200 text-ink-800 rounded-xl text-xs font-bold"
            >
              Mine
            </button>
          )}
        </form>
        {searchError && (
          <p className="text-wax-600 text-[11px] font-bold mt-1.5 px-1">{searchError}</p>
        )}
      </div>

      {profileActionMsg && (
        <div className="p-3 bg-sanctuary-50 border border-sanctuary-200 text-sanctuary-900 text-xs rounded-xl font-bold text-center">
          {profileActionMsg}
        </div>
      )}

      {activeDisplay && (
        <>
          {/* Profile Header Box */}
          <div className="card-heirloom rounded-2xl p-5 text-center relative overflow-hidden">
            <div className="w-18 h-18 w-[72px] h-[72px] rounded-2xl bg-sanctuary-800 border-2 border-brass-400 text-brass-200 text-3xl font-display font-bold flex items-center justify-center mx-auto mb-3 shadow-md uppercase">
              {activeDisplay.username.charAt(0)}
            </div>

            <h2 className="text-xl font-display font-bold text-ink-900 leading-tight">
              {activeDisplay.username}
            </h2>
            <p className="text-[11px] text-ink-400 font-semibold mt-0.5">
              Best Streak: {activeDisplay.longest_streak || activeDisplay.streak || 0} days • {activeDisplay.duel_wins || 0} Duel Wins
            </p>

            {/* Top 3 Core Counters: Cumulative XP, Coins, Streak */}
            <div className="grid grid-cols-3 gap-2 pt-4 text-center">
              <div className="p-3 bg-sanctuary-50 border border-sanctuary-200 rounded-xl">
                <Zap className="w-4 h-4 fill-sanctuary-600 text-sanctuary-600 mx-auto mb-1" />
                <span className="text-base font-black text-sanctuary-900 block tabular-nums">
                  {(activeDisplay.xp || 0).toLocaleString()}
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-sanctuary-700">Total XP</span>
              </div>

              <div className="p-3 bg-brass-50 border border-brass-200 rounded-xl">
                <Coins className="w-4 h-4 text-brass-600 mx-auto mb-1" />
                <span className="text-base font-black text-brass-700 block tabular-nums">
                  {displayCoins.toLocaleString()}
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-brass-700">Coins</span>
              </div>

              <div className="p-3 bg-parchment-100 border border-parchment-300 rounded-xl">
                <Flame className="w-4 h-4 fill-amber-600 text-amber-600 mx-auto mb-1" />
                <span className="text-base font-black text-ink-900 block tabular-nums">
                  {activeDisplay.streak || 0}d
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-ink-600">Streak</span>
              </div>
            </div>

            {/* Comparable Lifetime Study Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2.5 text-center">
              <div className="p-2.5 bg-white border border-parchment-200 rounded-xl">
                <Clock className="w-3.5 h-3.5 text-ink-400 mx-auto mb-0.5" />
                <span className="text-sm font-black text-ink-900 block tabular-nums">
                  {formatStudyTime(activeDisplay.total_time_seconds || 0)}
                </span>
                <span className="text-[9px] font-bold uppercase text-ink-400">Time Spent</span>
              </div>

              <div className="p-2.5 bg-white border border-parchment-200 rounded-xl">
                <Award className="w-3.5 h-3.5 text-sanctuary-600 mx-auto mb-0.5" />
                <span className="text-sm font-black text-ink-900 block tabular-nums">
                  {activeDisplay.levels_passed || 0}
                </span>
                <span className="text-[9px] font-bold uppercase text-ink-400">Levels Passed</span>
              </div>

              <div className="p-2.5 bg-white border border-parchment-200 rounded-xl">
                <Target className="w-3.5 h-3.5 text-brass-600 mx-auto mb-0.5" />
                <span className="text-sm font-black text-ink-900 block tabular-nums">
                  {activeDisplay.avg_accuracy || 0}%
                </span>
                <span className="text-[9px] font-bold uppercase text-ink-400">Accuracy</span>
              </div>

              <div className="p-2.5 bg-white border border-parchment-200 rounded-xl">
                <CheckCircle className="w-3.5 h-3.5 text-sanctuary-700 mx-auto mb-0.5" />
                <span className="text-sm font-black text-ink-900 block tabular-nums">
                  {activeDisplay.verses_mastered ?? activeDisplay.masteredVerses ?? 0}
                </span>
                <span className="text-[9px] font-bold uppercase text-ink-400">Mastered</span>
              </div>
            </div>

            {/* Side-by-Side Quick Comparison when viewing another believer */}
            {isViewingOther && profileData && (
              <div className="mt-4 pt-4 border-t border-parchment-200 text-left space-y-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-sanctuary-700 block">
                  Compared With You ({profileData.username})
                </span>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2 rounded-lg bg-parchment-100 flex justify-between">
                    <span className="text-ink-600">XP</span>
                    <span className="font-black text-ink-900">
                      {(profileData.xp || 0).toLocaleString()} vs {(activeDisplay.xp || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-parchment-100 flex justify-between">
                    <span className="text-ink-600">Time</span>
                    <span className="font-black text-ink-900">
                      {formatStudyTime(profileData.total_time_seconds)} vs {formatStudyTime(activeDisplay.total_time_seconds)}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-parchment-100 flex justify-between">
                    <span className="text-ink-600">Levels</span>
                    <span className="font-black text-ink-900">
                      {profileData.levels_passed || 0} vs {activeDisplay.levels_passed || 0}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-parchment-100 flex justify-between">
                    <span className="text-ink-600">Accuracy</span>
                    <span className="font-black text-ink-900">
                      {profileData.avg_accuracy || 0}% vs {activeDisplay.avg_accuracy || 0}%
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Streak Freeze / Restore Treasury Action (own profile) */}
            {!searchedUser && user && onOpenStreakShop && (
              <div className="mt-4 pt-4 border-t border-parchment-200">
                <button
                  onClick={onOpenStreakShop}
                  className="w-full py-2.5 px-4 btn-brass rounded-xl font-black text-xs flex items-center justify-center gap-2"
                >
                  <Shield className="w-4 h-4" />
                  <span>
                    {(user.lost_streak || 0) > 0 && (user.streak || 0) === 0
                      ? `Restore ${user.lost_streak}-Day Streak (${STREAK_KEEP_COST} Coins)`
                      : `Streak Freeze Treasury (${STREAK_KEEP_COST} Coins)${(user.streak_freezes || 0) > 0 ? ` • ${user.streak_freezes} Equipped` : ''}`}
                  </span>
                </button>
              </div>
            )}

            {/* Duel & Friend Buttons when viewing another believer */}
            {isViewingOther && (
              <div className="mt-4 pt-4 border-t border-parchment-200 flex flex-col sm:flex-row gap-2">
                <button
                  onClick={() => handleDuelFromProfile(searchedUser.username)}
                  className="flex-1 py-2.5 btn-sanctuary rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-4 h-4 text-brass-200" /> Send 1v1 Challenge
                </button>
                <button
                  onClick={() => handleAddFriendFromProfile(searchedUser.username)}
                  className="px-4 py-2.5 bg-parchment-200 hover:bg-parchment-300 text-ink-800 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" /> Add Friend
                </button>
              </div>
            )}
          </div>

          {/* Badges / Milestones */}
          <div className="card-heirloom rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-brass-600" />
              <h3 className="text-xs font-black uppercase tracking-wider text-ink-700">
                Scripture Milestones
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {activeDisplay.badges && activeDisplay.badges.map((badge) => (
                <div
                  key={badge.id}
                  className={`p-3 rounded-xl border transition-all flex items-start gap-2.5 ${
                    badge.earned
                      ? 'bg-brass-50/80 border-brass-300 text-ink-900'
                      : 'bg-parchment-100/70 border-parchment-200 text-ink-400 opacity-65'
                  }`}
                >
                  <div className={`p-2 rounded-lg text-sm ${badge.earned ? 'bg-brass-400 text-ink-900' : 'bg-parchment-200 text-ink-400'}`}>
                    ★
                  </div>
                  <div>
                    <h4 className="font-extrabold text-xs leading-snug">{badge.name}</h4>
                    <p className="text-[10px] text-ink-600 mt-0.5">{badge.desc}</p>
                    <span className="text-[9px] font-bold uppercase tracking-wider mt-1 block">
                      {badge.earned ? '✓ Unlocked' : 'Locked'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {!searchedUser && user && (
            <button
              onClick={onLogout}
              className="w-full py-3 bg-parchment-200 hover:bg-parchment-300 text-wax-700 font-extrabold rounded-xl text-xs flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          )}
        </>
      )}

      {/* Category Selection Modal for Duel from Profile */}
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
                  <p className="text-[11px] text-ink-600 font-medium">Pick the Scripture Track</p>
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
                onClick={handleConfirmProfileChallenge}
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
