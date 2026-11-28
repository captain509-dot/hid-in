import React, { useState, useEffect } from 'react';
import { User, Flame, Gem, Zap, Shield, Trophy, Award, LogOut, Search, CheckCircle, Swords, UserPlus, X } from 'lucide-react';
import { api } from '../api';

export default function ProfileView({ user, onLogout, onOpenAuth, onStartDuelLesson }) {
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
      setProfileActionMsg(res.message || `⚔️ Challenge sent to ${challengeTargetUser}!`);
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
      <div className="p-8 text-center bg-white rounded-3xl border border-slate-200 space-y-3">
        <User className="w-12 h-12 text-slate-400 mx-auto" />
        <h3 className="font-extrabold text-slate-800 text-base">Your Soulwinner Profile</h3>
        <p className="text-xs text-slate-500 max-w-xs mx-auto">
          Sign in to track your badges, continuous daily streaks, Talents, and share your profile stats with others.
        </p>
        <button
          onClick={onOpenAuth}
          className="px-5 py-2.5 bg-baptist-700 text-white rounded-2xl font-bold text-xs"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const activeDisplay = searchedUser || profileData;

  return (
    <div className="space-y-6 pb-24">
      {/* Search user's public profile */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
        <form onSubmit={handleSearchProfile} className="flex gap-2">
          <input
            type="text"
            placeholder="Find believer by username..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-baptist-600"
          />
          <button
            type="submit"
            className="px-3 py-1.5 bg-slate-800 text-white rounded-xl text-xs font-bold"
          >
            Find
          </button>
          {searchedUser && (
            <button
              type="button"
              onClick={() => { setSearchedUser(null); setSearchQuery(''); }}
              className="px-2 py-1 bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
            >
              My Profile
            </button>
          )}
        </form>
        {searchError && (
          <p className="text-rose-600 text-[11px] font-bold mt-1 px-1">{searchError}</p>
        )}
      </div>

      {profileActionMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-xl font-bold text-center">
          {profileActionMsg}
        </div>
      )}

      {activeDisplay && (
        <>
          {/* Profile Header Box */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm text-center relative">
            <div className="w-20 h-20 rounded-full bg-baptist-800 text-white text-3xl font-black flex items-center justify-center mx-auto mb-3 shadow-md border-4 border-slate-100 uppercase">
              {activeDisplay.username.charAt(0)}
            </div>

            <h2 className="text-xl font-black text-slate-900 leading-tight">
              {activeDisplay.username}
            </h2>

            {/* Duolingo style 4-stat grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-5 text-center">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl">
                <Flame className="w-5 h-5 fill-amber-500 text-amber-500 mx-auto mb-1" />
                <span className="text-lg font-black text-amber-900 block">{activeDisplay.streak}</span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Streak</span>
              </div>

              <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl">
                <Gem className="w-5 h-5 fill-blue-500 text-blue-500 mx-auto mb-1" />
                <span className="text-lg font-black text-blue-900 block">{activeDisplay.gems}</span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Talents</span>
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl">
                <Zap className="w-5 h-5 fill-emerald-500 text-emerald-500 mx-auto mb-1" />
                <span className="text-lg font-black text-emerald-900 block">{activeDisplay.xp}</span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Total XP</span>
              </div>

              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-2xl">
                <CheckCircle className="w-5 h-5 text-indigo-600 mx-auto mb-1" />
                <span className="text-lg font-black text-indigo-900 block">{activeDisplay.totalVersesPracticed}</span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">Verses</span>
              </div>
            </div>

            {/* Duel & Friend Action Buttons when inspecting another believer */}
            {searchedUser && user && searchedUser.username.toLowerCase() !== user.username.toLowerCase() && (
              <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5">
                <button
                  onClick={() => handleDuelFromProfile(searchedUser.username)}
                  className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider shadow flex items-center justify-center gap-2 transition active:scale-95 btn-3d"
                >
                  <Swords className="w-4 h-4 text-yellow-300" /> Send 1v1 Challenge
                </button>
                <button
                  onClick={() => handleAddFriendFromProfile(searchedUser.username)}
                  className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <UserPlus className="w-4 h-4" /> Add Friend
                </button>
              </div>
            )}
          </div>

          {/* Badges / Trophies Showcase */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-yellow-500" />
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Biblical Badges & Milestones
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {activeDisplay.badges && activeDisplay.badges.map((badge) => (
                <div
                  key={badge.id}
                  className={`p-3 rounded-2xl border transition-all flex items-start gap-2.5 ${
                    badge.earned
                      ? 'bg-amber-50/60 border-amber-300 text-amber-950'
                      : 'bg-slate-50 border-slate-200 text-slate-400 opacity-60'
                  }`}
                >
                  <div className={`p-2 rounded-xl text-base ${badge.earned ? 'bg-yellow-400 text-yellow-950' : 'bg-slate-200 text-slate-400'}`}>
                    ★
                  </div>
                  <div>
                    <h4 className="font-extrabold text-xs leading-snug">{badge.name}</h4>
                    <p className="text-[10px] text-slate-500 mt-0.5">{badge.desc}</p>
                    <span className="text-[9px] font-bold uppercase tracking-wider mt-1 block">
                      {badge.earned ? '✓ Unlocked' : 'Locked'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Logout Action (only on own profile) */}
          {!searchedUser && user && (
            <button
              onClick={onLogout}
              className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-rose-700 font-extrabold rounded-2xl text-xs flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          )}
        </>
      )}

      {/* Category Selection Modal for Duel from Profile */}
      {challengeTargetUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <Swords className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 leading-tight">
                    Challenge @{challengeTargetUser}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Pick the Scripture Book or Category
                  </p>
                </div>
              </div>
              <button
                onClick={() => setChallengeTargetUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 font-medium">
              Choose the category of scripture memory drills for this head-to-head challenge:
            </p>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {journeys.map((j) => {
                const isSelected = selectedCategory === j.id;
                return (
                  <div
                    key={j.id}
                    onClick={() => setSelectedCategory(j.id)}
                    className={`p-3 rounded-2xl border cursor-pointer transition flex items-center justify-between ${
                      isSelected
                        ? 'bg-blue-50/90 border-blue-600 shadow-sm ring-1 ring-blue-500'
                        : 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-base">{j.category?.includes('Soul') ? '✝' : '📜'}</span>
                      <div>
                        <span className="text-xs font-black text-slate-900 block leading-tight">{j.title}</span>
                        <span className="text-[10px] text-slate-500 font-medium">{j.category}</span>
                      </div>
                    </div>
                    {isSelected && (
                      <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-bold">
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
                className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider btn-3d shadow-md flex items-center justify-center gap-2"
              >
                <Swords className="w-4 h-4 text-yellow-300" /> Send Challenge
              </button>
              <button
                onClick={() => setChallengeTargetUser(null)}
                className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-xs"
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
