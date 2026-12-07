import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AvatarDisplay } from './AvatarDisplay';
import type { StageNominee } from '../types/gala';

export interface StageBounds {
  width: number;
  height: number;
}

export function getNomineesPageSize(totalNominees: number, bounds: StageBounds): number {
  if (totalNominees <= 6) {
    return Math.max(1, totalNominees);
  }
  const isPortrait = bounds.width < bounds.height || bounds.width < 640;
  if (isPortrait) {
    return bounds.height >= 640 ? 6 : 4;
  }
  if (bounds.height < 420) {
    return bounds.width >= 600 ? 6 : 4;
  }
  if (bounds.width >= 1120 && bounds.height >= 580) {
    return totalNominees <= 8 ? 8 : 6;
  }
  if (bounds.width >= 760 && bounds.height >= 460) {
    return 6;
  }
  return 4;
}

interface NomineesShowcaseProps {
  categoryId: string;
  categoryName: string;
  categoryIndex: number;
  totalCategories: number;
  nominees: StageNominee[];
  accentColor: string;
  animKey: number;
  currentPage: number;
  revealedCount?: number;
  activeSpotlightIndex?: number | null;
  onSelectPage: (page: number) => void;
  onBoundsChange?: (bounds: StageBounds) => void;
}

type CardDensity = 'hero' | 'standard' | 'compact' | 'horizontal';

