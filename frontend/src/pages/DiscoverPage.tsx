import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3, Lock, Mic, MicOff, Newspaper, PhoneOff, Plus, Radio,
  Trash2, TrendingUp, UserCheck, UserPlus, Users, Video, VideoOff, Wallet,
} from 'lucide-react';
import { apiFetch, getAuthToken, uploadFile } from '../services/api';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

interface LiveRoomInvitedUser {
  id: string;
  public_id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  follows_host?: number;
}

interface LiveRoomItem {
  id: string;
  streamer_id: string;
  streamer_username: string;
  streamer_name: string;
  streamer_verification?: string;
  streamer_owner_badge?: number;
  title: string;
  category: string;
  mode: 'audio' | 'video';
  requires_password: boolean;
  status: 'ready' | 'live' | 'ended';
  active_participants: number;
  max_participants: number;
  is_host: boolean;
  is_invited: boolean;
  follows_host: boolean;
  can_enter: boolean;
  invited_users?: LiveRoomInvitedUser[];
  created_at: string;
}

interface InviteCandidate {
  id: string;
  public_id: string;
  username: string;
  display_name: string;
  follows_you?: number;
}

interface RoomParticipant {
  id: string;
  username: string;
  display_name: string;
  verification_type?: string;
  owner_badge?: number;
}

interface RemoteStreamEntry {
  userId: string;
  stream: MediaStream;
}

const NEWS_SECTIONS = ['All', 'Culture', 'News', 'Africa', 'Tech', 'Business', 'Sports', 'Community', 'Diaspora', 'Policy'];
const LIVE_CATEGORIES = ['Community Discussion', 'Culture & Music', 'Tech & Startups', 'News Briefing', 'Q&A', 'Creator Hangout'];

