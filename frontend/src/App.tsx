import React, { useEffect, useState } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  Bell, Briefcase, Compass, Film, Globe2, Home, LogOut, MessageSquare,
  Search, Settings, ShieldCheck, ShoppingBag, Sparkles, User as UserIcon, Wifi, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { apiFetch } from './services/api';
import { AfriConnectLogo, VerificationBadges } from './components/BrandLogo';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { AuthCallback } from './pages/AuthCallback';
import { EmailVerificationPage } from './pages/EmailVerificationPage';
import { FeedPage } from './pages/FeedPage';
import { ShortsPage } from './pages/ShortsPage';
import { MessagesPage } from './pages/MessagesPage';
import { CommunitiesPage } from './pages/CommunitiesPage';
import { FiroPage } from './pages/FiroPage';
import { MarketplacePage } from './pages/MarketplacePage';
import { OpportunitiesPage } from './pages/OpportunitiesPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { ProfilePage } from './pages/ProfilePage';
import { NotificationsPage, SearchPage } from './pages/SearchAndNotificationsPage';
import { SettingsPage } from './pages/SettingsAndSupportPage';
import { AdminPage } from './pages/AdminPage';

const AppShell: React.FC = () => {
  const [sidebarExpanded, setSidebarExpanded] = useState<boolean>(() => localStorage.getItem('ac_main_sidebar') !== 'collapsed');
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const { user, loadingAuth, lowDataMode, setLowDataMode, unreadNotifications, logout, t } = useApp();
  useEffect(() => {
    if (!user || Number(user.email_verified ?? 1) === 0) { setAnnouncements([]); return; }
    let active = true;
    apiFetch<{ announcements: any[] }>('/api/announcements')
      .then((result) => { if (active) setAnnouncements(result.announcements || []); })
      .catch(() => { if (active) setAnnouncements([]); });
    return () => { active = false; };
  }, [user?.id, user?.role]);

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#FAF9F6] dark:bg-[#0B1120]">
        <AfriConnectLogo size="xl" animated />
        <p className="text-xs text-slate-500 animate-pulse">{t('Loading AfriConnect Ecosystem...')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  if (Number(user.email_verified ?? 1) === 0) {
    return <EmailVerificationPage />;
  }

  const navItems = [
    { to: '/', label: 'Feed', icon: Home },
    { to: '/shorts', label: 'AfriShorts', icon: Film },
    { to: '/firo', label: 'FIRO AI', icon: Sparkles },
    { to: '/messages', label: 'Messages', icon: MessageSquare },
    { to: '/communities', label: 'Communities', icon: Globe2 },
    { to: '/marketplace', label: 'Marketplace', icon: ShoppingBag },
    { to: '/opportunities', label: 'Jobs & Learn', icon: Briefcase },
    { to: '/discover', label: 'News & Live', icon: Compass },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: `/u/${user.username}`, label: 'Profile', icon: UserIcon },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const isStaff = ['admin', 'owner', 'moderator'].includes(user.role);

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0B1120] text-[#0F172A] dark:text-slate-100 pb-20 md:pb-6">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="w-full px-3 sm:px-4 lg:px-5 h-14 flex items-center justify-between gap-3">
          <Link to="/" className="shrink-0">
            <AfriConnectLogo size="sm" />
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLowDataMode(!lowDataMode)}
              title={t('Toggle Low-Data Mode')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                lowDataMode
                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              <Wifi className="w-3 h-3" />
              <span className="hidden sm:inline">{t(lowDataMode ? 'Low-Data ON' : 'Low-Data')}</span>
            </button>

            <Link to="/search" className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 md:hidden">
              <Search className="w-4 h-4" />
            </Link>

            <Link to="/notifications" className="relative p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-orange-600" />
              )}
            </Link>

            <Link to={`/u/${user.username}`} className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold">
              <span>{user.display_name}</span>
              <VerificationBadges verificationType={user.verification_type} ownerBadge={user.owner_badge} />
            </Link>

            <button
              type="button"
              onClick={logout}
              title={t('Sign Out')}
              className="p-2 rounded-xl text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {announcements.length > 0 && (
        <section aria-label="AfriConnect announcements" className="mx-3 sm:mx-4 lg:mx-5 mt-3 space-y-2">
          {announcements.map((announcement: any) => (
            <article key={announcement.id} className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3">
              <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200">{announcement.title}</div>
              <p className="text-xs text-amber-900/80 dark:text-amber-100/80 mt-1 whitespace-pre-wrap">{announcement.body}</p>
            </article>
          ))}
        </section>
      )}

      {/* Main Container */}
      <div className={`w-full max-w-none mx-0 px-2.5 sm:px-3 lg:px-4 xl:px-5 pt-3 sm:pt-4 grid grid-cols-1 md:grid-cols-[var(--ac-sidebar-width)_minmax(0,1fr)] gap-3 sm:gap-4 lg:gap-5 ${sidebarExpanded ? 'sidebar-expanded' : 'sidebar-collapsed'}`} style={{ '--ac-sidebar-width': sidebarExpanded ? 'minmax(176px, 208px)' : '64px' } as React.CSSProperties}>
        {/* Desktop Left Navigation */}
        <aside className="hidden md:block min-w-0 transition-all duration-200">
          <nav className="sticky top-20 space-y-1">
            <div className={`flex ${sidebarExpanded ? 'justify-end' : 'justify-center'} mb-2`}>
              <button type="button" onClick={() => setSidebarExpanded((current) => { const next = !current; localStorage.setItem('ac_main_sidebar', next ? 'expanded' : 'collapsed'); return next; })} className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800" title={t(sidebarExpanded ? 'Collapse navigation' : 'Expand navigation')} aria-label={t(sidebarExpanded ? 'Collapse navigation' : 'Expand navigation')}>
                {sidebarExpanded ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  title={!sidebarExpanded ? t(item.label) : undefined}
                  className={({ isActive }) =>
                    `flex items-center ${sidebarExpanded ? 'justify-between' : 'justify-center'} px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                      isActive
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    {sidebarExpanded && <span>{t(item.label)}</span>}
                  </span>
                  {sidebarExpanded && item.badge ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-orange-600 text-white">{item.badge}</span>
                  ) : null}
                </NavLink>
              );
            })}

            {isStaff && (
              <NavLink
                to="/admin"
                title={!sidebarExpanded ? 'Admin Panel' : undefined}
                className={({ isActive }) =>
                  `flex items-center ${sidebarExpanded ? 'gap-2.5' : 'justify-center'} px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                    isActive
                      ? 'bg-purple-700 text-white'
                      : 'text-purple-700 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/30'
                  }`
                }
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                {sidebarExpanded && <span>{t('Admin Panel')}</span>}
              </NavLink>
            )}
          </nav>
        </aside>

        {/* Page Content */}
        <main className="min-w-0 w-full">
          <Routes>
            <Route path="/" element={<FeedPage />} />
            <Route path="/shorts" element={<ShortsPage />} />
            <Route path="/firo" element={<FiroPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/communities" element={<CommunitiesPage />} />
            <Route path="/marketplace" element={<MarketplacePage />} />
            <Route path="/opportunities" element={<OpportunitiesPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/u/:username" element={<ProfilePage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 flex items-center justify-around h-16 px-2">
        {[
          { to: '/', label: 'Feed', icon: Home },
          { to: '/shorts', label: 'Shorts', icon: Film },
          { to: '/firo', label: 'FIRO', icon: Sparkles },
          { to: '/messages', label: 'Chat', icon: MessageSquare },
          { to: '/marketplace', label: 'Market', icon: ShoppingBag },
          { to: '/settings', label: 'More', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
                  isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span>{t(item.label)}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </BrowserRouter>
  );
}

export default App;
