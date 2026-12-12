import React from 'react';
import { BadgeCheck, Crown, Sparkles } from 'lucide-react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'color' | 'mono';
  showWordmark?: boolean;
  animated?: boolean;
}

/** Uses the official AfriConnect artwork supplied by the project owner. */
export const AfriConnectLogo: React.FC<LogoProps> = ({
  size = 'md',
  showWordmark = true,
}) => {
  const dims = { sm: 30, md: 38, lg: 52, xl: 76 }[size];

  return (
    <div className="inline-flex items-center gap-2.5 select-none" role="img" aria-label="AfriConnect">
      <img
        src="/africonnect-mark.webp"
        width={dims}
        height={Math.round(dims * 0.75)}
        alt=""
        aria-hidden="true"
        className="shrink-0 object-contain"
        draggable={false}
      />
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span className="font-extrabold tracking-[-0.045em] text-[19px] sm:text-[21px]">
            <span className="text-emerald-800 dark:text-emerald-300">Afri</span><span className="text-orange-600 dark:text-orange-400">Connect</span>
          </span>
          {(size === 'lg' || size === 'xl') && <span className="mt-1 text-[9px] tracking-[0.16em] uppercase font-bold text-slate-500 dark:text-slate-400">THE FUTURE OF CONNECTIVITY</span>}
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
