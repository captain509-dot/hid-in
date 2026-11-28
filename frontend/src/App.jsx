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
import { Swords } from 'lucide-react';
import { api } from './api';

export default function App() {
  const [activeTab, setActiveTab] = useState('journey');
  const [user, setUser] = useState(null);
  const [isInitialized, setIsInitialized] = useState(false);

  const [activeLesson, setActiveLesson] = useState(null);
  const [activeDuelId, setActiveDuelId] = useState(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [incomingChallenges, setIncomingChallenges] = useState([]);
  const [readyChallenges, setReadyChallenges] = useState([]);
  const [declinedNotices, setDeclinedNotices] = useState([]);
  const [completedNotices, setCompletedNotices] = useState([]);
  const [inviteToast, setInviteToast] = useState(null);
  const [weakCount, setWeakCount] = useState(0);
  const [curriculumVersion, setCurriculumVersion] = useState(0);

  // Persistent login: Reads permanent local auth session on startup
  useEffect(() => {
    const cachedUser = api.getUser();
    if (cachedUser) {
      setUser(cachedUser);
      // Silently refresh server profile if online
      api.getMe().then(fresh => {
        if (fresh) setUser(fresh);
      });
      api.getReviewDeck().then(deck => {
        if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
      });
    }
    setIsInitialized(true);
  }, []);

  // Pull Notifications Engine: Poll for incoming 1v1 challenges and duel status updates every 5s
  useEffect(() => {
    if (!user || !user.username) return;

    const pullNotifications = async () => {
      try {
        const allChallenges = await api.getChallenges(user.username);
        const uname = user.username?.toLowerCase();

        // 1. Incoming invites waiting for this user to accept/decline
        const pending = allChallenges.filter(
          c => (c.status === 'pending_acceptance' || c.status === 'pending') &&
               c.opponent_username?.toLowerCase() === uname
        );

        // 2. Ready duels where user can play their turn
        const ready = allChallenges.filter(c => {
          if (c.status !== 'ready') return false;
          const isChallenger = c.challenger_username?.toLowerCase() === uname;
          const isOpponent = c.opponent_username?.toLowerCase() === uname;
          if (isChallenger && (c.challenger_score === null || c.challenger_score === undefined)) return true;
          if (isOpponent && (c.opponent_score === null || c.opponent_score === undefined)) return true;
          return false;
        });

        // 3. Declined notices for challenger
        const declined = allChallenges.filter(
          c => c.status === 'declined' && c.challenger_username?.toLowerCase() === uname
        );

        // 4. Completed notices
        const completed = allChallenges.filter(
          c => c.status === 'completed' &&
               (c.challenger_username?.toLowerCase() === uname || c.opponent_username?.toLowerCase() === uname)
        );

        setIncomingChallenges(pending);
        setReadyChallenges(ready);
        setDeclinedNotices(declined);
        setCompletedNotices(completed);

        // Toast new alerts only once per challenge state (using sessionStorage)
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
    const timer = setInterval(pullNotifications, 5000); // 5s pull interval
    return () => clearInterval(timer);
  }, [user]);

  const handleAuthSuccess = (freshUser) => {
    setUser(freshUser);
    setIsAuthOpen(false);
    api.getReviewDeck().then(deck => {
      if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
    });
  };

  const handleLogout = () => {
    api.logout();
    setUser(null);
    setActiveTab('journey');
  };

  const handleStartLesson = (lesson) => {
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

      // Launch duel directly
      handleStartDuelLesson({
        id: `challenge-${invite.id}`,
        title: `1v1 Duel vs ${invite.challenger_username}`,
        verses: invite.verses && invite.verses.length > 0 ? invite.verses : null
      }, invite.id);
    } catch (err) {
      alert(err.message || 'Error accepting challenge');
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
      try {
        const score = typeof duelResult?.accuracy === 'number' ? duelResult.accuracy : (duelResult?.score ?? 100);
        const timeSeconds = typeof duelResult?.timeSeconds === 'number' ? duelResult.timeSeconds : 30;
        await api.completeChallenge(activeDuelId, score, timeSeconds);
      } catch (err) {
        console.error('Error completing challenge:', err);
      }
      setActiveDuelId(null);
    }

    setActiveLesson(null);
    setCurriculumVersion(prev => prev + 1); // Refresh journey progress rings immediately
    // Refresh user stats
    api.getMe().then(fresh => {
      if (fresh) setUser(fresh);
    });
    api.getReviewDeck().then(deck => {
      if (deck && deck.weakVerses) setWeakCount(deck.weakVerses.length);
    });
  };

  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 bg-yellow-400 text-slate-900 rounded-2xl flex items-center justify-center mx-auto text-2xl font-black animate-pulse">
            ✝
          </div>
          <p className="text-xs font-bold tracking-wider uppercase text-slate-400">Hid In</p>
        </div>
      </div>
    );
  }

  // If user is not yet logged in / registered, start directly with the Registration / Sign In screen!
  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-900 via-slate-900 to-slate-950 text-white flex flex-col justify-between p-6 max-w-md mx-auto">
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-5">
          <div className="w-20 h-20 rounded-3xl bg-yellow-400 text-slate-950 flex items-center justify-center text-4xl font-black shadow-xl border-4 border-yellow-300">
            ✝
          </div>

          <div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight">
              Hid In
            </h1>
            <p className="text-xs uppercase font-extrabold text-yellow-400 tracking-widest mt-1">
              King James Version • Scripture Memory
            </p>
          </div>

          <p className="text-xs sm:text-sm text-slate-300 max-w-xs leading-relaxed font-serif italic">
            "Thy word have I hid in mine heart, that I might not sin against God."
            <span className="block not-italic font-sans text-slate-400 font-bold mt-1 text-[11px]">
              — Psalm 119:11 (KJV)
            </span>
          </p>
        </div>

        <div className="space-y-3 pt-6">
          <button
            onClick={() => setIsAuthOpen(true)}
            className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black rounded-2xl text-sm uppercase tracking-wider btn-3d shadow-lg"
          >
            Create Your Account
          </button>

          <button
            onClick={() => setIsAuthOpen(true)}
            className="w-full py-3.5 bg-white/10 hover:bg-white/20 text-white font-extrabold rounded-2xl text-sm border border-white/20 transition"
          >
            I Already Have An Account
          </button>

          <button
            onClick={() => {
              // Quick guest start: registers local profile without forcing input
              api.login('Soulwinner', 'guest123').then(res => {
                setUser(res.user);
              });
            }}
            className="w-full py-2 text-slate-400 hover:text-white text-xs font-semibold"
          >
            Continue as Guest &rarr;
          </button>
        </div>

        {/* Auth Modal */}
        <AuthModal
          isOpen={isAuthOpen}
          onClose={() => setIsAuthOpen(false)}
          onAuthSuccess={handleAuthSuccess}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf7ef] flex flex-col font-sans">
      {/* Top Navbar */}
      <Navbar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        pendingNotificationCount={incomingChallenges.length + readyChallenges.length + declinedNotices.length}
      />

      {/* Floating Incoming Challenge / Ready / Declined Pull Notification Toast */}
      {inviteToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-11/12 max-w-md bg-slate-900 text-white p-3.5 rounded-2xl shadow-2xl border-2 border-yellow-400 flex items-center justify-between gap-3 animate-in slide-in-from-top-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black shrink-0 ${
              inviteToast.type === 'ready' 
                ? 'bg-emerald-400 text-slate-950 animate-pulse' 
                : inviteToast.type === 'declined'
                ? 'bg-rose-500 text-white'
                : 'bg-yellow-400 text-slate-950'
            }`}>
              {inviteToast.type === 'ready' ? '⚡' : inviteToast.type === 'declined' ? '✕' : '⚔️'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black leading-tight truncate">{inviteToast.title}</p>
              <p className="text-[10px] text-slate-300 truncate">{inviteToast.message}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {inviteToast.type === 'invite' && (
              <>
                <button
                  onClick={() => handleAcceptInvite(inviteToast.challenge)}
                  className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs rounded-xl shadow-sm transition active:scale-95"
                >
                  Accept
                </button>
                <button
                  onClick={() => handleDeclineInvite(inviteToast.id)}
                  className="px-2 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl"
                >
                  Decline
                </button>
              </>
            )}

            {inviteToast.type === 'ready' && (
              <button
                onClick={() => handlePlayReadyDuel(inviteToast.challenge)}
                className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs rounded-xl shadow-sm transition active:scale-95 flex items-center gap-1"
              >
                Play Now
              </button>
            )}

            {inviteToast.type === 'declined' && (
              <button
                onClick={handleOpenDuelTab}
                className="px-3 py-1.5 bg-yellow-400 hover:bg-yellow-500 text-slate-950 font-black text-xs rounded-xl shadow-sm"
              >
                Duel Tab
              </button>
            )}

            <button
              onClick={() => setInviteToast(null)}
              className="p-1.5 text-slate-400 hover:text-white text-xs"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Content */}
      <main className="flex-1 max-w-xl mx-auto w-full px-4 pt-4">
        {activeTab === 'journey' && (
          <JourneyView
            key={`journey-${curriculumVersion}`}
            user={user}
            onStartLesson={handleStartLesson}
            onOpenReview={() => setActiveTab('review')}
            curriculumVersion={curriculumVersion}
          />
        )}

        {activeTab === 'witness' && (
          <ResponseView
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        )}

        {activeTab === 'duel' && (
          <HeadToHeadView
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
            onStartDuelLesson={handleStartDuelLesson}
          />
        )}

        {activeTab === 'review' && (
          <ReviewDeckView
            user={user}
            onStartReview={handleStartLesson}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            user={user}
            onLogout={handleLogout}
            onOpenAuth={() => setIsAuthOpen(true)}
            onStartDuelLesson={handleStartDuelLesson}
          />
        )}
      </main>

      {/* Duolingo Style Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        weakCount={weakCount}
      />

      {/* Active Challenge / Lesson Runner Overlay */}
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

      {/* Notifications Modal */}
      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        pendingInvites={incomingChallenges}
        readyDuels={readyChallenges}
        declinedNotices={declinedNotices}
        completedNotices={completedNotices}
        onAccept={handleAcceptInvite}
        onDecline={handleDeclineInvite}
        onPlayReady={handlePlayReadyDuel}
        onOpenDuelTab={handleOpenDuelTab}
      />

      {/* Login & Register Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
