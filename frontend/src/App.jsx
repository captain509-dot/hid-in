import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import BottomNav from './components/BottomNav';
import JourneyView from './components/JourneyView';
import ResponseView from './components/ResponseView';
import ReviewDeckView from './components/ReviewDeckView';
import HeadToHeadView from './components/HeadToHeadView';
import ProfileView from './components/ProfileView';
import LessonEngine from './components/LessonEngine';
import AuthModal from './components/AuthModal';
import NotificationsModal from './components/NotificationsModal';
import StreakShopModal from './components/StreakShopModal';
import IosInstallBanner from './components/IosInstallBanner';
import ToastHost from './components/ToastHost';
import { Flame, Coins } from 'lucide-react';
import { api } from './api';
import { showToast } from './utils/toast';
import { initNativeBridge } from './utils/nativeBridge';
import { STREAK_KEEP_COST } from './utils/rewards';

export default function App() {
  const [activeTab, setActiveTab] = useState('journey');
  const [user, setUser] = useState(null);
  const [isInitialized, setIsInitialized] = useState(false);

  const [activeLesson, setActiveLesson] = useState(null);
  const [activeDuelId, setActiveDuelId] = useState(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState('login');
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isStreakShopOpen, setIsStreakShopOpen] = useState(false);
  const [incomingChallenges, setIncomingChallenges] = useState([]);
  const [readyChallenges, setReadyChallenges] = useState([]);
  const [declinedNotices, setDeclinedNotices] = useState([]);
  const [completedNotices, setCompletedNotices] = useState([]);
  const [inviteToast, setInviteToast] = useState(null);
  const [weakCount, setWeakCount] = useState(0);
  const [curriculumVersion, setCurriculumVersion] = useState(0);
  const [duelVersion, setDuelVersion] = useState(0);

  useEffect(() => {
    let cleanupNative = () => {};
    initNativeBridge({
      onBackButton: () => {
        if (activeLesson) {
          setActiveLesson(null);
          setActiveDuelId(null);
          return true;
        }
        if (isNotificationsOpen) {
          setIsNotificationsOpen(false);
          return true;
        }
        if (isStreakShopOpen) {
          setIsStreakShopOpen(false);
          return true;
        }
        if (isAuthOpen) {
          setIsAuthOpen(false);
          return true;
        }
        if (activeTab !== 'journey') {
          setActiveTab('journey');
          return true;
        }
        return false;
      }
    }).then((fn) => {
      cleanupNative = fn || (() => {});
    });
    return () => cleanupNative();
  }, [activeLesson, isNotificationsOpen, isStreakShopOpen, isAuthOpen, activeTab]);

  useEffect(() => {
    const cachedUser = api.syncStreak() || api.getUser();
    let lastCloudSyncAt = 0;

    const runCloudSync = async ({ force = false } = {}) => {
      if (!api.getToken()) return;
      const cooldown = api.hasPendingCloudSync() ? 10000 : 25000;
      if (!force && Date.now() - lastCloudSyncAt < cooldown) return;
      lastCloudSyncAt = Date.now();

      try {
        const res = await api.syncWithCloud({ forcePush: false, retries: force ? 2 : 1 });
        if (res?.user) {
          setUser(prev => {
            if (!prev) return res.user;
            if (prev.username?.toLowerCase() !== res.user.username?.toLowerCase()) return prev;
            return res.user;
          });
          if (res.pulledUpdates) {
            setCurriculumVersion(v => v + 1);
            setDuelVersion(v => v + 1);
            api.getReviewDeck().then(deck => {
              if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
            });
          }
        }
      } catch {}
    };

    // R2-09: Always await Keychain/Keystore token hydration before initial cloud sync
    (async () => {
      await api.initSession();
      api.wakeServer();
      if (cachedUser) {
        setUser(cachedUser);
        runCloudSync({ force: true });
        api.getReviewDeck().then(deck => {
          if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
        });
      }
      setIsInitialized(true);
    })();

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      const refreshed = api.syncStreak();
      if (refreshed) {
        setUser(prev => {
          if (!prev) return refreshed;
          if (prev.streak !== refreshed.streak || prev.last_active_date !== refreshed.last_active_date) {
            return refreshed;
          }
          return prev;
        });
      }
      runCloudSync({ force: false });
    };

    const handleOnline = () => {
      runCloudSync({ force: true });
    };

    const syncInterval = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (api.hasPendingCloudSync() || Date.now() - lastCloudSyncAt > 60000) {
        runCloudSync({ force: false });
      }
    }, 15000);

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleOnline);
    return () => {
      clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!user || !user.username) {
      setIncomingChallenges([]);
      setReadyChallenges([]);
      setDeclinedNotices([]);
      setCompletedNotices([]);
      setInviteToast(null);
      return;
    }

    let cancelled = false;
    const expectedUsername = user.username.toLowerCase();

    const pullNotifications = async () => {
      try {
        const allChallenges = await api.getChallenges(user.username);
        if (cancelled) return;
        const activeNow = api.getUser();
        if (!activeNow?.username || activeNow.username.toLowerCase() !== expectedUsername) return;
        const uname = expectedUsername;

        const pending = allChallenges.filter(
          c => (c.status === 'pending_acceptance' || c.status === 'pending') &&
               c.opponent_username?.toLowerCase() === uname
        );

        const ready = allChallenges.filter(c => {
          if (c.status !== 'ready') return false;
          const isChallenger = c.challenger_username?.toLowerCase() === uname;
          const isOpponent = c.opponent_username?.toLowerCase() === uname;
          if (isChallenger && (c.challenger_score === null || c.challenger_score === undefined)) return true;
          if (isOpponent && (c.opponent_score === null || c.opponent_score === undefined)) return true;
          return false;
        });

        const declined = allChallenges.filter(
          c => c.status === 'declined' && c.challenger_username?.toLowerCase() === uname
        );

        const completed = allChallenges.filter(
          c => c.status === 'completed' &&
               (c.challenger_username?.toLowerCase() === uname || c.opponent_username?.toLowerCase() === uname)
        );

        setIncomingChallenges(pending);
        setReadyChallenges(ready);
        setDeclinedNotices(declined);
        setCompletedNotices(completed);

        if (pending.length > 0) {
          const newest = pending[0];
          const key = `seen_toast_invite_${newest.id}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, 'true');
            setInviteToast({
              id: newest.id,
              type: 'invite',
              title: `${newest.challenger_username} challenged you!`,
              message: '1v1 Scripture Memory Duel',
              challenge: newest
            });
            setTimeout(() => setInviteToast(null), 8000);
          }
        } else if (ready.length > 0) {
          const newest = ready[0];
          const key = `seen_toast_ready_${newest.id}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, 'true');
            const oppName = newest.challenger_username?.toLowerCase() === uname ? newest.opponent_username : newest.challenger_username;
            setInviteToast({
              id: newest.id,
              type: 'ready',
              title: `Ready! Your turn vs ${oppName}`,
              message: 'Opponent finished their round — play now to see who won!',
              challenge: newest
            });
            setTimeout(() => setInviteToast(null), 8000);
          }
        } else if (declined.length > 0) {
          const newest = declined[0];
          const key = `seen_toast_declined_${newest.id}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, 'true');
            setInviteToast({
              id: newest.id,
              type: 'declined',
              title: `${newest.opponent_username} declined your duel`,
              message: 'You can challenge another friend or try again!',
              challenge: newest
            });
            setTimeout(() => setInviteToast(null), 8000);
          }
        }
      } catch (e) {
        console.warn('Pull notification error:', e);
      }
    };

    pullNotifications();
    const timer = setInterval(pullNotifications, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user?.username]);

  const openAuthModal = (mode = 'login') => {
    setAuthInitialMode(mode);
    setIsAuthOpen(true);
  };

  const handleAuthSuccess = (freshUser) => {
    setIncomingChallenges([]);
    setReadyChallenges([]);
    setDeclinedNotices([]);
    setCompletedNotices([]);
    setInviteToast(null);
    setActiveDuelId(null);
    setActiveLesson(null);
    setWeakCount(0);
    setUser(freshUser);
    setCurriculumVersion(prev => prev + 1);
    setDuelVersion(prev => prev + 1);
    setIsAuthOpen(false);
    api.getReviewDeck().then(deck => {
      if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
    });
  };

  const handleLogout = () => {
    api.logout();
    setIncomingChallenges([]);
    setReadyChallenges([]);
    setDeclinedNotices([]);
    setCompletedNotices([]);
    setInviteToast(null);
    setActiveDuelId(null);
    setActiveLesson(null);
    setWeakCount(0);
    setUser(null);
    setCurriculumVersion(prev => prev + 1);
    setDuelVersion(prev => prev + 1);
    setActiveTab('journey');
  };

  const handleStartLesson = (lesson) => {
    setActiveDuelId(null);
    setActiveLesson(lesson);
  };

  const handleStartDuelLesson = (duelLesson, challengeId) => {
    setActiveDuelId(challengeId);
    setActiveLesson(duelLesson);
  };

  const handleAcceptInvite = async (invite) => {
    try {
      await api.respondToChallenge(invite.id, 'accept');
      setIsNotificationsOpen(false);
      setInviteToast(null);
      setIncomingChallenges(prev => prev.filter(p => p.id !== invite.id));

      handleStartDuelLesson({
        id: `challenge-${invite.id}`,
        title: `1v1 Duel vs ${invite.challenger_username}`,
        verses: invite.verses && invite.verses.length > 0 ? invite.verses : null
      }, invite.id);
    } catch (err) {
      showToast(err.message || 'Error accepting challenge', 'error');
    }
  };

  const handleDeclineInvite = async (challengeId) => {
    try {
      await api.respondToChallenge(challengeId, 'decline');
      setIncomingChallenges(prev => prev.filter(p => p.id !== challengeId));
      if (inviteToast?.id === challengeId) setInviteToast(null);
    } catch (err) {
      console.error(err);
    }
  };

  const handlePlayReadyDuel = (challenge) => {
    setIsNotificationsOpen(false);
    setInviteToast(null);
    const isChallenger = challenge.challenger_username?.toLowerCase() === user?.username?.toLowerCase();
    const opponentName = isChallenger ? challenge.opponent_username : challenge.challenger_username;
    handleStartDuelLesson({
      id: `challenge-${challenge.id}`,
      title: `1v1 Duel vs ${opponentName}`,
      verses: challenge.verses && challenge.verses.length > 0 ? challenge.verses : null
    }, challenge.id);
  };

  const handleOpenDuelTab = () => {
    setIsNotificationsOpen(false);
    setInviteToast(null);
    setActiveTab('duel');
  };

  const handleFinishLesson = async (duelResult) => {
    if (activeDuelId) {
      const finishedId = activeDuelId;
      try {
        const score = typeof duelResult?.accuracy === 'number' ? duelResult.accuracy : (duelResult?.score ?? 100);
        const timeSeconds = typeof duelResult?.timeSeconds === 'number' ? duelResult.timeSeconds : 30;
        await api.completeChallenge(finishedId, score, timeSeconds);
      } catch (err) {
        console.error('Error completing challenge:', err);
      }
      setIncomingChallenges(prev => prev.filter(c => c.id !== finishedId));
      setReadyChallenges(prev => prev.filter(c => c.id !== finishedId));
      if (inviteToast?.id === finishedId) setInviteToast(null);
      setActiveDuelId(null);
      setDuelVersion(prev => prev + 1);
    }

    setActiveLesson(null);
    setCurriculumVersion(prev => prev + 1);
    const activeBeforeRefresh = api.syncStreak() || api.getUser();
    if (activeBeforeRefresh) setUser(activeBeforeRefresh);
    api.getMe().then(fresh => {
      if (
        fresh &&
        (!activeBeforeRefresh?.username ||
          fresh.username?.toLowerCase() === activeBeforeRefresh.username.toLowerCase())
      ) {
        setUser(fresh);
      }
    });
    api.getReviewDeck().then(deck => {
      if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
    });
  };

  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-sanctuary-900 flex items-center justify-center text-parchment-50">
        <div className="text-center space-y-2.5">
          <div className="w-14 h-14 bg-sanctuary-700 border-2 border-brass-400 text-brass-200 rounded-2xl flex items-center justify-center mx-auto text-2xl font-display font-bold animate-pulse">
            ✝
          </div>
          <p className="text-xs font-bold tracking-[0.2em] uppercase text-brass-200">Hid In</p>
        </div>
      </div>
    );
  }

  // Heirloom Welcome / Sign-In Screen (R2-22: safe-top & safe-bottom)
  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-sanctuary-900 via-sanctuary-800 to-[#0C1D16] text-parchment-50 flex flex-col justify-between p-6 safe-top safe-bottom max-w-md mx-auto">
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-6">
          <div className="w-20 h-20 rounded-2xl bg-sanctuary-700 border-2 border-brass-400 text-brass-200 flex items-center justify-center text-4xl font-display font-bold shadow-2xl">
            ✝
          </div>

          <div className="space-y-1.5">
            <h1 className="text-4xl font-display font-bold tracking-tight text-parchment-50">
              Hid In
            </h1>
            <div className="w-12 h-0.5 bg-brass-400/70 mx-auto rounded-full" />
            <p className="text-[11px] uppercase font-bold text-brass-200 tracking-[0.22em] pt-1">
              King James Version • Scripture Memory
            </p>
          </div>

          <div className="bg-white/5 border border-brass-400/25 rounded-2xl p-5 max-w-xs">
            <p className="text-sm text-parchment-100 leading-relaxed font-display italic">
              "Thy word have I hid in mine heart, that I might not sin against God."
            </p>
            <span className="block font-sans text-brass-200 font-bold mt-2 text-[11px] tracking-wider uppercase">
              — Psalm 119:11 (KJV)
            </span>
          </div>
        </div>

        <div className="space-y-3 pt-6">
          <IosInstallBanner variant="dark" />
          <button
            onClick={() => openAuthModal('register')}
            className="w-full py-3.5 btn-brass font-black rounded-xl text-sm uppercase tracking-wider shadow-lg"
          >
            Create Your Account
          </button>

          <button
            onClick={() => openAuthModal('login')}
            className="w-full py-3.5 bg-white/10 hover:bg-white/15 text-parchment-50 font-bold rounded-xl text-sm border border-parchment-200/25 transition"
          >
            I Already Have An Account
          </button>

          <button
            onClick={() => {
              const guestUser = api.loginAsGuest();
              if (guestUser) setUser(guestUser);
            }}
            className="w-full py-2 text-sanctuary-200 hover:text-parchment-50 text-xs font-semibold"
          >
            Continue as Guest &rarr;
          </button>
        </div>

        <AuthModal
          isOpen={isAuthOpen}
          initialMode={authInitialMode}
          onClose={() => setIsAuthOpen(false)}
          onAuthSuccess={handleAuthSuccess}
        />
        <ToastHost />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F1E6] flex flex-col font-sans text-ink-900">
      <Navbar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenAuth={() => openAuthModal('login')}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenStreakShop={() => setIsStreakShopOpen(true)}
        pendingNotificationCount={incomingChallenges.length + readyChallenges.length + declinedNotices.length}
      />

      {/* iPhone / iPad Safari "Add to Home Screen" Install Banner */}
      <div className="max-w-xl mx-auto w-full px-4 pt-3 empty:hidden">
        <IosInstallBanner variant="light" />
      </div>

      {/* Streak Expired Recovery Banner (Spend 100 Coins to Restore Streak) */}
      {user && (user.lost_streak || 0) > 0 && (user.streak || 0) === 0 && (
        <div className="max-w-xl mx-auto w-full px-4 pt-3">
          <div className="p-3 bg-brass-50 border border-brass-400 rounded-xl shadow-sm flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-wax-600 text-parchment-50 flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5 fill-current" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black text-ink-900 leading-tight">
                  Restore your {user.lost_streak}-day streak
                </p>
                <p className="text-[11px] text-ink-600 leading-tight mt-0.5">
                  Spend {STREAK_KEEP_COST} Coins to bring your streak back.
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsStreakShopOpen(true)}
              className="px-3 py-2 btn-brass font-black text-xs rounded-lg shrink-0 flex items-center gap-1"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>{STREAK_KEEP_COST}</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Challenge Notification Toast */}
      {inviteToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-11/12 max-w-md bg-sanctuary-900 text-parchment-50 p-3.5 rounded-xl shadow-2xl border border-brass-400 flex items-center justify-between gap-3 animate-in slide-in-from-top-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-sm font-black shrink-0 ${
              inviteToast.type === 'ready'
                ? 'bg-brass-400 text-ink-900 animate-pulse'
                : inviteToast.type === 'declined'
                ? 'bg-wax-600 text-white'
                : 'bg-brass-400 text-ink-900'
            }`}>
              {inviteToast.type === 'ready' ? '⚡' : inviteToast.type === 'declined' ? '✕' : '⚔️'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black leading-tight truncate">{inviteToast.title}</p>
              <p className="text-[10px] text-sanctuary-200 truncate">{inviteToast.message}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {inviteToast.type === 'invite' && (
              <>
                <button
                  onClick={() => handleAcceptInvite(inviteToast.challenge)}
                  className="px-3 py-1.5 bg-brass-400 hover:bg-brass-500 text-ink-900 font-black text-xs rounded-lg shadow-sm transition active:scale-95"
                >
                  Accept
                </button>
                <button
                  onClick={() => handleDeclineInvite(inviteToast.id)}
                  className="px-2 py-1.5 bg-sanctuary-800 hover:bg-sanctuary-700 text-parchment-200 font-bold text-xs rounded-lg"
                >
                  Decline
                </button>
              </>
            )}

            {inviteToast.type === 'ready' && (
              <button
                onClick={() => handlePlayReadyDuel(inviteToast.challenge)}
                className="px-3 py-1.5 bg-brass-400 hover:bg-brass-500 text-ink-900 font-black text-xs rounded-lg shadow-sm transition active:scale-95"
              >
                Play Now
              </button>
            )}

            {inviteToast.type === 'declined' && (
              <button
                onClick={handleOpenDuelTab}
                className="px-3 py-1.5 bg-brass-400 hover:bg-brass-500 text-ink-900 font-black text-xs rounded-lg shadow-sm"
              >
                Friends Tab
              </button>
            )}

            <button
              onClick={() => setInviteToast(null)}
              className="p-1.5 text-sanctuary-200 hover:text-white text-xs"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-xl mx-auto w-full px-4 pt-4">
        {activeTab === 'journey' && (
          <JourneyView
            key={`journey-${user?.username || 'anon'}-${curriculumVersion}`}
            user={user}
            onStartLesson={handleStartLesson}
            onOpenReview={() => setActiveTab('review')}
            curriculumVersion={curriculumVersion}
          />
        )}

        {activeTab === 'witness' && (
          <ResponseView
            key={`witness-${user?.username || 'anon'}`}
            user={user}
            onOpenAuth={() => openAuthModal('login')}
          />
        )}

        {activeTab === 'duel' && (
          <HeadToHeadView
            key={`duel-${user?.username || 'anon'}`}
            user={user}
            onOpenAuth={() => openAuthModal('login')}
            onStartDuelLesson={handleStartDuelLesson}
            duelVersion={duelVersion}
          />
        )}

        {activeTab === 'review' && (
          <ReviewDeckView
            key={`review-${user?.username || 'anon'}-${curriculumVersion}`}
            user={user}
            onStartReview={handleStartLesson}
            onOpenAuth={() => openAuthModal('login')}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            key={`profile-${user?.username || 'anon'}-${curriculumVersion}`}
            user={user}
            onLogout={handleLogout}
            onOpenAuth={() => openAuthModal('login')}
            onStartDuelLesson={handleStartDuelLesson}
            onOpenStreakShop={() => setIsStreakShopOpen(true)}
            onUserUpdated={(updatedUser, { syncedFromCloud = false } = {}) => {
              if (updatedUser) setUser(updatedUser);
              if (syncedFromCloud) {
                setCurriculumVersion(v => v + 1);
                setDuelVersion(v => v + 1);
                api.getReviewDeck().then(deck => {
                  if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
                });
              }
            }}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        weakCount={weakCount}
      />

      {activeLesson && (
        <LessonEngine
          lesson={activeLesson}
          mode={activeDuelId ? 'duel' : 'lesson'}
          onClose={() => {
            setActiveLesson(null);
            setActiveDuelId(null);
          }}
          onFinish={handleFinishLesson}
        />
      )}

      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        currentUsername={user?.username || ''}
        pendingInvites={incomingChallenges}
        readyDuels={readyChallenges}
        declinedNotices={declinedNotices}
        completedNotices={completedNotices}
        onAccept={handleAcceptInvite}
        onDecline={handleDeclineInvite}
        onPlayReady={handlePlayReadyDuel}
        onOpenDuelTab={handleOpenDuelTab}
      />

      <AuthModal
        isOpen={isAuthOpen}
        initialMode={authInitialMode}
        onClose={() => setIsAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />

      {/* Streak Freeze & Coins Treasury Modal (100 Coins) */}
      <StreakShopModal
        isOpen={isStreakShopOpen}
        onClose={() => setIsStreakShopOpen(false)}
        user={user}
        onUserUpdated={(updatedUser) => {
          setUser(updatedUser);
        }}
      />
      <ToastHost />
    </div>
  );
}
