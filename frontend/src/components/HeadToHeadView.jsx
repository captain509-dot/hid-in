import React, { useState, useEffect } from 'react';
import { Swords, UserPlus, Search, Trophy, Check, Clock, User, Flame } from 'lucide-react';
import { api } from '../api';
import { sound } from '../utils/sound';

export default function HeadToHeadView({ user, onOpenAuth, onStartDuelLesson }) {
  const [friends, setFriends] = useState([]);
  const [challenges, setChallenges] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState(null);

  useEffect(() => {
    if (user) {
      loadData();
    } else {
      setLoading(false);
    }
  }, [user]);

  const loadData = async () => {
    try {
      const [friendsData, challengesData] = await Promise.all([
        api.getFriends(),
        api.getChallenges()
      ]);
      setFriends(friendsData);
      setChallenges(challengesData);
    } catch (err) {
      console.error('Error loading friends/challenges:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    setIsSearching(true);
    setHasSearched(true);
    try {
      const results = await api.searchUsers(query);
      setSearchResults(results);
    } catch (err) {
      console.error(err);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddFriend = async (username) => {
    try {
      await api.addFriend(username);
      setActionMsg(`Added ${username} as a friend!`);
      loadData();
      setTimeout(() => setActionMsg(null), 3000);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleChallenge = async (opponentUsername) => {
    try {
      const res = await api.createChallenge(opponentUsername);
      setActionMsg(`1v1 Duel challenge created against ${opponentUsername}!`);
      loadData();

      // Launch the duel lesson for current user right now
      if (res.challenge && res.challenge.verses) {
        onStartDuelLesson({
          id: `challenge-${res.challenge.id}`,
          title: `1v1 Duel vs ${opponentUsername}`,
          verses: res.challenge.verses
        }, res.challenge.id);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  if (!user) {
    return (
      <div className="p-8 text-center bg-white rounded-3xl border border-slate-200 space-y-3">
        <Swords className="w-10 h-10 text-baptist-700 mx-auto" />
        <h3 className="font-extrabold text-slate-800 text-base">Head-to-Head Verse Challenges</h3>
        <p className="text-xs text-slate-500 max-w-xs mx-auto">
          Sign in to add friends by username and challenge them to 1v1 Scripture Memory Duels!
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

  return (
    <div className="space-y-6 pt-4 sm:pt-1 pb-24">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-3xl p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <Swords className="w-5 h-5 text-yellow-400" />
          <span className="text-xs font-black uppercase tracking-wider text-slate-300">
            Head-to-Head Arena
          </span>
        </div>
        <h2 className="text-xl font-black">1v1 Verse Memory Duels</h2>
        <p className="text-xs text-slate-300 mt-1">
          Challenge your friends to a 5-verse memory speed drill. See who has hid God's Word deeper in their heart!
        </p>
      </div>

      {actionMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-xl font-bold">
          {actionMsg}
        </div>
      )}

      {/* Search and Add Friend by Username */}
      <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-sm space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
          Find Believers by Username
        </span>
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search exact or partial username..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-50"
          >
            {isSearching ? 'Searching...' : 'Search'}
          </button>
        </form>

        {/* Empty Search Feedback */}
        {hasSearched && !isSearching && searchResults.length === 0 && (
          <div className="p-3 bg-slate-50 border border-slate-200 text-slate-500 text-xs rounded-xl text-center">
            No believers found matching "{searchQuery}". Check the exact username!
          </div>
        )}

        {/* Search Results */}
        {searchResults.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            {searchResults.map((result) => {
              const isAlreadyFriend = friends.some(f => f.id === result.id || f.username.toLowerCase() === result.username.toLowerCase());
              return (
                <div key={result.id} className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-800 font-black flex items-center justify-center text-xs uppercase">
                      {result.username.charAt(0)}
                    </div>
                    <div>
                      <span className="text-xs font-extrabold text-slate-800">{result.username}</span>
                      <span className="text-[10px] text-slate-400 block">Streak: {result.streak}d • {result.xp} XP</span>
                    </div>
                  </div>

                  <div className="flex gap-1.5">
                    {!isAlreadyFriend ? (
                      <button
                        onClick={() => handleAddFriend(result.username)}
                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition"
                      >
                        Add Friend
                      </button>
                    ) : (
                      <span className="text-[10px] font-bold text-emerald-600 px-2 py-1">Friend</span>
                    )}

                    <button
                      onClick={() => handleChallenge(result.username)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl flex items-center gap-1 shadow-sm transition active:scale-95"
                    >
                      <Swords className="w-3 h-3 text-yellow-300" /> Challenge
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Friends List */}
      <div className="space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
          Your Soulwinning Friends ({friends.length})
        </span>

        {friends.length === 0 ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-center text-xs text-slate-400">
            No friends added yet. Search a username above to start challenging brothers and sisters in Christ!
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            {friends.map((friend) => (
              <div
                key={friend.id}
                className="p-3 bg-white border border-slate-200 rounded-2xl flex items-center justify-between shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-baptist-600 text-white font-bold flex items-center justify-center text-xs uppercase">
                    {friend.username.charAt(0)}
                  </div>
                  <div>
                    <h4 className="font-extrabold text-xs text-slate-800">{friend.username}</h4>
                    <div className="flex items-center gap-2 text-[10px] text-slate-500">
                      <span className="flex items-center gap-0.5 text-amber-600 font-bold">
                        <Flame className="w-3 h-3 fill-current" /> {friend.streak}d
                      </span>
                      <span>• {friend.xp} XP</span>
                      <span>• 💎 {friend.gems}</span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleChallenge(friend.username)}
                  className="px-3 py-1.5 bg-baptist-700 hover:bg-baptist-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 shadow-sm btn-3d"
                >
                  <Swords className="w-3.5 h-3.5" /> 1v1 Duel
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active & Past Challenges */}
      <div className="space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
          Duel Match History
        </span>

        {challenges.length === 0 ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-center text-xs text-slate-400">
            No active challenges yet.
          </div>
        ) : (
          <div className="space-y-2">
            {challenges.map((c) => {
              const isChallenger = c.challenger_id === user.id;
              const opponentName = isChallenger ? c.opponent_username : c.challenger_username;
              const myScore = isChallenger ? c.challenger_score : c.opponent_score;
              const theirScore = isChallenger ? c.opponent_score : c.challenger_score;

              return (
                <div key={c.id} className="p-3.5 bg-white border border-slate-200 rounded-2xl shadow-sm text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">
                      vs {opponentName}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full font-bold uppercase text-[9px] ${
                      c.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {c.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-500 text-[11px] pt-1">
                    <span>Your Score: {myScore !== null ? `${myScore}%` : 'Pending'}</span>
                    <span>Their Score: {theirScore !== null ? `${theirScore}%` : 'Pending'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
