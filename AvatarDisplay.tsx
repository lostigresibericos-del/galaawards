import { useState } from 'react';
import { User } from 'lucide-react';

interface AvatarDisplayProps {
  name: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  accentColor?: string;
  className?: string;
}

export function AvatarDisplay({
  name,
  photoUrl,
  size = 'md',
  accentColor = '#D4AF37',
  className = '',
}: AvatarDisplayProps) {
  const [imgError, setImgError] = useState(false);

  const sizeMap: Record<NonNullable<AvatarDisplayProps['size']>, string> = {
    sm: 'h-10 w-10 text-xs',
    md: 'h-14 w-14 text-sm [@media(max-height:520px)]:h-11 [@media(max-height:520px)]:w-11 [@media(max-height:520px)]:text-xs',
    lg: 'h-20 w-20 text-lg [@media(max-height:520px)]:h-14 [@media(max-height:520px)]:w-14 [@media(max-height:520px)]:text-sm',
    xl: 'h-24 w-24 sm:h-28 sm:w-28 text-xl sm:text-2xl [@media(max-height:520px)]:h-16 [@media(max-height:520px)]:w-16 [@media(max-height:520px)]:text-base',
    hero: 'h-28 w-28 sm:h-40 sm:w-40 md:h-44 md:w-44 text-2xl sm:text-4xl [@media(max-height:520px)]:h-20 [@media(max-height:520px)]:w-20 [@media(max-height:520px)]:text-xl',
  };

  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  if (photoUrl && !imgError) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden rounded-full border border-white/15 bg-[#121521] ${sizeMap[size]} ${className}`}
      >
        <img
          src={photoUrl}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center rounded-full border border-white/15 bg-gradient-to-br from-[#1B1E2B] to-[#0D0F17] font-display font-semibold tracking-wider text-[#F5F2EB] ${sizeMap[size]} ${className}`}
      style={{
        boxShadow: `inset 0 0 24px ${accentColor}22`,
      }}
      aria-label={name}
    >
      {initials ? <span>{initials}</span> : <User className="h-1/2 w-1/2 opacity-60" />}
    </div>
  );
}
