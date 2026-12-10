import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { googleOAuthConfigured, supabase } from '../supabaseClient';
import { useApp } from '../context/AppContext';
import { apiFetch, setAuthToken } from '../services/api';
import { AfriConnectLogo } from '../components/BrandLogo';
import { User } from '../types';

export const AuthCallback: React.FC = () => {
  const navigate = useNavigate();
  const { setUser } = useApp();
  const [status, setStatus] = useState<'loading' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [challenge, setChallenge] = useState<{ challengeId: string; maskedEmail: string } | null>(null);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    const handleCallback = async () => {
      try {
        if (!googleOAuthConfigured || !supabase) {
          throw new Error('Google sign-in is not configured yet.');
        }
        // Exchange the URL hash/code for a Supabase session
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) {
          throw new Error(error?.message || 'No session returned from Supabase');
        }

        const accessToken = data.session.access_token;

        // Exchange Supabase token for AfriConnect JWT + user object
        const result = await apiFetch<{ token?: string; user?: User; requires2fa?: boolean; challengeId?: string; maskedEmail?: string }>('/api/auth/google-callback', {
          method: 'POST',
          body: JSON.stringify({ supabaseToken: accessToken }),
        });

        if (result.requires2fa && result.challengeId) {
          setChallenge({ challengeId: result.challengeId, maskedEmail: result.maskedEmail || '' });
          setStatus('loading');
          return;
        }
        if (!result.token || !result.user) throw new Error('Google authentication response was incomplete.');
        setAuthToken(result.token);
        setUser(result.user);
        navigate('/', { replace: true });
      } catch (err) {
        console.error('Auth callback error:', err);
        setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
        setStatus('error');
      }
    };

    handleCallback();
  }, [navigate, setUser]);

  const verifyTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challenge || !/^\d{6}$/.test(code)) return;
    setVerifying(true);
    setErrorMsg('');
    try {
      const result = await apiFetch<{ token: string; user: User }>('/api/auth/2fa/login/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId: challenge.challengeId, code, deviceName: 'Google OAuth' }),
      });
      setAuthToken(result.token);
      setUser(result.user);
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid or expired verification code.');
    } finally {
      setVerifying(false);
    }
  };

  if (challenge) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] dark:bg-[#0B1120] p-4">
        <form onSubmit={verifyTwoFactor} className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h1 className="font-bold text-lg">Google sign-in verification</h1>
          <p className="text-xs text-slate-500">Enter the six-digit code sent to {challenge.maskedEmail}</p>
          <input
            autoFocus
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full text-center tracking-[0.8em] text-xl font-bold px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
          />
          {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}
          <button type="submit" disabled={verifying || code.length !== 6} className="w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50">
            {verifying ? 'Verifying…' : 'Verify & Sign In'}
          </button>
        </form>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF9F6] dark:bg-[#0B1120] gap-4">
        <AfriConnectLogo size="lg" />
        <p className="text-red-600 font-semibold">{errorMsg}</p>
        <button
          className="px-6 py-2.5 bg-emerald-700 text-white rounded-xl"
          onClick={() => navigate('/auth', { replace: true })}
        >
          Back to Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF9F6] dark:bg-[#0B1120] gap-4">
      <AfriConnectLogo size="xl" animated />
      <p className="text-sm text-slate-500 animate-pulse">Signing you in with Google…</p>
    </div>
  );
};
