import React, { useEffect, useState } from 'react';
import { ShieldCheck, Sliders, Users, UserPlus, Trash2, Crown, CheckCircle2, Gauge, RefreshCw } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

export const AdminPage: React.FC = () => {
  const { user, t } = useApp();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [testFollowerCount, setTestFollowerCount] = useState('100');
  const [testFollowers, setTestFollowers] = useState(0);
  const [testFollowerTargets, setTestFollowerTargets] = useState<any[]>([]);
  const [testFollowerTargetId, setTestFollowerTargetId] = useState('');
  const [addingTestFollowers, setAddingTestFollowers] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [eligibleUsers, setEligibleUsers] = useState<any[]>([]);
  const [eligibleTypes, setEligibleTypes] = useState<Record<string, string>>({});
  const [eligibleMessage, setEligibleMessage] = useState('');
  const [supportTickets, setSupportTickets] = useState<any[]>([]);
  const [supportReplies, setSupportReplies] = useState<Record<string, string>>({});
  const [supportMessage, setSupportMessage] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementAudience, setAnnouncementAudience] = useState('all');
  const [announcementMessage, setAnnouncementMessage] = useState('');
  const isOwner = user?.role === 'owner';

  const refreshEligibility = async () => {
    try {
      const eligible = await apiFetch<{ eligible: any[] }>('/api/admin/verification-eligible');
      setEligibleUsers(eligible.eligible);
    } catch (err) {
      setEligibleMessage(err instanceof Error ? err.message : 'Could not refresh eligibility queue.');
    }
  };

  const load = async () => {
    try {
      const res = await apiFetch('/api/admin/overview');
      setData(res);
      if (['admin', 'owner', 'moderator'].includes(user?.role || '')) {
        const support = await apiFetch<{ tickets: any[] }>('/api/support/tickets?all=1');
        setSupportTickets(support.tickets);
      }
      if (user?.role === 'owner') {
        const eligible = await apiFetch<{ eligible: any[] }>('/api/admin/verification-eligible');
        setEligibleUsers(eligible.eligible);
        const announcementData = await apiFetch<{ announcements: any[] }>('/api/admin/announcements');
        setAnnouncements(announcementData.announcements);
      }
      if (user?.role === 'owner') {
        const testing = await apiFetch<{ targets: any[] }>('/api/admin/test-follower-targets');
        setTestFollowerTargets(testing.targets);
        const selected = testing.targets.find((t: any) => t.id === testFollowerTargetId) || testing.targets[0];
        setTestFollowerTargetId(selected?.id || '');
        setTestFollowers(Number(selected?.test_follower_count || 0));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Access denied');
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!isOwner) return;
    const timer = window.setInterval(() => { void refreshEligibility(); }, 60000);
    return () => window.clearInterval(timer);
  }, [isOwner]);

  if (!user || !['admin', 'owner', 'moderator'].includes(user.role)) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl p-8 text-center text-sm text-red-600">
        {t('403 Forbidden: Administrator permissions are enforced server-side.')}
      </div>
    );
  }

  if (error) {
    return <div className="p-6 text-red-600 text-sm">{error}</div>;
  }

  if (!data) {
    return <div className="p-6 text-sm text-slate-500">{t('Loading Admin Dashboard...')}</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-purple-600" /> {t(isOwner ? 'AfriConnect Owner Control Panel' : 'AfriConnect Admin Panel')}</h1>
        <p className="text-xs text-slate-500">{t(isOwner ? 'Your central control room for platform operations, users, moderation and verification decisions.' : 'Authorized moderation and platform operations.')}</p>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Object.entries(data.stats).map(([k, v]) => (
          <div key={k} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] uppercase text-slate-500 font-semibold">{t(k.replace('_', ' '))}</div>
            <div className="text-2xl font-extrabold mt-1">{String(v)}</div>
          </div>
        ))}
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2"><h2 className="font-bold text-sm">Platform activity</h2><button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button></div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><div className="text-slate-500">Videos</div><div className="text-lg font-extrabold">{Number(data.stats.videos || 0).toLocaleString()}</div></div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><div className="text-slate-500">AfriShorts</div><div className="text-lg font-extrabold">{Number(data.stats.shorts || 0).toLocaleString()}</div></div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><div className="text-slate-500">Active users · 30d</div><div className="text-lg font-extrabold">{Number(data.stats.active_users || 0).toLocaleString()}</div></div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3"><div className="text-slate-500">New users · 7d</div><div className="text-lg font-extrabold">{Number(data.stats.new_users_7d || 0).toLocaleString()}</div></div>
        </div>
      </section>

      {/* Owner identity and verification controls */}
      {isOwner && (
        <section className="bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-900 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2"><Crown className="w-5 h-5 text-purple-600" /><h2 className="font-bold text-sm">{t('Owner Account & Platform Controls')}</h2></div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30">
            <div><div className="font-bold text-sm">@{data.owner?.username || user?.username}</div><div className="text-xs text-slate-500">{t('Exclusive AfriConnect owner badge')}</div><div className="mt-1"><VerificationBadges verificationType={data.owner?.verification_type || user?.verification_type} ownerBadge={data.owner?.owner_badge} /></div></div>
            <button type="button" onClick={async () => { await apiFetch('/api/admin/owner-badge', { method: 'POST', body: JSON.stringify({ enabled: !data.owner?.owner_badge }) }); setActionMessage(!data.owner?.owner_badge ? 'Owner badge enabled.' : 'Owner badge disabled.'); await load(); }} className="px-4 py-2 rounded-xl bg-purple-700 text-white text-xs font-bold">{data.owner?.owner_badge ? 'Disable owner badge' : 'Enable my owner badge'}</button>
          </div>
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <div className="flex items-center gap-2"><UserPlus className="w-4 h-4 text-emerald-600" /><h3 className="font-bold text-sm">{t('Test Followers')}</h3></div>
            <p className="text-xs text-slate-500">Choose an ordinary test profile, enter any follower count (including millions), and add it instantly as a virtual test count. No fake follower accounts are created; if your database has no ordinary user yet, you can create one hidden verification test profile. The count is included in that profile's follower total and verification milestone checks, so you can test the complete owner approval flow.</p>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3">
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="test-follower-target" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Account to test</label>
                <select id="test-follower-target" value={testFollowerTargetId} onChange={e => { setTestFollowerTargetId(e.target.value); const target = testFollowerTargets.find((t: any) => t.id === e.target.value); setTestFollowers(Number(target?.test_follower_count || 0)); }} className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold">
                  {testFollowerTargets.length === 0 && <option value="">No eligible accounts found</option>}
                  {testFollowerTargets.map((target: any) => <option key={target.id} value={target.id}>{target.is_verification_test_profile ? '[TEST] ' : ''}@{target.username} · {Number(target.real_followers_count + target.test_follower_count).toLocaleString()} / {Number(target.required_followers).toLocaleString()} followers</option>)}
                </select>
              </div>
              {testFollowerTargets.length === 0 && (
                <button type="button" onClick={async () => { try { const created = await apiFetch<{ id: string; username: string }>('/api/admin/test-follower-targets', { method: 'POST', body: JSON.stringify({}) }); setActionMessage(`Created hidden verification test profile @${created.username}.`); await load(); } catch (err) { setActionMessage(err instanceof Error ? err.message : 'Could not create test profile.'); } }} className="px-4 py-3 rounded-xl border border-emerald-300 text-emerald-700 text-xs font-bold">Create verification test profile</button>
              )}
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="test-follower-count" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Custom follower count</label>
                <input id="test-follower-count" type="number" inputMode="numeric" min="1" max="1000000000" step="1" value={testFollowerCount} onChange={e => setTestFollowerCount(e.target.value)} placeholder="e.g. 5000000" className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-semibold outline-none focus:ring-2 focus:ring-emerald-500" />
                <p className="text-[11px] text-slate-500">Enter the exact amount. Supports millions and larger values. The selected profile's milestone is shown above.</p>
              </div>
              <button type="button" disabled={addingTestFollowers || !testFollowerTargetId || testFollowerCount.trim() === '' || !Number.isSafeInteger(Number(testFollowerCount)) || Number(testFollowerCount) < 1 || Number(testFollowerCount) > 1000000000} onClick={async () => {
                setAddingTestFollowers(true); setActionMessage('');
                try {
                  const result = await apiFetch<{ added: number; test_followers: number; followers_count: number; username: string }>('/api/admin/test-followers', { method: 'POST', body: JSON.stringify({ userId: testFollowerTargetId, count: Number(testFollowerCount) }) });
                  setTestFollowers(result.test_followers);
                  setActionMessage(`Added ${result.added.toLocaleString()} virtual followers to @${result.username}. Total test followers: ${result.test_followers.toLocaleString()}.`);
                  await load();
                } catch (err) { setActionMessage(err instanceof Error ? err.message : 'Could not add test followers. Please try again.'); }
                finally { setAddingTestFollowers(false); }
              }} className="px-5 py-3 rounded-xl bg-emerald-700 text-white text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed">{addingTestFollowers ? 'Adding…' : 'Add test followers'}</button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold">
              <span>Virtual test followers on selected account: {Number(testFollowers).toLocaleString()}</span>
              <button type="button" disabled={!testFollowerTargetId || testFollowers === 0} onClick={async () => { if (!window.confirm('Clear virtual test followers from this account?')) return; try { const result = await apiFetch<{ removed: number; username: string }>(`/api/admin/test-followers/${testFollowerTargetId}`, { method: 'DELETE' }); setTestFollowers(0); setActionMessage(`Cleared ${result.removed.toLocaleString()} virtual test followers from @${result.username}.`); await load(); } catch (err) { setActionMessage(err instanceof Error ? err.message : 'Could not clear test followers.'); } }} className="px-4 py-2 rounded-xl border border-red-200 text-red-600 disabled:opacity-40 text-xs font-bold"><Trash2 className="w-3 h-3 inline mr-1" />Clear selected account's test followers</button>
            </div>
            {actionMessage && <p role="status" aria-live="polite" className={`text-xs ${/could not|please|error|permission|sign in/i.test(actionMessage) ? 'text-red-600' : 'text-emerald-600'}`}>{actionMessage}</p>}
          </div>
        </section>
      )}

      {/* Owner support desk */}
      {['admin', 'owner', 'moderator'].includes(user?.role || '') && (
        <section className="bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2"><div><h2 className="font-bold text-sm">{t('Owner Support Desk')}</h2><p className="text-xs text-slate-500 mt-1">{t('Escalated customer issues and conversations that need a human decision.')}</p></div><span className="rounded-full bg-sky-50 dark:bg-sky-950/40 text-sky-700 px-3 py-1 text-xs font-bold">{supportTickets.filter((ticket: any) => ['escalated','in_progress'].includes(ticket.status)).length} {t('active')}</span></div>
          {supportTickets.filter((t: any) => ['escalated','in_progress'].includes(t.status)).length === 0 ? <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center">No escalated support tickets right now.</p> : supportTickets.filter((t: any) => ['escalated','in_progress'].includes(t.status)).map((ticket: any) => (
            <article key={ticket.id} className="rounded-xl border border-slate-100 dark:border-slate-800 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="font-bold text-sm">{ticket.subject} <span className="text-[10px] text-slate-500 font-normal">{ticket.ticket_number}</span></div><span className="text-[10px] uppercase font-bold text-amber-700">{ticket.status.replaceAll('_',' ')}</span></div>
              <div className="text-xs text-slate-500">@{ticket.username || 'user'} · {ticket.category} · Updated {new Date(ticket.updated_at + 'Z').toLocaleString()}</div>
              <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-slate-500">Assigned: {ticket.assigned_admin_id || 'Unassigned'}</span><button type="button" onClick={async () => { try { await apiFetch(`/api/support/tickets/${ticket.id}/assign`, { method: 'POST', body: JSON.stringify({}) }); setSupportMessage(`Ticket ${ticket.ticket_number} assigned to you.`); const support = await apiFetch<{ tickets: any[] }>('/api/support/tickets?all=1'); setSupportTickets(support.tickets); } catch (e) { setSupportMessage(e instanceof Error ? e.message : 'Could not assign ticket.'); } }} className="rounded-lg border border-sky-200 px-3 py-1.5 font-semibold">Assign to me</button></div>
              <textarea rows={2} value={supportReplies[ticket.id] || ''} onChange={(e) => setSupportReplies((old) => ({ ...old, [ticket.id]: e.target.value }))} placeholder="Write a reply as AfriConnect support…" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent p-2 text-xs" />
              <button type="button" disabled={!supportReplies[ticket.id]?.trim()} onClick={async () => { try { await apiFetch(`/api/support/tickets/${ticket.id}/reply`, { method: 'POST', body: JSON.stringify({ content: supportReplies[ticket.id].trim() }) }); setSupportReplies((old) => ({ ...old, [ticket.id]: '' })); setSupportMessage(`Reply sent to ${ticket.ticket_number}.`); const support = await apiFetch<{ tickets: any[] }>('/api/support/tickets?all=1'); setSupportTickets(support.tickets); } catch (e) { setSupportMessage(e instanceof Error ? e.message : 'Could not send support reply.'); } }} className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Send support reply</button>
            </article>
          ))}
          {supportMessage && <p role="status" className="text-xs text-sky-700">{supportMessage}</p>}
        </section>
      )}

      {isOwner && (
        <section className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 rounded-2xl p-5 space-y-4">
          <div><h2 className="font-bold text-sm">Platform Announcements</h2><p className="text-xs text-slate-500 mt-1">Publish updates for everyone, regular users, or staff. All changes are audited.</p></div>
          <form className="space-y-2" onSubmit={async (event) => {
            event.preventDefault(); setAnnouncementMessage('');
            try {
              await apiFetch('/api/admin/announcements', { method: 'POST', body: JSON.stringify({ title: announcementTitle, body: announcementBody, audience: announcementAudience, isPublished: true }) });
              setAnnouncementTitle(''); setAnnouncementBody('');
              const result = await apiFetch<{ announcements: any[] }>('/api/admin/announcements'); setAnnouncements(result.announcements);
              setAnnouncementMessage('Announcement published.');
            } catch (err) { setAnnouncementMessage(err instanceof Error ? err.message : 'Could not publish announcement.'); }
          }}>
            <input required maxLength={120} value={announcementTitle} onChange={(e) => setAnnouncementTitle(e.target.value)} placeholder="Announcement title" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent p-2 text-xs" />
            <textarea required maxLength={5000} rows={3} value={announcementBody} onChange={(e) => setAnnouncementBody(e.target.value)} placeholder="Write the announcement…" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent p-2 text-xs" />
            <div className="flex flex-wrap gap-2"><select value={announcementAudience} onChange={(e) => setAnnouncementAudience(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent p-2 text-xs"><option value="all">Everyone</option><option value="users">Users only</option><option value="staff">Staff only</option></select><button type="submit" disabled={!announcementTitle.trim() || !announcementBody.trim()} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40">Publish announcement</button></div>
          </form>
          <div className="space-y-2">{announcements.map((announcement: any) => (
            <article key={announcement.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1"><div className="font-semibold text-sm">{announcement.title}</div><p className="text-xs text-slate-500 whitespace-pre-wrap mt-1">{announcement.body}</p><div className="text-[10px] text-slate-400 mt-2">{announcement.audience} · {announcement.is_published ? 'Published' : 'Draft'}</div></div>
              <div className="flex gap-2"><button type="button" onClick={async () => { const title = window.prompt('Edit announcement title', announcement.title); if (title === null) return; const body = window.prompt('Edit announcement message', announcement.body); if (body === null) return; try { await apiFetch(`/api/admin/announcements/${announcement.id}`, { method: 'PUT', body: JSON.stringify({ title, body, audience: announcement.audience, isPublished: Boolean(announcement.is_published) }) }); const result = await apiFetch<{ announcements: any[] }>('/api/admin/announcements'); setAnnouncements(result.announcements); setAnnouncementMessage('Announcement updated.'); } catch (err) { setAnnouncementMessage(err instanceof Error ? err.message : 'Could not update announcement.'); } }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs">Edit</button><button type="button" onClick={async () => { const next = !announcement.is_published; try { await apiFetch(`/api/admin/announcements/${announcement.id}`, { method: 'PUT', body: JSON.stringify({ title: announcement.title, body: announcement.body, audience: announcement.audience, isPublished: next }) }); const result = await apiFetch<{ announcements: any[] }>('/api/admin/announcements'); setAnnouncements(result.announcements); } catch (err) { setAnnouncementMessage(err instanceof Error ? err.message : 'Could not update announcement.'); } }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs">{announcement.is_published ? 'Unpublish' : 'Publish'}</button><button type="button" onClick={async () => { if (!window.confirm('Delete this announcement?')) return; try { await apiFetch(`/api/admin/announcements/${announcement.id}`, { method: 'DELETE' }); setAnnouncements((old) => old.filter((item) => item.id !== announcement.id)); } catch (err) { setAnnouncementMessage(err instanceof Error ? err.message : 'Could not delete announcement.'); } }} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600">Delete</button></div>
            </article>
          ))}</div>
          {announcementMessage && <p role="status" className="text-xs text-emerald-600">{announcementMessage}</p>}
        </section>
      )}

      {/* Owner-controlled follower eligibility queue */}
      {isOwner && (
        <section className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-sm flex items-center gap-2"><Gauge className="w-4 h-4 text-amber-600" /> Follower Milestone & Verification Queue</h2>
              <p className="text-xs text-slate-500 mt-1">Every real account receives one permanent random target between 1,000,000 and 10,000,000 followers. Reaching the target only makes the account eligible — you decide whether to award a badge.</p>
            </div>
            <div className="flex items-center gap-2"><span className="rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 px-3 py-1 text-xs font-bold">{eligibleUsers.length} eligible</span><button type="button" onClick={refreshEligibility} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"><RefreshCw className="w-3 h-3" /> Refresh</button></div>
          </div>
          {eligibleUsers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center text-xs text-slate-500">No accounts have reached their assigned follower milestones yet. Eligible accounts will appear here automatically.</div>
          ) : eligibleUsers.map((candidate: any) => (
            <article key={candidate.id} className="rounded-xl border border-slate-100 dark:border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {candidate.avatar_url ? <img src={candidate.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover" /> : <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">{String(candidate.display_name || candidate.username).slice(0,1).toUpperCase()}</div>}
                  <div className="min-w-0"><div className="font-bold text-sm truncate">{candidate.display_name} · @{candidate.username}</div><div className="text-xs text-slate-500">{candidate.country_code} · {candidate.email || 'No email provided'}</div></div>
                </div>
                <div className="text-right"><div className="text-sm font-extrabold tabular-nums">{Number(candidate.followers_count).toLocaleString()} / {Number(candidate.required_followers).toLocaleString()}</div><div className="text-[10px] uppercase tracking-wide text-emerald-600 font-bold flex items-center justify-end gap-1"><CheckCircle2 className="w-3 h-3" /> Milestone reached</div></div>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, candidate.followers_count / candidate.required_followers * 100)}%` }} /></div>
              <div className="flex flex-wrap items-center gap-2">
                <select value={eligibleTypes[candidate.id] || 'creator'} onChange={(e) => setEligibleTypes((old) => ({ ...old, [candidate.id]: e.target.value }))} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs">
                  {['individual','creator','business','organization','public_figure'].map((v) => <option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}
                </select>
                <button type="button" onClick={async () => { try { await apiFetch(`/api/admin/verification-eligible/${candidate.id}/approve`, { method: 'POST', body: JSON.stringify({ verificationType: eligibleTypes[candidate.id] || 'creator' }) }); setEligibleMessage(`@${candidate.username} has been verified.`); await load(); } catch (e) { setEligibleMessage(e instanceof Error ? e.message : 'Could not approve verification.'); } }} className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold">Approve & award badge</button>
              </div>
            </article>
          ))}
          {eligibleMessage && <p role="status" className="text-xs text-emerald-600">{eligibleMessage}</p>}
        </section>
      )}

      {/* Feature Flags */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="font-bold text-sm flex items-center gap-1.5"><Sliders className="w-4 h-4 text-emerald-600" /> {t('Feature Flags')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {data.flags.map((f: any) => (
            <label key={f.key} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs cursor-pointer">
              <div>
                <div className="font-bold">{f.key}</div>
                <div className="text-slate-500">{f.description}</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(f.enabled)}
                onChange={async (e) => {
                  await apiFetch(`/api/admin/flags/${f.key}`, { method: 'POST', body: JSON.stringify({ enabled: e.target.checked }) });
                  load();
                }}
              />
            </label>
          ))}
        </div>
      </div>

      {/* Moderation Queue */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="font-bold text-sm">{t('Moderation Queue')}</h2>
        {data.reports.length === 0 ? (
          <p className="text-xs text-slate-500">{t('No reports in queue.')}</p>
        ) : (
          <div className="space-y-2">
            {data.reports.map((r: any) => (
              <div key={r.id} className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold uppercase">{r.target_type}</span> • {r.category} — {r.reason}
                  <div className="text-[11px] text-slate-500">Reported by @{r.reporter_username} • Status: {r.status}</div>
                </div>
                {r.status === 'pending' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => { await apiFetch(`/api/admin/reports/${r.id}/resolve`, { method: 'POST', body: JSON.stringify({ status: 'resolved' }) }); load(); }}
                      className="px-3 py-1 rounded-lg bg-emerald-700 text-white font-semibold"
                    >
                      {t('Resolve')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => { await apiFetch(`/api/admin/reports/${r.id}/resolve`, { method: 'POST', body: JSON.stringify({ status: 'dismissed' }) }); load(); }}
                      className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      {t('Dismiss')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* User & Verification Management */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="font-bold text-sm flex items-center gap-1.5"><Users className="w-4 h-4 text-emerald-600" /> {t('Users & Verification')}</h2>
        <input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Search username, name, email or country…" className="w-full sm:max-w-md px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs" />
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2">{t('User')}</th>
                <th className="py-2">{t('Role')}</th>
                <th className="py-2">{t('Followers')}</th>
                {isOwner && <th className="py-2">{t('Eligibility target')}</th>}
                <th className="py-2">{t('Verification')}</th>
                <th className="py-2">{t('Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.users.filter((u: any) => `${u.username} ${u.display_name} ${u.email} ${u.country_code}`.toLowerCase().includes(userSearch.trim().toLowerCase())).map((u: any) => (
                <tr key={u.id}>
                  <td className="py-2.5 font-semibold flex items-center gap-1">
                    @{u.username}
                    <VerificationBadges verificationType={u.verification_type} ownerBadge={u.owner_badge} />
                  </td>
                  <td className="py-2.5">
                    {isOwner && u.role !== 'owner' && !u.owner_badge ? <select value={u.role} onChange={async (event) => { try { await apiFetch(`/api/admin/users/${u.id}/role`, { method: 'POST', body: JSON.stringify({ role: event.target.value }) }); await load(); } catch (err) { setActionMessage(err instanceof Error ? err.message : 'Could not update role.'); } }} className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"><option value="user">user</option><option value="moderator">moderator</option><option value="admin">admin</option></select> : <span>{u.role}</span>}
                    {u.is_test_account ? ' · TEST' : ''}
                  </td>
                  <td className="py-2.5 tabular-nums">{Number(u.followers_count ?? 0).toLocaleString()}</td>
                  {isOwner && <td className="py-2.5 tabular-nums">{Number(u.verification_target_count || 0).toLocaleString()}</td>}
                  <td className="py-2.5">
                    <select
                      disabled={!isOwner}
                      value={u.verification_type}
                      onChange={async (e) => {
                        await apiFetch(`/api/admin/users/${u.id}/verify`, { method: 'POST', body: JSON.stringify({ verificationType: e.target.value }) });
                        load();
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    >
                      {['none', 'individual', 'creator', 'business', 'organization', 'public_figure'].map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5">
                    {u.owner_badge ? (
                      <span className="text-purple-600 font-bold">Protected Owner</span>
                    ) : (
                      <select
                        disabled={!isOwner}
                        value={u.status}
                        onChange={async (e) => {
                          await apiFetch(`/api/admin/users/${u.id}/status`, { method: 'POST', body: JSON.stringify({ status: e.target.value }) });
                          load();
                        }}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                      >
                        {['active', 'restricted', 'suspended', 'banned'].map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
