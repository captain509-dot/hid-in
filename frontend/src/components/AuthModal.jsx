import React, { useState, useEffect, useRef } from 'react';
import { X, Lock, User, Mail, Eye, EyeOff, Smartphone } from 'lucide-react';
import { api } from '../api';
import { openExternalUrl } from '../utils/nativeBridge';

export default function AuthModal({ isOpen, initialMode = 'login', onClose, onAuthSuccess }) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'register' | 'forgot' | 'transfer'
  const [username, setUsername] = useState('');
  const [contact, setContact] = useState(''); // email or phone
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [transferCode, setTransferCode] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState([]);

  const [loading, setLoading] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);
  const [error, setError] = useState(null);
  const [errorCode, setErrorCode] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const slowTimerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const nextMode =
      initialMode === 'register' || initialMode === 'forgot' || initialMode === 'transfer'
        ? initialMode
        : 'login';
    setMode(nextMode);
    setError(null);
    setErrorCode(null);
    setSuccessMsg(null);
    setResetRequested(false);
    setTransferCode('');
    setShowPassword(false);
    setSlowNotice(false);

    // Pre-warm the cloud backend while the user types
    api.wakeServer();

    const accounts = api.getSavedAccounts();
    setSavedAccounts(accounts);

    if (nextMode === 'login') {
      const lastUser = api.getLastUsername();
      if (lastUser) {
        setUsername(lastUser);
      }
    } else if (nextMode === 'register') {
      setUsername('');
      setContact('');
      setPassword('');
    }
  }, [isOpen, initialMode]);

  useEffect(() => {
    return () => {
      if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const resetForm = () => {
    setError(null);
    setErrorCode(null);
    setSuccessMsg(null);
    setResetRequested(false);
    setSlowNotice(false);
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    resetForm();
    setPassword('');
    if ((nextMode === 'login' || nextMode === 'transfer') && !username) {
      const lastUser = api.getLastUsername();
      if (lastUser) setUsername(lastUser);
    }
  };

  const startLoading = () => {
    setLoading(true);
    setSlowNotice(false);
    if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
    slowTimerRef.current = setTimeout(() => {
      setSlowNotice(true);
    }, 3500);
  };

  const stopLoading = () => {
    setLoading(false);
    setSlowNotice(false);
    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError(null);
    startLoading();
    try {
      const data = await api.register(username, contact, password);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not create account.');
    } finally {
      stopLoading();
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    startLoading();
    try {
      const data = await api.login(username, password);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not sign in.');
      setErrorCode(err.code || null);
    } finally {
      stopLoading();
    }
  };

  const handleClaimTransfer = async (e) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    startLoading();
    try {
      const data = await api.claimDeviceTransfer(username, transferCode);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not sign in with that code.');
    } finally {
      stopLoading();
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setError(null);
    startLoading();
    try {
      const res = await api.forgotPassword(contact);
      setSuccessMsg(
        res.message || 'If an account matches that email address, a verification reset code has been sent.'
      );
      setResetRequested(true);
    } catch (err) {
      setError(err.message || 'Could not send reset code.');
    } finally {
      stopLoading();
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError(null);
    startLoading();
    try {
      const res = await api.resetPassword(contact, resetCode, newPassword);
      setSuccessMsg(res.message);
      setTimeout(() => {
        switchMode('login');
      }, 1500);
    } catch (err) {
      setError(err.message || 'Could not reset password.');
    } finally {
      stopLoading();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-center items-center p-4 animate-in fade-in">
      <div className="bg-[#FFFDF8] w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border border-parchment-300">
        {/* Header */}
        <div className="bg-sanctuary-900 text-parchment-50 p-5 text-center relative">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-white/10 text-parchment-100/80"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="w-12 h-12 bg-sanctuary-700 border-2 border-brass-400 text-brass-200 rounded-2xl flex items-center justify-center mx-auto mb-2 text-xl font-display font-bold shadow-md">
            ✝
          </div>
          <h2 className="text-xl font-display font-bold">
            {mode === 'login' && 'Welcome Back'}
            {mode === 'register' && 'Create Your Account'}
            {mode === 'forgot' && 'Reset Password'}
            {mode === 'transfer' && 'Sign In from Phone'}
          </h2>
          <p className="text-xs text-sanctuary-200 mt-1">
            {mode === 'login' && 'Sign in to restore your streaks, XP & progress'}
            {mode === 'register' && 'Create your unique Hid In profile'}
            {mode === 'forgot' && 'Enter your registered email address'}
            {mode === 'transfer' && 'Enter the 8-Character Transfer Code from Profile on your signed-in device'}
          </p>

          {/* Clear Mode Switcher (Sign In / Create Account) */}
          {mode !== 'forgot' && mode !== 'transfer' && (
            <div className="mt-4 grid grid-cols-2 bg-sanctuary-800/90 p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-1.5 rounded-lg text-xs font-extrabold transition ${
                  mode === 'login'
                    ? 'bg-brass-400 text-ink-900 shadow-sm'
                    : 'text-parchment-200 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`py-1.5 rounded-lg text-xs font-extrabold transition ${
                  mode === 'register'
                    ? 'bg-brass-400 text-ink-900 shadow-sm'
                    : 'text-parchment-200 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 bg-wax-50 border border-wax-500/30 text-wax-700 text-xs rounded-xl font-semibold space-y-2">
              <p>{error}</p>
              {mode === 'login' && (errorCode === 'USER_NOT_FOUND' || errorCode === 'NEEDS_PASSWORD_SYNC') && (
                <button
                  type="button"
                  onClick={() => switchMode('transfer')}
                  className="w-full py-2 px-3 rounded-lg bg-sanctuary-700 text-parchment-50 font-extrabold text-xs flex items-center justify-center gap-1.5 hover:bg-sanctuary-800 transition"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Use 8-Character Transfer Code &rarr;</span>
                </button>
              )}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 bg-sanctuary-50 border border-sanctuary-200 text-sanctuary-800 text-xs rounded-xl font-semibold">
              {successMsg}
            </div>
          )}

          {slowNotice && loading && (
            <div className="mb-4 p-3 bg-brass-50 border border-brass-400/50 text-ink-800 text-xs rounded-xl font-medium">
              Connecting to server...
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4" autoComplete="on">
              {savedAccounts.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold text-ink-600 uppercase tracking-wider mb-1.5">
                    Saved on this device
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {savedAccounts.map((acc) => {
                      const isSelected = username.trim().toLowerCase() === acc.username.toLowerCase();
                      return (
                        <button
                          key={acc.username}
                          type="button"
                          onClick={() => {
                            setUsername(acc.username);
                            setError(null);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                            isSelected
                              ? 'bg-sanctuary-700 text-parchment-50 border-sanctuary-700'
                              : 'bg-parchment-100 text-ink-800 border-parchment-300 hover:bg-parchment-200'
                          }`}
                        >
                          {acc.username}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="hidin-login-username" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Username or Email
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-ink-400" />
                  <input
                    id="hidin-login-username"
                    name="username"
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. BrotherTimothy"
                    className="w-full pl-9 pr-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="hidin-login-password" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-3 text-ink-400" />
                  <input
                    id="hidin-login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-10 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2.5 p-1 text-ink-400 hover:text-ink-800"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs text-sanctuary-700 font-semibold hover:underline"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-2xl bg-sanctuary-700 text-parchment-50 font-extrabold text-sm shadow-md hover:bg-sanctuary-800 disabled:opacity-50 transition"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('transfer')}
                className="w-full py-2.5 px-3 rounded-xl bg-parchment-100 hover:bg-parchment-200 border border-parchment-300 text-sanctuary-800 font-bold text-xs flex items-center justify-center gap-1.5 transition"
              >
                <Smartphone className="w-3.5 h-3.5 text-sanctuary-700" />
                <span>Sign in with 8-Character Transfer Code</span>
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-xs text-ink-600"
                >
                  Don't have an account? <span className="font-bold text-sanctuary-700">Create one</span>
                </button>
              </div>
            </form>
          )}

          {/* CROSS-DEVICE 8-CHARACTER TRANSFER CODE SIGN-IN FORM */}
          {mode === 'transfer' && (
            <form onSubmit={handleClaimTransfer} className="space-y-3.5">
              <div className="p-3 bg-brass-50 border border-brass-300/70 rounded-xl text-[11px] text-ink-800 leading-relaxed">
                On your signed-in device, open <strong>Profile</strong> &rarr; tap <strong>Sign In on Another Device</strong> to sync your progress and generate an <strong>8-Character Transfer Code</strong>.
              </div>

              <div>
                <label htmlFor="hidin-transfer-username" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-ink-400" />
                  <input
                    id="hidin-transfer-username"
                    name="username"
                    type="text"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. BrotherTimothy"
                    className="w-full pl-9 pr-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="hidin-transfer-code" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  8-Character Transfer Code
                </label>
                <input
                  id="hidin-transfer-code"
                  name="one-time-code"
                  type="text"
                  required
                  maxLength={12}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  value={transferCode}
                  onChange={(e) => setTransferCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                  placeholder="ABCD-2345"
                  className="w-full px-3 py-2.5 bg-white text-ink-900 font-mono font-black text-center text-lg tracking-[0.2em] border-2 border-parchment-300 rounded-xl focus:border-sanctuary-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-2xl btn-brass font-black text-sm shadow-md disabled:opacity-50 transition"
              >
                {loading ? 'Syncing & Signing In...' : 'Sign In & Sync Progress'}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs text-ink-600 hover:underline"
                >
                  Back to Password Sign In
                </button>
              </div>
            </form>
          )}

          {/* REGISTER FORM */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5" autoComplete="on">
              <div>
                <label htmlFor="hidin-reg-username" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Unique Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-ink-400" />
                  <input
                    id="hidin-reg-username"
                    name="username"
                    type="text"
                    required
                    minLength={3}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose a unique username (3+ chars)"
                    className="w-full pl-9 pr-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                  />
                </div>
                <p className="text-[10px] text-ink-600 font-medium mt-1">Friends will use this to challenge you</p>
              </div>

              <div>
                <label htmlFor="hidin-reg-contact" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-3 text-ink-400" />
                  <input
                    id="hidin-reg-contact"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="name@email.com"
                    className="w-full pl-9 pr-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="hidin-reg-password" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-3 text-ink-400" />
                  <input
                    id="hidin-reg-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={72}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full pl-9 pr-10 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2.5 p-1 text-ink-400 hover:text-ink-800"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-2xl btn-brass font-black text-sm shadow-md disabled:opacity-50 transition"
              >
                {loading ? 'Creating Account...' : 'Create Account'}
              </button>

              <p className="text-[10px] text-center text-ink-500 leading-snug">
                By creating an account, you confirm you are 13+ and agree to our{' '}
                <button
                  type="button"
                  onClick={() => openExternalUrl(api.getLegalUrl('/terms'))}
                  className="text-sanctuary-700 font-bold underline"
                >
                  Terms
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => openExternalUrl(api.getLegalUrl('/privacy'))}
                  className="text-sanctuary-700 font-bold underline"
                >
                  Privacy Policy
                </button>.
              </p>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs text-ink-600"
                >
                  Already have an account? <span className="font-bold text-sanctuary-700">Sign In</span>
                </button>
              </div>
            </form>
          )}

          {/* FORGOT PASSWORD FORM (SEC-02: out-of-band OTP only, never displayed in response) */}
          {mode === 'forgot' && (
            <div className="space-y-4">
              {!resetRequested ? (
                <form onSubmit={handleForgotPassword} className="space-y-3">
                  <div>
                    <label htmlFor="hidin-forgot-contact" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                      Email Address
                    </label>
                    <input
                      id="hidin-forgot-contact"
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder="name@email.com"
                      className="w-full px-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-sanctuary-700 text-parchment-50 font-bold text-sm shadow hover:bg-sanctuary-800 disabled:opacity-50"
                  >
                    {loading ? 'Sending...' : 'Send Reset Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-3">
                  <div className="p-3 bg-brass-50 rounded-xl border border-brass-400/50 text-xs text-ink-900">
                    <p className="font-bold">Check your email inbox</p>
                    <p className="text-[11px] text-ink-700 mt-0.5">
                      Enter the verification code sent to your registered email address below.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="hidin-reset-email" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                      Email Address
                    </label>
                    <input
                      id="hidin-reset-email"
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder="name@email.com"
                      className="w-full px-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none mb-3"
                    />
                    <label htmlFor="hidin-reset-code" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                      Verification Code
                    </label>
                    <input
                      id="hidin-reset-code"
                      name="one-time-code"
                      type="text"
                      required
                      autoComplete="one-time-code"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="Enter verification code"
                      className="w-full px-3 py-2 bg-white text-ink-900 font-mono font-bold text-center tracking-widest border-2 border-parchment-300 rounded-xl text-sm focus:border-sanctuary-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="hidin-new-password" className="block text-xs font-bold text-ink-800 uppercase mb-1">
                      New Password
                    </label>
                    <input
                      id="hidin-new-password"
                      name="new-password"
                      type="password"
                      required
                      minLength={8}
                      maxLength={72}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (min 8 chars)"
                      className="w-full px-3 py-2 bg-white text-ink-900 font-bold border-2 border-parchment-300 rounded-xl text-sm placeholder:text-ink-400 placeholder:font-normal focus:bg-white focus:border-sanctuary-600 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-sanctuary-700 text-parchment-50 font-bold text-sm shadow hover:bg-sanctuary-800 disabled:opacity-50"
                  >
                    {loading ? 'Updating...' : 'Confirm New Password'}
                  </button>
                </form>
              )}

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs text-ink-600 hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
