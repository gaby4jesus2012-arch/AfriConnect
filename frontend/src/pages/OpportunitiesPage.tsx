import React, { useEffect, useState } from 'react';
import { BookOpen, Briefcase, Calendar, CheckCircle2, MapPin, Plus, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useApp } from '../context/AppContext';

export const OpportunitiesPage: React.FC = () => {
  const { user, getCountry, t } = useApp();
  const [tab, setTab] = useState<'jobs' | 'learning' | 'events'>('jobs');
  const [jobs, setJobs] = useState<Array<Record<string, any>>>([]);
  const [courses, setCourses] = useState<Array<Record<string, any>>>([]);
  const [events, setEvents] = useState<Array<Record<string, any>>>([]);
  const [showCreateJob, setShowCreateJob] = useState(false);

  const [jobTitle, setJobTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobDesc, setJobDesc] = useState('');
  const [oppType, setOppType] = useState('Full-time');

  const loadAll = async () => {
    const [j, c, e] = await Promise.all([
      apiFetch<{ jobs: any[] }>('/api/ecosystem/jobs'),
      apiFetch<{ courses: any[] }>('/api/ecosystem/courses'),
      apiFetch<{ events: any[] }>('/api/ecosystem/events'),
    ]);
    setJobs(j.jobs);
    setCourses(c.courses);
    setEvents(e.events);
  };

  useEffect(() => { loadAll(); }, []);

  const applyJob = async (id: string) => {
    const note = window.prompt(t('Add a brief cover note for your application:'));
    if (note === null) return;
    try {
      await apiFetch(`/api/ecosystem/jobs/${id}/apply`, { method: 'POST', body: JSON.stringify({ coverNote: note }) });
      loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Already applied');
    }
  };

  const enrollCourse = async (id: string) => {
    await apiFetch(`/api/ecosystem/courses/${id}/enroll`, { method: 'POST' });
    loadAll();
  };

  const rsvpEvent = async (id: string, status: 'going' | 'interested') => {
    await apiFetch(`/api/ecosystem/events/${id}/rsvp`, { method: 'POST', body: JSON.stringify({ status }) });
    loadAll();
  };

  const createJob = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/ecosystem/jobs', {
      method: 'POST',
      body: JSON.stringify({ title: jobTitle, companyName, description: jobDesc, opportunityType: oppType }),
    });
    setJobTitle(''); setCompanyName(''); setJobDesc(''); setShowCreateJob(false);
    loadAll();
  };

  const deleteJob = async (id: string) => {
    if (!window.confirm(t('Delete this published opportunity?'))) return;
    await apiFetch(`/api/ecosystem/jobs/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold">{t('Opportunities, Learning & Events')}</h1>
          <p className="text-xs text-slate-500">{t('Jobs, fellowships, courses, and events across all 54 African nations')}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setTab('jobs')} className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${tab === 'jobs' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
            <Briefcase className="w-3.5 h-3.5" /> {t('Jobs')} ({jobs.length})
          </button>
          <button type="button" onClick={() => setTab('learning')} className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${tab === 'learning' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
            <BookOpen className="w-3.5 h-3.5" /> {t('Learning')} ({courses.length})
          </button>
          <button type="button" onClick={() => setTab('events')} className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${tab === 'events' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
            <Calendar className="w-3.5 h-3.5" /> {t('Events')} ({events.length})
          </button>
        </div>
      </div>

      {tab === 'jobs' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setShowCreateJob(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> {t('Post Opportunity')}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {jobs.map((j) => {
              const c = getCountry(j.country_code);
              return (
                <div key={j.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold">{j.opportunity_type}</span>
                      <span className="text-slate-500">{c?.flag} {j.is_remote ? t('Remote') : j.city || c?.name}</span>
                    </div>
                    <h3 className="font-bold text-base mt-2">{j.title}</h3>
                    <div className="text-xs font-semibold text-slate-500">{j.company_name} • {j.salary_range || t('Compensation listed on inquiry')}</div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-2">{j.description}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    {j.employer_id === user?.id ? (
                      <button type="button" onClick={() => deleteJob(j.id)} className="px-4 py-1.5 rounded-xl border border-red-200 text-red-600 text-xs font-semibold">{t('Delete Published Opportunity')}</button>
                    ) : j.has_applied ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600"><CheckCircle2 className="w-4 h-4" /> {t('Applied')}</span>
                    ) : (
                      <button type="button" onClick={() => applyJob(j.id)} className="px-4 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold">
                        {t('Apply Now')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'learning' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((c) => (
            <div key={c.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-semibold">{c.category} • {c.level}</span>
                <span className="text-emerald-600 font-bold">{c.is_free ? t('Free') : `${c.currency} ${c.price}`}</span>
              </div>
              <h3 className="font-bold text-base">{c.title}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">{c.description}</p>
              <div className="text-xs text-slate-500">{c.lessons?.length || 0} {t('lessons')} • {c.enrolled_count} {t('enrolled')}</div>
              <button
                type="button"
                onClick={() => enrollCourse(c.id)}
                className={`w-full py-2 rounded-xl text-xs font-semibold ${c.is_enrolled ? 'bg-slate-100 dark:bg-slate-800 text-emerald-700' : 'bg-emerald-700 text-white'}`}
              >
                {c.is_enrolled ? `✓ ${t('Enrolled — Continue Learning')}` : t('Enroll for Free')}
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'events' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {events.map((ev) => {
            const c = getCountry(ev.country_code);
            return (
              <div key={ev.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="px-2.5 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950 text-orange-700 dark:text-orange-300 font-semibold">{ev.category}</span>
                  <span>{new Date(ev.starts_at).toLocaleDateString()}</span>
                </div>
                <h3 className="font-bold text-base">{ev.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">{ev.description}</p>
                <div className="text-xs text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {c?.flag} {ev.city || c?.name} {ev.is_online ? `• ${t('Online Available')}` : ''}
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => rsvpEvent(ev.id, 'going')}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold ${ev.my_rsvp === 'going' ? 'bg-emerald-700 text-white' : 'border border-slate-200 dark:border-slate-700'}`}
                  >
                    {t('Going')} ({ev.going_count})
                  </button>
                  <button
                    type="button"
                    onClick={() => rsvpEvent(ev.id, 'interested')}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold ${ev.my_rsvp === 'interested' ? 'bg-amber-500 text-slate-950' : 'border border-slate-200 dark:border-slate-700'}`}
                  >
                    {t('Interested')} ({ev.interested_count})
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreateJob && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={createJob} className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-3 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{t('Post Job / Opportunity')}</h3>
              <button type="button" onClick={() => setShowCreateJob(false)}><X className="w-5 h-5" /></button>
            </div>
            <input required value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder={t('Role or opportunity title')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <input required value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder={t('Organization / Company')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <select value={oppType} onChange={(e) => setOppType(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm">
              {['Full-time', 'Part-time', 'Remote', 'Internship', 'Fellowship', 'Scholarship', 'Grant', 'Freelance'].map((type) => <option key={type} value={type}>{t(type)}</option>)}
            </select>
            <textarea required rows={3} value={jobDesc} onChange={(e) => setJobDesc(e.target.value)} placeholder={t('Description & requirements...')} className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold">{t('Publish Opportunity')}</button>
          </form>
        </div>
      )}
    </div>
  );
};
