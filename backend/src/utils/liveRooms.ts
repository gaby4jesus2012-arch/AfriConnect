import { WebSocket } from 'ws';

export interface ActiveLiveRoom {
  roomId: string;
  hostId: string;
  mode: 'audio' | 'video';
  participants: Map<string, Set<WebSocket>>;
}

export const activeLiveRooms = new Map<string, ActiveLiveRoom>();

export function sendLiveSocketMessage(client: WebSocket, payload: Record<string, unknown>): void {
  if (client.readyState === WebSocket.OPEN) {
    client.send(JSON.stringify(payload));
  }
}

export function getLiveRoomParticipantIds(roomId: string): string[] {
  const room = activeLiveRooms.get(roomId);
  return room ? Array.from(room.participants.keys()) : [];
}

export function broadcastToLiveRoom(roomId: string, payload: Record<string, unknown>, excludeUserId?: string): void {
  const room = activeLiveRooms.get(roomId);
  if (!room) return;
  for (const [uid, sockets] of room.participants) {
    if (excludeUserId && uid === excludeUserId) continue;
    sockets.forEach((client) => sendLiveSocketMessage(client, payload));
  }
}

export function removeLiveRoomParticipant(roomId: string, userId: string, reason = 'You were removed from this live room.'): void {
  const room = activeLiveRooms.get(roomId);
  if (!room) return;
  const sockets = room.participants.get(userId);
  if (!sockets) return;
  sockets.forEach((client) => sendLiveSocketMessage(client, {
    type: 'live_room:kicked',
    roomId,
    reason,
  }));
  room.participants.delete(userId);
  broadcastToLiveRoom(roomId, {
    type: 'live_room:participant-left',
    roomId,
    userId,
  });
}

export function closeLiveRoom(roomId: string): void {
  const room = activeLiveRooms.get(roomId);
  if (!room) return;
  broadcastToLiveRoom(roomId, {
    type: 'live_room:ended',
    roomId,
  });
  activeLiveRooms.delete(roomId);
}
