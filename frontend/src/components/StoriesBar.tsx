import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, X, ChevronLeft, ChevronRight, Upload, ImagePlus } from 'lucide-react';
import { StoryItem } from '../types';
import { apiFetch, uploadFile } from '../services/api';
import { VerificationBadges } from './BrandLogo';
import { useApp } from '../context/AppContext';

interface StoryDraftMedia { url: string; name: string; }

export const StoriesBar: React.FC = () => {
  const { t } = useApp();
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [activeGroupItems, setActiveGroupItems] = useState<StoryItem[]>([]);
  const [activeItemIndex, setActiveItemIndex] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [caption, setCaption] = useState('');
  const [bgColor, setBgColor] = useState('#065F46');
  const [media, setMedia] = useState<StoryDraftMedia[]>([]);
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');

  const loadStories = async () => {
    try {
      const res = await apiFetch<{ stories: StoryItem[] }>('/api/stories');
      setStories(res.stories || []);
    } catch { /* preserve the last successfully loaded stories */ }
  };

  useEffect(() => { void loadStories(); }, []);

  const storyGroups = Object.values(stories.reduce<Record<string, StoryItem[]>>((groups, story) => {
    const key = story.session_id || story.id;
    (groups[key] ||= []).push(story);
    return groups;
  }, {}));

  const markStoryViewed = async (story: StoryItem) => {
    try { await apiFetch(`/api/stories/${story.id}/view`, { method: 'POST', body: JSON.stringify({}) }); }
    catch { /* viewing remains available if view tracking fails */ }
  };

  const openStory = (story: StoryItem) => {
    const group = storyGroups.find((items) => items.some((item) => item.id === story.id)) || [story];
    const index = group.findIndex((item) => item.id === story.id);
    setActiveGroupItems(group);
    setActiveItemIndex(Math.max(0, index));
    setActiveStory(story);
    void markStoryViewed(story);
  };

  const createStory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (publishing || uploading || (!caption.trim() && media.length === 0)) return;
    setPublishing(true);
    setError('');
    try {
      const mediaItems = media.length
        ? media.map((item) => ({ mediaUrl: item.url, mediaType: 'image' }))
        : [{ mediaUrl: '', mediaType: 'text' }];
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({ caption, bgColor, mediaItems }),
      });
      setCaption('');
      setMedia([]);
      setShowCreate(false);
      await loadStories();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not publish stories.'));
    } finally { setPublishing(false); }
  };

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (media.length + files.length > 15) {
      setError(t('You can add up to 15 pictures in one story session.'));
      return;
    }
    const invalid = files.find((file) => !file.type.startsWith('image/'));
    if (invalid) {
      setError(t('Please select image files only.'));
      return;
    }
    setUploading(true);
    setError('');
    try {
      const uploaded: StoryDraftMedia[] = [];
      for (const file of files) {
        const result = await uploadFile(file);
        uploaded.push({ url: result.url, name: file.name });
      }
      setMedia((current) => [...current, ...uploaded].slice(0, 15));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('One or more pictures could not be uploaded.'));
    } finally { setUploading(false); }
  };

  const moveMedia = (index: number, direction: -1 | 1) => {
    setMedia((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const activeGroupIndex = activeStory ? storyGroups.findIndex((group) => group.some((story) => story.id === activeStory.id)) : -1;
  const changeStory = (direction: -1 | 1) => {
    const nextItemIndex = activeItemIndex + direction;
    if (nextItemIndex >= 0 && nextItemIndex < activeGroupItems.length) {
      const next = activeGroupItems[nextItemIndex];
      setActiveItemIndex(nextItemIndex);
      setActiveStory(next);
      void markStoryViewed(next);
      return;
    }
    const nextGroup = storyGroups[activeGroupIndex + direction];
    if (!nextGroup?.length) { setActiveStory(null); setActiveGroupItems([]); return; }
    const nextIndex = direction > 0 ? 0 : nextGroup.length - 1;
    const next = nextGroup[nextIndex];
    setActiveGroupItems(nextGroup);
    setActiveItemIndex(nextIndex);
    setActiveStory(next);
    void markStoryViewed(next);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs">
      <div className="flex items-center gap-3 overflow-x-auto pb-1">
        <button type="button" onClick={() => { setError(''); setShowCreate(true); }} className="flex flex-col items-center gap-1.5 shrink-0 group">
          <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-emerald-600 flex items-center justify-center bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 group-hover:scale-105 transition"><Plus className="w-6 h-6" /></div>
          <span className="text-[11px] font-medium">{t('Add Story')}</span>
        </button>
        {storyGroups.map((group) => {
          const story = group[0];
          return (
          <button key={story.session_id || story.id} type="button" onClick={() => openStory(story)} className="flex flex-col items-center gap-1.5 shrink-0 group">
            <div className="w-16 h-16 rounded-2xl p-0.5 bg-gradient-to-tr from-emerald-600 via-amber-500 to-orange-600 group-hover:scale-105 transition">
              <div style={{ backgroundColor: story.bg_color || '#065F46' }} className="w-full h-full rounded-[14px] overflow-hidden flex items-center justify-center text-white text-xs font-bold p-1 text-center">
                {story.media_url ? <img src={story.media_url} alt={story.author_name} loading="lazy" className="w-full h-full object-cover" /> : story.author_name.slice(0, 2).toUpperCase()}
              </div>
            </div>
            <span className="text-[11px] font-medium max-w-16 truncate">{story.author_name.split(' ')[0]}{group.length > 1 ? ` · ${group.length}` : ''}</span>
          </button>
          );
        })}
      </div>

      {activeStory && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
          <div style={{ backgroundColor: activeStory.bg_color || '#065F46' }} className="relative w-full max-w-sm h-[min(82dvh,640px)] rounded-3xl overflow-hidden text-white flex flex-col justify-between p-5 shadow-2xl">
            <div>
              <div className="h-1 bg-white/30 rounded-full overflow-hidden mb-3"><div className="h-full bg-white" style={{ width: `${(activeItemIndex + 1) / Math.max(1, activeGroupItems.length) * 100}%` }} /></div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs">{activeStory.author_name.slice(0, 2).toUpperCase()}</div>
                  <div><div className="text-sm font-bold flex items-center gap-1">{activeStory.author_name}<VerificationBadges verificationType={activeStory.author_verification} ownerBadge={activeStory.author_owner_badge} /></div><div className="text-[11px] text-white/75">24h {t('Story')} • {activeStory.views_count || 0} {t('views')}</div></div>
                </div>
                <button type="button" onClick={() => setActiveStory(null)} className="p-1.5 rounded-full bg-black/30"><X className="w-5 h-5" /></button>
              </div>
            </div>
            {activeStory.media_url && <img src={activeStory.media_url} alt={t('Story')} className="max-h-[58%] max-w-full object-contain rounded-xl mx-auto" loading="lazy" />}
            <div className="bg-black/30 backdrop-blur-sm rounded-2xl p-4 text-center"><p className="text-base font-medium leading-snug">{activeStory.caption}</p></div>
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-between px-2">
              <button type="button" aria-label={t('Previous story')} onClick={() => changeStory(-1)} disabled={activeGroupIndex <= 0 && activeItemIndex <= 0} className="p-2 rounded-full bg-black/40 disabled:opacity-20"><ChevronLeft /></button>
              <button type="button" aria-label={t('Next story')} onClick={() => changeStory(1)} disabled={activeGroupIndex >= storyGroups.length - 1 && activeItemIndex >= activeGroupItems.length - 1} className="p-2 rounded-full bg-black/40 disabled:opacity-20"><ChevronRight /></button>
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3 overflow-y-auto">
          <form onSubmit={createStory} className="w-full max-w-xl my-auto bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between"><h3 className="font-bold text-base flex items-center gap-2"><Sparkles className="w-4 h-4 text-orange-500" /> {t('Create photo booth story')}</h3><button type="button" onClick={() => setShowCreate(false)}><X className="w-5 h-5" /></button></div>
            <div className="flex items-center justify-between text-xs"><span className="font-semibold">{t('Choose up to 15 pictures')}</span><span className="text-slate-500">{media.length}/15</span></div>
            <label className="flex items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/20 cursor-pointer text-sm font-semibold"><ImagePlus className="w-5 h-5" /><Upload className="w-4 h-4" />{uploading ? t('Uploading pictures…') : t('Select pictures')}<input type="file" accept="image/*" multiple disabled={uploading || media.length >= 15} onChange={handleUpload} className="sr-only" /></label>
            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            {media.length > 0 && <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">{media.map((item, index) => <div key={item.url} className="relative aspect-[3/4] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800"><img src={item.url} alt={item.name} className="w-full h-full object-cover" loading="lazy" /><span className="absolute left-1 top-1 rounded-md bg-black/65 text-white text-[10px] px-1.5 py-0.5">{index + 1}</span><div className="absolute inset-x-1 bottom-1 flex justify-between"><button type="button" disabled={index === 0} onClick={() => moveMedia(index, -1)} className="rounded bg-black/65 text-white p-1 disabled:opacity-30" aria-label={t('Move picture left')}><ChevronLeft className="w-3.5 h-3.5" /></button><button type="button" onClick={() => setMedia((current) => current.filter((_, i) => i !== index))} className="rounded bg-black/65 text-white p-1" aria-label={t('Remove picture')}><X className="w-3.5 h-3.5" /></button><button type="button" disabled={index === media.length - 1} onClick={() => moveMedia(index, 1)} className="rounded bg-black/65 text-white p-1 disabled:opacity-30" aria-label={t('Move picture right')}><ChevronRight className="w-3.5 h-3.5" /></button></div></div>)}</div>}
            <textarea rows={2} value={caption} onChange={(event) => setCaption(event.target.value)} placeholder={t('Add a caption for your story session…')} className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <div className="flex items-center gap-2 text-xs"><span>{t('Background:')}</span>{['#065F46', '#EA580C', '#1E3A8A', '#7C3AED', '#0F172A'].map((color) => <button key={color} type="button" onClick={() => setBgColor(color)} style={{ backgroundColor: color }} className={`w-6 h-6 rounded-full border-2 ${bgColor === color ? 'border-white ring-2 ring-emerald-500' : 'border-transparent'}`} />)}</div>
            <div className="flex gap-2"><button type="button" onClick={() => setShowCreate(false)} className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold">{t('Cancel')}</button><button type="submit" disabled={publishing || uploading || (!caption.trim() && media.length === 0)} className="flex-1 py-2.5 rounded-xl bg-emerald-700 text-white font-semibold text-sm disabled:opacity-50">{publishing ? t('Publishing…') : t('Publish')} {media.length > 0 ? `(${media.length})` : ''}</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
