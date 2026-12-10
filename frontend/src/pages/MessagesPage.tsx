import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Paperclip, Phone, Plus, Radio, Send, Trash2, Users, Video, X } from 'lucide-react';
import { apiFetch, getAuthToken, uploadFile } from '../services/api';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

interface Conversation {
  id: string;
  type: 'direct' | 'group' | 'channel';
  name: string;
  description: string;
  last_message?: string;
  members: Array<{ id: string; public_id?: string; username: string; display_name: string; verification_type?: string; owner_badge?: number }>;
}

interface Contact {
  id: string;
  public_id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
}

interface Message {
  id: string;
  sender_id: string;
  sender_username: string;
  sender_name: string;
  sender_verification?: string;
  sender_owner_badge?: number;
  content: string;
  message_type: string;
  media_url: string;
  is_deleted: number;
  created_at: string;
  reactions: Array<{ emoji: string; count: number }>;
}

type CallMode = 'audio' | 'video';
interface CallSession {
  id: string;
  conversationId: string;
  remoteUserId: string;
  mode: CallMode;
  isGroup?: boolean;
  direction: 'incoming' | 'outgoing';
  status: 'ringing' | 'calling' | 'connecting' | 'connected';
  offer?: RTCSessionDescriptionInit;
}

export const MessagesPage: React.FC = () => {
  const { user, t } = useApp();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showCallPicker, setShowCallPicker] = useState(false);
  const [callPublicId, setCallPublicId] = useState('');
  const [callPickerMessage, setCallPickerMessage] = useState('');
  const [friends, setFriends] = useState<Contact[]>([]);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<Array<Contact & { request_id: string }>>([]);
  const [friendIdInput, setFriendIdInput] = useState('');
  const [friendActionMessage, setFriendActionMessage] = useState('');
  const [groupName, setGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [convType, setConvType] = useState<'direct' | 'group' | 'channel'>('direct');
  const [callNotice, setCallNotice] = useState('');
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [callMuted, setCallMuted] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [groupRemoteStreams, setGroupRemoteStreams] = useState<Array<{ userId: string; stream: MediaStream }>>([]);
  const [groupParticipantIds, setGroupParticipantIds] = useState<string[]>([]);
  const [typingUser, setTypingUser] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const groupPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const groupIceServersRef = useRef<RTCIceServer[] | null>(null);
  const queuedGroupIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const callRef = useRef<CallSession | null>(null);
  const activeConvRef = useRef<Conversation | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  const queuedLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const queuedRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const signalReadyRef = useRef(false);

  activeConvRef.current = activeConv;
  conversationsRef.current = conversations;
  callRef.current = callSession;

  const loadConversations = async (selectId?: string) => {
    try {
      const res = await apiFetch<{ conversations: Conversation[] }>('/api/messages/conversations');
      conversationsRef.current = res.conversations;
      setConversations(res.conversations);
      const selected = selectId ? res.conversations.find((conversation) => conversation.id === selectId) : undefined;
      if (selected) {
        setActiveConv(selected);
      } else if (!activeConvRef.current && res.conversations.length > 0) {
        setActiveConv(res.conversations[0]);
      }
      return res.conversations;
    } catch { /* ignore */ }
    return [];
  };

  const loadFriends = async () => {
    try {
      const res = await apiFetch<{
        friends: Contact[];
        incomingRequests: Array<Contact & { request_id: string }>;
      }>('/api/users/friends');
      setFriends(res.friends);
      setIncomingFriendRequests(res.incomingRequests);
    } catch { /* ignore */ }
  };

  const loadMessages = async (convId: string) => {
    try {
      const res = await apiFetch<{ messages: Message[] }>(`/api/messages/conversations/${convId}/messages`);
      if (activeConvRef.current?.id === convId) setMessages(res.messages);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    loadConversations();
    loadFriends();
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadConversations();
      const activeId = activeConvRef.current?.id;
      if (activeId) void loadMessages(activeId);
    }, 3000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (activeConv) loadMessages(activeConv.id);
  }, [activeConv?.id]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === 'typing' && data.conversationId === activeConvRef.current?.id) {
          setTypingUser('Typing...');
          setTimeout(() => setTypingUser(''), 2000);
        }
        if (data.type === 'call:offer') {
          const conversation = conversationsRef.current.find((item) => item.id === data.conversationId);
          if (!conversation || conversation.type !== 'direct' || callRef.current) return;
          const incoming: CallSession = {
            id: data.callId,
            conversationId: data.conversationId,
            remoteUserId: data.fromUserId,
            mode: data.mode,
            direction: 'incoming',
            status: 'ringing',
            offer: data.description,
          };
          setActiveConv(conversation);
          callRef.current = incoming;
          setCallSession(incoming);
          setCallNotice('');
        }
        if (data.type === 'call:invite') {
          const conversation = conversationsRef.current.find((item) => item.id === data.conversationId);
          if (!conversation || conversation.type !== 'group' || callRef.current) return;
          const incoming: CallSession = {
            id: data.callId,
            conversationId: data.conversationId,
            remoteUserId: data.fromUserId,
            mode: data.mode,
            isGroup: true,
            direction: 'incoming',
            status: 'ringing',
          };
          setActiveConv(conversation);
          callRef.current = incoming;
          setCallSession(incoming);
          setGroupParticipantIds([data.fromUserId, user?.id || ''].filter(Boolean));
          setCallNotice('');
        }
        const currentCall = callRef.current;
        if (data.type === 'call:roster' && currentCall && currentCall.id === data.callId && currentCall.isGroup) {
          const participants = Array.isArray(data.participantIds) ? data.participantIds as string[] : [];
          setGroupParticipantIds([user?.id || '', ...participants].filter(Boolean));
          setCallSession({ ...currentCall, status: 'connecting' });
          void connectToGroupPeers(data.callId, participants);
        }
        if (data.type === 'call:signal' && currentCall && currentCall.id === data.callId && currentCall.isGroup) {
          void handleGroupSignal(data);
        }
        if (data.type === 'call:participant-joined' && currentCall && currentCall.id === data.callId && currentCall.isGroup) {
          setGroupParticipantIds((previous) => previous.includes(data.userId) ? previous : [...previous, data.userId]);
        }
        if (data.type === 'call:participant-left' && currentCall && currentCall.id === data.callId && currentCall.isGroup) {
          closeGroupPeer(data.userId);
          setGroupParticipantIds((previous) => previous.filter((id) => id !== data.userId));
        }
        if (data.type === 'call:answer' && callRef.current?.id === data.callId && data.description) {
          void peerRef.current?.setRemoteDescription(data.description).then(async () => {
            for (const candidate of queuedRemoteIceRef.current.splice(0)) {
              await peerRef.current?.addIceCandidate(candidate);
            }
            const current = callRef.current;
            if (current) setCallSession({ ...current, status: 'connecting' });
          }).catch(() => setCallNotice('Could not establish the call. Check your network and try again.'));
        }
        if (data.type === 'call:ice' && callRef.current?.id === data.callId && data.candidate) {
          if (peerRef.current?.remoteDescription) {
            void peerRef.current.addIceCandidate(data.candidate).catch(() => {});
          } else {
            queuedRemoteIceRef.current.push(data.candidate);
          }
        }
        if (data.type === 'call:decline' && currentCall && currentCall.id === data.callId) {
          if (currentCall.isGroup) {
            setGroupParticipantIds((previous) => previous.filter((id) => id !== data.fromUserId));
            setCallNotice('A group member declined the call.');
          } else {
            void endCall(false);
            setCallNotice('The other person declined the call.');
          }
        }
        if (data.type === 'call:end' && callRef.current?.id === data.callId) {
          void endCall(false);
          setCallNotice('The call ended.');
        }
        if (data.type === 'call:error' && (!data.callId || callRef.current?.id === data.callId)) {
          void endCall(false);
          setCallNotice(data.error || 'The call could not be started.');
        }
      } catch { /* ignore */ }
    };
    wsRef.current = ws;
    return () => ws.close();
  }, []);

  const cleanupCall = () => {
    peerRef.current?.close();
    peerRef.current = null;
    groupPeersRef.current.forEach((peer) => peer.close());
    groupPeersRef.current.clear();
    groupIceServersRef.current = null;
    queuedGroupIceRef.current.clear();
    setGroupRemoteStreams([]);
    setGroupParticipantIds([]);
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    queuedLocalIceRef.current = [];
    queuedRemoteIceRef.current = [];
    signalReadyRef.current = false;
    callRef.current = null;
    setCallSession(null);
    setCallMuted(false);
  };

  const sendCallSignal = (message: Record<string, unknown>) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      throw new Error('Messaging connection is not ready. Please try again in a moment.');
    }
    wsRef.current.send(JSON.stringify(message));
  };

  function closeGroupPeer(userId: string) {
    groupPeersRef.current.get(userId)?.close();
    groupPeersRef.current.delete(userId);
    queuedGroupIceRef.current.delete(userId);
    setGroupRemoteStreams((previous) => previous.filter((entry) => entry.userId !== userId));
  }

  function createGroupPeer(callId: string, remoteUserId: string): RTCPeerConnection {
    const existing = groupPeersRef.current.get(remoteUserId);
    if (existing) return existing;
    const stream = localStreamRef.current;
    if (!stream || !groupIceServersRef.current) throw new Error('Call media is not ready.');

    const peer = new RTCPeerConnection({ iceServers: groupIceServersRef.current });
    groupPeersRef.current.set(remoteUserId, peer);
    for (const track of stream.getTracks()) peer.addTrack(track, stream);
    peer.ontrack = (event) => {
      const remoteStream = event.streams[0];
      if (!remoteStream) return;
      setGroupRemoteStreams((previous) => [
        ...previous.filter((entry) => entry.userId !== remoteUserId),
        { userId: remoteUserId, stream: remoteStream },
      ]);
    };
    peer.onicecandidate = (event) => {
      if (!event.candidate) return;
      try {
        sendCallSignal({
          type: 'call:signal',
          callId,
          targetUserId: remoteUserId,
          candidate: event.candidate.toJSON(),
        });
      } catch (error) {
        setCallNotice(error instanceof Error ? error.message : 'Call connection was interrupted.');
      }
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') {
        const current = callRef.current;
        if (current) setCallSession({ ...current, status: 'connected' });
      } else if (peer.connectionState === 'failed') {
        setCallNotice('The call could not connect. This network may require TURN relay configuration.');
      }
    };
    return peer;
  }

  async function connectToGroupPeers(callId: string, remoteUserIds: string[]) {
    for (const remoteUserId of remoteUserIds) {
      if (groupPeersRef.current.has(remoteUserId)) continue;
      try {
        const peer = createGroupPeer(callId, remoteUserId);
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        sendCallSignal({
          type: 'call:signal',
          callId,
          targetUserId: remoteUserId,
          description: peer.localDescription,
        });
      } catch (error) {
        setCallNotice(error instanceof Error ? error.message : 'Could not connect to a group member.');
      }
    }
  }

  async function handleGroupSignal(data: Record<string, any>) {
    const remoteUserId = String(data.fromUserId || '');
    const callId = String(data.callId || '');
    if (!remoteUserId || !callId) return;
    try {
      if (data.description) {
        const peer = createGroupPeer(callId, remoteUserId);
        await peer.setRemoteDescription(data.description as RTCSessionDescriptionInit);
        for (const candidate of queuedGroupIceRef.current.get(remoteUserId) || []) {
          await peer.addIceCandidate(candidate);
        }
        queuedGroupIceRef.current.delete(remoteUserId);
        if (data.description.type === 'offer') {
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          sendCallSignal({
            type: 'call:signal',
            callId,
            targetUserId: remoteUserId,
            description: peer.localDescription,
          });
        }
        return;
      }
      if (data.candidate) {
        const candidate = data.candidate as RTCIceCandidateInit;
        const peer = groupPeersRef.current.get(remoteUserId);
        if (peer?.remoteDescription) {
          await peer.addIceCandidate(candidate);
        } else {
          const queued = queuedGroupIceRef.current.get(remoteUserId) || [];
          queued.push(candidate);
          queuedGroupIceRef.current.set(remoteUserId, queued);
        }
      }
    } catch (error) {
      setCallNotice(error instanceof Error ? error.message : 'Could not connect to a group member.');
    }
  }

  async function prepareGroupMedia(call: CallSession) {
    const config = await apiFetch<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>('/api/messages/call-config');
    groupIceServersRef.current = config.iceServers;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: call.mode === 'video' });
    localStreamRef.current = stream;
    setLocalStream(stream);
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    if (!config.turnConfigured) {
      setCallNotice('Calling with direct WebRTC. Some networks require a TURN relay to connect.');
    }
  }

  async function startGroupCall(mode: CallMode, requestedConversation = activeConv) {
    const conversation = requestedConversation;
    if (!conversation || conversation.type !== 'group' || callSession) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      setCallNotice('This browser does not support WebRTC calls. Use a current browser over HTTPS.');
      return;
    }
    const call: CallSession = {
      id: crypto.randomUUID(),
      conversationId: conversation.id,
      remoteUserId: '',
      mode,
      isGroup: true,
      direction: 'outgoing',
      status: 'calling',
    };
    setActiveConv(conversation);
    callRef.current = call;
    setCallSession(call);
    setGroupParticipantIds([user?.id || ''].filter(Boolean));
    setCallNotice('');
    try {
      await prepareGroupMedia(call);
      sendCallSignal({ type: 'call:invite', callId: call.id, conversationId: conversation.id, mode });
    } catch (error) {
      cleanupCall();
      setCallNotice(error instanceof Error ? error.message : 'Could not start the group call.');
    }
  }

  async function answerGroupCall() {
    const call = callRef.current;
    if (!call?.isGroup || call.direction !== 'incoming') return;
    try {
      await prepareGroupMedia(call);
      sendCallSignal({ type: 'call:join', callId: call.id, conversationId: call.conversationId });
      setCallSession({ ...call, status: 'connecting' });
    } catch (error) {
      setCallNotice(error instanceof Error ? error.message : 'Could not answer the group call.');
      try { sendCallSignal({ type: 'call:decline', callId: call.id }); } catch { /* call invite may have expired */ }
      cleanupCall();
    }
  }

  const createPeerConnection = async (call: CallSession) => {
    const config = await apiFetch<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>('/api/messages/call-config');
    const peer = new RTCPeerConnection({ iceServers: config.iceServers });
    peerRef.current = peer;
    const localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: call.mode === 'video',
    });
    localStreamRef.current = localStream;
    setLocalStream(localStream);
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
    for (const track of localStream.getTracks()) peer.addTrack(track, localStream);
    peer.ontrack = (event) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = event.streams[0];
        void remoteVideoRef.current.play().catch(() => {
          setCallNotice('Tap the call window to enable audio playback.');
        });
      }
    };
    peer.onicecandidate = (event) => {
      if (!event.candidate) return;
      const candidate = event.candidate.toJSON();
      if (!signalReadyRef.current) {
        queuedLocalIceRef.current.push(candidate);
        return;
      }
      try {
        sendCallSignal({ type: 'call:ice', callId: call.id, candidate });
      } catch {
        queuedLocalIceRef.current.push(candidate);
      }
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') {
        const current = callRef.current;
        if (current) setCallSession({ ...current, status: 'connected' });
      } else if (peer.connectionState === 'failed') {
        setCallNotice('The call could not connect. This network may require TURN relay configuration.');
      }
    };
    return { peer, turnConfigured: config.turnConfigured };
  };

  const flushLocalIce = (callId: string) => {
    for (const candidate of queuedLocalIceRef.current.splice(0)) {
      sendCallSignal({ type: 'call:ice', callId, candidate });
    }
  };

  const startCall = async (mode: CallMode, requestedConversation = activeConv) => {
    const conversation = requestedConversation;
    if (conversation?.type === 'group') {
      await startGroupCall(mode, conversation);
      return;
    }
    const target = conversation?.members.find((member) => member.id !== user?.id);
    if (!conversation || conversation.type !== 'direct' || !target || callSession) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      setCallNotice('This browser does not support WebRTC calls. Use a current browser over HTTPS.');
      return;
    }
    const call: CallSession = {
      id: crypto.randomUUID(),
      conversationId: conversation.id,
      remoteUserId: target.id,
      mode,
      direction: 'outgoing',
      status: 'calling',
    };
    setActiveConv(conversation);
    callRef.current = call;
    setCallSession(call);
    setCallNotice('');
    try {
      const { peer, turnConfigured } = await createPeerConnection(call);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      sendCallSignal({
        type: 'call:offer',
        callId: call.id,
        conversationId: conversation.id,
        targetUserId: target.id,
        mode,
        description: peer.localDescription,
      });
      signalReadyRef.current = true;
      flushLocalIce(call.id);
      if (!turnConfigured) {
        setCallNotice('Calling with direct WebRTC. Some networks require a TURN relay to connect.');
      }
    } catch (error) {
      cleanupCall();
      setCallNotice(error instanceof Error ? error.message : 'Could not start the call.');
    }
  };

  const answerCall = async () => {
    const call = callRef.current;
    if (call?.isGroup) {
      await answerGroupCall();
      return;
    }
    const offer = call?.offer;
    if (!call || call.direction !== 'incoming' || !offer) return;
    try {
      const { peer, turnConfigured } = await createPeerConnection(call);
      await peer.setRemoteDescription(offer);
      for (const candidate of queuedRemoteIceRef.current.splice(0)) await peer.addIceCandidate(candidate);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      sendCallSignal({ type: 'call:answer', callId: call.id, description: peer.localDescription });
      setCallSession({ ...call, status: 'connecting' });
      signalReadyRef.current = true;
      flushLocalIce(call.id);
      if (!turnConfigured) setCallNotice('Calling with direct WebRTC. Some networks require a TURN relay to connect.');
    } catch (error) {
      setCallNotice(error instanceof Error ? error.message : 'Could not answer the call.');
      try { sendCallSignal({ type: 'call:decline', callId: call.id }); } catch { /* socket may have closed */ }
      cleanupCall();
    }
  };

  const endCall = async (notify = true) => {
    const call = callRef.current;
    if (notify && call) {
      try {
        sendCallSignal({ type: call.isGroup ? 'call:leave' : 'call:end', callId: call.id });
      } catch { /* call cleanup must still complete */ }
    }
    cleanupCall();
  };

  const declineCall = () => {
    const call = callRef.current;
    if (call) {
      try { sendCallSignal({ type: 'call:decline', callId: call.id }); } catch { /* peer may have disconnected */ }
    }
    cleanupCall();
  };

  useEffect(() => {
    if (!callSession || !['calling', 'ringing'].includes(callSession.status)) return;
    const callId = callSession.id;
    const timer = window.setTimeout(() => {
      if (callRef.current?.id !== callId) return;
      if (callSession.status === 'ringing') {
        declineCall();
        setCallNotice('The call invitation expired.');
      } else {
        void endCall();
        setCallNotice('No one answered the call.');
      }
    }, 45_000);
    return () => window.clearTimeout(timer);
  }, [callSession?.id, callSession?.status]);

  const toggleCallMute = () => {
    const next = !callMuted;
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setCallMuted(next);
  };

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [callSession, localStream]);

  useEffect(() => () => {
    peerRef.current?.close();
    groupPeersRef.current.forEach((peer) => peer.close());
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !text.trim()) return;
    try {
      await apiFetch(`/api/messages/conversations/${activeConv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
      setText('');
      loadMessages(activeConv.id);
      loadConversations();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to send');
    }
  };

  const sendAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConv) return;
    const up = await uploadFile(file);
    const mType = up.mimeType.startsWith('image/') ? 'image' : up.mimeType.startsWith('video/') ? 'video' : 'document';
    await apiFetch(`/api/messages/conversations/${activeConv.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: up.originalName, messageType: mType, mediaUrl: up.url }),
    });
    loadMessages(activeConv.id);
  };

  const createConversation = async () => {
    if (convType === 'group' && selectedIds.length + 1 > 8) {
      setFriendActionMessage('A chat can have at most 8 people, including you.');
      return;
    }
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/messages/conversations', {
        method: 'POST',
        body: JSON.stringify({
          type: convType,
          name: groupName,
          memberIds: selectedIds,
          isPublic: convType === 'channel',
        }),
      });
      setShowNew(false);
      setGroupName('');
      setSelectedIds([]);
      await loadConversations(res.conversationId);
    } catch (err) {
      setFriendActionMessage(err instanceof Error ? err.message : 'Could not create conversation.');
    }
  };

  const getConvTitle = (c: Conversation) => {
    if (c.name) return c.name;
    if (c.type === 'group') return 'Group chat';
    if (c.type === 'channel') return 'Broadcast channel';
    const other = c.members.find((m) => m.id !== user?.id);
    return other ? other.display_name : 'Direct Chat';
  };

  const sendFriendRequest = async () => {
    try {
      const result = await apiFetch<{ status: string }>('/api/users/friends/requests', {
        method: 'POST',
        body: JSON.stringify({ publicId: friendIdInput }),
      });
      setFriendActionMessage(result.status === 'accepted' ? 'You are now friends.' : 'Friend request sent.');
      setFriendIdInput('');
      await loadFriends();
    } catch (error) {
      setFriendActionMessage(error instanceof Error ? error.message : 'Could not send friend request.');
    }
  };

  const startDirectByPublicId = async () => {
    try {
      const found = await apiFetch<{ user: Contact }>(`/api/users/by-id/${encodeURIComponent(friendIdInput)}`);
      const conversation = await apiFetch<{ conversationId: string }>('/api/messages/conversations', {
        method: 'POST',
        body: JSON.stringify({ type: 'direct', memberIds: [found.user.id] }),
      });
      setShowNew(false);
      setFriendActionMessage('');
      setFriendIdInput('');
      await loadConversations(conversation.conversationId);
    } catch (error) {
      setFriendActionMessage(error instanceof Error ? error.message : 'Could not start this conversation.');
    }
  };

  const callByPublicId = async (publicId: string, mode: CallMode) => {
    try {
      const { user: target } = await apiFetch<{ user: Contact }>(`/api/users/by-id/${encodeURIComponent(publicId)}`);
      await callContact(target, mode);
    } catch (error) {
      setCallPickerMessage(error instanceof Error ? error.message : 'Could not start this call.');
    }
  };

  const callContact = async (target: Contact, mode: CallMode) => {
    try {
      const result = await apiFetch<{ conversationId: string }>('/api/messages/conversations', {
        method: 'POST',
        body: JSON.stringify({ type: 'direct', memberIds: [target.id] }),
      });
      const updatedConversations = await loadConversations(result.conversationId);
      const conversation = updatedConversations.find((entry) => entry.id === result.conversationId);
      if (!conversation) throw new Error('Could not open a direct conversation for this person.');
      setShowCallPicker(false);
      setCallPublicId('');
      setCallPickerMessage('');
      await startCall(mode, conversation);
    } catch (error) {
      setCallPickerMessage(error instanceof Error ? error.message : 'Could not start this call.');
    }
  };

  const acceptFriendRequest = async (requestId: string) => {
    try {
      await apiFetch(`/api/users/friends/requests/${requestId}/accept`, { method: 'POST' });
      await loadFriends();
    } catch (error) {
      setFriendActionMessage(error instanceof Error ? error.message : 'Could not accept friend request.');
    }
  };

  const declineFriendRequest = async (requestId: string) => {
    try {
      await apiFetch(`/api/users/friends/requests/${requestId}`, { method: 'DELETE' });
      await loadFriends();
    } catch (error) {
      setFriendActionMessage(error instanceof Error ? error.message : 'Could not remove friend request.');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[600px]">
      {/* Conversation List */}
      <div className="md:col-span-4 border-r border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-bold text-base flex items-center gap-2"><MessageSquare className="w-4 h-4 text-emerald-600" /> {t('Messages')}</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => { void loadFriends(); setCallPickerMessage(''); setShowCallPicker(true); }}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              title={t('Call a friend or enter an AfriConnect ID')}
            >
              <Phone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => { void loadFriends(); setFriendActionMessage(''); setShowNew(true); }}
              className="p-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
              title={t('New Chat, Group or Channel')}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {t('No conversations yet. Click + to start a DM, Group, or Broadcast Channel.')}
            </div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveConv(c)}
                className={`w-full text-left p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition ${
                  activeConv?.id === c.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm flex items-center gap-1.5">
                    {c.type === 'group' && <Users className="w-3.5 h-3.5 text-orange-500" />}
                    {c.type === 'channel' && <Radio className="w-3.5 h-3.5 text-amber-500" />}
                    {getConvTitle(c)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">{c.last_message || t('No messages yet')}</p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Chat Pane */}
      <div className="md:col-span-8 flex flex-col">
        {activeConv ? (
          <>
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm flex items-center gap-1">{getConvTitle(activeConv)}{activeConv.type === 'direct' && (() => { const other = activeConv.members.find((m) => m.id !== user?.id); return other ? <VerificationBadges verificationType={other.verification_type} ownerBadge={other.owner_badge} /> : null; })()}</h3>
                <p className="text-[11px] text-slate-500">
                  {typingUser || `${activeConv.members.length} participant(s) • ${activeConv.type}`}
                </p>
              </div>
            </div>

            {callNotice && (
              <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between">
                <span>{callNotice}</span>
                <button type="button" onClick={() => setCallNotice('')}><X className="w-4 h-4" /></button>
              </div>
            )}

            <div className="flex-1 p-4 overflow-y-auto space-y-3 max-h-[440px]">
              {messages.map((m) => {
                const mine = m.sender_id === user?.id;
                return (
                  <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm ${
                        mine
                          ? 'bg-emerald-700 text-white rounded-br-xs'
                          : 'bg-slate-100 dark:bg-slate-800 rounded-bl-xs'
                      }`}
                    >
                      {!mine && <div className="text-[10px] font-bold opacity-75 mb-0.5 flex items-center gap-1">{m.sender_name}<VerificationBadges verificationType={m.sender_verification} ownerBadge={m.sender_owner_badge} /></div>}
                      {m.media_url && m.message_type === 'image' && (
                        <img src={m.media_url} alt="attachment" className="rounded-xl max-h-48 mb-1.5" />
                      )}
                      {m.media_url && m.message_type === 'document' && (
                        <a href={m.media_url} target="_blank" rel="noreferrer" className="underline text-xs block mb-1">
                          📎 {m.content}
                        </a>
                      )}
                      <div className={m.is_deleted ? 'italic opacity-70' : ''}>{m.content}</div>
                    </div>
                    {mine && !m.is_deleted && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/messages/messages/${m.id}`, { method: 'DELETE' });
                          loadMessages(activeConv.id);
                        }}
                        className="text-[10px] text-slate-400 hover:text-red-500 mt-0.5 flex items-center gap-0.5"
                      >
                        <Trash2 className="w-2.5 h-2.5" /> Delete
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={sendMessage} className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <label className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-500">
                <Paperclip className="w-4 h-4" />
                <input type="file" onChange={sendAttachment} className="hidden" />
              </label>
              <input
                type="text"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (wsRef.current?.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'typing',
                      conversationId: activeConv.id,
                      recipientIds: activeConv.members.filter((m) => m.id !== user?.id).map((m) => m.id),
                    }));
                  }
                }}
                placeholder={t('Write a message...')}
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm outline-none focus:border-emerald-600"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-sm text-slate-500 p-8 text-center">
            {t('Select a conversation or click + to start messaging.')}
          </div>
        )}
      </div>

      {showCallPicker && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{t('Select a friend to call')}</h3>
              <button type="button" onClick={() => setShowCallPicker(false)} aria-label="Close call picker"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs text-slate-500">{t('Choose a friend, or enter an AfriConnect ID to call someone new. Their call privacy settings still apply.')}</p>
            <div className="max-h-52 overflow-y-auto space-y-2">
              {friends.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">{t('No friends yet. Use an AfriConnect ID below to call someone.')}</p>
              ) : friends.map((friend) => (
                <div key={friend.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{friend.display_name}</p>
                    <p className="text-xs text-slate-500">@{friend.username} · {friend.public_id}</p>
                  </div>
                  <span className="flex shrink-0 gap-1">
                    <button type="button" onClick={() => void callContact(friend, 'audio')} aria-label={`${t('Voice call')} ${friend.display_name}`} className="p-2 rounded-lg bg-emerald-700 text-white"><Phone className="w-4 h-4" /></button>
                    <button type="button" onClick={() => void callContact(friend, 'video')} aria-label={`${t('Video call')} ${friend.display_name}`} className="p-2 rounded-lg bg-emerald-700 text-white"><Video className="w-4 h-4" /></button>
                  </span>
                </div>
              ))}
            </div>
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-3">
              <label htmlFor="call-public-id" className="text-xs font-semibold">{t('Call someone by AfriConnect ID')}</label>
              <input
                id="call-public-id"
                value={callPublicId}
                onChange={(event) => setCallPublicId(event.target.value.toUpperCase())}
                maxLength={8}
                placeholder={t('8-character ID')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono tracking-widest"
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => void callByPublicId(callPublicId, 'audio')} disabled={callPublicId.trim().length !== 8} className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"><Phone className="w-4 h-4" /> {t('Voice call')}</button>
                <button type="button" onClick={() => void callByPublicId(callPublicId, 'video')} disabled={callPublicId.trim().length !== 8} className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"><Video className="w-4 h-4" /> {t('Video call')}</button>
              </div>
            </div>
            {callPickerMessage && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{callPickerMessage}</p>}
          </div>
        </div>
      )}

      {/* New Conversation Modal */}
      {showNew && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{t('Start New Conversation')}</h3>
              <button type="button" onClick={() => setShowNew(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs">
              <span className="text-slate-600 dark:text-slate-300">{t('Your AfriConnect ID:')} </span>
              <strong className="font-mono tracking-widest">{user?.public_id || 'Loading…'}</strong>
            </div>
            <div className="space-y-2">
              <label htmlFor="friend-public-id" className="text-xs font-semibold">{t('Find someone by AfriConnect ID')}</label>
              <div className="flex gap-2">
                <input
                  id="friend-public-id"
                  value={friendIdInput}
                  onChange={(event) => setFriendIdInput(event.target.value.toUpperCase())}
                  maxLength={8}
                  placeholder={t('8-character ID')}
                  className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono tracking-widest"
                />
                <button type="button" onClick={() => void startDirectByPublicId()} disabled={friendIdInput.trim().length !== 8} className="px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50">
                  {t('Message')}
                </button>
                <button type="button" onClick={() => void sendFriendRequest()} disabled={friendIdInput.trim().length !== 8} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-50">
                  {t('Add friend')}
                </button>
              </div>
              {friendActionMessage && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{friendActionMessage}</p>}
            </div>
            {incomingFriendRequests.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold">{t('Friend requests')}</h4>
                {incomingFriendRequests.map((request) => (
                  <div key={request.request_id} className="flex items-center justify-between gap-2 text-xs">
                    <span>{request.display_name} <span className="text-slate-500">@{request.username}</span></span>
                    <span className="flex gap-1">
                      <button type="button" onClick={() => void acceptFriendRequest(request.request_id)} className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-semibold">{t('Accept')}</button>
                      <button type="button" onClick={() => void declineFriendRequest(request.request_id)} className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold">{t('Decline')}</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              {(['direct', 'group', 'channel'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setConvType(t)}
                  className={`flex-1 py-2 rounded-xl text-xs font-semibold capitalize border ${
                    convType === t ? 'bg-emerald-700 text-white border-emerald-700' : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            {convType !== 'direct' && (
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={convType === 'channel' ? 'Broadcast channel name...' : 'Group name...'}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
              />
            )}
            <div className="max-h-48 overflow-y-auto space-y-1.5">
              {friends.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">No friends yet. Add someone using their ID above, or message them directly by ID.</p>
              ) : friends.map((u) => {
                const checked = selectedIds.includes(u.id);
                return (
                  <label key={u.id} className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        if (convType === 'direct') setSelectedIds([u.id]);
                        else setSelectedIds((prev) => {
                          if (checked) return prev.filter((x) => x !== u.id);
                          if (prev.length >= 7) {
                            setFriendActionMessage('A chat can have at most 8 people, including you.');
                            return prev;
                          }
                          setFriendActionMessage('');
                          return [...prev, u.id];
                        });
                      }}
                    />
                    <span className="font-medium">{u.display_name}</span>
                    <span className="text-xs text-slate-500">@{u.username} · {u.public_id}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              onClick={createConversation}
              disabled={(convType === 'direct' && selectedIds.length !== 1) || (convType === 'group' && selectedIds.length === 0)}
              className="w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold"
            >
              {convType === 'direct' ? t('Open chat') : convType === 'group' ? `Create group (${selectedIds.length + 1}/8)` : 'Create'}
            </button>
          </div>
        </div>
      )}

      {callSession && (
        <div className="fixed inset-0 z-[70] bg-slate-950/90 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Call">
          <div className="w-full max-w-3xl space-y-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-bold text-lg">{callSession.mode === 'video' ? 'Video call' : 'Voice call'}</h2>
                <p className="text-sm text-slate-300">
                  {callSession.status === 'ringing' ? 'Incoming call' : callSession.status === 'calling' ? 'Calling…' : callSession.status === 'connected' ? 'Connected' : 'Connecting…'}
                  {callSession.isGroup && ` · ${groupParticipantIds.length}/8 participants`}
                </p>
              </div>
              <span className="text-sm">{activeConv ? getConvTitle(activeConv) : ''}</span>
            </div>
            <div className={`relative min-h-64 aspect-video rounded-2xl overflow-hidden bg-slate-900 ${callSession.isGroup && callSession.mode === 'video' ? 'grid grid-cols-2 gap-1 p-1' : 'grid place-items-center'}`}>
              {callSession.isGroup ? (
                <>
                  {groupRemoteStreams.map(({ userId: remoteUserId, stream }) => {
                    const member = activeConv?.members.find((entry) => entry.id === remoteUserId);
                    return (
                      <div key={remoteUserId} className="relative min-h-28 overflow-hidden rounded-xl bg-slate-800">
                        <video
                          autoPlay
                          playsInline
                          ref={(element) => {
                            if (element && element.srcObject !== stream) {
                              element.srcObject = stream;
                              void element.play().catch(() => setCallNotice('Tap the call window to enable audio playback.'));
                            }
                          }}
                          className={callSession.mode === 'video' ? 'w-full h-full object-cover' : 'absolute w-px h-px opacity-0'}
                        />
                        {callSession.mode === 'audio' && <div className="p-4 text-center text-xs text-slate-200">{member?.display_name || 'Participant'}</div>}
                      </div>
                    );
                  })}
                  {callSession.mode === 'video' && (
                    <div className="relative min-h-28 overflow-hidden rounded-xl bg-slate-800">
                      <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
                      <span className="absolute bottom-2 left-2 text-xs bg-black/50 px-2 py-1 rounded">You</span>
                    </div>
                  )}
                  {callSession.mode === 'audio' && groupRemoteStreams.length === 0 && (
                    <div className="text-slate-300 flex flex-col items-center gap-2"><Users className="w-10 h-10" /><span>Waiting for group members…</span></div>
                  )}
                </>
              ) : (
                <>
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className={callSession.mode === 'video' ? 'w-full h-full object-contain' : 'absolute w-px h-px opacity-0'}
                  />
                  {callSession.mode === 'audio' && <div className="text-slate-300 flex flex-col items-center gap-2"><Phone className="w-10 h-10" /><span>Voice call</span></div>}
                  <video ref={localVideoRef} autoPlay muted playsInline className={`absolute right-3 bottom-3 w-1/4 max-h-36 aspect-video rounded-xl bg-slate-800 object-cover ${callSession.mode === 'video' ? '' : 'hidden'}`} />
                </>
              )}
            </div>
            {callNotice && <p role="status" className="text-center text-sm text-amber-200">{callNotice}</p>}
            <div className="flex justify-center gap-3">
              {callSession.direction === 'incoming' && callSession.status === 'ringing' ? (
                <>
                  <button type="button" onClick={declineCall} className="px-5 py-3 rounded-xl bg-red-600 font-semibold">Decline</button>
                  <button type="button" onClick={() => void answerCall()} className="px-5 py-3 rounded-xl bg-emerald-600 font-semibold">Answer</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={toggleCallMute} className="px-5 py-3 rounded-xl bg-slate-700 font-semibold">{callMuted ? 'Unmute' : 'Mute'}</button>
                  <button type="button" onClick={() => void endCall()} className="px-5 py-3 rounded-xl bg-red-600 font-semibold">End call</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
