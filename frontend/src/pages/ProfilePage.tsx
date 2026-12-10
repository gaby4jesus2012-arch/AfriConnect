import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Copy, Edit3, Globe, MapPin, ShieldBan, UserCheck, UserPlus, X, ImagePlus, UploadCloud, XCircle, LoaderCircle } from 'lucide-react';
import { apiFetch, uploadFile } from '../services/api';
import { useApp } from '../context/AppContext';
import { Post } from '../types';
import { VerificationBadges } from '../components/BrandLogo';
import { PostCard } from '../components/PostCard';

export const ProfilePage: React.FC = () => {
  const { username } = useParams<{ username: string }>();
  const { user, setUser, getCountry, countries, t } = useApp();
  const targetUsername = username || user?.username || 'africonnect';

  const [profile, setProfile] = useState<Record<string, any> | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [tab, setTab] = useState<'posts' | 'shorts' | 'bookmarks' | 'about'>('posts');
  const [editing, setEditing] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [copyIdMessage, setCopyIdMessage] = useState('');

  const [displayName, setDisplayName] = useState('');
  const [usernameValue, setUsernameValue] = useState('');
  const [bio, setBio] = useState('');
  const [city, setCity] = useState('');
  const [website, setWebsite] = useState('');
  const [countryCode, setCountryCode] = useState('NG');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [coverPreview, setCoverPreview] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const loadProfile = async () => {
    try {
      const res = await apiFetch<{ profile: Record<string, any> }>(`/api/users/profile/${encodeURIComponent(targetUsername)}`);
      setProfile(res.profile);
      setDisplayName(res.profile.display_name || '');
      setUsernameValue(res.profile.username || '');
      setBio(res.profile.bio || '');
      setCity(res.profile.city || '');
      setWebsite(res.profile.website || '');
      setCountryCode(res.profile.country_code || 'NG');
      setAvatarPreview(res.profile.avatar_url || '');
      setCoverPreview(res.profile.cover_url || '');

      const postsRes = await apiFetch<{ posts: Post[] }>(
        tab === 'bookmarks' && res.profile.id === user?.id
          ? '/api/posts?bookmarked=1&limit=60'
          : tab === 'shorts'
            ? `/api/posts?tab=shorts&authorId=${res.profile.id}&limit=60`
            : `/api/posts?authorId=${res.profile.id}&excludeShorts=1&limit=60`
      );
      setPosts(postsRes.posts);
    } catch {
      setProfile(null);
    }
  };

  useEffect(() => { loadProfile(); }, [targetUsername, tab]);
  useEffect(() => () => {
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
    if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
  }, [avatarPreview, coverPreview]);

  if (!profile) {
    return <div className="p-8 text-center text-sm text-slate-500">{t('Loading profile...')}</div>;
  }

  const isMe = user?.id === profile.id;
  const country = getCountry(profile.country_code);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      const cleanWebsite = website.trim();
      if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) throw new Error(t('Website must start with https:// or http://'));
      let avatarUrl = profile.avatar_url || '';
      let coverUrl = profile.cover_url || '';
      if (avatarFile) avatarUrl = (await uploadFile(avatarFile)).url;
      if (coverFile) coverUrl = (await uploadFile(coverFile)).url;
      const res = await apiFetch<{ user: any }>('/api/users/profile', {
        method: 'PUT',
        body: JSON.stringify({ username: usernameValue.trim().toLowerCase(), display_name: displayName.trim(), bio, city, website: cleanWebsite, country_code: countryCode, avatar_url: avatarUrl, cover_url: coverUrl }),
      });
      setUser(res.user);
      setAvatarFile(null); setCoverFile(null);
      setEditing(false);
      await loadProfile();
    } catch (err) {
      setSaveError(err instanceof Error ? t(err.message) : t('Could not save profile changes.'));
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
        <div className="h-36 sm:h-44 bg-gradient-to-r from-emerald-800 via-teal-700 to-orange-600 bg-cover bg-center" style={profile.cover_url ? { backgroundImage: `url(${profile.cover_url})` } : undefined} />
        <div className="px-5 sm:px-8 pb-6">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 sm:-mt-12">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-emerald-700 text-white text-2xl font-extrabold flex items-center justify-center border-4 border-white dark:border-slate-900 shadow-md">
              {profile.avatar_url ? <img src={profile.avatar_url} alt={`${profile.display_name} avatar`} className="w-full h-full object-cover rounded-xl" /> : profile.display_name?.slice(0, 2).toUpperCase()}
            </div>
            <div className="flex gap-2">
              {isMe ? (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Edit3 className="w-3.5 h-3.5" /> {t('Edit Profile')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/users/${profile.id}/follow`, { method: 'POST' });
                      loadProfile();
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold ${
                      profile.is_following ? 'bg-slate-100 dark:bg-slate-800' : 'bg-emerald-700 text-white'
                    }`}
                  >
                    {profile.is_following ? <><UserCheck className="w-3.5 h-3.5" /> {t('Following')}</> : <><UserPlus className="w-3.5 h-3.5" /> {t('Follow')}</>}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/users/${profile.id}/block`, { method: 'POST' });
                      loadProfile();
                    }}
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-500"
                    title={t('Block user')}
                  >
                    <ShieldBan className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="mt-3">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-extrabold">{profile.display_name}</h1>
              <VerificationBadges verificationType={profile.verification_type} ownerBadge={profile.owner_badge} />
            </div>
            <div className="text-xs text-slate-500">africonnect.com/@{profile.username}</div>
            {isMe && profile.public_id && (
              <div className="mt-1 flex items-center gap-2 text-xs">
                <span className="text-slate-500">{t('Your AfriConnect ID:')}</span>
                <strong className="font-mono tracking-widest">{profile.public_id}</strong>
                <button
                  type="button"
                  aria-label={t('Copy AfriConnect ID')}
                  onClick={() => {
                    if (!navigator.clipboard?.writeText) {
                      setCopyIdMessage(t('Clipboard unavailable. Select and copy the ID manually.'));
                      return;
                    }
                    void navigator.clipboard.writeText(profile.public_id)
                      .then(() => setCopyIdMessage(t('ID copied.')))
                      .catch(() => setCopyIdMessage(t('Could not copy ID. Select and copy it manually.')));
                  }}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                {copyIdMessage && <span role="status" className="text-slate-500">{copyIdMessage}</span>}
              </div>
            )}
            {profile.bio && <p className="mt-2.5 text-sm text-slate-700 dark:text-slate-300">{profile.bio}</p>}

            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" /> {country?.flag} {profile.city ? `${profile.city}, ` : ''}{country?.name}
              </span>
              {profile.website && (
                <a href={profile.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline">
                  <Globe className="w-3.5 h-3.5" /> {profile.website}
                </a>
              )}
            </div>

            <div className="mt-4 flex items-center gap-5 text-xs">
              <span><strong className="text-sm">{profile.following_count}</strong> Following</span>
              <span><strong className="text-sm">{profile.followers_count}</strong> Followers</span>
              <span><strong className="text-sm">{profile.posts_count}</strong> {t('Posts')}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('posts')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'posts' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
          {t('My Posts')}
        </button>
        <button type="button" onClick={() => setTab('shorts')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'shorts' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
          {isMe ? t('My Shorts') : t('Shorts')}
        </button>
        {isMe && (
          <button type="button" onClick={() => setTab('bookmarks')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'bookmarks' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
            {t('Saved Bookmarks')}
          </button>
        )}
        <button type="button" onClick={() => setTab('about')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'about' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
          {t('About')}
        </button>
      </div>

      {tab === 'about' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 text-sm">
          <div><strong>{t('Languages:')}</strong> {(profile.languages || []).join(', ')}</div>
          <div><strong>{t('Interests:')}</strong> {(profile.interests || []).join(', ')}</div>
          <div><strong>{t('Joined:')}</strong> {new Date(profile.created_at + 'Z').toLocaleDateString()}</div>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((p) => <PostCard key={p.id} post={p} onRefresh={loadProfile} />)}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={saveProfile} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-3 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{t('Edit Profile')}</h3>
              <button type="button" onClick={() => setEditing(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="ac-upload-tile rounded-2xl border border-dashed border-emerald-300 dark:border-emerald-900 p-3 space-y-3">
                <div className="flex items-center justify-between"><span className="text-xs font-bold">{t('Profile photo')}</span><span className="text-[10px] text-slate-500">JPG, PNG, GIF, WebP</span></div>
                <div className="flex items-center gap-3">
                  <div className="w-16 h-16 rounded-2xl overflow-hidden bg-emerald-50 dark:bg-slate-800 shrink-0 ring-2 ring-emerald-100 dark:ring-emerald-900 ac-preview-pop">
                    {avatarPreview ? <img src={avatarPreview} alt={t('Profile photo')} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-emerald-700"><ImagePlus className="w-6 h-6" /></div>}
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <button type="button" onClick={() => avatarInputRef.current?.click()} className="ac-upload-button w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white"><UploadCloud className="w-3.5 h-3.5" /> {avatarFile ? t('Change photo') : t('Choose photo')}</button>
                    {avatarFile && <button type="button" onClick={() => { setAvatarFile(null); setAvatarPreview(profile.avatar_url || ''); if (avatarInputRef.current) avatarInputRef.current.value = ''; }} className="w-full inline-flex items-center justify-center gap-1 text-[10px] text-red-600 hover:text-red-700"><XCircle className="w-3 h-3" /> {t('Remove selected photo')}</button>}
                  </div>
                </div>
                <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" className="hidden" onChange={(e) => { const f=e.target.files?.[0] || null; if (!f) return; if (f.size > 8*1024*1024 || !f.type.startsWith('image/')) { setSaveError('Choose an image under 8 MB.'); e.target.value=''; return; } setSaveError(''); setAvatarFile(f); setAvatarPreview(URL.createObjectURL(f)); }} />
              </div>
              <div className="ac-upload-tile rounded-2xl border border-dashed border-orange-300 dark:border-orange-900 p-3 space-y-3">
                <div className="flex items-center justify-between"><span className="text-xs font-bold">{t('Profile banner')}</span><span className="text-[10px] text-slate-500">Wide image · Max 8 MB</span></div>
                <div className="h-16 rounded-xl overflow-hidden bg-gradient-to-r from-emerald-800 via-teal-700 to-orange-600 ac-preview-pop">
                  {coverPreview && <img src={coverPreview} alt="Banner preview" className="w-full h-full object-cover" />}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => coverInputRef.current?.click()} className="ac-upload-button flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-3 py-2 text-[11px] font-bold text-white"><UploadCloud className="w-3.5 h-3.5" /> {coverFile ? t('Change banner') : t('Choose banner')}</button>
                  {coverFile && <button type="button" aria-label={t('Remove selected banner')} onClick={() => { setCoverFile(null); setCoverPreview(profile.cover_url || ''); if (coverInputRef.current) coverInputRef.current.value = ''; }} className="rounded-xl border border-red-200 p-2 text-red-600 hover:bg-red-50"><XCircle className="w-4 h-4" /></button>}
                </div>
                <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" className="hidden" onChange={(e) => { const f=e.target.files?.[0] || null; if (!f) return; if (f.size > 8*1024*1024 || !f.type.startsWith('image/')) { setSaveError(t('Choose an image under 8 MB.')); e.target.value=''; return; } setSaveError(''); setCoverFile(f); setCoverPreview(URL.createObjectURL(f)); }} />
              </div>
            </div>
            {isMe && <input required pattern="[a-zA-Z0-9_]{3,24}" value={usernameValue} onChange={(e) => setUsernameValue(e.target.value)} placeholder={t('Username')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />}
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={t('Display Name')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t('Bio')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <select value={countryCode} onChange={(e) => setCountryCode(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm">
              {countries.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
            </select>
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder={t('City (optional)')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder={t('Website URL')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            {saveError && <p role="alert" className="text-xs text-red-600">{saveError}</p>}
            <button type="submit" disabled={saving} className="ac-upload-button w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 inline-flex items-center justify-center gap-2">{saving ? <><LoaderCircle className="w-4 h-4 animate-spin" /> {t('Uploading & saving…')}</> : t('Save Changes')}</button>
          </form>
        </div>
      )}
    </div>
  );
};
