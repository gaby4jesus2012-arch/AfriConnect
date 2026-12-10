import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';

const TEST_DB = path.resolve(process.cwd(), 'data', 'test-africonnect.db');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.AFRICONNECT_DB_PATH = TEST_DB;

const { createApp, attachWebSocketServer } = await import('../src/index.js');

const app = createApp();
const server = http.createServer(app);
const wss = attachWebSocketServer(server);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as { port: number }).port;
const baseUrl = `http://127.0.0.1:${port}`;
const wsBaseUrl = `ws://127.0.0.1:${port}/ws`;

test.after(() => {
  wss.close();
  server.close();
  if (fs.existsSync(TEST_DB)) {
    try { fs.unlinkSync(TEST_DB); } catch { /* ignore */ }
  }
});

test('Health & 54+ African countries metadata', async () => {
  const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
  assert.equal(health.status, 'ok');
  assert.equal(health.platform, 'AfriConnect');

  const meta = await fetch(`${baseUrl}/api/meta/countries`).then((r) => r.json());
  assert.ok(meta.countries.length >= 55, 'Must include all 54 African countries + Diaspora');
  assert.ok(meta.interests.includes('Technology'));
  assert.ok(meta.languages.some((l: any) => l.code === 'sw'));
});

test('Username availability, registration, login, and admin access protection', async () => {
  const uname = `kofi_${Date.now()}`;
  const checkAvailable = await fetch(`${baseUrl}/api/auth/check-username/${uname}`).then((r) => r.json());
  assert.equal(checkAvailable.available, true, 'new username should be available');

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: uname,
      email: `${uname}@example.com`,
      password: 'StrongPassword123!',
      displayName: 'Kofi Test',
      countryCode: 'GH',
    }),
  });
  assert.equal(regRes.status, 201);
  const regData = await regRes.json();
  assert.equal(regData.user.role, 'user');
  assert.equal(regData.user.owner_badge, 0);

  const checkTaken = await fetch(`${baseUrl}/api/auth/check-username/${uname}`).then((r) => r.json());
  assert.equal(checkTaken.available, false, 'registered username should be taken');

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: uname, password: 'StrongPassword123!' }),
  });
  assert.equal(loginRes.status, 200, 'login with newly created account should succeed');
  const loginData = await loginRes.json();
  assert.equal(loginData.user.username, uname);

  const adminForbidden = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${regData.token}` },
  });
  assert.equal(adminForbidden.status, 403, 'ordinary users must not access admin endpoints');
});

test('Social Feed, Reactions, Comments, Communities, Marketplace & Search', async () => {
  const uname = `social_${Date.now()}`;
  const registerRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: uname, email: `${uname}@example.com`, password: 'StrongPassword123!', countryCode: 'KE' }),
  });
  assert.equal(registerRes.status, 201);
  const { token } = await registerRes.json();
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // Create Post
  const postRes = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ content: 'Testing AfriConnect end-to-end #KenyaTech', countryCode: 'KE' }),
  });
  assert.equal(postRes.status, 201);
  const { post } = await postRes.json();
  assert.ok(post.hashtags.includes('KenyaTech'));

  // React to Post
  const reactRes = await fetch(`${baseUrl}/api/posts/${post.id}/react`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ reactionType: 'celebrate' }),
  });
  assert.equal(reactRes.status, 200);
  assert.equal((await reactRes.json()).reaction, 'celebrate');

  // Comment on Post
  const commentRes = await fetch(`${baseUrl}/api/posts/${post.id}/comments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ content: 'Great milestone!' }),
  });
  assert.equal(commentRes.status, 201);

  // Global Search
  const searchRes = await fetch(`${baseUrl}/api/search?q=KenyaTech`).then((r) => r.json());
  assert.ok(searchRes.posts.length >= 1);

  // FIRO AI status check
  const firoStatus = await fetch(`${baseUrl}/api/firo/status`).then((r) => r.json());
  assert.equal(typeof firoStatus.connected, 'boolean');
  assert.equal(firoStatus.requestedModel, 'qwen3.5:4b');
});

