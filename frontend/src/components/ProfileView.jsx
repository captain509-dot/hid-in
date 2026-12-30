import React, { useState, useEffect, useRef } from 'react';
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
  Award,
  Smartphone,
  Copy,
  Check,
  RefreshCw,
  Cloud,
  CloudOff,
  Trash2,
  Ban,
  Flag,
  FileText
} from 'lucide-react';
import { api } from '../api';
import { showToast } from '../utils/toast';
import { openExternalUrl } from '../utils/nativeBridge';
import { formatStudyTime, STREAK_KEEP_COST } from '../utils/rewards';

export default function ProfileView({ user, onLogout, onOpenAuth, onStartDuelLesson, onOpenStreakShop, onUserUpdated }) {
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchedUser, setSearchedUser] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchError, setSearchError] = useState(null);
  const [profileActionMsg, setProfileActionMsg] = useState(null);
  const [challengeTargetUser, setChallengeTargetUser] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('soulwinning');
  const [journeys, setJourneys] = useState([]);

  // Cross-Device Cloud Sync & Transfer Code Modal
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncCurrentPassword, setSyncCurrentPassword] = useState('');
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncSlowNotice, setSyncSlowNotice] = useState(false);
  const [syncError, setSyncError] = useState(null);
  const [transferResult, setTransferResult] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const syncSlowTimerRef = useRef(null);

  // SEC-05: In-App Account Deletion Modal
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  // SEC-09: Blocked Users management
  const [blockedUsers, setBlockedUsers] = useState([]);

  // Live Cloud Sync status & one-tap Sync Now button
  const [cloudSyncMeta, setCloudSyncMeta] = useState(() => api.getCloudSyncMeta());
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [manualSyncNotice, setManualSyncNotice] = useState(null);

  useEffect(() => {
    return () => {
      if (syncSlowTimerRef.current) clearTimeout(syncSlowTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (user) {
      loadProfile(user.username);
      setCloudSyncMeta(api.getCloudSyncMeta());
      if (!user.isGuest) {
        api.getBlockedUsers().then(setBlockedUsers).catch(() => {});
      }
    } else {
      setLoading(false);
    }
    api.getJourneys().then(j => setJourneys(j || []));
  }, [user]);

  const handleManualCloudSync = async () => {
    if (!user || user.isGuest || isManualSyncing) return;
    setIsManualSyncing(true);
    setManualSyncNotice(null);
    try {
      const res = await api.syncWithCloud({ forcePush: true, retries: 2 });
      setCloudSyncMeta(api.getCloudSyncMeta());
      if (res?.ok && res.user) {
        if (onUserUpdated) onUserUpdated(res.user, { syncedFromCloud: true });
        await loadProfile(res.user.username);
        const detail = res.pulledUpdates && res.pushedUpdates
          ? 'Merged cloud & device progress!'
          : res.pulledUpdates
            ? 'Pulled latest stats & progress from cloud!'
            : res.pushedUpdates
              ? 'Uploaded your latest stats & progress to cloud!'
              : 'Up to date with the cloud server!';
        setManualSyncNotice({ type: 'success', text: detail });
      } else if (res?.needsAuth) {
        setManualSyncNotice({
          type: 'warn',
          text: 'This device is in local-only mode. Tap "Sign In on Another Device / Sync to Cloud" below to link your account.'
        });
      } else {
        setManualSyncNotice({
          type: 'error',
          text: res?.error || 'Could not reach the cloud server yet. Try again in a few seconds.'
        });
      }
    } catch (err) {
      setManualSyncNotice({ type: 'error', text: err?.message || 'Cloud sync failed.' });
    } finally {
      setIsManualSyncing(false);
    }
  };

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
      showToast(res.message || `Challenge sent to ${challengeTargetUser}!`, 'success');
      setChallengeTargetUser(null);
      setTimeout(() => setProfileActionMsg(null), 5000);
    } catch (err) {
      showToast(err.message || 'Unable to send 1v1 challenge', 'error');
    }
  };

  const handleAddFriendFromProfile = async (targetUsername) => {
    try {
      await api.addFriend(targetUsername);
      setProfileActionMsg(`Added ${targetUsername} as a friend!`);
      showToast(`Added ${targetUsername} as a friend!`, 'success');
      setTimeout(() => setProfileActionMsg(null), 3000);
    } catch (err) {
      showToast(err.message || 'Unable to add friend', 'error');
    }
  };

  const handleBlockViewedUser = async (targetUsername) => {
    try {
      await api.blockUser(targetUsername);
      setSearchedUser(null);
      const updated = await api.getBlockedUsers();
      setBlockedUsers(updated);
      showToast(`${targetUsername} has been blocked.`, 'info');
    } catch (err) {
      showToast(err.message || 'Could not block user.', 'error');
    }
  };

  const handleReportViewedUser = async (targetUsername) => {
    try {
      await api.reportContent('user', targetUsername, 'Abusive behavior or inappropriate profile');
      showToast('Report submitted. Thank you for helping keep Hid In safe.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not submit report.', 'error');
    }
  };

  const handleUnblockUser = async (targetUsername) => {
    try {
      await api.unblockUser(targetUsername);
      setBlockedUsers((prev) => prev.filter((b) => b.username !== targetUsername));
      showToast(`Unblocked ${targetUsername}.`, 'info');
    } catch (err) {
      showToast(err.message || 'Could not unblock user.', 'error');
    }
  };

  const handleConfirmDeleteAccount = async (e) => {
    e.preventDefault();
    setDeleteError(null);
    if (deleteConfirmText.trim() !== 'DELETE') {
      setDeleteError('Type DELETE in all caps to confirm.');
      return;
    }
    setDeleteLoading(true);
    try {
      await api.deleteAccount(deletePassword, 'DELETE');
      setIsDeleteModalOpen(false);
      showToast('Your account and all data have been permanently deleted.', 'info');
      onLogout();
    } catch (err) {
      setDeleteError(err.message || 'Could not delete account.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const openSyncModal = () => {
    api.wakeServer();
    setSyncCurrentPassword('');
    setSyncError(null);
    setTransferResult(null);
    setCopiedCode(false);
    setSyncSlowNotice(false);
    setIsSyncModalOpen(true);
  };

  const handleGenerateTransferCode = async (e) => {
    e.preventDefault();
    setSyncError(null);
    setSyncLoading(true);
    setSyncSlowNotice(false);
    if (syncSlowTimerRef.current) clearTimeout(syncSlowTimerRef.current);
    syncSlowTimerRef.current = setTimeout(() => setSyncSlowNotice(true), 3500);

    try {
      const res = await api.createDeviceTransfer({ currentPassword: syncCurrentPassword });
      setTransferResult(res);
      setSyncCurrentPassword('');
      if (res.user && onUserUpdated) {
        onUserUpdated(res.user, { syncedFromCloud: true });
      }
      setCloudSyncMeta(api.getCloudSyncMeta());
    } catch (err) {
      setSyncError(err.message || 'Could not sync to cloud. Please try again.');
    } finally {
      setSyncLoading(false);
      setSyncSlowNotice(false);
      if (syncSlowTimerRef.current) {
        clearTimeout(syncSlowTimerRef.current);
        syncSlowTimerRef.current = null;
      }
    }
  };

  const handleCopyTransferCode = () => {
    if (!transferResult?.code) return;
    try {
      navigator.clipboard?.writeText(transferResult.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {}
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
            {!searchedUser && user && (
              <div className="mt-4 pt-4 border-t border-parchment-200 space-y-2">
                {onOpenStreakShop && (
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
                )}

                {!user.isGuest && (
                  <div className="p-3 rounded-xl bg-parchment-100/90 border border-parchment-300 text-left space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {cloudSyncMeta.isLocalOnlyToken || cloudSyncMeta.status === 'offline' || cloudSyncMeta.status === 'error' ? (
                          <CloudOff className="w-4 h-4 text-wax-600 shrink-0" />
                        ) : (
                          <Cloud className="w-4 h-4 text-sanctuary-700 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <span className="text-[11px] font-black text-ink-900 block leading-tight">
                            {isManualSyncing
                              ? 'Syncing with Cloud...'
                              : cloudSyncMeta.isLocalOnlyToken
                                ? 'Local Session (Not Linked to Cloud)'
                                : cloudSyncMeta.pending
                                  ? 'Sync Pending — Tap to Upload'
                                  : cloudSyncMeta.lastSyncedAt
                                    ? 'Synced with Cloud'
                                    : 'Cloud Sync Ready'}
                          </span>
                          <span className="text-[10px] text-ink-500 block truncate">
                            {cloudSyncMeta.lastSyncedAt
                              ? `Last synced ${new Date(cloudSyncMeta.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${cloudSyncMeta.persistentStorage === true ? ' • Permanent DB' : ''}`
                              : 'Pull & push XP, streak, coins & lessons'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleManualCloudSync}
                        disabled={isManualSyncing}
                        className="px-3 py-1.5 rounded-lg bg-sanctuary-700 hover:bg-sanctuary-800 text-parchment-50 font-bold text-[11px] flex items-center gap-1.5 shrink-0 disabled:opacity-50 transition"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isManualSyncing ? 'animate-spin' : ''}`} />
                        <span>{isManualSyncing ? 'Syncing' : 'Sync Now'}</span>
                      </button>
                    </div>

                    {manualSyncNotice && (
                      <p className={`text-[11px] font-semibold rounded-lg px-2.5 py-1.5 ${
                        manualSyncNotice.type === 'success'
                          ? 'bg-sanctuary-50 text-sanctuary-800 border border-sanctuary-200'
                          : manualSyncNotice.type === 'warn'
                            ? 'bg-brass-50 text-ink-800 border border-brass-300'
                            : 'bg-wax-50 text-wax-700 border border-wax-500/30'
                      }`}>
                        {manualSyncNotice.text}
                      </p>
                    )}

                    <button
                      onClick={openSyncModal}
                      className="w-full py-2.5 px-4 btn-sanctuary rounded-xl font-bold text-xs flex items-center justify-center gap-2"
                    >
                      <Smartphone className="w-4 h-4 text-brass-200" />
                      <span>Sign In on Another Device / Transfer Code</span>
                      {user.needsPasswordSync && (
                        <span className="px-1.5 py-0.5 bg-brass-400 text-ink-900 rounded text-[9px] font-black uppercase">
                          Sync
                        </span>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Duel, Friend, Report & Block Buttons when viewing another believer (SEC-09) */}
            {isViewingOther && (
              <div className="mt-4 pt-4 border-t border-parchment-200 space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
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
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleReportViewedUser(searchedUser.username)}
                    className="flex-1 py-2 bg-parchment-100 hover:bg-parchment-200 text-ink-600 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5"
                  >
                    <Flag className="w-3.5 h-3.5" /> Report User
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBlockViewedUser(searchedUser.username)}
                    className="flex-1 py-2 bg-wax-50 hover:bg-wax-100 text-wax-700 border border-wax-500/30 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5"
                  >
                    <Ban className="w-3.5 h-3.5" /> Block User
                  </button>
                </div>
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

          {!searchedUser && user && !user.isGuest && blockedUsers.length > 0 && (
            <div className="card-heirloom rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-wax-600" />
                <h3 className="text-xs font-black uppercase tracking-wider text-ink-700">
                  Blocked Users ({blockedUsers.length})
                </h3>
              </div>
              <div className="space-y-1.5">
                {blockedUsers.map((b) => (
                  <div key={b.username} className="flex items-center justify-between bg-parchment-100 rounded-xl px-3 py-2">
                    <span className="text-xs font-bold text-ink-800">@{b.username}</span>
                    <button
                      type="button"
                      onClick={() => handleUnblockUser(b.username)}
                      className="text-[11px] font-bold text-sanctuary-700 hover:underline"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Legal, Privacy & Account Controls (SEC-05, SEC-06) */}
          {!searchedUser && user && (
            <div className="card-heirloom rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-sanctuary-700" />
                <h3 className="text-xs font-black uppercase tracking-wider text-ink-700">
                  Privacy, Terms &amp; Account
                </h3>
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-bold text-sanctuary-700">
                <button
                  type="button"
                  onClick={() => openExternalUrl(api.getLegalUrl('/privacy'))}
                  className="underline"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => openExternalUrl(api.getLegalUrl('/terms'))}
                  className="underline"
                >
                  Terms of Service
                </button>
                <button
                  type="button"
                  onClick={() => openExternalUrl(api.getLegalUrl('/delete-account'))}
                  className="underline"
                >
                  Web Data Deletion
                </button>
              </div>

              <div className="pt-2 border-t border-parchment-200 flex flex-col gap-2">
                <button
                  onClick={onLogout}
                  className="w-full py-3 bg-parchment-200 hover:bg-parchment-300 text-ink-900 font-extrabold rounded-xl text-xs flex items-center justify-center gap-2 transition"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
                {!user.isGuest && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeletePassword('');
                      setDeleteConfirmText('');
                      setDeleteError(null);
                      setIsDeleteModalOpen(true);
                    }}
                    className="w-full py-2.5 bg-wax-50 hover:bg-wax-100 text-wax-700 border border-wax-500/35 font-extrabold rounded-xl text-xs flex items-center justify-center gap-2 transition"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Account &amp; All Data
                  </button>
                )}
              </div>
            </div>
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

      {/* Cross-Device Cloud Sync & 6-Digit Sign-In Code Modal */}
      {isSyncModalOpen && user && !user.isGuest && (
        <div className="fixed inset-0 z-50 bg-ink-900/65 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#FFFDF8] w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border border-parchment-300 animate-in zoom-in-95">
            <div className="bg-sanctuary-900 text-parchment-50 p-5 relative">
              <button
                type="button"
                onClick={() => setIsSyncModalOpen(false)}
                aria-label="Close"
                className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-white/10 text-parchment-100/80"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sanctuary-700 border border-brass-400 text-brass-200 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-display font-bold leading-tight">Sign In on Another Device</h3>
                  <p className="text-[11px] text-sanctuary-200">Account: @{user.username}</p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {syncError && (
                <div className="p-3 bg-wax-50 border border-wax-500/30 text-wax-700 text-xs rounded-xl font-semibold">
                  {syncError}
                </div>
              )}

              {syncSlowNotice && syncLoading && (
                <div className="p-3 bg-brass-50 border border-brass-400/50 text-ink-800 text-xs rounded-xl font-medium">
                  Waking up the cloud server — this can take a few seconds...
                </div>
              )}

              {!transferResult ? (
                <form onSubmit={handleGenerateTransferCode} className="space-y-4">
                  <p className="text-xs text-ink-700 leading-relaxed">
                    Verify your password to sync your latest progress to the cloud and generate an <strong>8-character single-use transfer code</strong> valid for 10 minutes.
                  </p>

                  <div>
                    <label htmlFor="hidin-sync-curpw" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                      Current Password
                    </label>
                    <input
                      id="hidin-sync-curpw"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={syncCurrentPassword}
                      onChange={(e) => setSyncCurrentPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={syncLoading}
                    className="w-full py-3 rounded-2xl btn-brass font-black text-sm shadow-md disabled:opacity-50 transition"
                  >
                    {syncLoading ? 'Syncing Progress...' : 'Sync Now & Get Transfer Code'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="p-3 bg-sanctuary-50 border border-sanctuary-200 rounded-xl text-xs text-sanctuary-900 font-semibold">
                    ✓ Your progress is synced to the cloud!
                  </div>

                  <div className="p-4 bg-brass-50 border-2 border-brass-400 rounded-2xl text-center space-y-2">
                    <span className="block text-[10px] font-black uppercase tracking-widest text-ink-600">
                      Single-Use Sign-In Code
                    </span>
                    <div className="text-2xl font-mono font-black tracking-[0.2em] text-ink-900 select-all">
                      {transferResult.code}
                    </div>
                    <p className="text-[10px] text-ink-600 font-semibold">
                      Valid for {transferResult.expiresInMinutes || 10} minutes • Single use
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyTransferCode}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sanctuary-700 text-parchment-50 text-xs font-bold hover:bg-sanctuary-800 transition"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'Copied!' : 'Copy Code'}</span>
                    </button>
                  </div>

                  <div className="p-3 bg-parchment-100 rounded-xl text-[11px] text-ink-700 leading-relaxed space-y-1">
                    <p className="font-bold text-ink-900">On your other device:</p>
                    <p>1. Open Hid In &rarr; tap <strong>I Already Have An Account</strong></p>
                    <p>2. Tap <strong>Sign in with 6-Digit Code from Phone</strong></p>
                    <p>3. Enter <strong>{user.username}</strong> and code <strong>{transferResult.code}</strong></p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsSyncModalOpen(false)}
                    className="w-full py-2.5 rounded-xl bg-parchment-200 hover:bg-parchment-300 text-ink-900 font-bold text-xs"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* SEC-05: Permanent In-App Account Deletion Modal */}
      {isDeleteModalOpen && user && !user.isGuest && (
        <div className="fixed inset-0 z-50 bg-ink-900/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#FFFDF8] w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border border-wax-500/40">
            <div className="bg-wax-700 text-parchment-50 p-5 relative">
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(false)}
                aria-label="Close"
                className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2.5">
                <Trash2 className="w-5 h-5" />
                <h3 className="text-lg font-display font-bold">Delete Account</h3>
              </div>
              <p className="text-[11px] text-parchment-100/90 mt-1">
                Permanently erases @{user.username} and all progress, courses, duels, and submissions.
              </p>
            </div>

            <form onSubmit={handleConfirmDeleteAccount} className="p-5 space-y-3.5">
              {deleteError && (
                <div className="p-3 bg-wax-50 border border-wax-500/30 text-wax-700 text-xs rounded-xl font-semibold">
                  {deleteError}
                </div>
              )}

              <div>
                <label htmlFor="hidin-del-pw" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Current Password
                </label>
                <input
                  id="hidin-del-pw"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm"
                />
              </div>

              <div>
                <label htmlFor="hidin-del-confirm" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Type DELETE to confirm
                </label>
                <input
                  id="hidin-del-confirm"
                  type="text"
                  required
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full px-3 py-2 bg-white text-ink-900 font-mono font-bold border-2 border-parchment-300 rounded-xl text-sm"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-parchment-200 text-ink-800 font-bold text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleteLoading || deleteConfirmText.trim() !== 'DELETE'}
                  className="flex-1 py-2.5 rounded-xl bg-wax-700 hover:bg-wax-800 text-white font-black text-xs disabled:opacity-50"
                >
                  {deleteLoading ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
