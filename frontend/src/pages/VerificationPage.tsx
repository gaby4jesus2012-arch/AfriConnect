import React, { useEffect, useState } from 'react';
import { BadgeCheck, FileText, UploadCloud, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';
import { VerificationBadges } from '../components/BrandLogo';

const categories = [
  { value: 'individual', label: 'Individual', help: 'Identity and authentic public presence.' },
  { value: 'creator', label: 'Creator', help: 'Established creative work and audience.' },
  { value: 'business', label: 'Business', help: 'A registered or verifiable operating business.' },
  { value: 'organization', label: 'Organization', help: 'A nonprofit, institution, association, or other organization.' },
  { value: 'public_figure', label: 'Public Figure', help: 'A notable public role with independent coverage.' },
];

export const VerificationPage: React.FC = () => {
  const { user, t } = useApp();
  const [applications, setApplications] = useState<any[]>([]);
  const [verificationType, setVerificationType] = useState('individual');
  const [legalName, setLegalName] = useState('');
  const [countryCode, setCountryCode] = useState(user?.country_code || 'NG');
  const [categoryDetails, setCategoryDetails] = useState('');
  const [profileUrl, setProfileUrl] = useState('');
  const [reason, setReason] = useState('');
  const [evidenceLinks, setEvidenceLinks] = useState('');
  const [documentFiles, setDocumentFiles] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [responseReasons, setResponseReasons] = useState<Record<string, string>>({});
  const [responseLinks, setResponseLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const load = async () => {
    const result = await apiFetch<{ applications: any[] }>('/api/verification/applications/mine');
    setApplications(result.applications);
  };
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  const uploadDocuments = async (files: FileList | null) => {
    if (!files?.length) return;
    if (documentFiles.length + files.length > 5) { setError(t('You can attach up to five documents.')); return; }
    setUploading(true); setError('');
    try {
      const added: string[] = [];
      for (const file of Array.from(files)) {
        const form = new FormData(); form.append('file', file);
        const result = await apiFetch<{ file: string }>('/api/verification-documents', { method: 'POST', body: form });
        added.push(result.file);
      }
      setDocumentFiles((old) => [...old, ...added]);
    } catch (e) { setError(e instanceof Error ? e.message : t('Document upload failed.')); }
    finally { setUploading(false); }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      await apiFetch('/api/verification/applications', { method: 'POST', body: JSON.stringify({
        verificationType, legalName, countryCode, categoryDetails, profileUrl, reason,
        evidenceLinks: evidenceLinks.split('\n').map((v) => v.trim()).filter(Boolean), documentFiles,
      }) });
      setMessage(t('Your verification application has been submitted for review.'));
      setLegalName(''); setCategoryDetails(''); setProfileUrl(''); setReason(''); setEvidenceLinks(''); setDocumentFiles([]);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : t('Could not submit your application.')); }
    finally { setBusy(false); }
  };

  const active = applications.some((a) => ['pending', 'more_information_required'].includes(a.status));
  return <div className="max-w-3xl mx-auto space-y-5">
    <header><h1 className="text-xl font-extrabold flex items-center gap-2"><BadgeCheck className="w-5 h-5 text-emerald-600" /> {t('Account Verification')}</h1><p className="text-xs text-slate-500 mt-1">{t('Apply for an authenticity badge. AfriConnect reviews applications individually; follower count alone does not guarantee verification.')}</p></header>
    {message && <p role="status" className="text-xs text-emerald-600">{message}</p>}
    {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
      <div className="text-xs text-slate-500">{t('Your current badges')}</div><div className="flex items-center gap-2"><strong className="text-sm">@{user?.username}</strong><VerificationBadges verificationType={user?.verification_type} ownerBadge={user?.owner_badge} /></div>
    </section>
    {applications.length > 0 && <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
      <h2 className="font-bold text-sm">{t('Your applications')}</h2>
      {applications.map((app) => <div key={app.id} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs space-y-1">
        <div className="flex justify-between gap-2"><strong className="capitalize">{app.verification_type.replace('_', ' ')}</strong><span className="font-bold capitalize">{app.status.replaceAll('_', ' ')}</span></div>
        <div className="text-slate-500">{t('Submitted')} {new Date(app.created_at + 'Z').toLocaleString()}</div>
        {app.admin_note && <p className="text-amber-700 dark:text-amber-300">{t('Review team:')} {app.admin_note}</p>}
        {app.status === 'more_information_required' && <div className="space-y-2 pt-2"><p className="text-amber-700">{t('Please provide the additional information requested by the review team.')}</p><textarea rows={3} minLength={30} value={responseReasons[app.id] || ''} onChange={(e) => setResponseReasons((old) => ({ ...old, [app.id]: e.target.value }))} placeholder={t('Your additional explanation (30+ characters)')} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent p-2" /><textarea rows={2} value={responseLinks[app.id] || ''} onChange={(e) => setResponseLinks((old) => ({ ...old, [app.id]: e.target.value }))} placeholder={t('Additional HTTPS evidence links, one per line')} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent p-2" /><label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-2 cursor-pointer"><UploadCloud className="w-4 h-4" />{t('Attach more evidence')}<input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => uploadDocuments(e.target.files)} /></label><button className="rounded-lg bg-emerald-700 text-white px-3 py-2 font-bold" disabled={uploading} onClick={async () => { await apiFetch(`/api/verification/applications/${app.id}/respond`, { method: 'POST', body: JSON.stringify({ reason: responseReasons[app.id] || '', evidenceLinks: (responseLinks[app.id] || '').split('\n').map((v) => v.trim()).filter(Boolean), documentFiles }) }); setDocumentFiles([]); setMessage(t('Additional information submitted.')); await load(); }}>{t('Send additional information')}</button></div>}
        {['pending','more_information_required'].includes(app.status) && <button className="text-red-600 font-semibold" onClick={async () => { await apiFetch(`/api/verification/applications/${app.id}/withdraw`, { method: 'POST' }); await load(); }}>{t('Withdraw application')}</button>}
      </div>)}
    </section>}
    {!active && <form onSubmit={submit} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <h2 className="font-bold text-sm">{t('Start an application')}</h2>
      <div><label className="block text-xs font-semibold mb-1">{t('Verification category')}</label><select value={verificationType} onChange={(e) => setVerificationType(e.target.value)} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm">{categories.map((c) => <option key={c.value} value={c.value}>{t(c.label)} — {t(c.help)}</option>)}</select></div>
      <div className="grid sm:grid-cols-2 gap-3"><div><label className="block text-xs font-semibold mb-1">{t('Legal / registered name')}</label><input required minLength={2} maxLength={160} value={legalName} onChange={(e) => setLegalName(e.target.value)} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm" /></div><div><label className="block text-xs font-semibold mb-1">{t('Country code')}</label><input required maxLength={2} value={countryCode} onChange={(e) => setCountryCode(e.target.value.toUpperCase())} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm" /></div></div>
      <div><label className="block text-xs font-semibold mb-1">{t('Organization / profession details (optional)')}</label><input maxLength={500} value={categoryDetails} onChange={(e) => setCategoryDetails(e.target.value)} placeholder={t('Company registration, role, creator niche, etc.')} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm" /></div>
      <div><label className="block text-xs font-semibold mb-1">{t('Official website or profile (optional)')}</label><input type="url" value={profileUrl} onChange={(e) => setProfileUrl(e.target.value)} placeholder="https://" className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm" /></div>
      <div><label className="block text-xs font-semibold mb-1">{t('Why should this account be verified? (30–3,000 characters)')}</label><textarea required minLength={30} maxLength={3000} rows={5} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm" /></div>
      <div><label className="block text-xs font-semibold mb-1">{t('Independent evidence links (one HTTPS link per line, optional)')}</label><textarea rows={3} value={evidenceLinks} onChange={(e) => setEvidenceLinks(e.target.value)} placeholder="https://news.example.com/article" className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm" /></div>
      <div><label className="block text-xs font-semibold mb-2">{t('Supporting documents (PDF, JPG, PNG, WebP; max 10 MB each; up to 5)')}</label><label className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 text-xs cursor-pointer"><UploadCloud className="w-4 h-4" />{uploading ? t('Uploading…') : t('Choose documents')}<input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading} className="hidden" onChange={(e) => uploadDocuments(e.target.files)} /></label><div className="mt-2 space-y-1">{documentFiles.map((f) => <div key={f} className="flex items-center gap-2 text-xs"><FileText className="w-3 h-3" />{f}<button type="button" onClick={() => setDocumentFiles((old) => old.filter((x) => x !== f))} aria-label={t('Remove document')}><XCircle className="w-3.5 h-3.5 text-red-500" /></button></div>)}</div></div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}{message && <p role="status" className="text-xs text-emerald-600">{message}</p>}
      <button disabled={busy || uploading} className="rounded-xl bg-emerald-700 text-white font-bold text-sm px-5 py-3 disabled:opacity-50">{busy ? t('Submitting…') : t('Submit verification application')}</button>
    </form>}
    {active && <p className="rounded-xl bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-800 dark:text-amber-200">{t('You have an application in progress. You can submit another after it is closed.')}</p>}
    <p className="text-[11px] text-slate-500">{t('Documents are stored privately and can only be accessed by you and authorized AfriConnect administrators. Never upload passwords, payment card details, or unrelated sensitive information.')}</p>
  </div>;
};
