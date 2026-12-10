import React, { useRef, useState } from 'react';
import { BarChart2, Image, Link2, MapPin, Mic, Save, Send, Sparkles, Video, X } from 'lucide-react';
import { apiFetch, uploadFile } from '../services/api';
import { useApp } from '../context/AppContext';

interface PostComposerProps {
  communityId?: string;
  onPosted: () => void;
}

export const PostComposer: React.FC<PostComposerProps> = ({ communityId, onPosted }) => {
  const { user, t } = useApp();
  const [content, setContent] = useState('');
  const [audience, setAudience] = useState('public');
  const [media, setMedia] = useState<Array<{ url: string; mimeType: string; name?: string }>>([]);
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [showLink, setShowLink] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [isAiAssisted, setIsAiAssisted] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadFile(file);
      setMedia((prev) => [...prev, { url: uploaded.url, mimeType: uploaded.mimeType, name: uploaded.originalName }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Upload failed'));
    }
  };

  const toggleVoiceRecord = async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => chunks.push(ev.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: 'audio/webm' });
        const uploaded = await uploadFile(file);
        setMedia((prev) => [...prev, { url: uploaded.url, mimeType: 'audio/webm', name: 'Voice Note' }]);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError(t('Microphone permission denied or unavailable.'));
    }
  };

  const handleFiroAssist = async () => {
    if (!content.trim()) {
      setError(t('Type a brief idea first, then click FIRO Draft to expand it.'));
      return;
    }
    setAiLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ result: string }>('/api/firo/assist', {
        method: 'POST',
        body: JSON.stringify({
          task: 'post_draft',
          input: content,
        }),
      });
      if (res.result) {
        setContent(res.result);
        setIsAiAssisted(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('FIRO AI is unavailable'));
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmit = async (isDraft = false) => {
    setError('');
    setSubmitting(true);
    try {
      let postType = 'text';
      if (showPoll && pollOptions.some((o) => o.trim())) postType = 'poll';
      else if (media.some((m) => m.mimeType.startsWith('video/'))) postType = 'video';
      else if (media.some((m) => m.mimeType.startsWith('audio/'))) postType = 'voice';
      else if (media.length > 0) postType = 'image';
      else if (linkUrl.trim()) postType = 'link';

      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content,
          postType,
          audience,
          communityId,
          media,
          pollOptions: showPoll ? pollOptions.filter((o) => o.trim()) : [],
          linkUrl,
          locationLabel,
          isDraft,
          isAiAssisted,
        }),
      });

      setContent('');
      setMedia([]);
      setShowPoll(false);
      setPollOptions(['', '']);
      setShowLink(false);
      setLinkUrl('');
      setLocationLabel('');
      setIsAiAssisted(false);
      onPosted();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to publish post'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
      <div className="flex gap-3">
        <div className="w-10 h-10 rounded-full bg-emerald-700 text-white font-bold flex items-center justify-center shrink-0">
          {user?.display_name?.slice(0, 2).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('Share a story, idea, opportunity, or #hashtag across Africa...')}
            className="w-full bg-transparent resize-none outline-none text-sm sm:text-base placeholder:text-slate-400"
          />

          {error && <p className="text-xs text-red-500 mt-1">{error}</p>}

          {media.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {media.map((m, i) => (
                <div key={i} className="relative px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs flex items-center gap-2">
                  <span className="truncate max-w-40">{m.name || t('Attachment')}</span>
                  <button type="button" onClick={() => setMedia((prev) => prev.filter((_, idx) => idx !== i))}>
                    <X className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {showPoll && (
            <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
              <div className="text-xs font-semibold">{t('Poll Options')}</div>
              {pollOptions.map((opt, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={opt}
                  onChange={(e) => setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                  placeholder={`${t('Option')} ${idx + 1}`}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              ))}
              {pollOptions.length < 4 && (
                <button
                  type="button"
                  onClick={() => setPollOptions((prev) => [...prev, ''])}
                  className="text-xs text-emerald-600 font-medium"
                >
                  + {t('Add option')}
                </button>
              )}
            </div>
          )}

          {showLink && (
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="mt-2 w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
            />
          )}

          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*" onChange={handleFileChange} className="hidden" />
              <button type="button" onClick={() => fileInputRef.current?.click()} title={t('Upload Image/Video')} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-700 dark:text-emerald-400">
                <Image className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()} title={t('Upload Video')} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-orange-600">
                <Video className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleVoiceRecord}
                title={t('Record Voice Post')}
                className={`p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${recording ? 'text-red-600 animate-pulse' : 'text-slate-600 dark:text-slate-300'}`}
              >
                <Mic className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => setShowPoll((v) => !v)} title={t('Add Poll')} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300">
                <BarChart2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => setShowLink((v) => !v)} title={t('Add Link')} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300">
                <Link2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const loc = window.prompt(t('Optional city/region label:'), locationLabel);
                  if (loc !== null) setLocationLabel(loc);
                }}
                title={t('Add Voluntary Location')}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <MapPin className="w-4 h-4" />
              </button>
              <button
                  type="button"
                  disabled={aiLoading}
                  onClick={handleFiroAssist}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiLoading ? t('Drafting...') : t('FIRO Draft')}
                </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              >
                <option value="public">🌍 {t('Public')}</option>
                <option value="followers">👥 {t('Followers')}</option>
                <option value="community">🏛️ {t('Community')}</option>
                <option value="only_me">🔒 {t('Only Me')}</option>
              </select>

              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(true)}
                title={t('Save Draft')}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs"
              >
                <Save className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> {t('Post')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
