export interface CountryInfo {
  code: string;
  name: string;
  region: string;
  currency: string;
  languages: string[];
  flag: string;
}

export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  status: 'complete' | 'partial' | 'planned';
}

export interface User {
  id: string;
  public_id: string;
  username: string;
  email: string | null;
  phone?: string | null;
  display_name: string;
  bio: string;
  avatar_url: string;
  cover_url: string;
  country_code: string;
  city: string;
  website: string;
  languages: string[];
  interests: string[];
  role: 'user' | 'moderator' | 'admin' | 'owner';
  verification_type: string;
  owner_badge: number;
  is_premium: number;
  two_factor_enabled: number;
  email_verified?: number;
  profile_visibility: string;
  searchable: number;
  message_permission: string;
  call_permission: string;
  show_online_status: number;
  show_read_receipts: number;
  notify_messages: number;
  notify_calls: number;
  notify_followed_posts: number;
  notify_social: number;
  notify_live: number;
  low_data_mode: number;
  autoplay_media: number;
  theme_mode: 'light' | 'dark' | 'system';
  interface_language: string;
  font_scale: 'normal' | 'large' | 'xl';
  created_at: string;
}

export interface Post {
  id: string;
  author_id: string;
  author_username: string;
  author_name: string;
  author_avatar: string;
  author_country: string;
  author_verification: string;
  author_owner_badge: number;
  community_id: string | null;
  community_name?: string;
  community_slug?: string;
  content: string;
  post_type: string;
  audience: string;
  category: string;
  country_code: string;
  location_label: string;
  hashtags: string[];
  media: Array<{ url: string; mimeType: string; name?: string; thumbnailUrl?: string }>;
  link_url: string;
  link_title: string;
  reactions: Record<string, number>;
  total_reactions: number;
  comments_count: number;
  reposts_count: number;
  poll_options: Array<{ id: string; label: string; votes_count: number }>;
  user_reaction: string | null;
  is_bookmarked: boolean;
  user_poll_vote: string | null;
  is_following_author: boolean;
  is_ai_assisted: number;
  is_sponsored: number;
  quoted_post?: {
    id: string;
    content: string;
    author_username: string;
    author_name: string;
    verification_type: string;
    owner_badge: number;
  } | null;
  created_at: string;
}

export interface CommentItem {
  id: string;
  post_id: string;
  author_id: string;
  author_username: string;
  author_name: string;
  author_avatar: string;
  author_verification: string;
  author_owner_badge: number;
  parent_comment_id: string | null;
  content: string;
  is_pinned: number;
  created_at: string;
}

export interface StoryItem {
  id: string;
  author_id: string;
  author_username: string;
  author_name: string;
  author_avatar: string;
  author_country: string;
  author_verification: string;
  author_owner_badge: number;
  media_url: string;
  media_type: string;
  session_id?: string;
  caption: string;
  bg_color: string;
  privacy: string;
  is_highlight: number;
  views_count?: number;
  created_at: string;
}