test('Profile ownership, short deletion, and marketplace ownership', async () => {
  const uname = `owner_${Date.now()}`;
  const registerRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: uname, email: `${uname}@example.com`, password: 'StrongPassword123!', countryCode: 'NG' }),
  });
  assert.equal(registerRes.status, 201);
  const first = await registerRes.json();
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${first.token}` };

  const profileRes = await fetch(`${baseUrl}/api/users/profile`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ username: `${uname}_x`, display_name: 'Updated Owner', city: 'Lagos' }),
  });
  assert.equal(profileRes.status, 200);
  assert.equal((await profileRes.json()).user.username, `${uname}_x`);

  const settingsRes = await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ theme_mode: 'dark', interface_language: 'fr' }),
  });
  assert.equal(settingsRes.status, 200);
  const savedSettings = await settingsRes.json();
  assert.equal(savedSettings.user.theme_mode, 'dark');
  assert.equal(savedSettings.user.interface_language, 'fr');
  const callConfigRes = await fetch(`${baseUrl}/api/messages/call-config`, { headers });
  assert.equal(callConfigRes.status, 200);
  const callConfig = await callConfigRes.json();
  assert.ok(callConfig.iceServers.some((server: { urls: string[] }) => server.urls.some((url) => url.startsWith('stun:'))));

  const invalidCallPermission = await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ call_permission: 'anyone-at-all' }),
  });
  assert.equal(invalidCallPermission.status, 400);

  const shortRes = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ content: 'Owner short', postType: 'short', media: [{ url: '/uploads/test.mp4', mimeType: 'video/mp4' }] }),
  });
  assert.equal(shortRes.status, 201);
  const shortId = (await shortRes.json()).post.id;

  const secondRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `other_${Date.now()}`, email: `other_${Date.now()}@example.com`, password: 'StrongPassword123!', countryCode: 'GH' }),
  });
  const second = await secondRes.json();
  const otherHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${second.token}` };
  const forbiddenDelete = await fetch(`${baseUrl}/api/posts/${shortId}`, { method: 'DELETE', headers: otherHeaders });
  assert.equal(forbiddenDelete.status, 403);

  const listingRes = await fetch(`${baseUrl}/api/ecosystem/marketplace`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Test Listing', description: 'Owner-only listing', price: 25000, countryCode: 'NG', category: 'Electronics' }),
  });
  assert.equal(listingRes.status, 201);
  const listingId = (await listingRes.json()).id;
  const forbiddenListingDelete = await fetch(`${baseUrl}/api/ecosystem/marketplace/${listingId}`, { method: 'DELETE', headers: otherHeaders });
  assert.equal(forbiddenListingDelete.status, 403);
  const listingDelete = await fetch(`${baseUrl}/api/ecosystem/marketplace/${listingId}`, { method: 'DELETE', headers });
  assert.equal(listingDelete.status, 200);

  const ownerShortDelete = await fetch(`${baseUrl}/api/posts/${shortId}`, { method: 'DELETE', headers });
  assert.equal(ownerShortDelete.status, 200);
});

