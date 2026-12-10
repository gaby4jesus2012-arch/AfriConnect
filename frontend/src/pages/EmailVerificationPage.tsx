import React, { useState } from 'react';
import { LogOut, MailCheck, ShieldCheck } from 'lucide-react';
import { AfriConnectLogo } from '../components/BrandLogo';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../services/api';
import { User } from '../types';

export const EmailVerificationPage: React.FC = () => {
  const { user, setUser, logout, refreshNotifications, t } = useApp();
  const [email, setEmail] = useState(user?.email || '');
  const [challenge, setChallenge] = useState<{ challengeId: string; maskedEmail: string } | null>(null);
  const [code, setCode] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sendVerificationCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    setStatusMessage('');
    setBusy(true);
    try {
      const res = await apiFetch<{ challengeId: string; maskedEmail: string }>('/api/auth/email-verification/send', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setChallenge(res);
      setCode('');
      setStatusMessage(`${t('A 6-digit verification code was sent to')} ${res.maskedEmail}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not send verification code.'));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge || !/^\d{6}$/.test(code)) {
      setError(t('Enter the six-digit verification code.'));
      return;
    }
    setError('');
    setStatusMessage('');
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; user: User }>('/api/auth/email-verification/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId: challenge.challengeId, code }),
      });
      setUser(res.user);
      await refreshNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Invalid or expired verification code.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0B1120] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between">
          <AfriConnectLogo size="sm" variant="color" />
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-red-600"
          >
            <LogOut className="w-3.5 h-3.5" /> {t('Sign Out')}
          </button>
        </div>

        <div className="space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700">
            <MailCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-extrabold">{t('Verify Your Email')}</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {t('Welcome')} {user?.display_name || user?.username}! {t('Enter your email address below and press Send to receive a random 6-digit verification code.')}
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs">
            {statusMessage}
          </div>
        )}

        <form onSubmit={sendVerificationCode} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">{t('Email Address')}</label>
            <div className="flex gap-2">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              />
              <button
                type="submit"
                disabled={busy || !email.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy && !challenge ? t('Sending…') : challenge ? t('Resend') : t('Send')}
              </button>
            </div>
          </div>
        </form>

        {challenge && (
          <form onSubmit={verifyCode} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('Enter 6-Digit Verification Code')}</label>
              <input
                autoFocus
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full text-center tracking-[0.8em] text-xl font-bold px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? t('Verifying…') : t('Verify & Enter AfriConnect')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
