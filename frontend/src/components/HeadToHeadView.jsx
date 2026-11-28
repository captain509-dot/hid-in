import React, { useState, useEffect } from 'react';
import { Swords, UserPlus, Search, Trophy, Check, Clock, User, Flame, Play, X } from 'lucide-react';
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
  const [challengeTargetUser, setChallengeTargetUser] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('soulwinning');
  const [journeys, setJourneys] = useState([]);

  useEffect(() => {
    if (user) {
      loadData();
    } else {
      setLoading(false);
    }
  }, [user]);

  const loadData = async () => {
    try {
      const [friendsData, challengesData, journeysData] = await Promise.all([
        api.getFriends(),
        api.getChallenges(),
        api.getJourneys()
      ]);
      setFriends(friendsData);
      setChallenges(challengesData);
      setJourneys(journeysData || []);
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
      const res = await api.addFriend(username);
      if (res && res.friend) {
        setFriends(prev => {
          if (prev.some(f => f.username.toLowerCase() === username.toLowerCase())) return prev;
          return [...prev, res.friend];
        });
      }
      setActionMsg(`Added ${username} as a friend!`);
      await loadData();
      setTimeout(() => setActionMsg(null), 3000);
    } catch (err) {
      alert(err.message || 'Unable to add friend');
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
      setActionMsg(res.message || `⚔️ Challenge sent to ${challengeTargetUser}! Waiting for them to accept.`);
      setChallengeTargetUser(null);
      loadData();
      setTimeout(() => setActionMsg(null), 5000);
    } catch (err) {
      alert(err.message || 'Unable to send challenge');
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
      alert(err.message || 'Unable to accept challenge');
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

  const handlePlayMyRound = (c) => {
    const isChallenger = c.challenger_id === user.id || c.challenger_username === user.username;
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

      {/* Challenge a Friend Option in 1v1 Duel Menu */}
      {friends.length > 0 && (
        <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-3xl p-4 shadow-md flex flex-col sm:flex-row items-center justify-between gap-3 border border-blue-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-yellow-400/20 text-yellow-400 flex items-center justify-center font-black">
              <Swords className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Challenge a Friend</h3>
              <p className="text-[11px] text-blue-200">Start an instant 1v1 duel against any friend on your list</p>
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
            className="bg-white text-slate-900 font-extrabold text-xs px-3.5 py-2.5 rounded-2xl border border-blue-300 focus:outline-none w-full sm:w-auto shadow-sm cursor-pointer"
          >
            <option value="" disabled>Choose Friend to Challenge...</option>
            {friends.map((f) => (
              <option key={f.id} value={f.username}>
                ⚔️ {f.username} ({f.streak}d streak)
              </option>
            ))}
          </select>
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
                      onClick={() => handleOpenChallengeModal(result.username)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl flex items-center gap-1 shadow-sm transition active:scale-95"
                    >
                      <Swords className="w-3 h-3 text-yellow-300" /> Send Challenge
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
          Friend(s) ({friends.length})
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
                  <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-xs uppercase">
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
                  onClick={() => handleOpenChallengeModal(friend.username)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 shadow-sm btn-3d"
                >
                  <Swords className="w-3.5 h-3.5 text-yellow-300" /> Send Challenge
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active & Past Challenges */}
      <div className="space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
          Duel Challenges & History
        </span>

        {challenges.length === 0 ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-center text-xs text-slate-400">
            No active challenges yet. Search a player above to send a challenge!
          </div>
        ) : (
          <div className="space-y-2.5">
            {challenges.map((c) => {
              const isChallenger = c.challenger_id === user.id || c.challenger_username?.toLowerCase() === user.username?.toLowerCase();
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
              let playPrompt = '';

              if (isChallenger) {
                if (isPendingAcceptance) {
                  statusLabel = 'Pending Acception';
                  badgeColor = 'bg-amber-100 text-amber-900 border border-amber-300';
                } else if (c.status === 'accepted') {
                  statusLabel = 'Pending';
                  badgeColor = 'bg-blue-100 text-blue-900 border border-blue-300';
                } else if (c.status === 'ready') {
                  statusLabel = 'Ready';
                  badgeColor = 'bg-emerald-500 text-white font-black animate-pulse shadow-sm';
                  canPlay = myScore === null;
                  playPrompt = `${opponentName} completed their turn! Play now in response to their results.`;
                } else if (c.status === 'completed') {
                  statusLabel = 'Completed';
                  badgeColor = 'bg-emerald-100 text-emerald-800 border border-emerald-300';
                } else if (c.status === 'declined') {
                  statusLabel = 'Declined';
                  badgeColor = 'bg-rose-100 text-rose-800 border border-rose-300';
                }
              } else {
                // Opponent
                if (isPendingAcceptance) {
                  statusLabel = 'Invite Received';
                  badgeColor = 'bg-blue-100 text-blue-900 border border-blue-300';
                } else if (c.status === 'accepted') {
                  statusLabel = 'Your Turn';
                  badgeColor = 'bg-blue-600 text-white font-bold animate-pulse shadow-sm';
                  canPlay = myScore === null;
                  playPrompt = `Challenge accepted! Complete your round to set the benchmark.`;
                } else if (c.status === 'ready') {
                  statusLabel = `Waiting for ${opponentName}`;
                  badgeColor = 'bg-amber-100 text-amber-900 border border-amber-300';
                } else if (c.status === 'completed') {
                  statusLabel = 'Completed';
                  badgeColor = 'bg-emerald-100 text-emerald-800 border border-emerald-300';
                } else if (c.status === 'declined') {
                  statusLabel = 'Declined';
                  badgeColor = 'bg-rose-100 text-rose-800 border border-rose-300';
                }
              }

              const isCompleted = c.status === 'completed';
              const isIWon = isCompleted && c.winner_username && (
                c.winner_username.toLowerCase() === user.username.toLowerCase() ||
                (isChallenger && c.winner_username === c.challenger_username) ||
                (!isChallenger && c.winner_username === c.opponent_username)
              );
              const isTie = isCompleted && c.winner_username === 'Tie';

              return (
                <div key={c.id} className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm text-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Swords className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="font-black text-slate-900 text-sm">
                        vs {opponentName}
                      </span>
                      {c.category_title && (
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 text-[10px] font-bold border border-blue-200">
                          {c.category_title}
                        </span>
                      )}
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full font-bold uppercase text-[9px] ${badgeColor}`}>
                      {statusLabel || c.status}
                    </span>
                  </div>

                  {/* Completed Winner Comparison Banner */}
                  {isCompleted && (
                    <div className="pt-1">
                      {isIWon ? (
                        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between">
                          <span className="font-black text-emerald-900 text-xs flex items-center gap-1.5">
                            <Trophy className="w-4 h-4 text-yellow-500 fill-yellow-400" /> Victory! You won +25 Gems
                          </span>
                          <span className="text-[10px] text-emerald-700 font-bold">
                            {myScore === theirScore ? 'Won by faster time!' : 'Won by higher accuracy!'}
                          </span>
                        </div>
                      ) : isTie ? (
                        <div className="p-2 bg-slate-100 border border-slate-200 rounded-xl text-center text-xs font-bold text-slate-700">
                          🤝 True Draw! Identical Accuracy and Speed.
                        </div>
                      ) : (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between">
                          <span className="font-bold text-rose-800 text-xs">
                            ⚔️ {opponentName} won this duel!
                          </span>
                          <span className="text-[10px] text-rose-600 font-semibold">
                            {myScore === theirScore ? `${opponentName} had faster speed` : 'Higher accuracy'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* If this challenge was sent to ME and is waiting for acceptance */}
                  {isNeedsMyResponse && (
                    <div className="p-2.5 bg-blue-50/80 rounded-xl border border-blue-200 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-blue-900 font-bold">
                        {c.challenger_username} wants to duel you!
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => handleAcceptChallenge(c)}
                          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm"
                        >
                          Accept & Duel
                        </button>
                        <button
                          onClick={() => handleDeclineChallenge(c.id)}
                          className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-lg"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  )}

                  {/* If Challenge was Declined: Allow sending another challenge */}
                  {c.status === 'declined' && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-2">
                      <span className="text-[11px] text-rose-800 font-semibold">
                        {isChallenger ? `${opponentName} declined your challenge.` : 'You declined this challenge.'}
                      </span>
                      {isChallenger && (
                        <button
                          onClick={() => handleOpenChallengeModal(opponentName)}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg flex items-center gap-1 shadow-sm transition active:scale-95"
                        >
                          <Swords className="w-3 h-3 text-yellow-300" /> Send Another
                        </button>
                      )}
                    </div>
                  )}

                  {/* Play my round if it's my turn to play */}
                  {canPlay && (
                    <div className="space-y-1 pt-1">
                      <button
                        onClick={() => handlePlayMyRound(c)}
                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play Your Turn ({c.verses?.length ? c.verses.length * 3 : 6} drills)
                      </button>
                      {playPrompt && (
                        <p className="text-[10px] text-slate-500 text-center font-medium">
                          {playPrompt}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Subtitle status notes */}
                  {isChallenger && isPendingAcceptance && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 p-2 rounded-xl border border-amber-200 font-medium">
                      ⏳ Challenge sent! Waiting for {opponentName} to accept.
                    </p>
                  )}

                  {isChallenger && c.status === 'accepted' && myScore === null && (
                    <p className="text-[11px] text-blue-700 bg-blue-50 p-2 rounded-xl border border-blue-200 font-medium">
                      🎯 {opponentName} accepted! Waiting for them to complete their round first.
                    </p>
                  )}

                  {!isChallenger && c.status === 'ready' && myScore !== null && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-xl border border-amber-200 font-medium">
                      ⏱️ You scored {myScore}% in {myTime}s. Waiting for {c.challenger_username} to play in response.
                    </p>
                  )}

                  {/* Score breakdown footer */}
                  <div className="flex items-center justify-between text-slate-500 text-[11px] pt-1.5 border-t border-slate-100">
                    <span>
                      Your Score: <strong className="text-slate-800">
                        {myScore !== null ? `${myScore}% (${myTime || 0}s)` : 'Not Played'}
                      </strong>
                    </span>
                    <span>
                      Their Score: <strong className="text-slate-800">
                        {theirScore !== null ? `${theirScore}% (${theirTime || 0}s)` : 'Pending'}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Category Selection Modal for 1v1 Challenge */}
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
                    Pick the Scripture Book or Doctrinal Category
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
                onClick={handleConfirmSendChallenge}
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