export function NomineesShowcase({
  categoryId,
  categoryName,
  categoryIndex,
  totalCategories,
  nominees,
  accentColor,
  animKey,
  currentPage,
  revealedCount,
  activeSpotlightIndex = null,
  onSelectPage,
  onBoundsChange,
}: NomineesShowcaseProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const [bounds, setBounds] = useState<StageBounds>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? Math.max(380, window.innerHeight - 160) : 640,
  }));

  useEffect(() => {
    const el = containerRef.current;
    const target = el?.parentElement || el;
    if (!target || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
        setBounds(next);
        onBoundsChange?.(next);
      }
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(target);
    return () => observer.disconnect();
  }, [onBoundsChange]);

  // Deduplicate and extract ONLY non-ranked visual identity fields (never votes/rank)
  const safeNominees = useMemo(() => {
    const seen = new Set<string>();
    const list: { name: string; photoUrl: string }[] = [];
    for (const nom of nominees) {
      const cleanName = nom.name.trim();
      if (!cleanName || seen.has(cleanName)) continue;
      seen.add(cleanName);
      list.push({ name: cleanName, photoUrl: nom.photoUrl || '' });
    }
    return list;
  }, [nominees]);

  const pageSize = getNomineesPageSize(safeNominees.length, bounds);
  const totalPages = Math.max(1, Math.ceil(safeNominees.length / pageSize));
  const activePage = Math.min(Math.max(0, currentPage), totalPages - 1);

  const visibleNominees = useMemo(() => {
    const start = activePage * pageSize;
    return safeNominees.slice(start, start + pageSize);
  }, [safeNominees, activePage, pageSize]);

  const isPortrait = bounds.width < bounds.height || bounds.width < 640;
  const isCompactHeight = bounds.height < 520;
  const isShortLandscape = !isPortrait && bounds.height < 420;
  const count = visibleNominees.length;

  const renderNomineeCard = (
    nom: { name: string; photoUrl: string },
    idx: number,
    density: CardDensity,
    extraClass = ''
  ) => {
    const isSyncedReveal = typeof revealedCount === 'number';
    const isCardRevealed = !isSyncedReveal || idx < revealedCount;
    const isSpotlit = activeSpotlightIndex === idx;

    const isGoldSlot = idx % 2 === 0;
    const glowColor = isSpotlit ? accentColor : isGoldSlot ? accentColor : '#CBD5E1';
    const borderColor = isSpotlit
      ? accentColor
      : isGoldSlot
        ? `${accentColor}66`
        : 'rgba(203, 213, 225, 0.38)';

    // Stagger pacing only when not controlled by live narrator audio sync
    const stepDelay = count <= 4 ? 0.22 : 0.14;
    const entryDelay = prefersReducedMotion || isSyncedReveal ? 0 : 0.3 + idx * stepDelay;

    const getInitialMotion = () => {
      if (prefersReducedMotion) return { opacity: 0 };
      if (isSyncedReveal) return { opacity: 0, scale: 0.9, y: 14 };
      const mode = idx % 4;
      if (mode === 0) return { opacity: 0, x: -26, filter: 'blur(6px)' };
      if (mode === 1) return { opacity: 0, scale: 0.9, y: 16 };
      if (mode === 2) return { opacity: 0, x: 26, filter: 'blur(6px)' };
      return { opacity: 0, y: 24, scale: 0.94 };
    };

    const avatarSize: 'sm' | 'md' | 'lg' | 'xl' =
      density === 'hero'
        ? isShortLandscape
          ? 'lg'
          : isPortrait
            ? 'lg'
            : 'xl'
        : density === 'compact'
          ? (isPortrait && bounds.height < 620) || isShortLandscape
            ? 'sm'
            : 'md'
          : density === 'horizontal'
            ? bounds.height < 480
              ? 'sm'
              : isCompactHeight
                ? 'md'
                : 'lg'
            : (isPortrait && bounds.height < 650) || isShortLandscape
              ? 'md'
              : 'lg';

    const cardPadding =
      density === 'hero'
        ? isShortLandscape
          ? 'px-4 py-3'
          : isPortrait
            ? 'px-4 py-4 sm:px-6 sm:py-6'
            : 'px-6 py-7 sm:px-8 sm:py-8'
        : density === 'horizontal'
          ? bounds.height < 420
            ? 'px-2.5 py-1.5'
            : bounds.height < 480
              ? 'px-3 py-2.5'
              : isCompactHeight
                ? 'px-4 py-3'
                : 'px-5 py-4'
          : density === 'compact'
            ? isShortLandscape
              ? 'px-2.5 py-2'
              : 'px-3 py-3 sm:px-4 sm:py-4'
            : isShortLandscape
              ? 'px-3 py-2.5'
              : 'px-4 py-4 sm:px-5 sm:py-5';

    const nameSize =
      density === 'hero'
        ? isShortLandscape
          ? 'text-[clamp(1.2rem,3.4vw,1.7rem)]'
          : 'text-[clamp(1.35rem,4vw,2.15rem)]'
        : density === 'horizontal'
          ? isShortLandscape
            ? 'text-[clamp(0.95rem,2.4vw,1.25rem)]'
            : 'text-[clamp(1.15rem,2.6vw,1.75rem)]'
          : density === 'compact'
            ? 'text-[clamp(0.9rem,2.6vw,1.25rem)]'
            : 'text-[clamp(1.05rem,3vw,1.5rem)]';

    return (
      <motion.div
        key={`${categoryId}-${activePage}-${nom.name}-${animKey}`}
        initial={getInitialMotion()}
        animate={
          isCardRevealed
            ? {
                opacity: 1,
                x: 0,
                y: 0,
                scale: isSpotlit ? 1.03 : 1,
                filter: 'blur(0px)',
              }
            : { opacity: 0, scale: 0.9, y: 12 }
        }
        transition={{
          duration: prefersReducedMotion ? 0.2 : isSyncedReveal ? 0.48 : 0.65,
          delay: entryDelay,
          ease: [0.16, 1, 0.3, 1],
        }}
        style={{
          borderColor,
          boxShadow: isSpotlit
            ? `0 0 42px ${accentColor}55, inset 0 1px 0 rgba(255,255,255,0.2)`
            : `0 18px 40px -22px ${glowColor}55, inset 0 1px 0 rgba(255,255,255,0.08)`,
          pointerEvents: isCardRevealed ? 'auto' : 'none',
        }}
        className={`relative flex overflow-hidden rounded-2xl border bg-[#0A0C14]/80 backdrop-blur-md ${
          density === 'horizontal'
            ? 'flex-row items-center gap-3.5 text-left sm:gap-5'
            : 'flex-col items-center justify-center gap-2.5 text-center sm:gap-3'
        } ${cardPadding} ${extraClass}`}
      >
        {/* Soft stage illumination sweep once card settles */}
        {!prefersReducedMotion && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.36, 0.08] }}
            transition={{
              duration: 1.25,
              delay: entryDelay + 0.35,
              ease: 'easeOut',
            }}
            style={{
              background: `radial-gradient(circle at 50% 25%, ${glowColor}44 0%, transparent 72%)`,
            }}
            className="pointer-events-none absolute inset-0"
          />
        )}

        {/* Top hairline gold/silver accent edge */}
        <div
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${glowColor}99 50%, transparent 100%)`,
          }}
          className="pointer-events-none absolute inset-x-6 top-0 h-px"
        />

        <div className="relative z-10 shrink-0">
          <AvatarDisplay
            key={`${nom.name}-${nom.photoUrl}`}
            name={nom.name}
            photoUrl={nom.photoUrl}
            size={avatarSize}
            accentColor={glowColor}
          />
        </div>

        <div className={`relative z-10 min-w-0 ${density === 'horizontal' ? 'flex-1' : 'w-full'}`}>
          <p
            className={`font-display font-semibold leading-tight text-[#F7F4EC] text-balance break-words line-clamp-2 ${nameSize}`}
          >
            {nom.name}
          </p>
        </div>
      </motion.div>
    );
  };

  // Intelligent Geometry Switcher by (count, orientation, container dimensions)
  const renderNomineeComposition = () => {
    if (count === 0) {
      return (
        <p className="text-sm text-[#A39E93]">
          No hay nominados registrados para mostrar en esta categoría.
        </p>
      );
    }

    // 1 NOMINEE
    if (count === 1) {
      return (
        <div className="mx-auto w-full max-w-sm">
          {renderNomineeCard(visibleNominees[0], 0, 'hero')}
        </div>
      );
    }

    // 2 NOMINEES: Balanced large cards (Side-by-side landscape / Stacked portrait)
    if (count === 2) {
      return (
        <div
          className={`mx-auto grid w-full ${
            isPortrait
              ? 'max-w-md grid-cols-1 gap-3.5'
              : `max-w-4xl grid-cols-2 items-stretch ${isShortLandscape ? 'gap-3' : 'gap-5 lg:gap-8'}`
          }`}
        >
          {visibleNominees.map((nom, idx) =>
            renderNomineeCard(
              nom,
              idx,
              isShortLandscape
                ? 'horizontal'
                : isPortrait && bounds.height < 640
                  ? 'horizontal'
                  : 'hero'
            )
          )}
        </div>
      );
    }

    // 3 NOMINEES: Elevated center in landscape; pyramid (1 top + 2 bottom) in portrait
    if (count === 3) {
      if (!isPortrait && bounds.width >= 560) {
        return (
          <div
            className={`mx-auto grid w-full max-w-5xl grid-cols-3 items-center ${
              isShortLandscape ? 'gap-2.5' : 'gap-4 lg:gap-6'
            }`}
          >
            {renderNomineeCard(
              visibleNominees[0],
              0,
              isShortLandscape ? 'horizontal' : isCompactHeight ? 'compact' : 'standard'
            )}
            {renderNomineeCard(
              visibleNominees[1],
              1,
              isShortLandscape ? 'horizontal' : isCompactHeight ? 'standard' : 'hero',
              isCompactHeight ? '' : '-translate-y-2 sm:-translate-y-4'
            )}
            {renderNomineeCard(
              visibleNominees[2],
              2,
              isShortLandscape ? 'horizontal' : isCompactHeight ? 'compact' : 'standard'
            )}
          </div>
        );
      }

      if (bounds.width < 340) {
        return (
          <div className="mx-auto flex w-full max-w-sm flex-col gap-2.5">
            {visibleNominees.map((nom, idx) => renderNomineeCard(nom, idx, 'horizontal'))}
          </div>
        );
      }

      return (
        <div className="mx-auto flex w-full max-w-lg flex-col gap-3">
          <div className="mx-auto w-full max-w-[260px]">
            {renderNomineeCard(
              visibleNominees[0],
              0,
              bounds.height < 600 ? 'compact' : 'standard'
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {renderNomineeCard(
              visibleNominees[1],
              1,
              bounds.height < 600 ? 'compact' : 'standard'
            )}
            {renderNomineeCard(
              visibleNominees[2],
              2,
              bounds.height < 600 ? 'compact' : 'standard'
            )}
          </div>
        </div>
      );
    }

    // 4 NOMINEES:
    // Landscape -> Two stacked on left column + Two stacked on right column
    // Portrait -> Balanced 2x2 grid
    if (count === 4) {
      if (!isPortrait && bounds.width >= 560) {
        return (
          <div
            className={`mx-auto grid w-full max-w-5xl grid-cols-2 items-center ${
              isShortLandscape ? 'gap-3' : 'gap-6 lg:gap-12'
            }`}
          >
            <div className={`flex flex-col ${isShortLandscape ? 'gap-2' : 'gap-3.5 sm:gap-5'}`}>
              {renderNomineeCard(visibleNominees[0], 0, 'horizontal')}
              {renderNomineeCard(visibleNominees[1], 1, 'horizontal')}
            </div>
            <div className={`flex flex-col ${isShortLandscape ? 'gap-2' : 'gap-3.5 sm:gap-5'}`}>
              {renderNomineeCard(visibleNominees[2], 2, 'horizontal')}
              {renderNomineeCard(visibleNominees[3], 3, 'horizontal')}
            </div>
          </div>
        );
      }

      return (
        <div className="mx-auto grid w-full max-w-lg grid-cols-2 gap-3 sm:gap-4">
          {visibleNominees.map((nom, idx) =>
            renderNomineeCard(nom, idx, bounds.height < 620 ? 'compact' : 'standard')
          )}
        </div>
      );
    }

    // 5 NOMINEES:
    // Landscape -> Symmetrical 3 top + 2 centered bottom
    // Portrait -> 2+2+1 centered
    if (count === 5) {
      if (!isPortrait) {
        return (
          <div
            className={`mx-auto flex w-full max-w-5xl flex-wrap justify-center ${
              isShortLandscape ? 'gap-2' : 'gap-3.5 lg:gap-5'
            }`}
          >
            {visibleNominees.map((nom, idx) =>
              renderNomineeCard(
                nom,
                idx,
                isCompactHeight ? 'horizontal' : 'standard',
                'w-[calc(33.333%-0.5rem)] lg:w-[calc(33.333%-1rem)]'
              )
            )}
          </div>
        );
      }

      return (
        <div className="mx-auto flex w-full max-w-lg flex-wrap justify-center gap-2.5 sm:gap-3">
          {visibleNominees.map((nom, idx) =>
            renderNomineeCard(
              nom,
              idx,
              bounds.height < 480 ? 'horizontal' : 'compact',
              'w-[calc(50%-0.375rem)]'
            )
          )}
        </div>
      );
    }

    // 6 NOMINEES: Landscape 3x2, Portrait 2x3
    if (count === 6) {
      if (!isPortrait) {
        return (
          <div
            className={`mx-auto grid w-full max-w-5xl grid-cols-3 ${
              isShortLandscape ? 'gap-2' : 'gap-3.5 lg:gap-5'
            }`}
          >
            {visibleNominees.map((nom, idx) =>
              renderNomineeCard(nom, idx, isCompactHeight ? 'horizontal' : 'compact')
            )}
          </div>
        );
      }

      return (
        <div className="mx-auto grid w-full max-w-lg grid-cols-2 gap-2.5 sm:gap-3.5">
          {visibleNominees.map((nom, idx) =>
            renderNomineeCard(nom, idx, bounds.height < 480 ? 'horizontal' : 'compact')
          )}
        </div>
      );
    }

    // 7-8 NOMINEES (Wide high-res landscape): 4x2 symmetrical grid
    return (
      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4">
        {visibleNominees.map((nom, idx) => renderNomineeCard(nom, idx, 'compact'))}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="relative my-auto flex w-full flex-col items-center justify-center py-0.5"
    >
      <div
        className={`relative z-10 flex w-full flex-col items-center justify-center ${
          isShortLandscape ? 'gap-2' : 'gap-3 sm:gap-5'
        }`}
      >
        {/* Category Header + Spotlight Entrance Title */}
        <motion.div
          key={`title-${categoryId}-${animKey}`}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-0.5 text-center"
        >
          <p className="font-mono-num text-[10px] tracking-[0.2em] uppercase text-[#B6B1A6] sm:text-xs">
            Premio {String(categoryIndex + 1).padStart(2, '0')} de {totalCategories} · {categoryName}
          </p>
          <h2
            style={{ color: accentColor }}
            className={`font-display font-semibold tracking-wide text-balance leading-[1.06] ${
              isShortLandscape
                ? 'text-[clamp(1.25rem,3.6vw,1.95rem)]'
                : 'text-[clamp(1.65rem,5.5vw,3.1rem)]'
            }`}
          >
            «LOS NOMINADOS SON...»
          </h2>
        </motion.div>

        {/* Intelligent Adaptive Grid / Composition */}
        <div className="w-full">{renderNomineeComposition()}</div>

        {/* Multi-group / Page Indicator when > 6 nominees require grouped reveal */}
        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            {Array.from({ length: totalPages }).map((_, pageIdx) => (
              <button
                key={pageIdx}
                type="button"
                onClick={() => onSelectPage(pageIdx)}
                className={`inline-flex items-center justify-center rounded-lg border px-2.5 font-mono-num text-xs font-semibold transition-colors ${
                  isShortLandscape ? 'min-h-[30px] text-[11px]' : 'min-h-[36px]'
                } ${
                  pageIdx === activePage
                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                    : 'border-white/15 bg-black/40 text-[#A39E93] hover:bg-white/10 hover:text-white'
                }`}
              >
                Grupo {pageIdx + 1} de {totalPages}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