test('Permanent public IDs support friend requests and ID lookup', async () => {
  const register = async (username: string) => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@example.com`,
        password: 'StrongPassword123!',
        countryCode: 'NG',
      }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const first = await register(`friend_a_${Date.now()}`);
  const second = await register(`friend_b_${Date.now()}`);
  assert.match(first.user.public_id, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.match(second.user.public_id, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.notEqual(first.user.public_id, second.user.public_id);

  const firstHeaders = { Authorization: `Bearer ${first.token}` };
  const secondHeaders = { Authorization: `Bearer ${second.token}` };
  const lookup = await fetch(`${baseUrl}/api/users/by-id/${second.user.public_id}`, { headers: firstHeaders });
  assert.equal(lookup.status, 200);
  assert.equal((await lookup.json()).user.id, second.user.id);

  const privateMessages = await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers: { ...secondHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message_permission: 'none' }),
  });
  assert.equal(privateMessages.status, 200);
  const deniedChat = await fetch(`${baseUrl}/api/messages/conversations`, {
    method: 'POST',
    headers: { ...firstHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'direct', memberIds: [second.user.id] }),
  });
  assert.equal(deniedChat.status, 403, 'ID lookup must not bypass message privacy');

  const request = await fetch(`${baseUrl}/api/users/friends/requests`, {
    method: 'POST',
    headers: { ...firstHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ publicId: second.user.public_id }),
  });
  assert.equal(request.status, 201);
  assert.equal((await request.json()).status, 'pending');

  const pending = await fetch(`${baseUrl}/api/users/friends`, { headers: secondHeaders }).then((response) => response.json());
  assert.equal(pending.incomingRequests.length, 1);
  const accept = await fetch(`${baseUrl}/api/users/friends/requests/${pending.incomingRequests[0].request_id}/accept`, {
    method: 'POST',
    headers: secondHeaders,
  });
  assert.equal(accept.status, 200);

  const friends = await fetch(`${baseUrl}/api/users/friends`, { headers: firstHeaders }).then((response) => response.json());
  assert.equal(friends.friends.length, 1);
  assert.equal(friends.friends[0].public_id, second.user.public_id);

  await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers: { ...secondHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message_permission: 'everyone' }),
  });
  const allowedChat = await fetch(`${baseUrl}/api/messages/conversations`, {
    method: 'POST',
    headers: { ...firstHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'direct', memberIds: [second.user.id] }),
  });
  assert.equal(allowedChat.status, 201);
});

test('Chats enforce a maximum of eight members including their creator', async () => {
  const register = async (username: string) => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@example.com`,
        password: 'StrongPassword123!',
        countryCode: 'KE',
      }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const owner = await register(`gown_${Date.now()}`);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` };
  const tooLarge = await fetch(`${baseUrl}/api/messages/conversations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'group', memberIds: Array.from({ length: 8 }, (_, index) => `missing_${index}`) }),
  });
  assert.equal(tooLarge.status, 400);

  const members = await Promise.all(Array.from({ length: 7 }, (_, index) => register(`group_${index}_${Date.now()}`)));
  const allowed = await fetch(`${baseUrl}/api/messages/conversations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'group', memberIds: members.map((member) => member.user.id) }),
  });
  assert.equal(allowed.status, 201);
  const { conversationId } = await allowed.json();
  const conversations = await fetch(`${baseUrl}/api/messages/conversations`, { headers }).then((response) => response.json());
  assert.equal(conversations.conversations.find((conversation: any) => conversation.id === conversationId).members.length, 8);
});

test('Shorts creator profiles expose only public creator stats and public shorts', async () => {
  const register = async (username: string) => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@example.com`,
        password: 'StrongPassword123!',
        displayName: `${username} Creator`,
        countryCode: 'NG',
      }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const creator = await register(`scrc_${Date.now()}`);
  const viewer = await register(`scrv_${Date.now()}`);
  const creatorHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${creator.token}` };
  const viewerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${viewer.token}` };

  const createPost = async (postType: string, content: string) => {
    const response = await fetch(`${baseUrl}/api/posts`, {
      method: 'POST',
      headers: creatorHeaders,
      body: JSON.stringify({
        content,
        postType,
        media: postType === 'short' ? [{ url: '/uploads/short.mp4', mimeType: 'video/mp4' }] : [],
      }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).post;
  };
  const short = await createPost('short', 'A public short');
  const regularPost = await createPost('text', 'A regular post');
  for (const post of [short, regularPost]) {
    const response = await fetch(`${baseUrl}/api/posts/${post.id}/react`, {
      method: 'POST',
      headers: viewerHeaders,
      body: JSON.stringify({ reactionType: 'like' }),
    });
    assert.equal(response.status, 200);
  }

  const followed = await fetch(`${baseUrl}/api/users/shorts-profile/${creator.user.username}/follow`, {
    method: 'POST',
    headers: viewerHeaders,
  });
  assert.equal(followed.status, 200);

  const profileResponse = await fetch(`${baseUrl}/api/users/shorts-profile/${creator.user.username}`);
  assert.equal(profileResponse.status, 200);
  const { profile, shorts } = await profileResponse.json();
  assert.equal(profile.username, creator.user.username);
  assert.equal(profile.followers_count, 1);
  assert.equal(profile.likes_received, 1, 'Only likes on shorts should be included');
  assert.equal(profile.is_following, false, 'Anonymous viewers are not following');
  assert.equal(shorts.length, 1);
  assert.equal(shorts[0].id, short.id);
  for (const sensitiveField of ['email', 'phone', 'bio', 'city', 'country_code', 'public_id', 'followTargetId']) {
    assert.equal(Object.hasOwn(profile, sensitiveField), false, `${sensitiveField} must not be exposed`);
  }

  const viewerProfile = await fetch(`${baseUrl}/api/users/shorts-profile/${creator.user.username}`, {
    headers: { Authorization: `Bearer ${viewer.token}` },
  }).then((response) => response.json());
  assert.equal(viewerProfile.profile.is_following, true);
});

