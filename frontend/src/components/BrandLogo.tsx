import React from 'react';
import { BadgeCheck, Crown, Sparkles } from 'lucide-react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'color' | 'mono';
  showWordmark?: boolean;
  animated?: boolean;
}

/**
 * AfriConnect's original identity: a woven connection mark.
 * The five linked points represent people, communities and countries
 * connected through one shared network. It is an original vector mark,
 * not a copied third-party logo.
 */
export const AfriConnectLogo: React.FC<LogoProps> = ({
  size = 'md',
  variant = 'color',
  showWordmark = true,
  animated = false,
}) => {
  const dims = { sm: 30, md: 38, lg: 52, xl: 76 }[size];
  const mono = variant === 'mono';
  const bg = mono ? 'currentColor' : '#075B46';
  const line = mono ? 'var(--ac-logo-line, #fff)' : '#FFF8E8';

  return (
    <div className="inline-flex items-center gap-2.5 select-none" role="img" aria-label="AfriConnect">
      <svg width={dims} height={dims} viewBox="0 0 64 64" fill="none" className="shrink-0" aria-hidden="true">
        <defs>
          <linearGradient id="ac-mark-bg" x1="7" y1="5" x2="58" y2="61" gradientUnits="userSpaceOnUse">
            <stop stopColor="#087B5B" />
            <stop offset="1" stopColor="#064536" />
          </linearGradient>
          <linearGradient id="ac-mark-gold" x1="13" y1="14" x2="50" y2="51" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FFD36A" />
            <stop offset="1" stopColor="#E99A28" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="62" height="62" rx="19" fill={mono ? bg : 'url(#ac-mark-bg)'} fillOpacity={mono ? 0.12 : 1}/>
        <path d="M18 21.5 31.8 13.5 46 21.5 46 39.5 32 50.5 18 39.5Z" stroke={mono ? 'currentColor' : 'url(#ac-mark-gold)'} strokeWidth="2.7" strokeLinejoin="round"/>
        <path d="M18.5 21.5 31.8 31.7 45.5 21.5M18.5 39.2 31.8 31.7 45.5 39.2M31.8 13.8V31.7M31.8 31.7V50" stroke={line} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M11.5 31.5H18.5M45.5 31.5H52.5" stroke={mono ? 'currentColor' : '#F6A04D'} strokeWidth="2.5" strokeLinecap="round"/>
        <circle cx="18" cy="21.5" r="4.1" fill={mono ? 'currentColor' : '#F4A34D'} stroke={mono ? bg : '#075B46'} strokeWidth="1.2"/>
        <circle cx="31.8" cy="13.5" r="4.1" fill={mono ? 'currentColor' : '#F8C85B'} stroke={mono ? bg : '#075B46'} strokeWidth="1.2"/>
        <circle cx="46" cy="21.5" r="4.1" fill={mono ? 'currentColor' : '#F4A34D'} stroke={mono ? bg : '#075B46'} strokeWidth="1.2"/>
        <circle cx="18" cy="39.5" r="4.1" fill={mono ? 'currentColor' : '#F8C85B'} stroke={mono ? bg : '#075B46'} strokeWidth="1.2"/>
        <circle cx="32" cy="50" r="4.1" fill={mono ? 'currentColor' : '#F4A34D'} stroke={mono ? bg : '#075B46'} strokeWidth="1.2"/>
        <circle cx="46" cy="39.5" r="4.1" fill={mono ? 'currentColor' : '#F8C85B'} stroke={mono ? bg : '#075B46'} strokeWidth="1.2"/>
        <circle cx="32" cy="31.7" r="5.2" fill={mono ? 'currentColor' : '#FFF8E8'} stroke={mono ? bg : '#075B46'} strokeWidth="1.5" className={animated ? 'animate-ac-node' : ''}/>
      </svg>
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span className="font-extrabold tracking-[-0.045em] text-[19px] sm:text-[21px]">
            <span className={mono ? '' : 'text-emerald-800 dark:text-emerald-300'}>Afri</span><span className={mono ? '' : 'text-orange-600 dark:text-orange-400'}>Connect</span>
          </span>
          {(size === 'lg' || size === 'xl') && <span className="mt-1 text-[9px] tracking-[0.16em] uppercase font-bold text-slate-500 dark:text-slate-400">Connecting Africa. Connecting the World.</span>}
        </span>
      )}
    </div>
  );
};

export const FiroLogo: React.FC<{ size?: number }> = ({ size = 32 }) => (
  <div style={{ width: size, height: size }} className="rounded-[12px] bg-gradient-to-br from-emerald-700 via-teal-600 to-amber-500 flex items-center justify-center text-white shadow-sm shrink-0" title="FIRO">
    <Sparkles className="w-1/2 h-1/2" strokeWidth={2.2} />
  </div>
);

interface BadgeProps { verificationType?: string; ownerBadge?: number | boolean; }
export const VerificationBadges: React.FC<BadgeProps> = ({ verificationType, ownerBadge }) => (
  <span className="inline-flex items-center gap-1 align-middle">
    {Boolean(ownerBadge) && <span title="Official AfriConnect Platform Owner" className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-600 text-white shadow-sm"><Crown className="w-3 h-3" /><span>OWNER</span></span>}
    {verificationType && verificationType !== 'none' && <span title={`Verified ${verificationType.replace('_', ' ')}`} className="inline-flex items-center"><BadgeCheck className="w-4 h-4" style={{ color: verificationType === 'business' || verificationType === 'organization' ? '#D97706' : '#0EA5E9' }} /></span>}
  </span>
);
