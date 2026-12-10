import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CheckCircle2, Globe2, Lock,
  ShieldCheck, Sparkles, UserCheck,
} from 'lucide-react';
import { AfriConnectLogo } from '../components/BrandLogo';
import { useApp } from '../context/AppContext';
import { apiFetch, setAuthToken } from '../services/api';
import { googleOAuthConfigured, supabase } from '../supabaseClient';
import { User } from '../types';

type Mode = 'login' | 'register';

export const AuthPage: React.FC = () => {
  const { countries, interests, languages, setUser, refreshNotifications, t } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  // Derive initial mode from ?mode= query param
  const params = new URLSearchParams(location.search);
  const [mode, setMode] = useState<Mode>((params.get('mode') as Mode) || 'login');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<{ challengeId: string; maskedEmail: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  // 10-step Registration state
  const [step, setStep] = useState(1);
  const [countryCode, setCountryCode] = useState('KE');
  const [countrySearch, setCountrySearch] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{ available?: boolean; reason?: string | null; checking?: boolean }>({});
  const usernameCheckId = useRef(0);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');
  const [selectedInterests, setSelectedInterests] = useState<string[]>(['Technology', 'Culture', 'Business']);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(['en']);

  const filteredCountries = countries.filter((c) =>
    c.name.toLowerCase().includes(countrySearch.toLowerCase()) ||
    c.region.toLowerCase().includes(countrySearch.toLowerCase())
  );

  const checkUsername = async (val: string) => {
    setUsername(val);
    const checkId = ++usernameCheckId.current;
    const trimmed = val.trim();
    if (trimmed.length < 3) {
      setUsernameStatus({ available: false, reason: 'Enter at least 3 characters.' });
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(trimmed)) {
      setUsernameStatus({ available: false, reason: 'Use 3–24 letters, numbers, or underscores only.' });
      return;
    }
    setUsernameStatus({ checking: true, reason: 'Checking availability…' });
    try {
      // Debounce requests to avoid checking every keystroke.
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (checkId !== usernameCheckId.current) return;
      const res = await apiFetch<{ available: boolean; reason: string | null }>(`/api/auth/check-username/${encodeURIComponent(trimmed)}`);
      if (checkId === usernameCheckId.current) setUsernameStatus(res);
    } catch {
      if (checkId === usernameCheckId.current) setUsernameStatus({ available: false, reason: 'Could not check username. Please retry.' });
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await apiFetch<{ token?: string; user?: User; requires2fa?: boolean; challengeId?: string; maskedEmail?: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password: loginPassword, deviceName: navigator.platform || 'Web Browser' }),
      });
      if (data.requires2fa && data.challengeId) {
        setTwoFactorChallenge({ challengeId: data.challengeId, maskedEmail: data.maskedEmail || '' });
        setTwoFactorCode('');
        return;
      }
      if (!data.token || !data.user) throw new Error('Login response was incomplete.');
      setAuthToken(data.token);
      setUser(data.user);
      await refreshNotifications();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    if (!googleOAuthConfigured || !supabase) {
      setError(t('Google sign-in is not configured yet.'));
      return;
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) setError(error.message);
  };

  const handleCompleteRegister = async () => {
    setError('');
    setSubmitting(true);
    try {
      const data = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username,
          email: email || undefined,
          phone: phone || undefined,
          password,
          displayName: displayName || username,
          countryCode,
          city,
          bio,
          languages: selectedLanguages,
          interests: selectedInterests,
          deviceName: navigator.platform || 'Web Browser',
        }),
      });
      setAuthToken(data.token);
      setUser(data.user);
      await refreshNotifications();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  const verifyLoginTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!twoFactorChallenge || !/^\d{6}$/.test(twoFactorCode)) {
      setError(t('Enter the six-digit verification code.'));
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const data = await apiFetch<{ token: string; user: User }>('/api/auth/2fa/login/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: twoFactorChallenge.challengeId,
          code: twoFactorCode,
          deviceName: navigator.platform || 'Web Browser',
        }),
      });
      setAuthToken(data.token);
      setUser(data.user);
      setTwoFactorChallenge(null);
      await refreshNotifications();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Invalid or expired verification code.'));
    } finally {
      setSubmitting(false);
    }
  };

  const resendLoginTwoFactor = async () => {
    if (!twoFactorChallenge) return;
    setError('');
    try {
      await apiFetch('/api/auth/2fa/resend', {
        method: 'POST',
        body: JSON.stringify({ challengeId: twoFactorChallenge.challengeId }),
      });
      setError(t('A new verification code was sent.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not resend the verification code.'));
    }
  };

  const toggleInterest = (item: string) => {
    setSelectedInterests((prev) => (prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item]));
  };

  const toggleLanguage = (code: string) => {
    setSelectedLanguages((prev) =>
      prev.includes(code) ? (prev.length > 1 ? prev.filter((c) => c !== code) : prev) : [...prev, code]
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0B1120] flex flex-col lg:flex-row">
      {/* Left Hero Panel */}
      <div className="lg:w-5/12 bg-gradient-to-br from-emerald-900 via-emerald-800 to-slate-900 text-white p-8 lg:p-12 flex flex-col justify-between">
        <div>
          <AfriConnectLogo size="lg" variant="color" />
          <h1 className="mt-10 text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
            {t('One Continental Digital Ecosystem for All 54 African Nations.')}
          </h1>
          <p className="mt-4 text-emerald-100/90 text-base leading-relaxed">
            {t('Connect across borders, grow your business, discover opportunities, share stories, and get a helping hand from FIRO.')}
          </p>
        </div>

        <div className="mt-10 space-y-4">
          <div className="flex items-start gap-3 bg-white/10 backdrop-blur-sm rounded-2xl p-4">
            <Globe2 className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-sm">{t('Built for All 54 Countries + Diaspora')}</p>
              <p className="text-xs text-emerald-100/80">{t('Low-data friendly, multilingual-ready, and country-aware.')}</p>
            </div>
          </div>
          <div className="flex items-start gap-3 bg-white/10 backdrop-blur-sm rounded-2xl p-4">
            <Sparkles className="w-6 h-6 text-orange-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-sm">{t('Meet FIRO')}</p>
              
            </div>
          </div>

          {twoFactorChallenge && (
            <div className="fixed inset-0 z-[70] bg-black/65 flex items-center justify-center p-4">
              <form onSubmit={verifyLoginTwoFactor} className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div>
                  <h2 className="font-bold text-lg">{t('Two-factor verification')}</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {t('Enter the six-digit code sent to')} {twoFactorChallenge.maskedEmail}
                  </p>
                </div>
                <input
                  autoFocus
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={twoFactorCode}
                  onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full text-center tracking-[0.8em] text-xl font-bold px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
                />
                {error && <p className="text-xs text-red-600">{error}</p>}
                <button type="submit" disabled={submitting || twoFactorCode.length !== 6} className="w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50">
                  {submitting ? t('Verifying…') : t('Verify & Sign In')}
                </button>
                <div className="flex items-center justify-between text-xs">
                  <button type="button" onClick={resendLoginTwoFactor} className="text-emerald-700 dark:text-emerald-400 font-semibold">{t('Resend code')}</button>
                  <button type="button" onClick={() => { setTwoFactorChallenge(null); setTwoFactorCode(''); setError(''); }} className="text-slate-500">{t('Cancel')}</button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Right Auth / 10-Step Onboarding Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl p-6 sm:p-8">
          {/* Tab switcher */}
          <div className="flex gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition ${
                mode === 'login' ? 'bg-white dark:bg-slate-900 shadow-sm text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
              }`}
            >
              {t('Sign In')}
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setStep(1); setError(''); }}
              className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition ${
                mode === 'register' ? 'bg-white dark:bg-slate-900 shadow-sm text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
              }`}
            >
              {t('Create Account')}
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
              {error}
            </div>
          )}

          {/* Google Sign-In button (always visible) */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="w-full mb-5 flex items-center justify-center gap-3 py-3 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 font-semibold text-sm transition"
          >
            <svg className="w-5 h-5" viewBox="0 0 48 48">
              <path fill="#EA4335" d="M24 9.5c3.14 0 5.95 1.08 8.17 2.86l6.1-6.1C34.42 3.09 29.47 1 24 1 14.84 1 7.08 6.47 3.6 14.14l7.1 5.52C12.44 13.26 17.76 9.5 24 9.5z"/>
              <path fill="#4285F4" d="M46.14 24.5c0-1.56-.14-3.06-.4-4.5H24v8.5h12.44c-.54 2.9-2.17 5.36-4.62 7l7.1 5.52C43.07 36.9 46.14 31.1 46.14 24.5z"/>
              <path fill="#FBBC05" d="M10.7 28.34A14.6 14.6 0 0 1 9.5 24c0-1.5.26-2.96.7-4.34l-7.1-5.52A23.93 23.93 0 0 0 0 24c0 3.84.92 7.48 2.6 10.69l7.1-5.52z" opacity=".9"/>
              <path fill="#34A853" d="M24 47c5.47 0 10.08-1.81 13.44-4.9l-7.1-5.52c-1.84 1.23-4.19 1.92-6.34 1.92-6.24 0-11.56-3.76-13.3-9.16l-7.1 5.52C7.08 41.53 14.84 47 24 47z"/>
            </svg>
            {t('Continue with Google')}
          </button>

          <div className="flex items-center gap-3 mb-5">
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
            <span className="text-xs text-slate-400 font-medium">{t('or')}</span>
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
          </div>

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5">{t('Email, Username, or Phone')}</label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. your_handle or you@example.com"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5">{t('Password')}</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold transition disabled:opacity-50"
              >
                {submitting ? t('Signing in…') : t('Sign In to AfriConnect')}
              </button>
            </form>
          ) : (
            <div>
              {/* Progress Bar for 10-step Registration */}
              <div className="mb-5">
                <div className="flex justify-between text-xs font-medium text-slate-500 mb-1.5">
                  <span>{t('Step')} {step} {t('of')} 10</span>
                  <span>{Math.round((step / 10) * 100)}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-emerald-600 transition-all duration-300" style={{ width: `${step * 10}%` }} />
                </div>
              </div>

              {step === 1 && (
                <div className="space-y-4 text-center py-4">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700">
                    <Globe2 className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl font-bold">{t('Welcome to AfriConnect')}</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {t("Join a continent-wide network built for creators, communities, businesses, and learners. Let's set up your account in a few quick steps.")}
                  </p>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">{t('Select Your Country')}</h2>
                  <input
                    type="text"
                    value={countrySearch}
                    onChange={(e) => setCountrySearch(e.target.value)}
                    placeholder={t('Search all 54 African countries or Diaspora...')}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {filteredCountries.map((c) => (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => setCountryCode(c.code)}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm transition ${
                          countryCode === c.code
                            ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <span>{c.flag} {c.name}</span>
                        <span className="text-xs text-slate-500">{c.region}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">{t('Account Details')}</h2>
                  <div>
                    <label className="block text-xs font-medium mb-1">{t('Full Name / Display Name')}</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Kofi Boateng"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">{t('Email Address')}</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">{t('Phone Number (Optional if email provided)')}</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+254 700 000 000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                    />
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">{t('Choose Your Unique Username')}</h2>
                  <p className="text-xs text-slate-500">{t('Your profile URL will be')} africonnect.com/@{username || t('username')}</p>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-slate-400 font-semibold">@</span>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => checkUsername(e.target.value)}
                      placeholder="your_handle"
                      className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                    />
                  </div>
                  {username && (
                    <p className={`text-xs font-medium ${usernameStatus.available ? 'text-emerald-600' : 'text-red-500'}`}>
                      {usernameStatus.checking ? t('Checking username…') : usernameStatus.available ? `✓ ${t('Username is available!')}` : (usernameStatus.reason || t('Choose a username and check availability.'))}
                    </p>
                  )}
                </div>
              )}

              {step === 5 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold flex items-center gap-2"><Lock className="w-5 h-5 text-emerald-600" /> {t('Create a Strong Password')}</h2>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('At least 8 characters')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t('Confirm password')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                </div>
              )}

              {step === 6 && (
                <div className="space-y-3 py-2">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-bold">{t('Account Verification')}</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {t('Once your account is created, you will enter your email on the verification screen and press Send to verify a 6-digit code.')} ({email || phone})
                  </p>
                </div>
              )}

              {step === 7 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">{t('Profile Setup (Optional)')}</h2>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder={t('City or region (optional — never forced)')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder={t('Tell Africa and the world about yourself...')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                </div>
              )}

              {step === 8 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">{t('Select Your Interests')}</h2>
                  <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto">
                    {interests.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => toggleInterest(item)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                          selectedInterests.includes(item)
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'border-slate-300 dark:border-slate-700 hover:border-emerald-500'
                        }`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step === 9 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">{t('Preferred Languages')}</h2>
                  <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                    {languages.map((lang) => (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => toggleLanguage(lang.code)}
                        className={`p-2.5 rounded-xl border text-left text-xs transition ${
                          selectedLanguages.includes(lang.code)
                            ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 font-semibold'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div>{lang.name} ({lang.nativeName})</div>
                        <div className="text-[10px] text-slate-500 capitalize">{lang.status}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step === 10 && (
                <div className="space-y-3 text-center py-4">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                  <h2 className="text-xl font-bold">{t('Ready to Launch!')}</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    @{username} • {countries.find((c) => c.code === countryCode)?.flag} {countries.find((c) => c.code === countryCode)?.name}
                  </p>
                </div>
              )}

              <div className="mt-6 flex items-center justify-between gap-3">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => s - 1)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium"
                  >
                    <ArrowLeft className="w-4 h-4" /> {t('Back')}
                  </button>
                ) : <div />}

                {step < 10 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (step === 3 && !email && !phone) {
                        setError(t('Please provide an email or phone number.'));
                        return;
                      }
                      if (step === 4 && (!usernameStatus.available || usernameStatus.checking || username.trim().length < 3)) {
                        setError(t('Please choose an available username.'));
                        return;
                      }
                      if (step === 5 && (password.length < 8 || password !== confirmPassword)) {
                        setError(t('Passwords must match and be at least 8 characters.'));
                        return;
                      }
                      setError('');
                      setStep((s) => s + 1);
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
                  >
                    {t('Continue')} <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleCompleteRegister}
                    className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    <UserCheck className="w-4 h-4" />
                    {submitting ? t('Creating Account…') : t('Complete & Enter AfriConnect')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
