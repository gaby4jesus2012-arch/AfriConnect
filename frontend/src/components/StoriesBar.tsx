import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import { StoryItem } from '../types';
import { apiFetch, uploadFile } from '../services/api';
import { VerificationBadges } from './BrandLogo';
import { useApp } from '../context/AppContext';

export const StoriesBar: React.FC = () => {
  const { t } = useApp();
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [caption, setCaption] = useState('');
  const [bgColor, setBgColor] = useState('#065F46');
  const [mediaUrl, setMediaUrl] = useState('');

  const loadStories = async () => {
    try {
      const res = await apiFetch<{ stories: StoryItem[] }>('/api/stories');
      setStories(res.stories);
    } catch { /* ignore */ }
  };

  useEffect(() => { loadStories(); }, []);

  const openStory = async (s: StoryItem) => {
    setActiveStory(s);
    try {
      await apiFetch(`/api/stories/${s.id}/view`, { method: 'POST', body: JSON.stringify({}) });
    } catch { /* ignore */ }
  };

  const createStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caption.trim() && !mediaUrl) return;
    try {
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          caption,
          bgColor,
          mediaUrl,
          mediaType: mediaUrl ? 'image' : 'text',
        }),
      });
      setCaption('');
      setMediaUrl('');
      setShowCreate(false);
      loadStories();
    } catch { /* ignore */ }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const up = await uploadFile(file);
    setMediaUrl(up.url);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs">
      <div className="flex items-center gap-3 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="flex flex-col items-center gap-1.5 shrink-0 group"
        >
          <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-emerald-600 flex items-center justify-center bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 group-hover:scale-105 transition">
            <Plus className="w-6 h-6" />
          </div>
          <span className="text-[11px] font-medium">{t('Add Story')}</span>
        </button>

        {stories.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => openStory(s)}
            className="flex flex-col items-center gap-1.5 shrink-0 group"
          >
            <div
              className="w-16 h-16 rounded-2xl p-0.5 bg-gradient-to-tr from-emerald-600 via-amber-500 to-orange-600 group-hover:scale-105 transition"
            >
              <div
                style={{ backgroundColor: s.bg_color || '#065F46' }}
                className="w-full h-full rounded-[14px] overflow-hidden flex items-center justify-center text-white text-xs font-bold p-1 text-center"
              >
                {s.media_url ? (
                  <img src={s.media_url} alt={s.author_name} className="w-full h-full object-cover" />
                ) : (
                  s.author_name.slice(0, 2).toUpperCase()
                )}
              </div>
            </div>
            <span className="text-[11px] font-medium max-w-16 truncate">{s.author_name.split(' ')[0]}</span>
          </button>
        ))}
      </div>

      {/* Story Viewer Modal */}
      {activeStory && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div
            style={{ backgroundColor: activeStory.bg_color || '#065F46' }}
            className="relative w-full max-w-sm h-[540px] rounded-3xl overflow-hidden text-white flex flex-col justify-between p-5 shadow-2xl"
          >
            <div>
              <div className="h-1 bg-white/30 rounded-full overflow-hidden mb-3">
                <div className="h-full bg-white w-full" />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs">
                    {activeStory.author_name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-sm font-bold flex items-center gap-1">
                      {activeStory.author_name}
                      <VerificationBadges verificationType={activeStory.author_verification} ownerBadge={activeStory.author_owner_badge} />
                    </div>
                    <div className="text-[11px] text-white/75">24h {t('Story')} • {activeStory.views_count || 0} {t('views')}</div>
                  </div>
                </div>
                <button type="button" onClick={() => setActiveStory(null)} className="p-1.5 rounded-full bg-black/30">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {activeStory.media_url && (
              <img src={activeStory.media_url} alt={t('Story')} className="max-h-72 object-contain rounded-xl mx-auto" />
            )}

            <div className="bg-black/30 backdrop-blur-sm rounded-2xl p-4 text-center">
              <p className="text-base font-medium leading-snug">{activeStory.caption}</p>
            </div>
          </div>
        </div>
      )}

      {/* Create Story Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={createStory} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2"><Sparkles className="w-4 h-4 text-orange-500" /> {t('Create 24h Story')}</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="w-5 h-5" /></button>
            </div>
            <textarea
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={t('Share a quick moment (expires in 24 hours)...')}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
            <div className="flex items-center gap-2 text-xs">
              <span>{t('Background:')}</span>
              {['#065F46', '#EA580C', '#1E3A8A', '#7C3AED', '#0F172A'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBgColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 ${bgColor === c ? 'border-white ring-2 ring-emerald-500' : 'border-transparent'}`}
                />
              ))}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('Optional Image')}</label>
              <input type="file" accept="image/*" onChange={handleUpload} className="text-xs" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-700 text-white font-semibold text-sm">
              {t('Publish Story')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
