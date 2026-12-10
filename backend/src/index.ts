import dotenv from 'dotenv';
dotenv.config();
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { v4 as uuidv4 } from 'uuid';

import { db, initializeDatabase } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { createNotification } from './utils/notifications.js';
import { AFRICAN_COUNTRIES, INTEREST_CATEGORIES, SUPPORTED_LANGUAGES } from './config/countries.js';
import { loadUserFromToken, requireAuth } from './middleware/auth.js';
import { verifyLiveRoomToken } from './utils/crypto.js';
import { activeLiveRooms, broadcastToLiveRoom, sendLiveSocketMessage } from './utils/liveRooms.js';
import { markUserOffline, markUserOnline } from './utils/presence.js';

import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import postsRoutes from './routes/posts.js';
import storiesRoutes from './routes/stories.js';
import messagesRoutes from './routes/messages.js';
import communitiesRoutes from './routes/communities.js';
import ecosystemRoutes from './routes/ecosystem.js';
import firoRoutes from './routes/firo.js';
import adminRoutes from './routes/admin.js';

export function createApp() {
  initializeDatabase();
  seedDatabase();

  const app = express();

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  }));
  app.use(cors({
    origin: true,
    credentials: true,
  }));
  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  // File uploads directory
  const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
  app.use('/uploads', express.static(UPLOAD_DIR));

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${uuidv4()}${ext}`);
    },
  });
  const allowedUploadTypes = new Set([
    'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif',
    'video/mp4', 'video/webm', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg',
    'application/pdf',
  ]);
  const upload = multer({
    storage,
    limits: { fileSize: 25 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (!allowedUploadTypes.has(file.mimetype.toLowerCase())) {
        cb(new Error('Unsupported file type. Upload an image, audio/video file, or PDF.'));
        return;
      }
      cb(null, true);
    },
  });

  app.post('/api/upload', requireAuth, upload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }
    res.json({
      url: `/uploads/${req.file.filename}`,
      mimeType: req.file.mimetype,
      size: req.file.size,
      originalName: req.file.originalname,
    });
  });

  // Reference metadata
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', platform: 'AfriConnect', timestamp: new Date().toISOString() });
  });

  app.get('/api/meta/countries', (_req, res) => {
    res.json({
      countries: AFRICAN_COUNTRIES,
      interests: INTEREST_CATEGORIES,
      languages: SUPPORTED_LANGUAGES,
    });
  });

  // Feature routes
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/posts', postsRoutes);
  app.use('/api/stories', storiesRoutes);
  app.use('/api/messages', messagesRoutes);
  app.use('/api/communities', communitiesRoutes);
  app.use('/api/ecosystem', ecosystemRoutes);
  app.use('/api/firo', firoRoutes);
  app.use('/api', adminRoutes);

  // Central error handler: log diagnostics on the server, return safe API errors.
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    console.error(`[AfriConnect] ${req.method} ${req.path} failed:`, err);
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    if (/Unsupported file type|Verification evidence must be|File too large/i.test(message)) {
      res.status(400).json({ error: message });
      return;
    }
    if (/UNIQUE constraint failed/i.test(message)) {
      res.status(409).json({ error: 'That username, email, or phone number is already in use.' });
      return;
    }
    res.status(500).json({ error: 'Server error. Please try again. If this continues, contact support.' });
  });

  // Serve built frontend in production
  const FRONTEND_DIST = path.resolve(process.cwd(), '..', 'frontend', 'dist');
  if (fs.existsSync(FRONTEND_DIST)) {
    app.use(express.static(FRONTEND_DIST));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
    });
  }

  return app;
}

export function attachWebSocketServer(server: http.Server): WebSocketServer {
  // WebSocket server for real-time messaging, typing indicators, WebRTC calls & live rooms
  const wss = new WebSocketServer({ server, path: '/ws' });
  const userSockets = new Map<string, Set<WebSocket>>();
  const activeCalls = new Map<string, { conversationId: string; callerId: string; calleeId: string }>();
  const activeGroupCalls = new Map<string, {
    conversationId: string;
    callerId: string;
    mode: 'audio' | 'video';
    invitedUserIds: Set<string>;
    participantIds: Set<string>;
  }>();

  const sendSocketMessage = (socket: WebSocket, message: Record<string, unknown>) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const sendCallError = (socket: WebSocket, callId: string | undefined, error: string) => {
    sendSocketMessage(socket, { type: 'call:error', callId, error });
  };
  const sendLiveRoomError = (socket: WebSocket, roomId: string | undefined, error: string) => {
    sendSocketMessage(socket, { type: 'live_room:error', roomId, error });
  };
  const forwardCallSignal = (callId: string, fromUserId: string, toUserId: string, payload: Record<string, unknown>) => {
    const call = activeCalls.get(callId);
    if (!call || ![call.callerId, call.calleeId].includes(fromUserId)) return false;
    const permittedRecipient = call.callerId === fromUserId ? call.calleeId : call.callerId;
    if (permittedRecipient !== toUserId) return false;
    userSockets.get(toUserId)?.forEach((client) => sendSocketMessage(client, { ...payload, callId, fromUserId }));
    return true;
  };
  const isUserInCall = (userId: string) =>
    Array.from(activeCalls.values()).some((call) => call.callerId === userId || call.calleeId === userId) ||
    Array.from(activeGroupCalls.values()).some((call) => call.participantIds.has(userId));
  const getCallPermissionError = (callerId: string, targetId: string): string | null => {
    const target = db.prepare('SELECT call_permission FROM users WHERE id = ?')
      .get(targetId) as { call_permission: string } | undefined;
    if (!target || db.prepare(`
      SELECT 1 FROM user_blocks
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
    `).get(callerId, targetId, targetId, callerId)) {
      return 'This user is unavailable for calls.';
    }
    if (target.call_permission === 'none') return 'This user does not accept calls.';
    if (target.call_permission === 'followers' &&
        !db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(callerId, targetId)) {
      return 'This user only accepts calls from followers.';
    }
    return null;
  };

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const token = url.searchParams.get('token');
    const user = token ? loadUserFromToken(token) : null;
    const userId = user?.id;

    if (userId) {
      if (!userSockets.has(userId)) userSockets.set(userId, new Set());
      userSockets.get(userId)!.add(ws);
      markUserOnline(userId);
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          conversationId?: string;
          streamId?: string;
          roomId?: string;
          roomToken?: string;
          recipientIds?: string[];
          text?: string;
          senderName?: string;
          callId?: string;
          targetUserId?: string;
          mode?: 'audio' | 'video';
          description?: RTCSessionDescriptionInit;
          candidate?: RTCIceCandidateInit;
        };
        if (msg.type === 'typing' && Array.isArray(msg.recipientIds) && userId) {
          const senderPrivacy = db.prepare('SELECT show_online_status FROM users WHERE id = ?')
            .get(userId) as { show_online_status: number } | undefined;
          if (!senderPrivacy?.show_online_status) return;
          for (const rid of msg.recipientIds) {
            const blocked = db.prepare(`
              SELECT 1 FROM user_blocks
              WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
            `).get(userId, rid, rid, userId);
            if (blocked) continue;
            userSockets.get(rid)?.forEach((client) => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({ type: 'typing', conversationId: msg.conversationId, userId }));
              }
            });
          }
        }
        if (msg.type === 'live_room:join') {
          const roomId = String(msg.roomId || '');
          const tokenPayload = verifyLiveRoomToken(String(msg.roomToken || ''));
          if (!userId || user?.status !== 'active' || !roomId || !tokenPayload ||
              tokenPayload.roomId !== roomId || tokenPayload.userId !== userId) {
            sendLiveRoomError(ws, roomId, 'Join authorization is invalid or expired.');
            return;
          }
          const dbRoom = db.prepare(`
            SELECT id, streamer_id, mode, status FROM live_streams WHERE id = ?
          `).get(roomId) as { id: string; streamer_id: string; mode: 'audio' | 'video'; status: string } | undefined;
          if (!dbRoom || dbRoom.status !== 'live') {
            sendLiveRoomError(ws, roomId, 'This live room is not currently live.');
            return;
          }
          const isBlocked = Boolean(db.prepare(`
            SELECT 1 FROM user_blocks
            WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
          `).get(userId, dbRoom.streamer_id, dbRoom.streamer_id, userId));
          if (isBlocked) {
            sendLiveRoomError(ws, roomId, 'You cannot join this live room.');
            return;
          }
          if (userId !== dbRoom.streamer_id) {
            const followsHost = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
              .get(userId, dbRoom.streamer_id);
            const isInvited = db.prepare('SELECT 1 FROM live_room_invites WHERE room_id = ? AND user_id = ?')
              .get(roomId, userId);
            if (!followsHost || !isInvited) {
              sendLiveRoomError(ws, roomId, 'Only invited followers can enter this live room.');
              return;
            }
          }
          let room = activeLiveRooms.get(roomId);
          if (!room) {
            room = {
              roomId,
              hostId: dbRoom.streamer_id,
              mode: dbRoom.mode === 'audio' ? 'audio' : 'video',
              participants: new Map(),
            };
            activeLiveRooms.set(roomId, room);
          }
          if (!room.participants.has(userId) && room.participants.size >= 8) {
            sendLiveRoomError(ws, roomId, 'This live room is full (8 participants maximum).');
            return;
          }
          const existingParticipantIds = Array.from(room.participants.keys()).filter((id) => id !== userId);
          const isNewParticipant = !room.participants.has(userId);
          if (!room.participants.has(userId)) {
            room.participants.set(userId, new Set());
          }
          room.participants.get(userId)!.add(ws);
          db.prepare('UPDATE live_streams SET viewer_count = ? WHERE id = ?').run(room.participants.size, roomId);

          const allIds = Array.from(room.participants.keys());
          const placeholders = allIds.map(() => '?').join(',');
          const participantProfiles = allIds.length
            ? db.prepare(`SELECT id, username, display_name, verification_type, owner_badge FROM users WHERE id IN (${placeholders})`)
                .all(...allIds) as Array<Record<string, unknown>>
            : [];

          sendLiveSocketMessage(ws, {
            type: 'live_room:roster',
            roomId,
            hostId: room.hostId,
            mode: room.mode,
            participantIds: existingParticipantIds,
            participants: participantProfiles,
          });

          if (isNewParticipant) {
            const joiningProfile = participantProfiles.find((p) => p.id === userId) || {
              id: userId,
              username: user.username,
              display_name: user.display_name,
            };
            broadcastToLiveRoom(roomId, {
              type: 'live_room:participant-joined',
              roomId,
              userId,
              participant: joiningProfile,
            }, userId);
          }
          return;
        }
        if (msg.type === 'live_room:signal') {
          const roomId = String(msg.roomId || '');
          const targetUserId = String(msg.targetUserId || '');
          const room = activeLiveRooms.get(roomId);
          if (!userId || !room || !targetUserId || targetUserId === userId ||
              !room.participants.has(userId) || !room.participants.has(targetUserId) ||
              (!msg.description && !msg.candidate)) {
            sendLiveRoomError(ws, roomId, 'Live room signal is invalid or no longer active.');
            return;
          }
          room.participants.get(targetUserId)?.forEach((client) => sendLiveSocketMessage(client, {
            type: 'live_room:signal',
            roomId,
            fromUserId: userId,
            description: msg.description,
            candidate: msg.candidate,
          }));
          return;
        }
        if (msg.type === 'live_room:leave') {
          const roomId = String(msg.roomId || '');
          const room = activeLiveRooms.get(roomId);
          if (!userId || !room) return;
          const userRoomSockets = room.participants.get(userId);
          userRoomSockets?.delete(ws);
          if (userRoomSockets && userRoomSockets.size === 0) {
            room.participants.delete(userId);
            db.prepare('UPDATE live_streams SET viewer_count = ? WHERE id = ?').run(room.participants.size, roomId);
            broadcastToLiveRoom(roomId, {
              type: 'live_room:participant-left',
              roomId,
              userId,
            });
          }
          if (room.participants.size === 0) activeLiveRooms.delete(roomId);
          return;
        }
        if (msg.type === 'live_chat' && msg.streamId && msg.text) {
          const roomId = String(msg.streamId);
          const cleanText = String(msg.text).trim();
          if (!cleanText) return;
          const room = activeLiveRooms.get(roomId);
          const dbRoom = db.prepare('SELECT status FROM live_streams WHERE id = ?').get(roomId) as { status: string } | undefined;
          if (!userId || !room || !dbRoom || dbRoom.status !== 'live' || !room.participants.has(userId)) {
            sendLiveRoomError(ws, roomId, 'Live chat is only open while you are inside an active live room.');
            return;
          }
          broadcastToLiveRoom(roomId, {
            type: 'live_chat',
            streamId: roomId,
            userId,
            senderName: user?.display_name || user?.username || 'Participant',
            text: cleanText,
            createdAt: new Date().toISOString(),
          });
          return;
        }

        if (msg.type.startsWith('call:')) {
          if (!userId || !msg.callId) {
            sendCallError(ws, msg.callId, 'Sign in to place or receive calls.');
            return;
          }
          if (msg.type === 'call:invite') {
            if (user?.status !== 'active' || !msg.conversationId ||
                activeCalls.has(msg.callId) || activeGroupCalls.has(msg.callId) ||
                !['audio', 'video'].includes(msg.mode || '')) {
              sendCallError(ws, msg.callId, 'Invalid group call request.');
              return;
            }
            const conversation = db.prepare("SELECT id FROM conversations WHERE id = ? AND type = 'group'")
              .get(msg.conversationId);
            const members = db.prepare(`
              SELECT user_id FROM conversation_members WHERE conversation_id = ?
            `).all(msg.conversationId) as Array<{ user_id: string }>;
            if (!conversation || members.length < 2 || members.length > 8 ||
                !members.some((member) => member.user_id === userId)) {
              sendCallError(ws, msg.callId, 'Group calls require a group chat with 2 to 8 people.');
              return;
            }
            if (isUserInCall(userId)) {
              sendCallError(ws, msg.callId, 'You are already in a call.');
              return;
            }

            const eligibleUserIds = members
              .map((member) => member.user_id)
              .filter((memberId) => memberId !== userId && !isUserInCall(memberId))
              .filter((memberId) => getCallPermissionError(userId, memberId) === null);
            for (const invitedUserId of eligibleUserIds) {
              createNotification({
                userId: invitedUserId,
                actorId: userId,
                category: 'call',
                title: 'Group call invitation',
                body: `${user?.display_name || 'A group member'} started a ${msg.mode} group call.`,
                linkUrl: '/messages',
                preference: 'notify_calls',
              });
            }
            const onlineUserIds = eligibleUserIds.filter((memberId) => userSockets.has(memberId));
            if (onlineUserIds.length === 0) {
              sendCallError(ws, msg.callId, 'No available group members can receive this call right now.');
              return;
            }

            activeGroupCalls.set(msg.callId, {
              conversationId: msg.conversationId,
              callerId: userId,
              mode: msg.mode as 'audio' | 'video',
              invitedUserIds: new Set(onlineUserIds),
              participantIds: new Set([userId]),
            });
            for (const invitedUserId of onlineUserIds) {
              userSockets.get(invitedUserId)?.forEach((client) => sendSocketMessage(client, {
                type: 'call:invite',
                callId: msg.callId,
                conversationId: msg.conversationId,
                fromUserId: userId,
                mode: msg.mode,
              }));
            }
            return;
          }
          if (msg.type === 'call:join') {
            const call = activeGroupCalls.get(msg.callId);
            if (!call || call.conversationId !== msg.conversationId || !call.invitedUserIds.has(userId) ||
                call.participantIds.has(userId)) {
              sendCallError(ws, msg.callId, 'This group call invitation is no longer available.');
              return;
            }
            const isMember = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
              .get(call.conversationId, userId);
            if (!isMember || call.participantIds.size >= 8 || isUserInCall(userId)) {
              sendCallError(ws, msg.callId, 'You cannot join this call right now.');
              return;
            }
            const blockedByParticipant = Array.from(call.participantIds).some((participantId) =>
              Boolean(db.prepare(`
                SELECT 1 FROM user_blocks
                WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
              `).get(userId, participantId, participantId, userId))
            );
            if (blockedByParticipant) {
              sendCallError(ws, msg.callId, 'You cannot join this call with a blocked participant.');
              return;
            }

            const existingParticipants = Array.from(call.participantIds);
            call.participantIds.add(userId);
            call.invitedUserIds.delete(userId);
            userSockets.get(userId)?.forEach((client) => sendSocketMessage(client, {
              type: 'call:roster',
              callId: msg.callId,
              mode: call.mode,
              participantIds: existingParticipants,
            }));
            for (const participantId of existingParticipants) {
              userSockets.get(participantId)?.forEach((client) => sendSocketMessage(client, {
                type: 'call:participant-joined',
                callId: msg.callId,
                userId,
              }));
            }
            return;
          }
          if (msg.type === 'call:signal') {
            const call = activeGroupCalls.get(msg.callId);
            const targetUserId = msg.targetUserId;
            if (!call || !targetUserId || targetUserId === userId ||
                !call.participantIds.has(userId) || !call.participantIds.has(targetUserId) ||
                (!msg.description && !msg.candidate)) {
              sendCallError(ws, msg.callId, 'This call signal is invalid or no longer available.');
              return;
            }
            userSockets.get(targetUserId)?.forEach((client) => sendSocketMessage(client, {
              type: 'call:signal',
              callId: msg.callId,
              fromUserId: userId,
              description: msg.description,
              candidate: msg.candidate,
            }));
            return;
          }
          if (msg.type === 'call:leave' && activeGroupCalls.has(msg.callId)) {
            const call = activeGroupCalls.get(msg.callId)!;
            if (!call.participantIds.has(userId)) {
              call.invitedUserIds.delete(userId);
              return;
            }
            if (userId === call.callerId) {
              for (const participantId of call.participantIds) {
                if (participantId === userId) continue;
                userSockets.get(participantId)?.forEach((client) => sendSocketMessage(client, {
                  type: 'call:end',
                  callId: msg.callId,
                  fromUserId: userId,
                }));
              }
              activeGroupCalls.delete(msg.callId);
              return;
            }
            call.participantIds.delete(userId);
            for (const participantId of call.participantIds) {
              userSockets.get(participantId)?.forEach((client) => sendSocketMessage(client, {
                type: 'call:participant-left',
                callId: msg.callId,
                userId,
              }));
            }
            if (call.participantIds.size === 0) activeGroupCalls.delete(msg.callId);
            return;
          }
          if (msg.type === 'call:decline' && activeGroupCalls.has(msg.callId)) {
            const call = activeGroupCalls.get(msg.callId)!;
            call.invitedUserIds.delete(userId);
            userSockets.get(call.callerId)?.forEach((client) => sendSocketMessage(client, {
              type: 'call:decline',
              callId: msg.callId,
              fromUserId: userId,
            }));
            return;
          }
          if (msg.type === 'call:offer') {
            const targetUserId = msg.targetUserId;
            if (user?.status !== 'active' || !targetUserId || targetUserId === userId || !msg.conversationId ||
                activeCalls.has(msg.callId) || activeGroupCalls.has(msg.callId) ||
                msg.description?.type !== 'offer' || !msg.description.sdp || !['audio', 'video'].includes(msg.mode || '')) {
              sendCallError(ws, msg.callId, 'Invalid call request.');
              return;
            }
            const conversation = db.prepare("SELECT id FROM conversations WHERE id = ? AND type = 'direct'")
              .get(msg.conversationId);
            const participants = db.prepare(`
              SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id IN (?, ?)
            `).all(msg.conversationId, userId, targetUserId) as Array<{ user_id: string }>;
            const memberCount = db.prepare('SELECT COUNT(*) AS count FROM conversation_members WHERE conversation_id = ?')
              .get(msg.conversationId) as { count: number };
            if (!conversation || participants.length !== 2 || memberCount.count !== 2) {
              sendCallError(ws, msg.callId, 'Calls are only available to members of a direct conversation.');
              return;
            }
            const permissionError = getCallPermissionError(userId, targetUserId);
            if (permissionError) {
              sendCallError(ws, msg.callId, permissionError);
              return;
            }
            if (!userSockets.has(targetUserId)) {
              createNotification({
                userId: targetUserId,
                actorId: userId,
                category: 'call',
                title: 'Missed call',
                body: `${user?.display_name || 'Someone'} tried to start a ${msg.mode} call.`,
                linkUrl: '/messages',
                preference: 'notify_calls',
              });
              sendCallError(ws, msg.callId, 'This user is not online to receive the call.');
              return;
            }
            const isBusy = isUserInCall(userId) || isUserInCall(targetUserId);
            if (isBusy) {
              sendCallError(ws, msg.callId, 'One of the participants is already on a call.');
              return;
            }
            activeCalls.set(msg.callId, { conversationId: msg.conversationId, callerId: userId, calleeId: targetUserId });
            createNotification({
              userId: targetUserId,
              actorId: userId,
              category: 'call',
              title: 'Incoming call',
              body: `${user?.display_name || 'Someone'} started a ${msg.mode} call.`,
              linkUrl: '/messages',
              preference: 'notify_calls',
            });
            userSockets.get(targetUserId)?.forEach((client) => sendSocketMessage(client, {
              type: 'call:offer',
              callId: msg.callId,
              conversationId: msg.conversationId,
              fromUserId: userId,
              mode: msg.mode,
              description: msg.description,
            }));
            return;
          }

          const call = activeCalls.get(msg.callId);
          if (!call || ![call.callerId, call.calleeId].includes(userId)) {
            sendCallError(ws, msg.callId, 'This call has ended or is no longer available.');
            return;
          }
          if (msg.type === 'call:answer') {
            if (userId !== call.calleeId || msg.description?.type !== 'answer' || !msg.description.sdp) {
              sendCallError(ws, msg.callId, 'Invalid call answer.');
              return;
            }
            forwardCallSignal(msg.callId, userId, userId === call.callerId ? call.calleeId : call.callerId, {
              type: 'call:answer',
              description: msg.description,
            });
          } else if (msg.type === 'call:ice' && msg.candidate) {
            forwardCallSignal(msg.callId, userId, userId === call.callerId ? call.calleeId : call.callerId, {
              type: 'call:ice',
              candidate: msg.candidate,
            });
          } else if (msg.type === 'call:decline' || msg.type === 'call:end') {
            const recipientId = userId === call.callerId ? call.calleeId : call.callerId;
            userSockets.get(recipientId)?.forEach((client) => sendSocketMessage(client, {
              type: msg.type,
              callId: msg.callId,
              fromUserId: userId,
            }));
            activeCalls.delete(msg.callId);
          }
        }
      } catch {
        // ignore malformed ws frame
      }
    });

    ws.on('close', () => {
      if (userId) {
        for (const [roomId, room] of activeLiveRooms) {
          const roomSockets = room.participants.get(userId);
          if (!roomSockets?.has(ws)) continue;
          roomSockets.delete(ws);
          if (roomSockets.size === 0) {
            room.participants.delete(userId);
            db.prepare('UPDATE live_streams SET viewer_count = ? WHERE id = ?').run(room.participants.size, roomId);
            broadcastToLiveRoom(roomId, {
              type: 'live_room:participant-left',
              roomId,
              userId,
            });
          }
          if (room.participants.size === 0) {
            activeLiveRooms.delete(roomId);
          }
        }
        userSockets.get(userId)?.delete(ws);
        if (userSockets.get(userId)?.size === 0) userSockets.delete(userId);
        if (!userSockets.has(userId)) {
          markUserOffline(userId);
          for (const [callId, call] of activeCalls) {
            if (call.callerId !== userId && call.calleeId !== userId) continue;
            const recipientId = call.callerId === userId ? call.calleeId : call.callerId;
            userSockets.get(recipientId)?.forEach((client) => sendSocketMessage(client, {
              type: 'call:end',
              callId,
              fromUserId: userId,
            }));
            activeCalls.delete(callId);
          }
          for (const [callId, call] of activeGroupCalls) {
            if (!call.participantIds.has(userId)) {
              call.invitedUserIds.delete(userId);
              continue;
            }
            if (call.callerId === userId) {
              for (const participantId of call.participantIds) {
                if (participantId === userId) continue;
                userSockets.get(participantId)?.forEach((client) => sendSocketMessage(client, {
                  type: 'call:end',
                  callId,
                  fromUserId: userId,
                }));
              }
              activeGroupCalls.delete(callId);
              continue;
            }
            call.participantIds.delete(userId);
            for (const participantId of call.participantIds) {
              userSockets.get(participantId)?.forEach((client) => sendSocketMessage(client, {
                type: 'call:participant-left',
                callId,
                userId,
              }));
            }
            if (call.participantIds.size === 0) activeGroupCalls.delete(callId);
          }
        }
      }
    });
  });

  return wss;
}

const isMain = process.argv[1] && (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMain) {
  const PORT = Number(process.env.PORT || 4000);
  const app = createApp();
  const server = http.createServer(app);
  attachWebSocketServer(server);

  server.listen(PORT, () => {
    console.log(`AfriConnect Backend running on http://127.0.0.1:${PORT}`);
  });
}
