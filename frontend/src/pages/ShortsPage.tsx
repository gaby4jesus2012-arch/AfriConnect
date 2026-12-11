import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Film, Heart, MessageCircle, Plus, Upload, X, ChevronUp, ChevronDown,
  Volume2, VolumeX, Share2, Bookmark, Trash2, Play, RefreshCw, Send, UserPlus, UserCheck,
} from 'lucide-react';
import { apiFetch, uploadFile } from '../services/api';
import { CommentItem, Post } from '../types';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

interface CreatorShortPreview {
  id: string;
  content: string;
  media: Array<{ url: string; mimeType: string }>;
  created_at: string;
  likes: number;
}

interface ShortsCreatorProfile {
  username: string;
  display_name: string;
  avatar_url: string;
  followers_count: number;
  likes_received: number;
  is_following: boolean;
}

export const ShortsPage: React.FC = () => {
  const { user, t } = useApp();
  const [shorts, setShorts] = useState<Post[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [showUpload, setShowUpload] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [caption, setCaption] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [frameTime, setFrameTime] = useState(0);
  const [uploadingThumbnail, setUploadingThumbnail] = useState(false);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const thumbnailInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [creatorProfile, setCreatorProfile] = useState<ShortsCreatorProfile | null>(null);
  const [creatorShorts, setCreatorShorts] = useState<CreatorShortPreview[]>([]);
  const [creatorProfileLoading, setCreatorProfileLoading] = useState(false);
  const [creatorProfileError, setCreatorProfileError] = useState('');
  const [creatorFollowBusy, setCreatorFollowBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartY = useRef<number | null>(null);

  const activeShort = shorts[activeIndex];
  const canManage = Boolean(activeShort && user && activeShort.author_id === user.id);

  const openCreatorProfile = async (username: string) => {
    setCreatorProfileLoading(true);
    setCreatorProfileError('');
    setCreatorProfile(null);
    setCreatorShorts([]);
    try {
      const result = await apiFetch<{ profile: ShortsCreatorProfile; shorts: CreatorShortPreview[] }>(
        `/api/users/shorts-profile/${encodeURIComponent(username)}`
      );
      setCreatorProfile(result.profile);
      setCreatorShorts(result.shorts);
    } catch (error) {
      setCreatorProfileError(error instanceof Error ? error.message : t('Could not load this creator profile.'));
    } finally {
      setCreatorProfileLoading(false);
    }
  };

  const toggleCreatorFollow = async () => {
    if (!creatorProfile || !user || creatorFollowBusy) return;
    setCreatorFollowBusy(true);
    try {
      const result = await apiFetch<{ following: boolean }>(`/api/users/shorts-profile/${encodeURIComponent(creatorProfile.username)}/follow`, { method: 'POST' });
      setCreatorProfile({
        ...creatorProfile,
        is_following: result.following,
        followers_count: Math.max(0, creatorProfile.followers_count + (result.following ? 1 : -1)),
      });
      setShorts((items) => items.map((item) => item.author_username === creatorProfile.username
        ? { ...item, is_following_author: result.following }
        : item));
    } catch (error) {
      setCreatorProfileError(error instanceof Error ? error.message : t('Could not update follow status.'));
    } finally {
      setCreatorFollowBusy(false);
    }
  };

  const viewCreatorShort = async (shortId: string) => {
    if (!creatorProfile) return;
    try {
      const creatorId = shorts.find((post) => post.author_username === creatorProfile.username)?.author_id;
      if (!creatorId) throw new Error('Could not identify this creator.');
      const result = await apiFetch<{ posts: Post[] }>(
        `/api/posts?tab=shorts&authorId=${encodeURIComponent(creatorId)}&limit=60`
      );
      const index = result.posts.findIndex((post) => post.id === shortId);
      if (index < 0) throw new Error('This short is no longer available.');
      setShorts(result.posts);
      setActiveIndex(index);
      setCreatorProfile(null);
    } catch (error) {
      setCreatorProfileError(error instanceof Error ? error.message : 'Could not open this short.');
    }
  };

  const loadShorts = useCallback(async (keepId?: string) => {
    try {
      const res = await apiFetch<{ posts: Post[] }>('/api/posts?tab=shorts&limit=60');
      const list = res.posts || [];
      setShorts(list);
      if (keepId) {
        const idx = list.findIndex((post) => post.id === keepId);
        setActiveIndex(idx >= 0 ? idx : Math.min(activeIndex, Math.max(0, list.length - 1)));
      } else {
        setActiveIndex((current) => Math.min(current, Math.max(0, list.length - 1)));
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('Could not load AfriShorts.'));
    }
  }, [activeIndex]);

  useEffect(() => {
    const requestedId = new URLSearchParams(window.location.search).get('video');
    void loadShorts(requestedId || undefined);
  }, []); // load once on entry

  // A keyed video is mounted for each active short. Muted autoplay is used because
  // browsers permit it more reliably; users can turn sound on with the sound control.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    try { video.currentTime = 0; } catch { /* metadata may not be ready yet */ }
    video.muted = muted;
    video.load();
    const start = () => {
      video.currentTime = 0;
      video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    };
    video.addEventListener('loadeddata', start, { once: true });
    if (video.readyState >= 2) start();
    return () => {
      video.removeEventListener('loadeddata', start);
      video.pause();
    };
  }, [activeShort?.id]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  const move = useCallback((direction: -1 | 1) => {
    setActionError('');
    setShowComments(false);
    setActiveIndex((current) => Math.max(0, Math.min(shorts.length - 1, current + direction)));
  }, [shorts.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable || showUpload || showComments || confirmDelete)) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
      if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
      if (event.key === ' ') {
        event.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
        else { video.pause(); setPlaying(false); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [move, showUpload, showComments, confirmDelete]);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) { setUploadError(t('Choose a video file.')); return; }
    setUploading(true); setUploadError('');
    try {
      const result = await uploadFile(file);
      setVideoUrl(result.url);
      setThumbnailUrl('');
      setFrameTime(0);
      setVideoDuration(0);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t('Video upload failed.'));
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const captureThumbnail = async () => {
    const video = previewVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setUploadError(t('Wait for the video preview to load before selecting a frame.'));
      return;
    }
    setUploadingThumbnail(true);
    setUploadError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare the thumbnail image.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not capture this video frame.')), 'image/jpeg', 0.88));
      const file = new File([blob], 'africonnect-short-thumbnail.jpg', { type: 'image/jpeg' });
      const uploaded = await uploadFile(file);
      setThumbnailUrl(uploaded.url);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t('Could not capture a thumbnail. You can upload an image instead.'));
    } finally { setUploadingThumbnail(false); }
  };

  const handleThumbnailUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setUploadError(t('Choose an image for the thumbnail.')); return; }
    setUploadingThumbnail(true);
    setUploadError('');
    try {
      const uploaded = await uploadFile(file);
      setThumbnailUrl(uploaded.url);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t('Thumbnail upload failed.'));
    } finally { setUploadingThumbnail(false); }
  };

  const publishShort = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!videoUrl || uploading) return;
    setBusyAction('publish'); setUploadError('');
    try {
      const result = await apiFetch<{ post: Post }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: caption,
          postType: 'short',
          media: [{ url: videoUrl, mimeType: 'video', name: 'AfriShort', ...(thumbnailUrl ? { thumbnailUrl } : {}) }],
        }),
      });
      setCaption(''); setVideoUrl(''); setThumbnailUrl(''); setVideoDuration(0); setFrameTime(0); setShowUpload(false);
      await loadShorts(result.post?.id);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t('Could not publish this short.'));
    } finally { setBusyAction(''); }
  };

  const toggleLike = async () => {
    if (!activeShort || busyAction) return;
    const previous = activeShort;
    const hadLike = previous.user_reaction === 'like';
    setShorts((items) => items.map((item) => item.id !== previous.id ? item : {
      ...item,
      user_reaction: hadLike ? null : 'like',
      total_reactions: Math.max(0, item.total_reactions + (hadLike ? -1 : 1)),
      reactions: { ...item.reactions, like: Math.max(0, (item.reactions.like || 0) + (hadLike ? -1 : 1)) },
    }));
    setBusyAction('like'); setActionError('');
    try {
      const result = await apiFetch<{ reaction: string | null }>(`/api/posts/${previous.id}/react`, {
        method: 'POST', body: JSON.stringify({ reactionType: 'like' }),
      });
      setShorts((items) => items.map((item) => item.id === previous.id ? { ...item, user_reaction: result.reaction } : item));
    } catch (error) {
      setShorts((items) => items.map((item) => item.id === previous.id ? previous : item));
      setActionError(error instanceof Error ? error.message : t('Could not update reaction.'));
    } finally { setBusyAction(''); }
  };

  const openComments = async () => {
    if (!activeShort) return;
    setShowComments(true); setCommentsLoading(true); setActionError('');
    try {
      const result = await apiFetch<{ comments: CommentItem[] }>(`/api/posts/${activeShort.id}/comments`);
      setComments(result.comments || []);
    } catch (error) { setActionError(error instanceof Error ? error.message : t('Could not load comments.')); }
    finally { setCommentsLoading(false); }
  };

  const submitComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeShort || !commentText.trim() || busyAction) return;
    setBusyAction('comment');
    try {
      const result = await apiFetch<{ comment: CommentItem }>(`/api/posts/${activeShort.id}/comments`, {
        method: 'POST', body: JSON.stringify({ content: commentText.trim() }),
      });
      setComments((items) => [...items, result.comment]);
      setShorts((items) => items.map((item) => item.id === activeShort.id ? { ...item, comments_count: item.comments_count + 1 } : item));
      setCommentText('');
    } catch (error) { setActionError(error instanceof Error ? error.message : t('Could not post comment.')); }
    finally { setBusyAction(''); }
  };

  const shareShort = async () => {
    if (!activeShort) return;
    const url = `${window.location.origin}/shorts?video=${encodeURIComponent(activeShort.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: 'AfriShorts', text: activeShort.content, url });
      else { await navigator.clipboard.writeText(url); setActionError(t('Short link copied.')); }
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') setActionError(t('Could not share this short.'));
    }
  };

  const toggleBookmark = async () => {
    if (!activeShort || busyAction) return;
    setBusyAction('bookmark');
    try {
      const result = await apiFetch<{ bookmarked: boolean }>(`/api/posts/${activeShort.id}/bookmark`, { method: 'POST' });
      setShorts((items) => items.map((item) => item.id === activeShort.id ? { ...item, is_bookmarked: result.bookmarked } : item));
    } catch (error) { setActionError(error instanceof Error ? error.message : t('Could not save this short.')); }
    finally { setBusyAction(''); }
  };

  const deleteShort = async () => {
    if (!activeShort || !canManage || busyAction) return;
    const deletedId = activeShort.id;
    setBusyAction('delete'); setActionError('');
    try {
      await apiFetch(`/api/posts/${deletedId}`, { method: 'DELETE' });
      const next = shorts.filter((item) => item.id !== deletedId);
      setShorts(next);
      setActiveIndex((index) => Math.min(index, Math.max(0, next.length - 1)));
      setConfirmDelete(false);
      setShowComments(false);
    } catch (error) { setActionError(error instanceof Error ? error.message : t('Could not delete this short.')); }
    finally { setBusyAction(''); }
  };

  const onTouchStart = (event: React.TouchEvent) => { touchStartY.current = event.touches[0]?.clientY ?? null; };
  const onTouchEnd = (event: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const delta = touchStartY.current - (event.changedTouches[0]?.clientY ?? touchStartY.current);
    if (Math.abs(delta) > 55) move(delta > 0 ? 1 : -1);
    touchStartY.current = null;
  };

  return (
    <div className="afri-shorts-shell w-full max-w-6xl mx-auto">
      <style>{`
        .afri-shorts-shell { height: calc(100dvh - 5.25rem); min-height: 520px; overflow: hidden; }
        .afri-shorts-stage { height: 100%; min-height: 0; display: flex; align-items: center; justify-content: center; gap: .75rem; }
        .afri-shorts-frame { position: relative; height: 100%; max-height: 900px; width: min(100%, 520px); aspect-ratio: 9 / 16; background: #050505; overflow: hidden; border-radius: 1.25rem; }
        .afri-shorts-video { width: 100%; height: 100%; object-fit: contain; background: #050505; }
        .afri-shorts-rail { display: flex; align-items: center; gap: .65rem; }
        .afri-shorts-actions { display: flex; flex-direction: column; align-items: center; gap: .8rem; }
        .afri-shorts-navigation { display: flex; flex-direction: column; align-items: center; gap: .4rem; }
        .afri-shorts-actions button { color: #475569; }
        .dark .afri-shorts-actions button { color: #cbd5e1; }
        @media (max-width: 767px) {
          .afri-shorts-shell { height: calc(100dvh - 8.5rem); min-height: 420px; margin: -0.25rem -0.25rem 0; width: calc(100% + .5rem); }
          .afri-shorts-stage { position: relative; flex-direction: column; }
          .afri-shorts-frame { flex: 1 1 auto; width: 100%; max-height: none; border-radius: 0; }
          .afri-shorts-rail { flex: 0 0 76px; width: 100%; justify-content: center; gap: .8rem; padding: .25rem .4rem; background: inherit; }
          .afri-shorts-actions { flex: 1 1 auto; width: auto; flex-direction: row; justify-content: space-around; gap: .15rem; }
          .afri-shorts-actions button { flex-shrink: 0; }
          .afri-shorts-navigation { flex: 0 0 36px; }
        }
      `}</style>

      <div className="flex items-center justify-between gap-3 mb-3 px-1">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold flex items-center gap-2"><Film className="w-5 h-5 text-orange-600" /> AfriShorts</h1>
          <p className="text-xs text-slate-500">{t('Short videos from creators across Africa')}</p>
        </div>
        <button type="button" onClick={() => setShowUpload(true)} className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold">
          <Plus className="w-4 h-4" /> {t('Upload Short')}
        </button>
      </div>

      {actionError && <div role="status" className="mb-2 mx-1 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">{t(actionError)}</div>}

      {shorts.length === 0 ? (
        <div className="h-[70%] min-h-72 flex flex-col items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <Film className="w-10 h-10 text-slate-400" />
          <p className="text-sm font-semibold">{t('No AfriShorts uploaded yet')}</p>
          <p className="text-xs text-slate-500">{t('Be the first to share a short video.')}</p>
          <button type="button" onClick={() => setShowUpload(true)} className="px-4 py-2 rounded-xl bg-orange-600 text-white text-sm font-semibold">{t('Upload your first short')}</button>
        </div>
      ) : (
        <div className="afri-shorts-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <div className="afri-shorts-frame shadow-2xl">
            {activeShort?.media?.[0]?.url ? (
              <video
                key={activeShort.id}
                ref={videoRef}
                src={activeShort.media[0].url}
                poster={activeShort.media[0].thumbnailUrl || undefined}
                className="afri-shorts-video"
                autoPlay
                muted={muted}
                loop
                playsInline
                preload="auto"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onClick={() => {
                  const video = videoRef.current;
                  if (!video) return;
                  if (video.paused) video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
                  else { video.pause(); setPlaying(false); }
                }}
                onError={() => setActionError(t('This video could not be played. Try another short or refresh the feed.'))}
              />
            ) : <div className="absolute inset-0 flex items-center justify-center text-sm text-white">{t('Video unavailable')}</div>}

            {!playing && activeShort?.media?.[0]?.url && (
              <button type="button" onClick={() => videoRef.current?.play().then(() => setPlaying(true)).catch(() => setActionError(t('Playback was blocked. Tap again to play.')))} aria-label={t('Play video')} className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/55 text-white grid place-items-center">
                <Play className="w-8 h-8 fill-current ml-1" />
              </button>
            )}

            <div className="absolute inset-x-0 top-0 p-3 flex items-start justify-between pointer-events-none bg-gradient-to-b from-black/45 to-transparent">
              <span className="text-white text-xs font-semibold drop-shadow">{activeIndex + 1} / {shorts.length}</span>
              <button type="button" onClick={() => setMuted((value) => !value)} aria-label={t(muted ? 'Turn sound on' : 'Mute video')} className="pointer-events-auto w-10 h-10 rounded-full bg-black/45 text-white grid place-items-center">
                {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
            </div>

            <div className="absolute bottom-0 left-0 right-16 p-4 pt-10 text-white bg-gradient-to-t from-black/85 via-black/35 to-transparent">
              <div className="font-bold text-sm flex items-center gap-1.5">@{activeShort?.author_username}<VerificationBadges verificationType={activeShort?.author_verification || ''} ownerBadge={activeShort?.author_owner_badge || 0} /></div>
              {activeShort?.content && <p className="text-sm mt-1 whitespace-pre-wrap break-words line-clamp-4">{activeShort.content}</p>}
            </div>

          </div>
          <aside className="afri-shorts-rail" aria-label={t('Short actions and navigation')}>
            <div className="afri-shorts-actions">
            <button
              type="button"
              onClick={() => activeShort?.author_username && void openCreatorProfile(activeShort.author_username)}
              aria-label={`Open @${activeShort?.author_username || 'creator'} Shorts profile`}
              title={t('View creator profile')}
              className="w-11 h-11 rounded-full border-2 border-white bg-slate-200 dark:bg-slate-700 overflow-hidden grid place-items-center shadow"
            >
              {activeShort?.author_avatar
                ? <img src={activeShort.author_avatar} alt="" className="w-full h-full object-cover" />
                : <span className="text-sm font-bold">{activeShort?.author_name?.slice(0, 1).toUpperCase() || '@'}</span>}
            </button>
            <button type="button" onClick={toggleLike} disabled={busyAction === 'like'} aria-label={t(activeShort?.user_reaction === 'like' ? 'Unlike short' : 'Like short')} className="flex flex-col items-center gap-1 disabled:opacity-60">
              <Heart className={`w-7 h-7 ${activeShort?.user_reaction === 'like' ? 'fill-orange-500 text-orange-500' : ''}`} />
              <span className="text-[11px] font-semibold">{activeShort?.total_reactions || 0}</span>
            </button>
            <button type="button" onClick={openComments} aria-label={t('Open comments')} className="flex flex-col items-center gap-1"><MessageCircle className="w-7 h-7" /><span className="text-[11px] font-semibold">{activeShort?.comments_count || 0}</span></button>
            <button type="button" onClick={shareShort} aria-label={t('Share short')} className="flex flex-col items-center gap-1"><Share2 className="w-6 h-6" /><span className="text-[11px]">{t('Share')}</span></button>
            <button type="button" onClick={toggleBookmark} aria-label={t('Save short')} className="flex flex-col items-center gap-1"><Bookmark className={`w-6 h-6 ${activeShort?.is_bookmarked ? 'fill-emerald-600 text-emerald-600' : ''}`} /><span className="text-[11px]">{t('Save')}</span></button>
            {canManage && <button type="button" onClick={() => setConfirmDelete(true)} aria-label={t('Delete your short')} className="flex flex-col items-center gap-1 text-red-600"><Trash2 className="w-6 h-6" /><span className="text-[11px]">{t('Delete')}</span></button>}
            </div>
            <div className="afri-shorts-navigation" aria-label={t('Short navigation')}>
              <button type="button" onClick={() => move(-1)} disabled={activeIndex === 0} aria-label={t('Previous short')} title={t('Previous short (↑)')} className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 grid place-items-center disabled:opacity-25"><ChevronUp className="w-[18px] h-[18px]" /></button>
              <button type="button" onClick={() => move(1)} disabled={activeIndex >= shorts.length - 1} aria-label={t('Next short')} title={t('Next short (↓)')} className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 grid place-items-center disabled:opacity-25"><ChevronDown className="w-[18px] h-[18px]" /></button>
            </div>
          </aside>
        </div>
      )}

      {(creatorProfileLoading || creatorProfileError || creatorProfile) && (
        <div className="fixed inset-0 z-[55] bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('Creator Shorts profile')}>
          <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            <div className="sticky top-0 z-10 flex items-center justify-between p-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-700">
              <h2 className="font-bold">{t('Creator profile')}</h2>
              <button
                type="button"
                onClick={() => { setCreatorProfile(null); setCreatorProfileError(''); }}
                aria-label={t('Close creator profile')}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {creatorProfileLoading ? (
              <p className="p-10 text-center text-sm text-slate-500">{t('Loading creator profile...')}</p>
            ) : creatorProfileError && !creatorProfile ? (
              <p role="alert" className="p-6 text-center text-sm text-amber-700 dark:text-amber-300">{creatorProfileError}</p>
            ) : creatorProfile && (
              <div className="p-5 space-y-5">
                <div className="flex flex-col items-center text-center gap-3">
                  <div className="w-20 h-20 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 grid place-items-center text-2xl font-bold">
                    {creatorProfile.avatar_url
                      ? <img src={creatorProfile.avatar_url} alt="" className="w-full h-full object-cover" />
                      : creatorProfile.display_name.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <h3 className="font-bold text-lg">{creatorProfile.display_name}</h3>
                    <p className="text-sm text-slate-500">@{creatorProfile.username}</p>
                  </div>
                  {user?.username !== creatorProfile.username && user && (
                    <button
                      type="button"
                      onClick={() => void toggleCreatorFollow()}
                      disabled={creatorFollowBusy}
                      className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 ${
                        creatorProfile.is_following
                          ? 'border border-slate-300 dark:border-slate-700'
                          : 'bg-orange-600 text-white'
                      }`}
                    >
                      {creatorProfile.is_following ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                      {t(creatorProfile.is_following ? 'Following' : 'Follow')}
                    </button>
                  )}
                  <div className="flex items-center justify-center gap-8 pt-1">
                    <div>
                      <strong className="block text-lg">{creatorProfile.followers_count.toLocaleString()}</strong>
                      <span className="text-xs text-slate-500">{t('Followers')}</span>
                    </div>
                    <div>
                      <strong className="block text-lg">{creatorProfile.likes_received.toLocaleString()}</strong>
                      <span className="text-xs text-slate-500">{t('Likes')}</span>
                    </div>
                  </div>
                </div>
                <div>
                  <h4 className="mb-3 text-sm font-bold">{t('Shorts')}</h4>
                  {creatorShorts.length ? (
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                      {creatorShorts.map((short) => (
                        <button
                          key={short.id}
                          type="button"
                          onClick={() => void viewCreatorShort(short.id)}
                          aria-label={`${t('Play creator short with')} ${short.likes} ${t('likes')}`}
                          className="relative aspect-[9/14] overflow-hidden rounded-xl bg-slate-200 dark:bg-slate-800 text-left"
                        >
                          {short.media[0]?.url && (
                            <video src={short.media[0].url} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover" />
                          )}
                          <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 p-2 text-xs text-white bg-gradient-to-t from-black/80 to-transparent">
                            <span className="line-clamp-2 min-w-0">{short.content || 'AfriShort'}</span>
                            <span className="shrink-0">♥ {short.likes}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : <p className="py-8 text-center text-sm text-slate-500">{t('No public Shorts yet.')}</p>}
                </div>
                {creatorProfileError && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{creatorProfileError}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      {showUpload && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('Upload AfriShort')}>
          <form onSubmit={publishShort} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between"><h3 className="font-bold text-base">{t('Upload AfriShort')}</h3><button type="button" onClick={() => setShowUpload(false)} aria-label={t('Close upload')}><X className="w-5 h-5" /></button></div>
            <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center cursor-pointer hover:border-emerald-500">
              <Upload className="w-6 h-6 mx-auto text-slate-400 mb-2" />
              <span className="text-xs font-medium block">{uploading ? t('Uploading...') : videoUrl ? `✓ ${t('Video ready')}` : t('Select a video file')}</span>
              <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" onChange={handleFile} className="sr-only" />
            </label>
            {videoUrl && (
              <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-xs font-semibold">{t('Choose your AfriShort thumbnail')}</div>
                <video ref={previewVideoRef} src={videoUrl} controls playsInline preload="metadata" className="w-full max-h-56 rounded-lg bg-black" onLoadedMetadata={(event) => { setVideoDuration(event.currentTarget.duration || 0); setFrameTime(0); }} onSeeked={(event) => setFrameTime(event.currentTarget.currentTime)} />
                <label className="block text-[11px] text-slate-500">{t('Scrub the timeline to the frame you want')} · {frameTime.toFixed(1)}s</label>
                <input type="range" min="0" max={Math.max(0, videoDuration)} step="0.1" value={Math.min(frameTime, videoDuration || 0)} onChange={(event) => { const next = Number(event.target.value); setFrameTime(next); if (previewVideoRef.current) previewVideoRef.current.currentTime = next; }} className="w-full accent-emerald-600" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={!videoDuration || uploadingThumbnail} onClick={() => void captureThumbnail()} className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50">{uploadingThumbnail ? t('Saving thumbnail…') : t('Use selected frame')}</button>
                  <button type="button" disabled={uploadingThumbnail} onClick={() => thumbnailInputRef.current?.click()} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">{t('Upload thumbnail image')}</button>
                  <input ref={thumbnailInputRef} type="file" accept="image/*" onChange={handleThumbnailUpload} className="hidden" />
                </div>
                {thumbnailUrl && <div className="flex items-center gap-3"><img src={thumbnailUrl} alt={t('AfriShort thumbnail preview')} className="w-20 h-28 rounded-lg object-cover border border-slate-200" /><span className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">{t('Thumbnail ready')}</span><button type="button" onClick={() => setThumbnailUrl('')} className="text-xs text-red-600">{t('Remove')}</button></div>}
              </div>
            )}
            {uploadError && <p role="alert" className="text-xs text-red-600">{uploadError}</p>}
            <textarea rows={3} value={caption} onChange={(event) => setCaption(event.target.value)} placeholder={t('Write a caption... #hashtags')} className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <button type="submit" disabled={!videoUrl || uploading || busyAction === 'publish'} className="w-full py-2.5 rounded-xl bg-orange-600 text-white font-semibold text-sm disabled:opacity-50">{busyAction === 'publish' ? t('Publishing...') : t('Publish AfriShort')}</button>
          </form>
        </div>
      )}

      {showComments && activeShort && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('Short comments')}>
          <div className="w-full sm:max-w-lg max-h-[85dvh] bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700"><h3 className="font-bold">{t('Comments')} ({activeShort.comments_count})</h3><button type="button" onClick={() => setShowComments(false)} aria-label={t('Close comments')}><X className="w-5 h-5" /></button></div>
            <div className="overflow-y-auto flex-1 py-3 space-y-3">
              {commentsLoading ? <p className="text-sm text-slate-500 text-center py-8">{t('Loading comments...')}</p> : comments.length ? comments.map((comment) => <div key={comment.id} className="flex gap-2"><div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 shrink-0 overflow-hidden">{comment.author_avatar && <img src={comment.author_avatar} alt="" className="w-full h-full object-cover" />}</div><div className="min-w-0"><p className="text-xs font-bold">@{comment.author_username}</p><p className="text-sm break-words">{comment.content}</p></div></div>) : <p className="text-sm text-slate-500 text-center py-8">{t('No comments yet. Start the conversation.')}</p>}
            </div>
            <form onSubmit={submitComment} className="flex gap-2 pt-3 border-t border-slate-200 dark:border-slate-700"><input value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder={t('Add a comment...')} className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" /><button disabled={!commentText.trim() || busyAction === 'comment'} type="submit" aria-label={t('Post comment')} className="px-3 rounded-xl bg-orange-600 text-white disabled:opacity-50"><Send className="w-4 h-4" /></button></form>
          </div>
        </div>
      )}

      {confirmDelete && activeShort && (
        <div className="fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label={t('Confirm delete short')}>
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-3"><h3 className="font-bold">{t('Delete this short?')}</h3><p className="text-sm text-slate-500">{t('This will remove the short from AfriShorts. This action cannot be undone.')}</p><div className="flex gap-2 justify-end"><button type="button" onClick={() => setConfirmDelete(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">{t('Cancel')}</button><button type="button" onClick={deleteShort} disabled={busyAction === 'delete'} className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold disabled:opacity-50">{busyAction === 'delete' ? t('Deleting...') : t('Delete short')}</button></div></div>
        </div>
      )}
    </div>
  );
};