test('Messages reach recipients and notification preferences control message and followed-post alerts', async () => {
  const register = async (prefix: string) => {
    const username = `${prefix}_${Date.now().toString().slice(-5)}_${Math.random().toString(36).slice(2, 6)}`;
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@example.com`,
        password: 'StrongPassword123!',
        countryCode: 'NG',
      }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const sender = await register('msg_sender');
  const recipient = await register('msg_recipient');
  const senderHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${sender.token}` };
  const recipientHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${recipient.token}` };

  const followResponse = await fetch(`${baseUrl}/api/users/${sender.user.id}/follow`, {
    method: 'POST',
    headers: recipientHeaders,
  });
  assert.equal(followResponse.status, 200);

  const conversationResponse = await fetch(`${baseUrl}/api/messages/conversations`, {
    method: 'POST',
    headers: senderHeaders,
    body: JSON.stringify({ type: 'direct', memberIds: [recipient.user.id] }),
  });
  assert.equal(conversationResponse.status, 201);
  const { conversationId } = await conversationResponse.json();

  const sendMessage = async (content: string) => {
    const response = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: senderHeaders,
      body: JSON.stringify({ content }),
    });
    assert.equal(response.status, 201);
  };
  await sendMessage('First message');

  const recipientConversations = await fetch(`${baseUrl}/api/messages/conversations`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.ok(recipientConversations.conversations.some((conversation: any) => conversation.id === conversationId));
  const recipientMessages = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}/messages`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.equal(recipientMessages.messages[0].content, 'First message');
  const messageNotifications = await fetch(`${baseUrl}/api/notifications?category=message`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.equal(messageNotifications.notifications.length, 1);

  const disableMessages = await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers: recipientHeaders,
    body: JSON.stringify({ notify_messages: false }),
  });
  assert.equal(disableMessages.status, 200);
  await sendMessage('Second message');
  const secondRecipientMessages = await fetch(`${baseUrl}/api/messages/conversations/${conversationId}/messages`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.equal(secondRecipientMessages.messages.length, 2, 'disabling notifications must not hide chat messages');
  const disabledMessageNotifications = await fetch(`${baseUrl}/api/notifications?category=message`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.equal(disabledMessageNotifications.notifications.length, 1, 'disabled message alerts must not create new notifications');

  const createPost = async (content: string) => {
    const response = await fetch(`${baseUrl}/api/posts`, {
      method: 'POST',
      headers: senderHeaders,
      body: JSON.stringify({ content }),
    });
    assert.equal(response.status, 201);
  };
  await createPost('First followed post');
  const followedPostNotifications = await fetch(`${baseUrl}/api/notifications?category=social`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.equal(followedPostNotifications.notifications.length, 1);
  assert.match(followedPostNotifications.notifications[0].title, /New post from/);

  const disableFollowedPosts = await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers: recipientHeaders,
    body: JSON.stringify({ notify_followed_posts: false }),
  });
  assert.equal(disableFollowedPosts.status, 200);
  await createPost('Second followed post');
  const disabledFollowedPostNotifications = await fetch(`${baseUrl}/api/notifications?category=social`, {
    headers: recipientHeaders,
  }).then((response) => response.json());
  assert.equal(disabledFollowedPostNotifications.notifications.length, 1);
});

