import React, { useEffect, useState } from 'react';
import { Globe2, Plus, Shield, Users, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';
import { Post } from '../types';
import { PostComposer } from '../components/PostComposer';
import { PostCard } from '../components/PostCard';

interface Community {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  country_code: string;
  privacy: string;
  rules: string[];
  members_count: number;
  posts_count: number;
  my_role: string | null;
}

export const CommunitiesPage: React.FC = () => {
  const { countries, interests, getCountry, t } = useApp();
  const [communities, setCommunities] = useState<Community[]>([]);
  const [selected, setSelected] = useState<Community | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Technology');
  const [countryCode, setCountryCode] = useState('GLOBAL');

  const loadCommunities = async () => {
    try {
      const res = await apiFetch<{ communities: Community[] }>('/api/communities');
      setCommunities(res.communities);
    } catch { /* ignore */ }
  };

  const loadCommunityPosts = async (commId: string) => {
    try {
      const res = await apiFetch<{ posts: Post[] }>(`/api/posts?communityId=${commId}`);
      setPosts(res.posts);
    } catch { /* ignore */ }
  };

  useEffect(() => { loadCommunities(); }, []);
  useEffect(() => {
    if (selected) loadCommunityPosts(selected.id);
  }, [selected?.id]);

  const toggleJoin = async (id: string) => {
    await apiFetch(`/api/communities/${id}/join`, { method: 'POST' });
    loadCommunities();
  };

  const createCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/communities', {
      method: 'POST',
      body: JSON.stringify({ name, description, category, countryCode, rules: ['Be respectful', 'No spam'] }),
    });
    setName('');
    setDescription('');
    setShowCreate(false);
    loadCommunities();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold flex items-center gap-2"><Globe2 className="w-5 h-5 text-emerald-600" /> {t('AfriConnect Communities')}</h1>
          <p className="text-xs text-slate-500">{t('Connect by country, culture, technology, business, sports, and university')}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
        >
          <Plus className="w-4 h-4" /> {t('Create Community')}
        </button>
      </div>

      {selected ? (
        <div className="space-y-4">
          <button type="button" onClick={() => setSelected(null)} className="text-xs font-semibold text-emerald-700 hover:underline">
            ← {t('Back to all communities')}
          </button>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-extrabold">{selected.name}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{selected.description}</p>
                <div className="mt-2 flex items-center gap-3 text-xs text-slate-500">
                  <span>{selected.category}</span>
                  <span>•</span>
                  <span>{selected.members_count} {t('members')}</span>
                  <span>•</span>
                  <span>{getCountry(selected.country_code)?.flag} {getCountry(selected.country_code)?.name || t('Pan-African')}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => toggleJoin(selected.id)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                  selected.my_role ? 'bg-slate-100 dark:bg-slate-800' : 'bg-emerald-700 text-white'
                }`}
              >
                {selected.my_role ? t('Joined') : t('Join Community')}
              </button>
            </div>
            {selected.rules?.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-bold flex items-center gap-1 mb-1"><Shield className="w-3.5 h-3.5 text-emerald-600" /> {t('Community Rules')}</div>
                <ul className="list-disc list-inside text-xs text-slate-500 space-y-0.5">
                  {selected.rules.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
            )}
          </div>

          <PostComposer communityId={selected.id} onPosted={() => loadCommunityPosts(selected.id)} />
          <div className="space-y-4">
            {posts.map((p) => <PostCard key={p.id} post={p} onRefresh={() => loadCommunityPosts(selected.id)} />)}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {communities.map((c) => (
            <div key={c.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                    {c.category}
                  </span>
                  <span className="text-xs text-slate-500">{getCountry(c.country_code)?.flag}</span>
                </div>
                <h3 className="font-bold text-base mt-2 cursor-pointer hover:text-emerald-700" onClick={() => setSelected(c)}>
                  {c.name}
                </h3>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">{c.description}</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {c.members_count} {t('members')}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(c)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    {t('Open')}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleJoin(c.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                      c.my_role ? 'bg-slate-100 dark:bg-slate-800' : 'bg-emerald-700 text-white'
                    }`}
                  >
                    {c.my_role ? t('Joined') : t('Join')}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={createCommunity} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{t('Create Community')}</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="w-5 h-5" /></button>
            </div>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('Community name')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('What is this community about?')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs">
                {interests.map((i) => <option key={i} value={i}>{t(i)}</option>)}
              </select>
              <select value={countryCode} onChange={(e) => setCountryCode(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs">
                {countries.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
              </select>
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold">
              {t('Create Community')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
