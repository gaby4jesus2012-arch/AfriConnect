import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Compass, Flame, Globe2, MapPin, Users, Video, Clock } from 'lucide-react';
import { apiFetch } from '../services/api';
import { Post } from '../types';
import { PostComposer } from '../components/PostComposer';
import { PostCard } from '../components/PostCard';
import { StoriesBar } from '../components/StoriesBar';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

const TABS = [
  { id: 'for_you', label: 'For You', icon: Compass },
  { id: 'following', label: 'Following', icon: Users },
  { id: 'trending', label: 'Trending', icon: Flame },
  { id: 'nearby', label: 'Nearby', icon: MapPin },
  { id: 'communities', label: 'Communities', icon: Globe2 },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'latest', label: 'Latest', icon: Clock },
] as const;

interface SuggestedUser {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  country_code: string;
  verification_type: string;
  owner_badge: number;
  is_following: boolean;
}

export const FeedPage: React.FC = () => {
  const { user, getCountry, t } = useApp();
  const [tab, setTab] = useState<string>('for_you');
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [suggested, setSuggested] = useState<SuggestedUser[]>([]);
  const [nearbyEnabled, setNearbyEnabled] = useState(false);

  const loadFeed = async () => {
    setLoading(true);
    try {
      const countryParam = tab === 'nearby' && user?.country_code ? `&country=${user.country_code}` : '';
      const res = await apiFetch<{ posts: Post[] }>(`/api/posts?tab=${tab}${countryParam}`);
      setPosts(res.posts);
    } catch { /* ignore */ }
    setLoading(false);
  };

  const loadSuggested = async () => {
    try {
      const res = await apiFetch<{ users: SuggestedUser[] }>('/api/users/suggested');
      setSuggested(res.users.slice(0, 5));
    } catch { /* ignore */ }
  };

  useEffect(() => { loadFeed(); }, [tab]);
  useEffect(() => { loadSuggested(); }, []);

  const toggleFollow = async (uid: string) => {
    try {
      await apiFetch(`/api/users/${uid}/follow`, { method: 'POST' });
      loadSuggested();
    } catch { /* ignore */ }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8 space-y-4">
        <StoriesBar />
        <PostComposer onPosted={loadFeed} />

        {/* Feed Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {TABS.map((tabItem) => {
            const Icon = tabItem.icon;
            const active = tab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setTab(tabItem.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 transition ${
                  active
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t(tabItem.label)}
              </button>
            );
          })}
        </div>

        {tab === 'nearby' && !nearbyEnabled ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-3">
            <MapPin className="w-8 h-8 mx-auto text-emerald-600" />
            <h3 className="font-bold text-base">{t('Voluntary Country / Regional Feed')}</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {t('AfriConnect never forces precise location tracking. Enable country-level Nearby discovery to see posts from')} {getCountry(user?.country_code || 'NG')?.name}.
            </p>
            <button
              type="button"
              onClick={() => setNearbyEnabled(true)}
              className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold"
            >
              {t('Show Country Feed')}
            </button>
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-36 rounded-2xl bg-slate-200/60 dark:bg-slate-800/50 animate-pulse" />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
            {t('No posts in this feed yet. Be the first to share!')}
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((p) => (
              <PostCard key={p.id} post={p} onRefresh={loadFeed} />
            ))}
          </div>
        )}
      </div>

      {/* Right Sidebar */}
      <aside className="hidden lg:block lg:col-span-4 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <h3 className="font-bold text-sm mb-3">{t('Connect Across Africa')}</h3>
          <div className="space-y-3">
            {suggested.map((u) => {
              const c = getCountry(u.country_code);
              return (
                <div key={u.id} className="flex items-center justify-between gap-2">
                  <Link to={`/u/${u.username}`} className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-emerald-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {u.display_name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate flex items-center gap-1">
                        {u.display_name}
                        <VerificationBadges verificationType={u.verification_type} ownerBadge={u.owner_badge} />
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        @{u.username} {c?.flag}
                      </div>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleFollow(u.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold shrink-0 transition ${
                      u.is_following
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        : 'bg-emerald-700 text-white hover:bg-emerald-800'
                    }`}
                  >
                    {t(u.is_following ? 'Following' : 'Follow')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-800 to-slate-900 text-white rounded-2xl p-4 shadow-xs">
          <h3 className="font-bold text-sm">{t('Meet FIRO AI')}</h3>
          <p className="text-xs text-emerald-100 mt-1">
            {t('FIRO can help you write, explore ideas, plan, learn, and get everyday things done.')}
          </p>
          <Link
            to="/firo"
            className="mt-3 inline-block px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold"
          >
            {t('Open FIRO AI')} →
          </Link>
        </div>
      </aside>
    </div>
  );
};