test('News & Culture immediate member posting and owner-only deletion', async () => {
  const register = async (username: string) => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@example.com`,
        password: 'StrongPassword123!',
        displayName: username,
        countryCode: 'GH',
      }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };

  const author = await register(`na_${Date.now()}`);
  const other = await register(`no_${Date.now()}`);
  const authorHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${author.token}` };
  const otherHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` };

  const publishRes = await fetch(`${baseUrl}/api/ecosystem/news`, {
    method: 'POST',
    headers: authorHeaders,
    body: JSON.stringify({
      title: 'Accra Cultural Arts Showcase',
      section: 'Culture',
      countryCode: 'GH',
      content: 'Celebrating Ghanaian music, textiles, and film.',
      isBreaking: true,
    }),
  });
  assert.equal(publishRes.status, 201);
  const published = await publishRes.json();
  assert.equal(published.article.section, 'Culture');
  assert.equal(published.article.integrity_label, 'User-generated');
  assert.equal(published.article.is_breaking, 0, 'regular members must not publish breaking alerts');

  const newsList = await fetch(`${baseUrl}/api/ecosystem/news?section=Culture`).then((r) => r.json());
  assert.ok(newsList.articles.some((a: any) => a.id === published.id));

  const forbiddenDelete = await fetch(`${baseUrl}/api/ecosystem/news/${published.id}`, {
    method: 'DELETE',
    headers: otherHeaders,
  });
  assert.equal(forbiddenDelete.status, 403);

  const ownerDelete = await fetch(`${baseUrl}/api/ecosystem/news/${published.id}`, {
    method: 'DELETE',
    headers: authorHeaders,
  });
  assert.equal(ownerDelete.status, 200);
});

test('Live rooms enforce follower, invite, password, notification preferences, and gated live chat', async () => {
  const register = async (username: string) => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@example.com`,
        password: 'StrongPassword123!',
        displayName: username,
        countryCode: 'KE',
      }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };

  const host = await register(`lh_${Date.now()}`);
  const follower = await register(`lf_${Date.now()}`);
  const mutedFollower = await register(`lm_${Date.now()}`);
  const outsider = await register(`lo_${Date.now()}`);

  const hostHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` };
  const followerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${follower.token}` };
  const mutedHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${mutedFollower.token}` };
  const outsiderHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${outsider.token}` };

  // Both follower and mutedFollower follow the host; mutedFollower disables live notifications.
  assert.equal((await fetch(`${baseUrl}/api/users/${host.user.id}/follow`, { method: 'POST', headers: followerHeaders })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/users/${host.user.id}/follow`, { method: 'POST', headers: mutedHeaders })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/users/settings`, {
    method: 'PUT',
    headers: mutedHeaders,
    body: JSON.stringify({ notify_live: false }),
  })).status, 200);

  // Create a ready (not yet live) password-protected room without inviting follower yet.
  const createRes = await fetch(`${baseUrl}/api/ecosystem/live`, {
    method: 'POST',
    headers: hostHeaders,
    body: JSON.stringify({
      title: 'Nairobi Builders Room',
      category: 'Tech & Startups',
      mode: 'video',
      password: 'RoomPass2026!',
      startNow: false,
    }),
  });
  assert.equal(createRes.status, 201);
  const { id: roomId } = await createRes.json();

  // Before starting live, joining or sending live_chat must fail.
  const joinBeforeStart = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/join`, {
    method: 'POST',
    headers: hostHeaders,
    body: JSON.stringify({}),
  });
  assert.equal(joinBeforeStart.status, 403);

  const openWs = (token: string) => new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(`${wsBaseUrl}?token=${encodeURIComponent(token)}`);
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
  const nextMessage = (socket: WebSocket, predicate: (msg: any) => boolean) => new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket message')), 4000);
    const handler = (raw: any) => {
      const parsed = JSON.parse(raw.toString());
      if (predicate(parsed)) {
        clearTimeout(timer);
        socket.off('message', handler);
        resolve(parsed);
      }
    };
    socket.on('message', handler);
  });

  const hostWs = await openWs(host.token);
  const followerWs = await openWs(follower.token);
  const outsiderWs = await openWs(outsider.token);

  try {
    const chatRejectedPromise = nextMessage(followerWs, (m) => m.type === 'live_room:error');
    followerWs.send(JSON.stringify({ type: 'live_chat', streamId: roomId, text: 'Too early!' }));
    const chatRejected = await chatRejectedPromise;
    assert.match(chatRejected.error, /only open/);

    // Host starts the live room -> follower receives live notification, mutedFollower does not.
    const startRes = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/start`, {
      method: 'POST',
      headers: hostHeaders,
    });
    assert.equal(startRes.status, 200);

    const followerLiveNotifs = await fetch(`${baseUrl}/api/notifications?category=live`, { headers: followerHeaders }).then((r) => r.json());
    assert.equal(followerLiveNotifs.notifications.length, 1);
    const mutedLiveNotifs = await fetch(`${baseUrl}/api/notifications?category=live`, { headers: mutedHeaders }).then((r) => r.json());
    assert.equal(mutedLiveNotifs.notifications.length, 0);

    // Non-follower (even if invited) cannot join; uninvited follower cannot join.
    assert.equal((await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/invite`, {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({ userIds: [outsider.user.id] }),
    })).status, 200);

    const outsiderJoin = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/join`, {
      method: 'POST',
      headers: outsiderHeaders,
      body: JSON.stringify({ password: 'RoomPass2026!' }),
    });
    assert.equal(outsiderJoin.status, 403);

    const uninvitedFollowerJoin = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/join`, {
      method: 'POST',
      headers: followerHeaders,
      body: JSON.stringify({ password: 'RoomPass2026!' }),
    });
    assert.equal(uninvitedFollowerJoin.status, 403);

    // Host invites follower; wrong password fails, right password succeeds.
    assert.equal((await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/invite`, {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({ userIds: [follower.user.id] }),
    })).status, 200);

    const wrongPassJoin = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/join`, {
      method: 'POST',
      headers: followerHeaders,
      body: JSON.stringify({ password: 'WrongPassword' }),
    });
    assert.equal(wrongPassJoin.status, 403);

    const hostJoin = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/join`, {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({}),
    }).then((r) => r.json());
    const followerJoin = await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/join`, {
      method: 'POST',
      headers: followerHeaders,
      body: JSON.stringify({ password: 'RoomPass2026!' }),
    }).then((r) => r.json());
    assert.equal(hostJoin.ok, true);
    assert.equal(followerJoin.ok, true);

    const hostRosterPromise = nextMessage(hostWs, (m) => m.type === 'live_room:roster' && m.roomId === roomId);
    hostWs.send(JSON.stringify({ type: 'live_room:join', roomId, roomToken: hostJoin.roomToken }));
    await hostRosterPromise;

    const followerRosterPromise = nextMessage(followerWs, (m) => m.type === 'live_room:roster' && m.roomId === roomId);
    followerWs.send(JSON.stringify({ type: 'live_room:join', roomId, roomToken: followerJoin.roomToken }));
    await followerRosterPromise;

    // Live chat works inside the joined room and is NOT leaked to outsiderWs.
    let outsiderSawChat = false;
    outsiderWs.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString());
      if (parsed.type === 'live_chat') outsiderSawChat = true;
    });

    const hostChatPromise = nextMessage(hostWs, (m) => m.type === 'live_chat' && m.text === 'Hello room!');
    followerWs.send(JSON.stringify({ type: 'live_chat', streamId: roomId, text: 'Hello room!' }));
    const receivedChat = await hostChatPromise;
    assert.equal(receivedChat.streamId, roomId);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(outsiderSawChat, false, 'live chat must only go to joined room participants');

    // Ending the room notifies participants and closes chat again.
    const endedPromise = nextMessage(followerWs, (m) => m.type === 'live_room:ended' && m.roomId === roomId);
    assert.equal((await fetch(`${baseUrl}/api/ecosystem/live/${roomId}/end`, {
      method: 'POST',
      headers: hostHeaders,
    })).status, 200);
    await endedPromise;
  } finally {
    hostWs.close();
    followerWs.close();
    outsiderWs.close();
  }
});