const RoomMediaTile: React.FC<{
  stream: MediaStream | null;
  label: string;
  mode: 'audio' | 'video';
  muted?: boolean;
  isLocal?: boolean;
}> = ({ stream, label, mode, muted = false, isLocal = false }) => {
  const mediaRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) {
      void el.play().catch(() => {});
    }
  }, [stream]);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-slate-900 border border-slate-800 aspect-video flex items-center justify-center">
      {mode === 'video' && stream ? (
        <video
          ref={mediaRef}
          autoPlay
          playsInline
          muted={muted}
          className={`w-full h-full object-cover ${isLocal ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-slate-200 p-4 text-center">
          {stream && (
            <video ref={mediaRef} autoPlay playsInline muted={muted} className="hidden" />
          )}
          <div className="w-12 h-12 rounded-full bg-emerald-700/80 flex items-center justify-center font-bold text-lg">
            {label.slice(0, 1).toUpperCase()}
          </div>
          <span className="text-xs font-semibold">{mode === 'audio' ? 'Voice Active' : 'Connecting Media...'}</span>
        </div>
      )}
      <div className="absolute bottom-2 left-2 px-2.5 py-1 rounded-full bg-black/65 text-white text-[11px] font-semibold">
        {label}
      </div>
    </div>
  );
};

export const DiscoverPage: React.FC = () => {
  const { user, countries, t } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const highlightedRoomId = searchParams.get('room') || '';

  const [tab, setTab] = useState<'news' | 'live' | 'creator' | 'wallet'>(
    initialTab === 'live' || initialTab === 'creator' || initialTab === 'wallet' ? initialTab : 'news'
  );

  // News & Culture state
  const [articles, setArticles] = useState<Array<Record<string, any>>>([]);
  const [newsSectionFilter, setNewsSectionFilter] = useState<string>('All');
  const [showNewsComposer, setShowNewsComposer] = useState(false);
  const [newsTitle, setNewsTitle] = useState('');
  const [newsSection, setNewsSection] = useState('Culture');
  const [newsCountry, setNewsCountry] = useState(user?.country_code || '');
  const [newsSummary, setNewsSummary] = useState('');
  const [newsContent, setNewsContent] = useState('');
  const [newsImageUrl, setNewsImageUrl] = useState('');
  const [newsSubmitting, setNewsSubmitting] = useState(false);
  const [newsFeedback, setNewsFeedback] = useState('');

  // Live Rooms state
  const [streams, setStreams] = useState<LiveRoomItem[]>([]);
  const [creatorStats, setCreatorStats] = useState<Record<string, any> | null>(null);

  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [roomTitle, setRoomTitle] = useState('');
  const [roomCategory, setRoomCategory] = useState('Community Discussion');
  const [roomMode, setRoomMode] = useState<'video' | 'audio'>('video');
  const [roomPassword, setRoomPassword] = useState('');
  const [startImmediately, setStartImmediately] = useState(true);
  const [selectedInviteIds, setSelectedInviteIds] = useState<string[]>([]);
  const [inviteCandidates, setInviteCandidates] = useState<InviteCandidate[]>([]);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [roomNotice, setRoomNotice] = useState('');
  const [roomPasswords, setRoomPasswords] = useState<Record<string, string>>({});
  const [inviteInputs, setInviteInputs] = useState<Record<string, string>>({});
  const [roomBusy, setRoomBusy] = useState(false);

  // Active Live Room WebRTC & Gated Chat state
  const [joinedRoom, setJoinedRoom] = useState<LiveRoomItem | null>(null);
  const [roomParticipants, setRoomParticipants] = useState<RoomParticipant[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<RemoteStreamEntry[]>([]);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [liveChat, setLiveChat] = useState<Array<{ senderName: string; text: string; createdAt?: string }>>([]);
  const [chatInput, setChatInput] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const joinedRoomRef = useRef<LiveRoomItem | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceServersRef = useRef<RTCIceServer[] | null>(null);
  const queuedIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());

  joinedRoomRef.current = joinedRoom;

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'news' || paramTab === 'live' || paramTab === 'creator' || paramTab === 'wallet') {
      setTab(paramTab);
    }
  }, [searchParams]);

  const loadNews = async (section = newsSectionFilter) => {
    try {
      const qs = section && section !== 'All' ? `?section=${encodeURIComponent(section)}` : '';
      const r = await apiFetch<{ articles: any[] }>(`/api/ecosystem/news${qs}`);
      setArticles(r.articles);
    } catch { /* ignore */ }
  };

  const loadLiveRooms = async () => {
    try {
      const r = await apiFetch<{ streams: LiveRoomItem[] }>('/api/ecosystem/live');
      setStreams(r.streams);
    } catch { /* ignore */ }
  };

  const loadInviteCandidates = async (q = '') => {
    if (!user) return;
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const r = await apiFetch<{ candidates: InviteCandidate[] }>(`/api/ecosystem/live/invite-candidates${qs}`);
      setInviteCandidates(r.candidates);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    void loadNews(newsSectionFilter);
  }, [newsSectionFilter]);

  useEffect(() => {
    void loadLiveRooms();
    apiFetch<{ stats: any }>('/api/ecosystem/creator/analytics').then((r) => setCreatorStats(r.stats)).catch(() => {});
  }, []);

  useEffect(() => {
    if (tab !== 'live') return;
    void loadLiveRooms();
    void loadInviteCandidates(candidateSearch);
    const intervalId = window.setInterval(() => {
      void loadLiveRooms();
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [tab]);

  const closePeer = (peerUserId: string) => {
    peersRef.current.get(peerUserId)?.close();
    peersRef.current.delete(peerUserId);
    queuedIceRef.current.delete(peerUserId);
    setRemoteStreams((prev) => prev.filter((item) => item.userId !== peerUserId));
  };

  const cleanupRoomMedia = (notifyServer = true) => {
    const active = joinedRoomRef.current;
    if (notifyServer && active && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'live_room:leave', roomId: active.id }));
    }
    peersRef.current.forEach((peer) => peer.close());
    peersRef.current.clear();
    queuedIceRef.current.clear();
    iceServersRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStreams([]);
    setRoomParticipants([]);
    setMicMuted(false);
    setCameraOff(false);
    setLiveChat([]);
    joinedRoomRef.current = null;
    setJoinedRoom(null);
  };

  const sendRoomSignal = (payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      throw new Error('Live connection is not ready. Please try again.');
    }
    wsRef.current.send(JSON.stringify(payload));
  };

  const createRoomPeer = (roomId: string, remoteUserId: string): RTCPeerConnection => {
    const existing = peersRef.current.get(remoteUserId);
    if (existing) return existing;
    const stream = localStreamRef.current;
    if (!stream || !iceServersRef.current) throw new Error('Live room media is not initialized.');

    const peer = new RTCPeerConnection({ iceServers: iceServersRef.current });
    peersRef.current.set(remoteUserId, peer);
    for (const track of stream.getTracks()) peer.addTrack(track, stream);

    peer.ontrack = (event) => {
      const remoteStream = event.streams[0];
      if (!remoteStream) return;
      setRemoteStreams((prev) => [
        ...prev.filter((entry) => entry.userId !== remoteUserId),
        { userId: remoteUserId, stream: remoteStream },
      ]);
    };

    peer.onicecandidate = (event) => {
      if (!event.candidate) return;
      try {
        sendRoomSignal({
          type: 'live_room:signal',
          roomId,
          targetUserId: remoteUserId,
          candidate: event.candidate.toJSON(),
        });
      } catch { /* ignore */ }
    };

    return peer;
  };

  const connectToRoomPeers = async (roomId: string, remoteUserIds: string[]) => {
    for (const remoteUserId of remoteUserIds) {
      if (remoteUserId === user?.id || peersRef.current.has(remoteUserId)) continue;
      try {
        const peer = createRoomPeer(roomId, remoteUserId);
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        sendRoomSignal({
          type: 'live_room:signal',
          roomId,
          targetUserId: remoteUserId,
          description: peer.localDescription,
        });
      } catch (err) {
        setRoomNotice(err instanceof Error ? err.message : 'Could not connect to a live participant.');
      }
    }
  };

  const handleRoomSignal = async (data: Record<string, any>) => {
    const roomId = String(data.roomId || '');
    const remoteUserId = String(data.fromUserId || '');
    if (!roomId || !remoteUserId || joinedRoomRef.current?.id !== roomId) return;
    try {
      if (data.description) {
        const peer = createRoomPeer(roomId, remoteUserId);
        await peer.setRemoteDescription(data.description as RTCSessionDescriptionInit);
        for (const candidate of queuedIceRef.current.get(remoteUserId) || []) {
          await peer.addIceCandidate(candidate);
        }
        queuedIceRef.current.delete(remoteUserId);
        if (data.description.type === 'offer') {
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          sendRoomSignal({
            type: 'live_room:signal',
            roomId,
            targetUserId: remoteUserId,
            description: peer.localDescription,
          });
        }
        return;
      }
      if (data.candidate) {
        const candidate = data.candidate as RTCIceCandidateInit;
        const peer = peersRef.current.get(remoteUserId);
        if (peer?.remoteDescription) {
          await peer.addIceCandidate(candidate);
        } else {
          const queued = queuedIceRef.current.get(remoteUserId) || [];
          queued.push(candidate);
          queuedIceRef.current.set(remoteUserId, queued);
        }
      }
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Live signaling error.');
    }
  };

  useEffect(() => {
    if (tab !== 'live') {
      cleanupRoomMedia(true);
      return;
    }
    const token = getAuthToken();
    if (!token) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`);
    ws.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'live_chat' && joinedRoomRef.current?.id === d.streamId) {
          setLiveChat((prev) => [...prev.slice(-49), { senderName: d.senderName, text: d.text, createdAt: d.createdAt }]);
        } else if (d.type === 'live_room:roster' && joinedRoomRef.current?.id === d.roomId) {
          const participants = Array.isArray(d.participants) ? d.participants as RoomParticipant[] : [];
          const peerIds = Array.isArray(d.participantIds) ? d.participantIds as string[] : [];
          setRoomParticipants(participants);
          void connectToRoomPeers(d.roomId, peerIds);
        } else if (d.type === 'live_room:participant-joined' && joinedRoomRef.current?.id === d.roomId) {
          const participant = d.participant as RoomParticipant | undefined;
          if (participant) {
            setRoomParticipants((prev) => prev.some((p) => p.id === participant.id) ? prev : [...prev, participant]);
          }
        } else if (d.type === 'live_room:participant-left' && joinedRoomRef.current?.id === d.roomId) {
          closePeer(String(d.userId || ''));
          setRoomParticipants((prev) => prev.filter((p) => p.id !== d.userId));
        } else if (d.type === 'live_room:signal' && joinedRoomRef.current?.id === d.roomId) {
          void handleRoomSignal(d);
        } else if ((d.type === 'live_room:ended' || d.type === 'live_room:kicked') && joinedRoomRef.current?.id === d.roomId) {
          cleanupRoomMedia(false);
          setRoomNotice(d.reason || 'This live room has ended.');
          void loadLiveRooms();
        } else if (d.type === 'live_room:error') {
          setRoomNotice(d.error || 'Could not complete live room action.');
        }
      } catch { /* ignore */ }
    };
    wsRef.current = ws;
    return () => {
      cleanupRoomMedia(true);
      ws.close();
      wsRef.current = null;
    };
  }, [tab]);

  const handlePublishNews = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsFeedback('');
    setNewsSubmitting(true);
    try {
      await apiFetch('/api/ecosystem/news', {
        method: 'POST',
        body: JSON.stringify({
          title: newsTitle,
          section: newsSection,
          countryCode: newsCountry,
          summary: newsSummary,
          content: newsContent,
          imageUrl: newsImageUrl,
        }),
      });
      setNewsTitle('');
      setNewsSummary('');
      setNewsContent('');
      setNewsImageUrl('');
      setShowNewsComposer(false);
      setNewsFeedback('Published to News & Culture!');
      await loadNews(newsSectionFilter);
    } catch (err) {
      setNewsFeedback(err instanceof Error ? err.message : 'Could not publish article.');
    } finally {
      setNewsSubmitting(false);
    }
  };

  const handleNewsImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadFile(file);
      setNewsImageUrl(uploaded.url);
    } catch (err) {
      setNewsFeedback(err instanceof Error ? err.message : 'Image upload failed.');
    }
  };

  const handleDeleteArticle = async (id: string) => {
    try {
      await apiFetch(`/api/ecosystem/news/${id}`, { method: 'DELETE' });
      setArticles((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setNewsFeedback(err instanceof Error ? err.message : 'Could not delete article.');
    }
  };

  const enterLiveRoom = async (room: LiveRoomItem, explicitPassword?: string) => {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      setRoomNotice('Your browser does not support WebRTC live rooms. Use a modern browser over HTTPS.');
      return;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      setRoomNotice('Real-time live connection is still connecting. Please try again in a moment.');
      return;
    }
    setRoomBusy(true);
    setRoomNotice('');
    try {
      const authRes = await apiFetch<{ ok: boolean; roomToken: string; room: LiveRoomItem }>(
        `/api/ecosystem/live/${room.id}/join`,
        {
          method: 'POST',
          body: JSON.stringify({ password: explicitPassword ?? roomPasswords[room.id] ?? '' }),
        },
      );
      const config = await apiFetch<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>('/api/messages/call-config');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: authRes.room.mode === 'video',
      });
      cleanupRoomMedia(true);
      iceServersRef.current = config.iceServers;
      localStreamRef.current = stream;
      setLocalStream(stream);
      const mergedRoom: LiveRoomItem = { ...room, ...authRes.room };
      joinedRoomRef.current = mergedRoom;
      setJoinedRoom(mergedRoom);
      setLiveChat([]);
      if (!config.turnConfigured) {
        setRoomNotice('Live room is running over direct WebRTC. Some restrictive networks require TURN configuration.');
      }
      sendRoomSignal({
        type: 'live_room:join',
        roomId: mergedRoom.id,
        roomToken: authRes.roomToken,
      });
      await loadLiveRooms();
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not enter live room.');
    } finally {
      setRoomBusy(false);
    }
  };

  const handleCreateLiveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomNotice('');
    setRoomBusy(true);
    try {
      const created = await apiFetch<{ id: string; status: 'ready' | 'live'; requires_password: boolean; mode: 'audio' | 'video' }>(
        '/api/ecosystem/live',
        {
          method: 'POST',
          body: JSON.stringify({
            title: roomTitle,
            category: roomCategory,
            mode: roomMode,
            password: roomPassword,
            invitedUserIds: selectedInviteIds,
            startNow: startImmediately,
          }),
        },
      );
      const enteredPassword = roomPassword;
      setRoomTitle('');
      setRoomPassword('');
      setSelectedInviteIds([]);
      setShowCreateRoom(false);
      await loadLiveRooms();
      if (created.status === 'live') {
        const refreshed = await apiFetch<{ streams: LiveRoomItem[] }>('/api/ecosystem/live');
        const createdRoom = refreshed.streams.find((s) => s.id === created.id);
        if (createdRoom) {
          await enterLiveRoom(createdRoom, enteredPassword);
        }
      } else {
        setRoomNotice('Live room created. Invite guests and click Start Live when you are ready.');
      }
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not create live room.');
    } finally {
      setRoomBusy(false);
    }
  };

  const handleStartLiveRoom = async (room: LiveRoomItem) => {
    setRoomBusy(true);
    setRoomNotice('');
    try {
      await apiFetch(`/api/ecosystem/live/${room.id}/start`, { method: 'POST' });
      const refreshed = await apiFetch<{ streams: LiveRoomItem[] }>('/api/ecosystem/live');
      setStreams(refreshed.streams);
      const liveRoom = refreshed.streams.find((s) => s.id === room.id);
      if (liveRoom) await enterLiveRoom(liveRoom);
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not start live room.');
    } finally {
      setRoomBusy(false);
    }
  };

  const handleEndLiveRoom = async (roomId: string) => {
    setRoomBusy(true);
    try {
      await apiFetch(`/api/ecosystem/live/${roomId}/end`, { method: 'POST' });
      if (joinedRoomRef.current?.id === roomId) {
        cleanupRoomMedia(false);
      }
      await loadLiveRooms();
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not end live room.');
    } finally {
      setRoomBusy(false);
    }
  };

  const handleInviteGuest = async (roomId: string, payload: { userIds?: string[]; identifier?: string }) => {
    setRoomNotice('');
    try {
      await apiFetch(`/api/ecosystem/live/${roomId}/invite`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setInviteInputs((prev) => ({ ...prev, [roomId]: '' }));
      await loadLiveRooms();
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not send room invite.');
    }
  };

  const handleRevokeInvite = async (roomId: string, targetUserId: string) => {
    try {
      await apiFetch(`/api/ecosystem/live/${roomId}/invite/${targetUserId}`, { method: 'DELETE' });
      await loadLiveRooms();
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not revoke invite.');
    }
  };

  const handleFollowHost = async (hostId: string) => {
    try {
      await apiFetch(`/api/users/${hostId}/follow`, { method: 'POST' });
      await loadLiveRooms();
    } catch (err) {
      setRoomNotice(err instanceof Error ? err.message : 'Could not follow host.');
    }
  };

  const toggleMic = () => {
    const next = !micMuted;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    setMicMuted(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    localStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = !next;
    });
    setCameraOff(next);
  };

  const sendLiveChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinedRoom || !chatInput.trim() || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({
      type: 'live_chat',
      streamId: joinedRoom.id,
      senderName: user?.display_name || 'Viewer',
      text: chatInput.trim(),
    }));
    setChatInput('');
  };

  const switchTab = (nextTab: 'news' | 'live' | 'creator' | 'wallet') => {
    setTab(nextTab);
    setSearchParams(nextTab === 'news' ? {} : { tab: nextTab });
  };

  const canModerateNews = Boolean(user && ['admin', 'owner', 'moderator'].includes(user.role));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold">{t('News, Live, Creator Studio & Wallet')}</h1>
          <p className="text-xs text-slate-500">{t('Editorial integrity, live rooms, creator analytics, and future-ready wallet')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'news', label: 'News & Culture', icon: Newspaper },
            { id: 'live', label: 'AfriConnect Live', icon: Radio },
            { id: 'creator', label: 'Creator Studio', icon: BarChart3 },
            { id: 'wallet', label: 'Digital Wallet', icon: Wallet },
          ].map((tabItem) => {
            const Icon = tabItem.icon;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => switchTab(tabItem.id as any)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                  tab === tabItem.id ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t(tabItem.label)}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'news' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {NEWS_SECTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setNewsSectionFilter(sec)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    newsSectionFilter === sec
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t(sec)}
                </button>
              ))}
            </div>
            {user && (
              <button
                type="button"
                onClick={() => setShowNewsComposer((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" /> {showNewsComposer ? t('Close') : t('Post in News & Culture')}
              </button>
            )}
          </div>

          {newsFeedback && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
              {newsFeedback}
            </div>
          )}

          {showNewsComposer && user && (
            <form
              onSubmit={handlePublishNews}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
            >
              <h2 className="font-bold text-sm">{t('Publish to News & Culture')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={newsTitle}
                  onChange={(e) => setNewsTitle(e.target.value)}
                  placeholder={t('Headline / Title')}
                  className="sm:col-span-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                />
                <select
                  value={newsSection}
                  onChange={(e) => setNewsSection(e.target.value)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                >
                  {NEWS_SECTIONS.filter((s) => s !== 'All').map((sec) => (
                    <option key={sec} value={sec}>{t(sec)}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={newsCountry}
                  onChange={(e) => setNewsCountry(e.target.value)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                >
                  <option value="">{t('Pan-African / All Countries')}</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>{c.flag} {c.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newsSummary}
                  onChange={(e) => setNewsSummary(e.target.value)}
                  placeholder={t('Short summary (optional)')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                />
              </div>

              <textarea
                rows={4}
                required
                value={newsContent}
                onChange={(e) => setNewsContent(e.target.value)}
                placeholder={t('Share news, cultural stories, festivals, or community updates...')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="text-xs text-slate-600 dark:text-slate-300 cursor-pointer inline-flex items-center gap-2">
                  <span className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    {newsImageUrl ? t('Change Cover Image') : t('Add Cover Image (Optional)')}
                  </span>
                  <input type="file" accept="image/*" onChange={handleNewsImageUpload} className="hidden" />
                  {newsImageUrl && <span className="text-emerald-600 font-semibold">{t('Image attached')}</span>}
                </label>
                <button
                  type="submit"
                  disabled={newsSubmitting}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {newsSubmitting ? t('Publishing...') : t('Publish Now')}
                </button>
              </div>
            </form>
          )}

          {articles.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
              {t('No articles in this section yet. Be the first to publish!')}
            </div>
          ) : (
            articles.map((a) => {
              const canDelete = Boolean(user && (a.author_id === user.id || canModerateNews));
              return (
                <article key={a.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {Boolean(a.is_breaking) && <span className="px-2 py-0.5 rounded-full bg-red-600 text-white font-bold">{t('BREAKING')}</span>}
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold">{a.section}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-semibold">
                        {t('Source Label')}: {a.integrity_label}
                      </span>
                      <span className="text-slate-500 flex items-center gap-1">
                        • {a.source_name}
                        {a.author_verification && (
                          <VerificationBadges verificationType={a.author_verification} ownerBadge={a.author_owner_badge} />
                        )}
                      </span>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteArticle(a.id)}
                        className="text-xs text-slate-400 hover:text-red-600 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {t('Delete')}
                      </button>
                    )}
                  </div>
                  {a.image_url && (
                    <img src={a.image_url} alt={a.title} className="w-full max-h-64 object-cover rounded-xl" />
                  )}
                  <h2 className="text-lg font-extrabold">{a.title}</h2>
                  {a.summary && a.summary !== a.content && (
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{a.summary}</p>
                  )}
                  <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">{a.content}</p>
                </article>
              );
            })
          )}
        </div>
      )}

      {tab === 'live' && (
        <div className="space-y-4">
          {roomNotice && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              {roomNotice}
            </div>
          )}

          {/* Active Live Room Stage & Gated Live Chat (ONLY rendered while joined to a LIVE room) */}
          {joinedRoom && (
            <div className="bg-slate-950 text-white border border-emerald-700/60 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold animate-pulse">LIVE</span>
                    <span className="text-xs text-emerald-300 font-semibold">
                      {joinedRoom.mode === 'audio' ? t('Voice Live Room') : t('Video Live Room')}
                    </span>
                    <span className="text-xs text-slate-400">• {roomParticipants.length} / 8 {t('in room')}</span>
                  </div>
                  <h2 className="text-lg font-extrabold mt-1">{joinedRoom.title}</h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMic}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                      micMuted ? 'bg-amber-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
                    }`}
                  >
                    {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    {micMuted ? t('Unmute') : t('Mute')}
                  </button>
                  {joinedRoom.mode === 'video' && (
                    <button
                      type="button"
                      onClick={toggleCamera}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        cameraOff ? 'bg-amber-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
                      }`}
                    >
                      {cameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                      {cameraOff ? t('Camera On') : t('Camera Off')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => cleanupRoomMedia(true)}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <PhoneOff className="w-4 h-4" /> {t('Leave Room')}
                  </button>
                  {joinedRoom.is_host && (
                    <button
                      type="button"
                      disabled={roomBusy}
                      onClick={() => void handleEndLiveRoom(joinedRoom.id)}
                      className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      {t('End Live')}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <RoomMediaTile
                    stream={localStream}
                    label={`${user?.display_name || 'You'} (${t('You')})`}
                    mode={joinedRoom.mode}
                    muted
                    isLocal
                  />
                  {remoteStreams.map((entry) => {
                    const participant = roomParticipants.find((p) => p.id === entry.userId);
                    return (
                      <RoomMediaTile
                        key={entry.userId}
                        stream={entry.stream}
                        label={participant?.display_name || participant?.username || 'Guest'}
                        mode={joinedRoom.mode}
                      />
                    );
                  })}
                </div>

                {/* Live Chat is ONLY open while inside an active Live Room */}
                <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col">
                  <h3 className="font-bold text-xs text-emerald-300 mb-2">{t('Live Room Chat')}</h3>
                  <div className="flex-1 min-h-48 max-h-64 overflow-y-auto bg-slate-950/70 rounded-xl p-3 space-y-1.5 text-xs mb-3">
                    {liveChat.length === 0 ? (
                      <p className="text-slate-400">{t('Live chat is now open for room participants.')}</p>
                    ) : (
                      liveChat.map((m, i) => (
                        <div key={i}>
                          <span className="font-bold text-emerald-400">{m.senderName}:</span> {m.text}
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={sendLiveChat} className="flex gap-2">
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={t('Message the live room...')}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-700 bg-transparent text-xs text-white"
                    />
                    <button type="submit" className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold">
                      {t('Send')}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* Create / Host a Live Room */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-600" /> {t('Host a Live Room')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('Create an invite-only voice or video room with an optional password. Followers with live notifications enabled are notified when you go live.')}
                </p>
              </div>
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateRoom((v) => !v);
                    void loadInviteCandidates(candidateSearch);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> {showCreateRoom ? t('Cancel') : t('Create Live Room')}
                </button>
              )}
            </div>

            {showCreateRoom && user && (
              <form onSubmit={handleCreateLiveRoom} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={roomTitle}
                    onChange={(e) => setRoomTitle(e.target.value)}
                    placeholder={t('Live room title (e.g. Nairobi Tech Q&A)')}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                  />
                  <select
                    value={roomCategory}
                    onChange={(e) => setRoomCategory(e.target.value)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                  >
                    {LIVE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{t(cat)}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setRoomMode('video')}
                      className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                        roomMode === 'video' ? 'bg-emerald-700 text-white border-emerald-700' : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Video className="w-3.5 h-3.5" /> {t('Video + Voice')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoomMode('audio')}
                      className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                        roomMode === 'audio' ? 'bg-emerald-700 text-white border-emerald-700' : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" /> {t('Voice Only')}
                    </button>
                  </div>
                  <input
                    type="password"
                    value={roomPassword}
                    onChange={(e) => setRoomPassword(e.target.value)}
                    placeholder={t('Room password (4+ chars, optional)')}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold">{t('Invite Followers / Guests to Host')}</label>
                    <input
                      type="text"
                      value={candidateSearch}
                      onChange={(e) => {
                        setCandidateSearch(e.target.value);
                        void loadInviteCandidates(e.target.value);
                      }}
                      placeholder={t('Search followers, friends, @username, or ID')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {inviteCandidates.length === 0 ? (
                      <span className="text-xs text-slate-400">{t('Search by @username or AfriConnect ID, or invite guests after creating the room.')}</span>
                    ) : (
                      inviteCandidates.map((cand) => {
                        const selected = selectedInviteIds.includes(cand.id);
                        return (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => setSelectedInviteIds((prev) => selected ? prev.filter((id) => id !== cand.id) : [...prev, cand.id])}
                            className={`px-2.5 py-1 rounded-full text-xs border transition ${
                              selected
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                            }`}
                          >
                            {cand.display_name} (@{cand.username}) {cand.follows_you ? '• Follower' : ''}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={startImmediately}
                      onChange={(e) => setStartImmediately(e.target.checked)}
                    />
                    <span>{t('Start live immediately & notify followers')}</span>
                  </label>
                  <button
                    type="submit"
                    disabled={roomBusy}
                    className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {roomBusy ? t('Creating...') : (startImmediately ? t('Create & Go Live') : t('Create Ready Room'))}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Room Directory */}
          <div className="space-y-3">
            <h3 className="font-bold text-sm">{t('Live Rooms')}</h3>
            {streams.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
                {t('No live rooms are active right now. Live chat opens only when a host starts a live room.')}
              </div>
            ) : (
              streams.map((room) => {
                const isHighlighted = highlightedRoomId === room.id;
                const alreadyJoined = joinedRoom?.id === room.id;
                return (
                  <div
                    key={room.id}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 space-y-3 ${
                      isHighlighted ? 'border-emerald-600 ring-2 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`px-2 py-0.5 rounded-full font-bold ${
                            room.status === 'live' ? 'bg-red-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}>
                            {room.status === 'live' ? 'LIVE' : t('Ready')}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold">
                            {room.mode === 'audio' ? t('Voice Room') : t('Video Room')}
                          </span>
                          {room.requires_password && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-semibold">
                              <Lock className="w-3 h-3" /> {t('Password')}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            <Users className="w-3 h-3" /> {room.active_participants} / {room.max_participants}
                          </span>
                        </div>
                        <h4 className="font-extrabold text-base">{room.title}</h4>
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                          {t('Host')}: <span className="font-semibold text-slate-700 dark:text-slate-200">{room.streamer_name}</span> (@{room.streamer_username})
                          <VerificationBadges verificationType={room.streamer_verification} ownerBadge={room.streamer_owner_badge} />
                          <span>• {room.category}</span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {room.is_host ? (
                          <>
                            {room.status === 'ready' ? (
                              <button
                                type="button"
                                disabled={roomBusy}
                                onClick={() => void handleStartLiveRoom(room)}
                                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                              >
                                {t('Start Live & Notify Followers')}
                              </button>
                            ) : !alreadyJoined ? (
                              <button
                                type="button"
                                disabled={roomBusy}
                                onClick={() => void enterLiveRoom(room)}
                                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                              >
                                {t('Enter Host Stage')}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              disabled={roomBusy}
                              onClick={() => void handleEndLiveRoom(room.id)}
                              className="px-3.5 py-2 rounded-xl border border-red-200 text-red-600 text-xs font-semibold"
                            >
                              {t('End Room')}
                            </button>
                          </>
                        ) : !user ? (
                          <span className="text-xs text-slate-400">{t('Sign in to participate')}</span>
                        ) : !room.follows_host ? (
                          <button
                            type="button"
                            onClick={() => void handleFollowHost(room.streamer_id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
                          >
                            <UserPlus className="w-3.5 h-3.5" /> {t('Follow Host to Participate')}
                          </button>
                        ) : !room.is_invited ? (
                          <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                            <UserCheck className="w-3.5 h-3.5" /> {t('Invite-only room — ask host to invite you')}
                          </span>
                        ) : room.status !== 'live' ? (
                          <span className="text-xs text-slate-500">{t('Invited — waiting for host to start live')}</span>
                        ) : !alreadyJoined ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {room.requires_password && (
                              <input
                                type="password"
                                value={roomPasswords[room.id] || ''}
                                onChange={(e) => setRoomPasswords((prev) => ({ ...prev, [room.id]: e.target.value }))}
                                placeholder={t('Room password')}
                                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                              />
                            )}
                            <button
                              type="button"
                              disabled={roomBusy}
                              onClick={() => void enterLiveRoom(room)}
                              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                            >
                              {t('Join Live Room')}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-600">{t('Joined')}</span>
                        )}
                      </div>
                    </div>

                    {room.is_host && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={inviteInputs[room.id] || ''}
                            onChange={(e) => setInviteInputs((prev) => ({ ...prev, [room.id]: e.target.value }))}
                            placeholder={t('Invite guest by @username or AfriConnect ID')}
                            className="flex-1 min-w-52 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleInviteGuest(room.id, { identifier: inviteInputs[room.id] || '' })}
                            className="px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold"
                          >
                            {t('Invite Guest')}
                          </button>
                        </div>
                        {room.invited_users && room.invited_users.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {room.invited_users.map((inv) => (
                              <span
                                key={inv.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px]"
                              >
                                {inv.display_name} (@{inv.username})
                                {!inv.follows_host && <span className="text-amber-600">(needs to follow)</span>}
                                <button
                                  type="button"
                                  onClick={() => void handleRevokeInvite(room.id, inv.id)}
                                  className="text-slate-400 hover:text-red-500 font-bold"
                                  title={t('Remove invite')}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === 'creator' && creatorStats && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Followers', val: creatorStats.followers },
              { label: 'Published Posts', val: creatorStats.posts },
              { label: 'Total Reactions', val: creatorStats.total_reactions },
              { label: 'Total Comments', val: creatorStats.total_comments },
            ].map((s) => (
              <div key={s.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-500">{t(s.label)}</div>
                <div className="text-2xl font-extrabold mt-1 text-emerald-700 dark:text-emerald-400">{s.val}</div>
              </div>
            ))}
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
            <h3 className="font-bold text-sm flex items-center gap-2"><TrendingUp className="w-4 h-4 text-orange-500" /> {t('Monetization Eligibility')}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">{creatorStats.monetization_notice}</p>
            <div className="text-xs font-semibold">
              {t('Status')}: {creatorStats.monetization_eligible ? t('Eligible for review') : t('Building towards 500 followers & 10 posts')}
            </div>
          </div>
        </div>
      )}

      {tab === 'wallet' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2.5">
            <Wallet className="w-6 h-6 text-emerald-600" />
            <h3 className="font-bold text-base">{t('AfriConnect Digital Wallet (Future-Ready)')}</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {t('AfriConnect Wallet is designed for country-specific mobile money (M-Pesa, MTN MoMo, Airtel Money), bank transfers, and creator payouts. Financial balances and transfers remain disabled until a licensed regional payment provider is configured. Card credentials are never stored directly.')}
          </p>
        </div>
      )}
    </div>
  );
};
