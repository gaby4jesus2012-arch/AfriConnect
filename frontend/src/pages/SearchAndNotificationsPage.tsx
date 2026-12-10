import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Search } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

export const SearchPage: React.FC = () => {
  const { countries, getCountry, t } = useApp();
  const [q, setQ] = useState('');
  const [country, setCountry] = useState('');
  const [results, setResults] = useState<Record<string, any[]> | null>(null);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!q.trim()) return;
    const res = await apiFetch<Record<string, any[]>>(
      `/api/search?q=${encodeURIComponent(q.trim())}&country=${encodeURIComponent(country)}`
    );
    setResults(res);
  };

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-extrabold flex items-center gap-2"><Search className="w-5 h-5 text-emerald-600" /> {t('Global Search')}</h1>
      <form onSubmit={runSearch} className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('Search people, posts, #hashtags, communities, jobs, marketplace...')}
          className="flex-1 min-w-60 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-emerald-600"
        />
        <select
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
        >
          <option value="">{t('All 54 Countries')}</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
        </select>
        <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold">{t('Search')}</button>
      </form>

      {results && (
        <div className="space-y-5">
          {results.users?.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <h2 className="font-bold text-sm">{t('People')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {results.users.map((u) => (
                  <Link key={u.id} to={`/u/${u.username}`} className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-emerald-500 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-emerald-700 text-white text-xs font-bold flex items-center justify-center">
                      {u.display_name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-sm font-bold flex items-center gap-1">
                        {u.display_name}
                        <VerificationBadges verificationType={u.verification_type} ownerBadge={u.owner_badge} />
                      </div>
                      <div className="text-xs text-slate-500">@{u.username} {getCountry(u.country_code)?.flag}</div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {results.posts?.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <h2 className="font-bold text-sm">{t('Posts')}</h2>
              {results.posts.map((p) => (
                <div key={p.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                  <div className="font-bold flex items-center gap-1">@{p.author_username}<VerificationBadges verificationType={p.author_verification} ownerBadge={p.author_owner_badge} /></div>
                  <p className="mt-1">{p.content}</p>
                </div>
              ))}
            </section>
          )}

          {results.communities?.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <h2 className="font-bold text-sm">{t('Communities')}</h2>
              {results.communities.map((c) => (
                <Link key={c.id} to="/communities" className="block p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs hover:border-emerald-500">
                  <div className="font-bold">{c.name}</div>
                  <p className="text-slate-500">{c.description}</p>
                </Link>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export const NotificationsPage: React.FC = () => {
  const { refreshNotifications, t } = useApp();
  const [notifications, setNotifications] = useState<Array<Record<string, any>>>([]);
  const [category, setCategory] = useState('all');

  const load = async () => {
    const res = await apiFetch<{ notifications: any[] }>(`/api/notifications?category=${category}`);
    setNotifications(res.notifications);
    await refreshNotifications();
  };

  useEffect(() => { load(); }, [category]);

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold flex items-center gap-2"><Bell className="w-5 h-5 text-orange-600" /> {t('Notifications')}</h1>
        <button type="button" onClick={markAllRead} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">
          <CheckCheck className="w-4 h-4 text-emerald-600" /> {t('Mark all read')}
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {['all', 'social', 'message', 'call', 'community', 'marketplace', 'system'].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize ${
              category === c ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
            }`}
          >
            {t(c)}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">{t('No notifications in this category.')}</div>
        ) : (
          notifications.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-3 ${n.is_read ? 'opacity-75' : 'bg-emerald-50/40 dark:bg-emerald-950/20'}`}>
              <div>
                <div className="text-xs font-bold">{n.title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{n.body}</p>
                <div className="text-[10px] text-slate-400 mt-1">{new Date(n.created_at + 'Z').toLocaleString()}</div>
              </div>
              {!n.is_read && <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0 mt-1" />}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
