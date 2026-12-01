import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Phone, ShieldCheck, User, UserPlus, X } from 'lucide-react';
import { AuthUser, Language } from '../types/voter';
import {
  claimFirstRunAdmin,
  fetchAuthStatus,
  loginAccount,
  registerUserAccount,
} from '../utils/apiClient';

interface AuthModalProps {
  lang: Language;
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ lang, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'setup-admin'>('login');
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  useEffect(() => {
    let mounted = true;
    fetchAuthStatus()
      .then((res) => {
        if (mounted) setAdminConfigured(res.adminConfigured);
      })
      .catch(() => {
        // ignore status error
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await loginAccount(username, password);
        onSuccess(res.user);
      } else if (mode === 'register') {
        const res = await registerUserAccount({
          username,
          password,
          displayName: displayName || username,
          phone,
        });
        onSuccess(res.user);
      } else {
        const res = await claimFirstRunAdmin({
          username: username || 'admin',
          password,
          displayName: displayName || 'সিস্টেম অ্যাডমিন',
        });
        setAdminConfigured(true);
        onSuccess(res.user);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {mode === 'login'
                ? t('অ্যাকাউন্ট লগইন', 'Account Login')
                : mode === 'register'
                ? t('নতুন অ্যাকাউন্ট তৈরি করুন', 'Create Agent Account')
                : t('প্রথমবার সিস্টেম পাসওয়ার্ড সেটআপ', 'Initial System Setup')}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {mode !== 'setup-admin' && (
            <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`py-2 rounded-lg font-bold transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-950 text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('লগইন', 'Login')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`py-2 rounded-lg font-bold transition-colors ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-950 text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('নতুন রেজিস্ট্রেশন', 'Register')}
              </button>
            </div>
          )}

          {mode === 'register' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t('আপনার নাম', 'Full Name')}
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t('যেমন: মোঃ করিম', 'e.g. Md. Karim')}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t('মোবাইল নং (ঐচ্ছিক)', 'Mobile (Optional)')}
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017xxxxxxxx"
                    className="w-full pl-8 pr-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('ইউজারনেম (ইংরেজিতে)', 'Username')}
            </label>
            <div className="relative">
              <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'setup-admin' ? 'admin' : 'agent01'}
                className="w-full pl-9 pr-3 py-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('পাসওয়ার্ড', 'Password')}
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full pl-9 pr-3 py-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold"
          >
            {mode === 'register' ? <UserPlus className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            {loading
              ? t('অপেক্ষা করুন...', 'Please wait...')
              : mode === 'login'
              ? t('প্রবেশ করুন', 'Sign In')
              : mode === 'register'
              ? t('অ্যাকাউন্ট তৈরি করুন', 'Create Account')
              : t('সেটআপ সম্পন্ন করুন', 'Complete Setup')}
          </button>

          {!adminConfigured && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-center">
              {mode !== 'setup-admin' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup-admin');
                    setUsername('admin');
                    setError('');
                  }}
                  className="text-[11px] font-semibold text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                >
                  {t(
                    'প্রথমবার সিস্টেম সেটআপ? এখানে পাসওয়ার্ড নির্ধারণ করুন',
                    'First time setup? Claim system credentials'
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                >
                  {t('লগইনে ফিরে যান', 'Back to Login')}
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
