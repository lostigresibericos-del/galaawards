import type { CSSProperties } from 'react';
import { Award, Crown, Film, Frown, Music, Sparkles, Trophy } from 'lucide-react';

export interface CategoryIconOption {
  value: string;
  label: string;
}

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  { value: 'trophy', label: 'Trofeo' },
  { value: 'crown', label: 'Corona' },
  { value: 'sparkles', label: 'Chispa' },
  { value: 'film', label: 'Cine' },
  { value: 'music', label: 'Música' },
  { value: 'award', label: 'Medalla' },
  { value: 'disappointment', label: 'Decepción' },
  { value: 'rising_star', label: 'Futura estrella' },
  { value: 'ballon_dor', label: 'Balón de Oro' },
  { value: 'football_assist', label: 'Asistencia de fútbol' },
];

interface CategoryIconProps {
  icon?: string;
  className?: string;
  style?: CSSProperties;
}

export function CategoryIcon({
  icon = 'trophy',
  className = 'h-4 w-4 shrink-0 text-[#D4AF37]',
  style,
}: CategoryIconProps) {
  switch (icon) {
    case 'crown':
      return <Crown className={className} style={style} />;
    case 'sparkles':
      return <Sparkles className={className} style={style} />;
    case 'film':
      return <Film className={className} style={style} />;
    case 'music':
      return <Music className={className} style={style} />;
    case 'award':
      return <Award className={className} style={style} />;
    case 'disappointment':
      return <Frown className={className} style={style} />;
    case 'rising_star':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
          style={style}
        >
          <path d="m14.5 4.5 1.7 3.4 3.8.6-2.7 2.7.6 3.8-3.4-1.8-3.4 1.8.6-3.8L9 8.5l3.8-.6 1.7-3.4Z" />
          <path d="M9.5 14.5 4 20" />
          <path d="M6 12.5 3.5 15" />
          <path d="M12 18.5 9.5 21" />
        </svg>
      );
    case 'ballon_dor':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
          style={style}
        >
          <circle cx="12" cy="12" r="9.5" />
          <polygon points="12,7.4 16.3,10.5 14.7,15.5 9.3,15.5 7.7,10.5" />
          <path d="M12 2.5v4.9" />
          <path d="M21 9.2l-4.7 1.3" />
          <path d="M17.6 19.6l-2.9-4.1" />
          <path d="M6.4 19.6l2.9-4.1" />
          <path d="M3 9.2l4.7 1.3" />
        </svg>
      );
    case 'football_assist':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
          style={style}
        >
          <circle cx="17.5" cy="7.5" r="4" />
          <path d="M17.5 3.5v2.2" />
          <path d="M14.2 9.4l1.9-1.1" />
          <path d="M20.8 9.4l-1.9-1.1" />
          <path d="M3.5 19.5c1.5-5.5 5.2-8.8 9.8-10" />
          <path d="m10.8 7.5 2.7 1.9-1.8 2.8" />
          <circle cx="4" cy="19.5" r="1.4" />
        </svg>
      );
    default:
      return <Trophy className={className} style={style} />;
  }
}
