import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Plus, Send, Square, Trash2 } from 'lucide-react';
import { FiroLogo } from '../components/BrandLogo';
import { apiFetch, getAuthToken } from '../services/api';
import { useApp } from '../context/AppContext';

interface AiConv {
  id: string;
  title: string;
  updated_at: string;
}

interface AiMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}


export const FiroPage: React.FC = () => {
  const { t } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => localStorage.getItem('ac_firo_sidebar') !== 'collapsed');
  const [conversations, setConversations] = useState<AiConv[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMsg[]>([]);
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState('');
  const [serviceStatus, setServiceStatus] = useState<{ connected: boolean; requestedModel: string; modelAvailable: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadConversations = async () => {
    try {
      const res = await apiFetch<{ conversations: AiConv[] }>('/api/firo/conversations');
      setConversations(res.conversations);
    } catch { /* ignore */ }
  };

  const loadMessages = async (convId: string) => {
    try {
      const res = await apiFetch<{ messages: AiMsg[] }>(`/api/firo/conversations/${convId}/messages`);
      setMessages(res.messages);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    loadConversations();
    apiFetch<{ connected: boolean; requestedModel: string; modelAvailable: boolean }>('/api/firo/status')
      .then(setServiceStatus).catch(() => setServiceStatus({ connected: false, requestedModel: 'AI model', modelAvailable: false }));
  }, []);

  useEffect(() => {
    if (activeConvId) loadMessages(activeConvId);
    else setMessages([]);
  }, [activeConvId]);

  const sendPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || streaming) return;

    const userText = prompt.trim();
    setPrompt('');
    setStreamError('');
    setStreaming(true);

    const tempUserMsg: AiMsg = { id: 'u-' + Date.now(), role: 'user', content: userText };
    const tempAssistantId = 'a-' + Date.now();
    setMessages((prev) => [...prev, tempUserMsg, { id: tempAssistantId, role: 'assistant', content: '' }]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/firo/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken() || ''}`,
        },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: activeConvId,
          prompt: userText,
          mode: 'general',
        }),
      });

      if (!res.ok || !res.body) throw new Error('Unavailable');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith('data: ')) continue;
          const payload = JSON.parse(line.slice(6));
          if (payload.type === 'meta' && payload.conversationId && !activeConvId) {
            setActiveConvId(payload.conversationId);
            loadConversations();
          } else if (payload.type === 'token') {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, content: m.content + payload.content } : m))
            );
          } else if (payload.type === 'error') {
            setStreamError(t('FIRO is taking a short break. Please try again shortly.'));
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStreamError(t('FIRO is taking a short break. Please try again shortly.'));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex min-h-[620px]">
      {/* Sidebar */}
      <div className={`${sidebarOpen ? 'w-64' : 'w-[64px]'} shrink-0 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-[width] duration-200`}>
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FiroLogo size={32} />
            {sidebarOpen && <div className="font-extrabold text-sm truncate">FIRO</div>}
          </div>
          <div className="flex items-center gap-1">
          <button type="button" onClick={() => setSidebarOpen((v) => { const next = !v; localStorage.setItem('ac_firo_sidebar', next ? 'expanded' : 'collapsed'); return next; })} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" title={t(sidebarOpen ? 'Collapse conversations' : 'Expand conversations')}>
            {sidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveConvId(null)}
            className="p-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
            title={t('New Conversation')}
          >
            <Plus className="w-4 h-4" />
          </button>
          </div>
        </div>

        {/* History */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer ${
                activeConvId === c.id ? 'bg-emerald-50 dark:bg-emerald-950/40 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
              onClick={() => setActiveConvId(c.id)}
            >
              {sidebarOpen ? <span className="truncate">{c.title}</span> : <span className="sr-only">{c.title}</span>}
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  await apiFetch(`/api/firo/conversations/${c.id}`, { method: 'DELETE' });
                  if (activeConvId === c.id) setActiveConvId(null);
                  loadConversations();
                }}
                className={`${sidebarOpen ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'} text-slate-400 hover:text-red-500`} title={t('Delete conversation')} aria-label={t('Delete conversation')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Chat Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 max-h-[460px]">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-3">
              <FiroLogo size={52} />
              <h2 className="text-lg font-extrabold">{t('Hello! I’m FIRO AI.')}</h2>
              <p className="text-xs text-slate-500 max-w-md">
                {t('I’m FIRO, your friendly AfriConnect assistant. I can help with everyday tasks, ideas, writing, learning, planning, or just have a casual chat.')}
              </p>
              <div className={`text-[11px] px-3 py-1.5 rounded-full border ${serviceStatus?.connected && serviceStatus.modelAvailable ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}`}>
                {serviceStatus ? (serviceStatus.connected && serviceStatus.modelAvailable ? `${t('AI connected')} · ${serviceStatus.requestedModel}` : serviceStatus.connected ? `${t('Service online')} · ${serviceStatus.requestedModel} ${t('unavailable')}` : t('AI service offline · try again later')) : t('Checking AI connection…')}
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {[
                  'Draft a welcome post for Africa Tech Builders',
                  'Translate "Welcome to AfriConnect" into Swahili, Yoruba, and French',
                  'Give me 3 low-data mobile business ideas in East Africa',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setPrompt(q)}
                    className="text-xs px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500"
                  >
                    {t(q)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-emerald-700 text-white rounded-br-xs'
                      : 'bg-slate-100 dark:bg-slate-800 rounded-bl-xs'
                  }`}
                >
                  {m.content || (streaming ? t('Thinking...') : '')}
                  {m.role === 'assistant' && m.content && (
                    <div className="mt-2 pt-1.5 border-t border-slate-200/50 dark:border-slate-700/50 flex items-center justify-between text-[10px] text-slate-400">
                      <span>FIRO</span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(m.content)}
                        className="inline-flex items-center gap-1 hover:text-emerald-600"
                      >
                        <Copy className="w-3 h-3" /> {t('Copy')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {streamError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {streamError}
            </div>
          )}
        </div>

        <form onSubmit={sendPrompt} className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t('Message FIRO...')}
            className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm outline-none focus:border-emerald-600"
          />
          {streaming ? (
            <button type="button" onClick={stopGeneration} className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold flex items-center gap-1">
              <Square className="w-3.5 h-3.5" /> {t('Stop')}
            </button>
          ) : (
            <button type="submit" className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5">
              <Send className="w-4 h-4" /> {t('Send')}
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
