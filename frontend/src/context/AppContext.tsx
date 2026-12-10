import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getAuthToken, setAuthToken } from '../services/api';
import { CountryInfo, LanguageInfo, User } from '../types';
import { translate } from '../i18n';

interface AppContextValue {
  user: User | null;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  loadingAuth: boolean;
  countries: CountryInfo[];
  interests: string[];
  languages: LanguageInfo[];
  lowDataMode: boolean;
  setLowDataMode: (v: boolean) => void;
  themeMode: 'light' | 'dark' | 'system';
  setThemeMode: (v: 'light' | 'dark' | 'system') => void;
  fontScale: 'normal' | 'large' | 'xl';
  setFontScale: (v: 'normal' | 'large' | 'xl') => void;
  reducedMotion: boolean;
  setReducedMotion: (v: boolean) => void;
  unreadNotifications: number;
  refreshNotifications: () => Promise<void>;
  logout: () => Promise<void>;
  getCountry: (code: string) => CountryInfo | undefined;
  t: (text: string) => string;
}

const AppContext = createContext<AppContextValue | null>(null);


export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [interfaceLanguage, setInterfaceLanguage] = useState<string>(() => localStorage.getItem('ac_interface_language') || 'en');
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [countries, setCountries] = useState<CountryInfo[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [languages, setLanguages] = useState<LanguageInfo[]>([]);
  const [lowDataMode, setLowDataMode] = useState(false);
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>('light');
  const [fontScale, setFontScale] = useState<'normal' | 'large' | 'xl'>('normal');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const activeLanguage = user?.interface_language || interfaceLanguage;
    const applyTheme = () => {
      const isDark = themeMode === 'dark' || (themeMode === 'system' && media.matches);
      root.classList.toggle('dark', isDark);
    };
    applyTheme();
    if (themeMode === 'system') media.addEventListener('change', applyTheme);
    root.classList.toggle('reduced-motion', reducedMotion || lowDataMode);
    root.lang = activeLanguage;
    root.dir = activeLanguage === 'ar' ? 'rtl' : 'ltr';
    root.classList.remove('font-scale-large', 'font-scale-xl');
    if (fontScale === 'large') root.classList.add('font-scale-large');
    if (fontScale === 'xl') root.classList.add('font-scale-xl');
    return () => media.removeEventListener('change', applyTheme);
  }, [themeMode, fontScale, reducedMotion, lowDataMode, user?.interface_language, interfaceLanguage]);

  useEffect(() => {
    if (!user?.interface_language) return;
    setInterfaceLanguage(user.interface_language);
    localStorage.setItem('ac_interface_language', user.interface_language);
  }, [user?.interface_language]);

  const refreshNotifications = async () => {
    if (!getAuthToken()) return;
    try {
      const data = await apiFetch<{ unread_count: number }>('/api/notifications');
      setUnreadNotifications(data.unread_count || 0);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!user) return;
    const intervalId = window.setInterval(() => {
      void refreshNotifications();
    }, 15_000);
    return () => window.clearInterval(intervalId);
  }, [user?.id]);

  useEffect(() => {
    (async () => {
      try {
        const meta = await apiFetch<{ countries: CountryInfo[]; interests: string[]; languages: LanguageInfo[] }>('/api/meta/countries');
        setCountries(meta.countries);
        setInterests(meta.interests);
        setLanguages(meta.languages);
      } catch { /* ignore */ }

      if (getAuthToken()) {
        try {
          const me = await apiFetch<{ user: User }>('/api/auth/me');
          setUser(me.user);
          setLowDataMode(Boolean(me.user.low_data_mode));
          setThemeMode((me.user.theme_mode as 'light' | 'dark' | 'system') || 'light');
          setFontScale((me.user.font_scale as 'normal' | 'large' | 'xl') || 'normal');
          await refreshNotifications();
        } catch {
          setAuthToken(null);
        }
      }
      setLoadingAuth(false);
    })();
  }, []);

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch { /* ignore */ }
    setAuthToken(null);
    setUser(null);
    setUnreadNotifications(0);
  };

  const getCountry = (code: string) => countries.find((c) => c.code === code);
  const t = (text: string) => translate(user?.interface_language || interfaceLanguage, text);

  return (
    <AppContext.Provider
      value={{
        user,
        setUser,
        loadingAuth,
        countries,
        interests,
        languages,
        lowDataMode,
        setLowDataMode,
        themeMode,
        setThemeMode,
        fontScale,
        setFontScale,
        reducedMotion,
        setReducedMotion,
        unreadNotifications,
        refreshNotifications,
        logout,
        getCountry,
        t,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
