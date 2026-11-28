import React, { useState } from 'react';
import { X, Lock, User, Phone, Mail, ArrowRight, ShieldCheck, KeyRound } from 'lucide-react';
import { api } from '../api';

export default function AuthModal({ isOpen, onClose, onAuthSuccess }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [username, setUsername] = useState('');
  const [contact, setContact] = useState(''); // email or phone
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [generatedCodeNotice, setGeneratedCodeNotice] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  if (!isOpen) return null;

  const resetForm = () => {
    setError(null);
    setSuccessMsg(null);
    setGeneratedCodeNotice(null);
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await api.register(username, contact, password);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await api.login(username, password);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.forgotPassword(contact);
      setSuccessMsg(res.message);
      if (res.resetCode) {
        setGeneratedCodeNotice(res.resetCode);
        setResetCode(res.resetCode);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.resetPassword(contact, resetCode, newPassword);
      setSuccessMsg(res.message);
      setTimeout(() => {
        setMode('login');
        resetForm();
      }, 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-center items-center p-4 animate-in fade-in">
      <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="bg-baptist-900 text-white p-5 text-center relative">
          <button 
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-white/10 text-white/80"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="w-12 h-12 bg-yellow-400 text-baptist-950 rounded-2xl flex items-center justify-center mx-auto mb-2 text-xl font-black shadow-md">
            ✝
          </div>
          <h2 className="text-xl font-extrabold">
            {mode === 'login' && 'Welcome Back'}
            {mode === 'register' && 'Join the Journey'}
            {mode === 'forgot' && 'Reset Password'}
          </h2>
          <p className="text-xs text-baptist-200 mt-1">
            {mode === 'login' && 'Sign in once to save your streaks & stats'}
            {mode === 'register' && 'Create your unique soulwinner profile'}
            {mode === 'forgot' && 'Enter your email or SMS number'}
          </p>
        </div>

        {/* Content Body */}
        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-medium">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl font-medium">
              {successMsg}
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Username</label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. BrotherTimothy"
                    className="w-full pl-9 pr-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:border-baptist-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:border-baptist-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); resetForm(); }}
                  className="text-xs text-baptist-700 font-semibold hover:underline"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-2xl bg-baptist-700 text-white font-extrabold text-sm btn-3d shadow-md hover:bg-baptist-800 disabled:opacity-50"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => { setMode('register'); resetForm(); }}
                  className="text-xs text-slate-600"
                >
                  Don't have an account? <span className="font-bold text-baptist-700">Create one</span>
                </button>
              </div>
            </form>
          )}

          {/* REGISTER FORM */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Unique Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose a unique username"
                    className="w-full pl-9 pr-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:border-baptist-600 focus:outline-none"
                  />
                </div>
                <p className="text-[10px] text-slate-500 font-medium mt-1">Friends will use this to challenge you</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Email or SMS Phone #
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="name@email.com or 555-123-4567"
                    className="w-full pl-9 pr-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:border-baptist-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full pl-9 pr-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:border-baptist-600 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm btn-3d shadow-md hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? 'Creating Account...' : 'Create Account'}
              </button>

              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => { setMode('login'); resetForm(); }}
                  className="text-xs text-slate-600"
                >
                  Already have an account? <span className="font-bold text-baptist-700">Sign In</span>
                </button>
              </div>
            </form>
          )}

          {/* FORGOT PASSWORD FORM */}
          {mode === 'forgot' && (
            <div className="space-y-4">
              {!generatedCodeNotice ? (
                <form onSubmit={handleForgotPassword} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Enter your Registered Email or SMS
                    </label>
                    <input
                      type="text"
                      required
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder="Email or phone number"
                      className="w-full px-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:bg-white focus:border-baptist-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-baptist-700 text-white font-bold text-sm shadow hover:bg-baptist-800"
                  >
                    Send Reset Code
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-3">
                  <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900">
                    <p className="font-bold">Reset code sent:</p>
                    <p className="text-base font-black tracking-widest mt-0.5">{generatedCodeNotice}</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      6-Digit Code
                    </label>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3 py-2 bg-white text-slate-900 font-mono font-bold text-center tracking-widest border-2 border-slate-300 rounded-xl text-sm focus:border-baptist-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (min 6 chars)"
                      className="w-full px-3 py-2 bg-white text-slate-900 font-bold border-2 border-slate-300 rounded-xl text-sm placeholder:text-slate-400 placeholder:font-normal focus:border-baptist-600 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm shadow hover:bg-emerald-700"
                  >
                    Confirm New Password
                  </button>
                </form>
              )}

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => { setMode('login'); resetForm(); }}
                  className="text-xs text-slate-600 hover:underline"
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
