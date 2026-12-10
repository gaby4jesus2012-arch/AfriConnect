import React, { useEffect, useState } from 'react';
import { Bell, Download, HelpCircle, LifeBuoy, Lock, Palette, Shield, Wifi } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';

export const SettingsPage: React.FC = () => {
  const {
    user, setUser, languages,
    lowDataMode, setLowDataMode,
    themeMode, setThemeMode,
    fontScale, setFontScale,
    reducedMotion, setReducedMotion,
    logout,
    t,
  } = useApp();

  const [tab, setTab] = useState<'general' | 'privacy' | 'notifications' | 'security' | 'support'>('general');
  const [sessions, setSessions] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [settingsMessage, setSettingsMessage] = useState('');
  const [twoFactorEmail, setTwoFactorEmail] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);


  // Support Center
  const [tickets, setTickets] = useState<any[]>([]);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [activeTicket, setActiveTicket] = useState<{ ticket: any; messages: any[] } | null>(null);

  const updateServerSetting = async (patch: Record<string, any>) => {
    setSettingsMessage('Saving preference…');
    try {
      const res = await apiFetch<{ user: any }>('/api/users/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setUser((prev) => (prev ? { ...prev, ...res.user } : prev));
      setSettingsMessage('Preference saved.');
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : 'Could not save preference.');
    }
  };

  const loadSecurity = async () => {
    const res = await apiFetch<{ sessions: any[]; history: any[] }>('/api/auth/sessions');
    setSessions(res.sessions);
    setHistory(res.history);
  };

  const loadTickets = async () => {
    const res = await apiFetch<{ tickets: any[] }>('/api/support/tickets');
    setTickets(res.tickets);
  };

  useEffect(() => {
    if (tab === 'security') loadSecurity();
    if (tab === 'support') loadTickets();
  }, [tab]);

  const startTwoFactor = async (enable: boolean) => {
    setTwoFactorBusy(true);
    setSettingsMessage('');
    try {
      const result = await apiFetch<{ challengeId: string; maskedEmail: string }>('/api/auth/toggle-2fa', {
        method: 'POST',
        body: JSON.stringify({ enable, email: enable ? twoFactorEmail : undefined }),
      });
      setTwoFactorChallenge(result.challengeId);
      setTwoFactorCode('');
      setSettingsMessage(`${t('Verification code sent to')} ${result.maskedEmail}`);
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : t('Could not send the verification code.'));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const verifyTwoFactor = async () => {
    if (!twoFactorChallenge || !/^\d{6}$/.test(twoFactorCode)) {
      setSettingsMessage(t('Enter the six-digit verification code.'));
      return;
    }
    setTwoFactorBusy(true);
    setSettingsMessage('');
    try {
      const endpoint = user?.two_factor_enabled ? '/api/auth/2fa/disable/verify' : '/api/auth/2fa/setup/verify';
      const result = await apiFetch<{ ok: boolean; user: any }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ challengeId: twoFactorChallenge, code: twoFactorCode }),
      });
      setUser((prev) => (prev ? { ...prev, ...result.user } : prev));
      setTwoFactorChallenge(null);
      setTwoFactorCode('');
      setTwoFactorEmail('');
      setSettingsMessage(t('Two-factor authentication updated.'));
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : t('Invalid or expired verification code.'));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const resendTwoFactor = async () => {
    if (!twoFactorChallenge) return;
    setTwoFactorBusy(true);
    try {
      await apiFetch('/api/auth/2fa/resend', {
        method: 'POST',
        body: JSON.stringify({ challengeId: twoFactorChallenge }),
      });
      setSettingsMessage(t('A new verification code was sent.'));
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : t('Could not resend the verification code.'));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ id: string }>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({ subject, description }),
    });
    setSubject('');
    setDescription('');
    await loadTickets();
    const detail = await apiFetch<{ ticket: any; messages: any[] }>(`/api/support/tickets/${res.id}/messages`);
    setActiveTicket(detail);
  };

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-extrabold">{t('Settings & Support')}</h1>
      {settingsMessage && <p role="status" className="text-xs text-slate-500">{t(settingsMessage)}</p>}

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'general', label: t('Appearance, Data & Language'), icon: Palette },
          { id: 'privacy', label: t('Privacy'), icon: Shield },
          { id: 'notifications', label: t('Notifications'), icon: Bell },
          { id: 'security', label: t('Security & Sessions'), icon: Lock },
          { id: 'support', label: t('Help & Support Center'), icon: LifeBuoy },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                tab === t.id ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'general' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
          <div className="space-y-2">
            <h3 className="font-bold text-sm">{t('Theme & Accessibility')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">{t('Theme Mode')}</label>
                <select
                  value={themeMode}
                  onChange={(e) => {
                    const v = e.target.value as 'light' | 'dark' | 'system';
                    setThemeMode(v);
                    void updateServerSetting({ theme_mode: v });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                >
                  <option value="light">{t('Light Mode')}</option>
                  <option value="dark">{t('Dark Mode')}</option>
                  <option value="system">{t('System Default')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">{t('Text Scaling')}</label>
                <select
                  value={fontScale}
                  onChange={(e) => {
                    const v = e.target.value as 'normal' | 'large' | 'xl';
                    setFontScale(v);
                    updateServerSetting({ font_scale: v });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                >
                  <option value="normal">{t('Normal (100%)')}</option>
                  <option value="large">{t('Large (112.5%)')}</option>
                  <option value="xl">{t('Extra Large (125%)')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">{t('Interface Language')}</label>
                <select
                  value={user?.interface_language || 'en'}
                  onChange={(e) => { void updateServerSetting({ interface_language: e.target.value }); }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                >
                  {languages.map((l) => (
                    <option key={l.code} value={l.code}>{l.nativeName}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5"><Wifi className="w-4 h-4 text-amber-500" /> {t('Low-Data & Performance')}</h3>
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>{t('Low-Data Mode (disable video autoplay, load media on demand, reduce animations)')}</span>
              <input
                type="checkbox"
                checked={lowDataMode}
                onChange={(e) => {
                  setLowDataMode(e.target.checked);
                  updateServerSetting({ low_data_mode: e.target.checked });
                }}
              />
            </label>
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>{t('Reduced Motion (Accessibility)')}</span>
              <input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} />
            </label>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-3">
            <a
              href="/api/users/export/my-data"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> {t('Export My Data (JSON)')}
            </a>
            <button
              type="button"
              onClick={async () => {
                if (window.confirm(t('Deactivate your account? You can reactivate by signing in again.'))) {
                  await apiFetch('/api/users/deactivate', { method: 'POST' });
                  logout();
                }
              }}
              className="px-4 py-2 rounded-xl border border-red-200 text-red-600 text-xs font-semibold"
            >
              {t('Deactivate Account')}
            </button>
          </div>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1">{t('Profile Visibility')}</label>
              <select
                value={user?.profile_visibility || 'public'}
                onChange={(e) => updateServerSetting({ profile_visibility: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent"
              >
                <option value="public">{t('Public')}</option>
                <option value="followers">{t('Followers Only')}</option>
                <option value="private">{t('Private')}</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{t('Who Can Message Me')}</label>
              <select
                value={user?.message_permission || 'everyone'}
                onChange={(e) => updateServerSetting({ message_permission: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent"
              >
                <option value="everyone">{t('Everyone')}</option>
                <option value="followers">{t('People I Follow')}</option>
                <option value="none">{t('No One')}</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{t('Who Can Call Me')}</label>
              <select
                value={user?.call_permission || 'followers'}
                onChange={(e) => updateServerSetting({ call_permission: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent"
              >
                <option value="everyone">{t('Everyone')}</option>
                <option value="followers">{t('Followers Only')}</option>
                <option value="none">{t('No One')}</option>
              </select>
            </div>
          </div>
          <label className="flex items-center justify-between cursor-pointer">
            <span>{t('Allow my profile to appear in Global Search')}</span>
            <input
              type="checkbox"
              checked={Boolean(user?.searchable)}
              onChange={(e) => updateServerSetting({ searchable: e.target.checked })}
            />
          </label>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
          <div>
            <h2 className="font-bold text-sm">{t('In-app notification preferences')}</h2>
            <p className="text-slate-500 mt-1">{t('Choose which activity creates notifications in AfriConnect.')}</p>
          </div>
          {([
            ['notify_messages', 'Messages', 'New direct and group messages'],
            ['notify_calls', 'Call alerts', 'Incoming and missed audio or video calls'],
            ['notify_followed_posts', 'Posts from people you follow', 'When someone you follow publishes a post'],
            ['notify_live', 'Live rooms', 'When someone you follow starts or invites you to a live room'],
            ['notify_social', 'Social activity', 'New followers, reactions, and comments'],
          ] as const).map(([field, label, description]) => (
            <label key={field} className="flex items-center justify-between gap-4 cursor-pointer border-t border-slate-100 dark:border-slate-800 pt-3">
              <span>
                <span className="block font-semibold">{t(label)}</span>
                <span className="block text-slate-500 mt-0.5">{t(description)}</span>
              </span>
              <input
                type="checkbox"
                checked={Boolean(user?.[field] ?? 1)}
                onChange={(event) => updateServerSetting({ [field]: event.target.checked })}
              />
            </label>
          ))}
        </div>
      )}

      {tab === 'security' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5 text-xs">
          <div className="space-y-3">
            <div className="flex items-center justify-between font-semibold">
              <span>{t('Two-Factor Authentication (2FA)')}</span>
              <span className={`px-2 py-1 rounded-full ${user?.two_factor_enabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                {user?.two_factor_enabled ? t('Enabled') : t('Disabled')}
              </span>
            </div>

            {!twoFactorChallenge && !user?.two_factor_enabled && (
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={twoFactorEmail}
                  onChange={(event) => setTwoFactorEmail(event.target.value)}
                  placeholder={t('Verification email')}
                  className="flex-1 min-w-52 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent"
                />
                <button type="button" disabled={twoFactorBusy} onClick={() => void startTwoFactor(true)} className="px-4 py-2 rounded-xl bg-emerald-700 text-white font-semibold disabled:opacity-50">
                  {t('Send verification code')}
                </button>
              </div>
            )}

            {!twoFactorChallenge && user?.two_factor_enabled && (
              <button type="button" disabled={twoFactorBusy} onClick={() => void startTwoFactor(false)} className="px-4 py-2 rounded-xl border border-red-200 text-red-600 font-semibold disabled:opacity-50">
                {t('Disable 2FA')}
              </button>
            )}

            {twoFactorChallenge && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3 space-y-2">
                <input
                  inputMode="numeric"
                  maxLength={6}
                  value={twoFactorCode}
                  onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full text-center tracking-[0.8em] text-lg font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={twoFactorBusy || twoFactorCode.length !== 6} onClick={() => void verifyTwoFactor()} className="flex-1 min-w-36 py-2 rounded-xl bg-emerald-700 text-white font-semibold disabled:opacity-50">
                    {t('Verify code')}
                  </button>
                  <button type="button" disabled={twoFactorBusy} onClick={() => void resendTwoFactor()} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold disabled:opacity-50">
                    {t('Resend code')}
                  </button>
                  <button type="button" onClick={() => { setTwoFactorChallenge(null); setTwoFactorCode(''); }} className="px-3 py-2 rounded-xl text-slate-500">
                    {t('Cancel')}
                  </button>
                </div>
              </div>
            )}
            {settingsMessage && <p role="status" className="text-xs text-slate-500">{settingsMessage}</p>}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h3 className="font-bold">{t('Change Password')}</h3>
            <div className="flex flex-wrap gap-2">
              <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder={t('Current password')} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent" />
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={t('New password (8+ chars)')} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
                    setPassMsg(t('Password updated.'));
                    setCurrentPassword(''); setNewPassword('');
                  } catch (err) {
                    setPassMsg(err instanceof Error ? err.message : 'Failed');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-700 text-white font-semibold"
              >
                {t('Update')}
              </button>
            </div>
            {passMsg && <p className="text-emerald-600">{passMsg}</p>}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h3 className="font-bold">{t('Active Devices & Sessions')}</h3>
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <div>
                  <div className="font-semibold">{s.device_name}</div>
                  <div className="text-[11px] text-slate-500">Last active: {new Date(s.last_active_at + 'Z').toLocaleString()}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => { await apiFetch(`/api/auth/sessions/${s.id}`, { method: 'DELETE' }); loadSecurity(); }}
                  className="text-red-500 font-semibold"
                >
                  {t('Revoke')}
                </button>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1">
            <h3 className="font-bold mb-2">{t('Recent Login History')}</h3>
            {history.slice(0, 5).map((h) => (
              <div key={h.id} className="flex justify-between text-[11px] text-slate-500">
                <span>{h.device_name} ({h.status})</span>
                <span>{new Date(h.created_at + 'Z').toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'support' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form onSubmit={submitTicket} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5"><HelpCircle className="w-4 h-4 text-emerald-600" /> {t('Create Support Ticket')}</h3>
            <p className="text-xs text-slate-500">{t('FIRO Support AI responds immediately. You can escalate to human admins anytime.')}</p>
            <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <textarea required rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe your issue..." className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold">{t('Submit & Get FIRO Help')}</button>
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-sm">{t('My Support Tickets')}</h3>
            {tickets.map((t) => (
              <div
                key={t.id}
                onClick={async () => {
                  const detail = await apiFetch<{ ticket: any; messages: any[] }>(`/api/support/tickets/${t.id}/messages`);
                  setActiveTicket(detail);
                }}
                className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-emerald-500 cursor-pointer text-xs"
              >
                <div className="flex justify-between font-bold">
                  <span>{t.ticket_number}: {t.subject}</span>
                  <span className="uppercase text-[10px] text-emerald-600">{t.status}</span>
                </div>
              </div>
            ))}

            {activeTicket && (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                {activeTicket.messages.map((m) => (
                  <div key={m.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                    <div className="font-bold uppercase text-[10px] text-emerald-600">{m.sender_type}</div>
                    <p className="mt-0.5">{m.content}</p>
                  </div>
                ))}
                {activeTicket.ticket.status !== 'escalated' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/support/tickets/${activeTicket.ticket.id}/escalate`, { method: 'POST' });
                      loadTickets();
                      alert('Escalated to AfriConnect Human Support.');
                    }}
                    className="w-full py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold"
                  >
                    {t('Escalate to Human Support')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
