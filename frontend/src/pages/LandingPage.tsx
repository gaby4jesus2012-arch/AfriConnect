import React from 'react';
import { Link } from 'react-router-dom';
import { AfriConnectLogo } from '../components/BrandLogo';
import { useApp } from '../context/AppContext';

export const LandingPage: React.FC = () => {
  const { t } = useApp();
  return (
    <section
      className="min-h-screen flex flex-col items-center justify-center bg-cover bg-center text-white"
      style={{
        backgroundImage:
          'url(https://images.unsplash.com/photo-1508766206392-8bd5cf550d1c?auto=format&fit=crop&w=1400&q=80)',
      }}
    >
      <div className="absolute inset-0 bg-black/50" />
      <div className="relative z-10 flex flex-col items-center max-w-2xl text-center px-4">
        <AfriConnectLogo size="xl" variant="color" />
        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight mb-4">
          {t('CONNECTING AFRICA. CONNECTING THE WORLD.')}
        </h1>
        <p className="text-lg md:text-xl mb-8">
          {t('One continental digital ecosystem for all 54 African nations and the diaspora.')}
        </p>
        <div className="flex flex-col sm:flex-row gap-4 mt-4">
          <Link
            to="/auth?mode=register"
            className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 rounded-xl text-white font-semibold"
          >
            {t('Get Started')}
          </Link>
          <Link
            to="/auth?mode=login"
            className="px-6 py-3 bg-white/10 hover:bg-white/20 rounded-xl text-white font-semibold"
          >
            {t('Login')}
          </Link>
        </div>
        <p className="mt-8 text-sm text-white/70">
          {t('Photo by')}{' '}
          <a
            href="https://unsplash.com/@juanbuchbinder"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            Juan Buchbinder
          </a>{' '}
          {t('on Unsplash')}
        </p>
      </div>
    </section>
  );
};
