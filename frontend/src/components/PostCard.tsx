import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark, Flag, Heart, MessageCircle, MoreHorizontal, Pin, Repeat2,
  Send, Share2, Sparkles, Trash2, UserMinus, UserPlus, VolumeX,
} from 'lucide-react';
import { Post, CommentItem } from '../types';
import { VerificationBadges } from './BrandLogo';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../services/api';

const REACTIONS = [
  { key: 'like', emoji: '👍', label: 'Like' },
  { key: 'love', emoji: '❤️', label: 'Love' },
  { key: 'laugh', emoji: '😂', label: 'Laugh' },
  { key: 'celebrate', emoji: '🎉', label: 'Celebrate' },
  { key: 'interesting', emoji: '💡', label: 'Interesting' },
  { key: 'support', emoji: '🤝', label: 'Support' },
  { key: 'sad', emoji: '😢', label: 'Sad' },
  { key: 'angry', emoji: '😡', label: 'Angry' },
] as const;

interface PostCardProps {
  post: Post;
  onRefresh: () => void;
}

export const PostCard: React.FC<PostCardProps> = ({ post, onRefresh }) => {
  const { user, lowDataMode, getCountry, t } = useApp();
  const [showReactions, setShowReactions] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [loadMediaManually, setLoadMediaManually] = useState(false);

  const [localReaction, setLocalReaction] = useState<string | null>(post.user_reaction);
  const [localReactionsMap, setLocalReactionsMap] = useState<Record<string, number>>(post.reactions);
  const [localTotalReactions, setLocalTotalReactions] = useState(post.total_reactions);
  const [localBookmarked, setLocalBookmarked] = useState(post.is_bookmarked);
  const [localPollOptions, setLocalPollOptions] = useState(post.poll_options);
  const [localPollVote, setLocalPollVote] = useState(post.user_poll_vote);

  const country = getCountry(post.country_code || post.author_country);

  const handleReact = async (reactionType: string) => {
    setShowReactions(false);
    try {
      const res = await apiFetch<{ reaction: string | null }>(`/api/posts/${post.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ reactionType }),
      });
      const prev = localReaction;
      const next = res.reaction;
      const updated = { ...localReactionsMap };
      let total = localTotalReactions;
      if (prev) {
        updated[prev] = Math.max(0, (updated[prev] || 1) - 1);
        total = Math.max(0, total - 1);
      }
      if (next) {
        updated[next] = (updated[next] || 0) + 1;
        total += 1;
      }
      setLocalReaction(next);
      setLocalReactionsMap(updated);
      setLocalTotalReactions(total);
    } catch { /* ignore */ }
  };

  const toggleComments = async () => {
    const next = !showComments;
    setShowComments(next);
    if (next) {
      try {
        const res = await apiFetch<{ comments: CommentItem[] }>(`/api/posts/${post.id}/comments`);
        setComments(res.comments);
      } catch { /* ignore */ }
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      const res = await apiFetch<{ comment: CommentItem }>(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentText, parentCommentId: replyTo }),
      });
      setComments((prev) => [...prev, res.comment]);
      setCommentText('');
      setReplyTo(null);
    } catch { /* ignore */ }
  };

  const handlePinComment = async (commentId: string) => {
    try {
      await apiFetch(`/api/posts/comments/${commentId}/pin`, { method: 'POST' });
      const res = await apiFetch<{ comments: CommentItem[] }>(`/api/posts/${post.id}/comments`);
      setComments(res.comments);
    } catch { /* ignore */ }
  };

  const handleVote = async (optionId: string) => {
    if (localPollVote) return;
    try {
      const res = await apiFetch<{ poll_options: Post['poll_options']; user_poll_vote: string }>(`/api/posts/${post.id}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      });
      setLocalPollOptions(res.poll_options);
      setLocalPollVote(res.user_poll_vote);
    } catch { /* ignore */ }
  };

  const handleBookmark = async () => {
    try {
      const res = await apiFetch<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, { method: 'POST' });
      setLocalBookmarked(res.bookmarked);
    } catch { /* ignore */ }
  };

  const handleRepost = async () => {
    try {
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: `Reposted from @${post.author_username}`,
          quotedPostId: post.id,
          repostedPostId: post.id,
        }),
      });
      onRefresh();
    } catch { /* ignore */ }
  };

  const handleReport = async () => {
    setShowMenu(false);
    const reason = window.prompt('Why are you reporting this post? (e.g. Spam, Harassment, Misinformation)');
    if (!reason) return;
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'post', targetId: post.id, category: 'Spam', reason }),
      });
      alert('Report submitted to AfriConnect Moderation.');
    } catch { /* ignore */ }
  };

  const handleDelete = async () => {
    setShowMenu(false);
    if (!window.confirm('Delete this post?')) return;
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
      onRefresh();
    } catch { /* ignore */ }
  };

  const handleFollowToggle = async () => {
    setShowMenu(false);
    try {
      await apiFetch(`/api/users/${post.author_id}/follow`, { method: 'POST' });
      onRefresh();
    } catch { /* ignore */ }
  };

  const handleMuteAuthor = async () => {
    setShowMenu(false);
    try {
      await apiFetch(`/api/users/${post.author_id}/mute`, { method: 'POST' });
      onRefresh();
    } catch { /* ignore */ }
  };

  const totalVotes = localPollOptions.reduce((sum, o) => sum + o.votes_count, 0);
  const currentReactionObj = REACTIONS.find((r) => r.key === localReaction);

  return (
    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs transition">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={`/u/${post.author_username}`}
            className="w-10 h-10 rounded-full bg-emerald-700 text-white font-bold flex items-center justify-center shrink-0 overflow-hidden"
          >
            {post.author_avatar ? (
              <img src={post.author_avatar} alt={post.author_name} className="w-full h-full object-cover" />
            ) : (
              post.author_name.slice(0, 2).toUpperCase()
            )}
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Link to={`/u/${post.author_username}`} className="font-bold text-sm hover:underline truncate">
                {post.author_name}
              </Link>
              <VerificationBadges verificationType={post.author_verification} ownerBadge={post.author_owner_badge} />
              {country && <span title={country.name} className="text-sm">{country.flag}</span>}
              {Boolean(post.is_ai_assisted) && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <Sparkles className="w-2.5 h-2.5" /> {t('AI-Assisted')}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
              <span>@{post.author_username}</span>
              <span>•</span>
              <span>{new Date(post.created_at + 'Z').toLocaleDateString()}</span>
              {post.community_name && (
                <>
                  <span>•</span>
                  <Link to="/communities" className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline">
                    {post.community_name}
                  </Link>
                </>
              )}
              {post.location_label && (
                <>
                  <span>•</span>
                  <span>📍 {post.location_label}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowMenu((v) => !v)}
            aria-label={t('Post options')}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {showMenu && (
            <div className="absolute right-0 mt-1 w-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1 z-20 text-sm">
              {user?.id !== post.author_id && (
                <>
                  <button type="button" onClick={handleFollowToggle} className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                    {post.is_following_author ? <UserMinus className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                    {t(post.is_following_author ? 'Unfollow author' : 'Follow author')}
                  </button>
                  <button type="button" onClick={handleMuteAuthor} className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <VolumeX className="w-4 h-4" /> {t('Mute author')}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => { navigator.clipboard?.writeText(`${window.location.origin}/u/${post.author_username}`); setShowMenu(false); }}
                className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Share2 className="w-4 h-4" /> {t('Copy link')}
              </button>
              <button type="button" onClick={handleReport} className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-amber-600 hover:bg-slate-50 dark:hover:bg-slate-800">
                <Flag className="w-4 h-4" /> {t('Report post')}
              </button>
              {(user?.id === post.author_id || user?.role === 'admin' || user?.role === 'owner') && (
                <button type="button" onClick={handleDelete} className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-red-600 hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Trash2 className="w-4 h-4" /> {t('Delete post')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="mt-3 text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
        {post.content}
      </div>

      {/* Link Preview */}
      {post.link_url && (
        <a
          href={post.link_url}
          target="_blank"
          rel="noreferrer"
          className="mt-3 block p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-emerald-500 transition text-xs"
        >
          <div className="font-semibold text-emerald-700 dark:text-emerald-400 truncate">{post.link_title || post.link_url}</div>
          <div className="text-slate-500 truncate mt-0.5">{post.link_url}</div>
        </a>
      )}

      {/* Quoted Post */}
      {post.quoted_post && (
        <div className="mt-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 text-xs">
          <div className="font-semibold flex items-center gap-1">
            {post.quoted_post.author_name}
            <VerificationBadges verificationType={post.quoted_post.verification_type} ownerBadge={post.quoted_post.owner_badge} />
            <span className="text-slate-500">@{post.quoted_post.author_username}</span>
          </div>
          <p className="mt-1 text-slate-700 dark:text-slate-300">{post.quoted_post.content}</p>
        </div>
      )}

      {/* Poll */}
      {post.post_type === 'poll' && localPollOptions.length > 0 && (
        <div className="mt-3 space-y-2">
          {localPollOptions.map((opt) => {
            const pct = totalVotes > 0 ? Math.round((opt.votes_count / totalVotes) * 100) : 0;
            const votedThis = localPollVote === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={Boolean(localPollVote)}
                onClick={() => handleVote(opt.id)}
                className={`w-full relative overflow-hidden text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm transition ${
                  votedThis ? 'border-emerald-600 font-semibold' : 'border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                }`}
              >
                {localPollVote && (
                  <div className="absolute inset-y-0 left-0 bg-emerald-500/15" style={{ width: `${pct}%` }} />
                )}
                <div className="relative flex justify-between items-center">
                  <span>{opt.label} {votedThis && '✓'}</span>
                  {localPollVote && <span className="font-semibold">{pct}%</span>}
                </div>
              </button>
            );
          })}
          <p className="text-[11px] text-slate-500">{totalVotes} votes</p>
        </div>
      )}

      {/* Media with Low-Data Mode protection */}
      {post.media && post.media.length > 0 && (
        <div className="mt-3">
          {lowDataMode && !loadMediaManually ? (
            <button
              type="button"
              onClick={() => setLoadMediaManually(true)}
              className="w-full py-4 px-4 rounded-xl border border-dashed border-amber-400 bg-amber-50/50 dark:bg-amber-950/20 text-xs font-medium text-amber-800 dark:text-amber-300"
            >
              📶 {t('Low-Data Mode Active — Tap to load')} {post.media.length} {t('media attachment(s)')}
            </button>
          ) : (
            <div className={`grid gap-2 ${post.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {post.media.map((m, idx) => (
                <div key={idx} className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
                  {m.mimeType.startsWith('video/') ? (
                    <video src={m.url} poster={m.thumbnailUrl || undefined} controls className="w-full max-h-96 object-contain" preload="metadata" />
                  ) : m.mimeType.startsWith('audio/') ? (
                    <div className="p-3">
                      <audio src={m.url} controls className="w-full" />
                    </div>
                  ) : (
                    <img src={m.url} alt={m.name || t('Post media')} loading="lazy" className="w-full max-h-96 object-cover" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Action Bar */}
      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleReact(localReaction || 'like')}
            onMouseEnter={() => setShowReactions(true)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition ${
              localReaction ? 'text-orange-600 font-semibold' : ''
            }`}
          >
            {currentReactionObj ? <span>{currentReactionObj.emoji}</span> : <Heart className="w-4 h-4" />}
            <span>{localTotalReactions || t('React')}</span>
          </button>

          {showReactions && (
            <div
              onMouseLeave={() => setShowReactions(false)}
              className="absolute bottom-full left-0 mb-1 flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full px-2 py-1 shadow-lg z-20"
            >
              {REACTIONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  title={t(r.label)}
                  onClick={() => handleReact(r.key)}
                  className="text-lg hover:scale-125 transition-transform p-0.5"
                >
                  {r.emoji}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={toggleComments}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{comments.length || post.comments_count || t('Comment')}</span>
          </button>

          <button
            type="button"
            onClick={handleRepost}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <Repeat2 className="w-4 h-4" />
            <span>{post.reposts_count || t('Repost')}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleBookmark}
          aria-label={t('Bookmark post')}
          className={`p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition ${localBookmarked ? 'text-emerald-600' : ''}`}
        >
          <Bookmark className={`w-4 h-4 ${localBookmarked ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Comments Section */}
      {showComments && (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          {comments.map((c) => (
            <div
              key={c.id}
              className={`p-2.5 rounded-xl text-xs ${
                c.parent_comment_id ? 'ml-6 bg-slate-50 dark:bg-slate-800/40' : 'bg-slate-50 dark:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold">
                  <span>{c.author_name}</span>
                  <VerificationBadges verificationType={c.author_verification} ownerBadge={c.author_owner_badge} />
                  {Boolean(c.is_pinned) && <span className="text-[10px] text-emerald-600 font-bold">📌 {t('Pinned')}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setReplyTo(c.id)} className="text-slate-500 hover:text-emerald-600">
                    {t('Reply')}
                  </button>
                  {user?.id === post.author_id && (
                    <button type="button" onClick={() => handlePinComment(c.id)} className="text-slate-500 hover:text-emerald-600" title={t('Pin comment')}>
                      <Pin className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-slate-700 dark:text-slate-300">{c.content}</p>
            </div>
          ))}

          <form onSubmit={submitComment} className="flex gap-2">
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={replyTo ? t('Write a nested reply...') : t('Write a comment...')}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs outline-none focus:border-emerald-600"
            />
            {replyTo && (
              <button type="button" onClick={() => setReplyTo(null)} className="text-xs text-slate-400 px-2">
                {t('Cancel')}
              </button>
            )}
            <button type="submit" className="px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1">
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </article>
  );
};
