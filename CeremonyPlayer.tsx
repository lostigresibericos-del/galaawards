import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import confetti from 'canvas-confetti';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Crown,
  Home,
  List,
  Maximize2,
  Medal,
  MessageSquareQuote,
  Mic,
  MicOff,
  Music,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trophy,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest, getStyleTheme } from '../lib/api';
import { galaAudio, type SpeechSequenceStep } from '../lib/audio';
import { AvatarDisplay } from './AvatarDisplay';
import { CategoryIcon } from './CategoryIcon';
import { NarratorStudioPanel } from './NarratorStudioPanel';
import { getNomineesPageSize, NomineesShowcase, type StageBounds } from './NomineesShowcase';
import { ParticleStage } from './ParticleStage';
import type {
  AppSection,
  BlindStats,
  CeremonyStageData,
  GalaSummary,
  NarratorBundleResponse,
  StageCategory,
} from '../types/gala';

interface CeremonyPlayerProps {
  activeGala: GalaSummary | null;
  blindStats: BlindStats | null;
  projectionMode: boolean;
  demoStageData?: CeremonyStageData | null;
  demoAudioLoading?: boolean;
  demoAudioError?: string;
  onRetryDemoAudio?: () => void;
  onOpenProjectionDemo?: () => void;
  onCloseDemo?: () => void;
  onExitProjection: () => void;
  onRefreshGala: (galaId?: string) => Promise<void>;
  onNavigate: (section: AppSection) => void;
}

type StagePhase =
  | 'welcome'
  | 'countdown'
  | 'transition'
  | 'category_intro'
  | 'nominees'
  | 'suspense'
  | 'winner'
  | 'runners_up'
  | 'finale';

function hasRunnersUpForCategory(cat: StageCategory | undefined): boolean {
  return Boolean(
    cat &&
      !cat.isUnanimous &&
      ((cat.secondPlace?.length ?? 0) > 0 || (cat.thirdPlace?.length ?? 0) > 0)
  );
}

export function CeremonyPlayer({
  activeGala,
  blindStats,
  projectionMode,
  demoStageData = null,
  demoAudioLoading = false,
  demoAudioError = '',
  onRetryDemoAudio,
  onOpenProjectionDemo,
  onCloseDemo,
  onExitProjection,
  onRefreshGala,
  onNavigate,
}: CeremonyPlayerProps) {
  const [stageData, setStageData] = useState<CeremonyStageData | null>(demoStageData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [voicePrepWarning, setVoicePrepWarning] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generatingLabel, setGeneratingLabel] = useState('Construyendo ceremonia...');
  const [preparingStageVoice, setPreparingStageVoice] = useState(false);
  const [showPreAudioDrawer, setShowPreAudioDrawer] = useState(false);

  const [phase, setPhase] = useState<StagePhase>('welcome');
  const [catIndex, setCatIndex] = useState(0);
  const [nomineePage, setNomineePage] = useState(0);
  const [stageBounds, setStageBounds] = useState<StageBounds>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 160) : 640,
  });
  const [countdownNum, setCountdownNum] = useState(3);
  const [revealCountdownNum, setRevealCountdownNum] = useState(3);
  const [animKey, setAnimKey] = useState(0);

  // Controls & Live Audio State
  const [useRevealCountdown, setUseRevealCountdown] = useState(false);
  const [autoMode, setAutoMode] = useState(false);
  const [autoDelaySec, setAutoDelaySec] = useState(4);
  const [paused, setPaused] = useState(false);
  const [musicOn, setMusicOn] = useState(true);
  const [sfxOn, setSfxOn] = useState(true);
  const [narratorOn, setNarratorOn] = useState(true);
  const [narratorSpeaking, setNarratorSpeaking] = useState(false);
  const [audioLocked, setAudioLocked] = useState(false);
  const [showAudioPopover, setShowAudioPopover] = useState(false);
  const [narratorVol, setNarratorVol] = useState(0.92);
  const [musicVol, setMusicVol] = useState(0.65);
  const [sfxVol, setSfxVol] = useState(0.8);
  const [paEffectOn, setPaEffectOn] = useState(true);
  const [reverbAmt, setReverbAmt] = useState(0.28);
  const [narSpeed, setNarSpeed] = useState(1.0);

  // Synchronized nominee reveal state
  const [syncedNomineeCount, setSyncedNomineeCount] = useState<number | undefined>(undefined);
  const [activeSpotlightIdx, setActiveSpotlightIdx] = useState<number | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showJumpMenu, setShowJumpMenu] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const revealedSentRef = useRef<Set<string>>(new Set());
  const narrationRunRef = useRef(0);
  const lastNarratedPhaseKeyRef = useRef('');
  const lastNarratedHadReadyRef = useRef(false);

  const currentGala = stageData?.gala || activeGala;
  const theme = getStyleTheme(currentGala?.style || 'oscar');
  const accent = currentGala?.primaryColor || theme.accent;
  const bg = currentGala?.secondaryColor || theme.bg;
  const animSec = Math.max(0.6, (currentGala?.animDurationMs || 1800) / 1000);

  const categories = stageData?.categories || [];
  const currentCat: StageCategory | undefined = categories[catIndex];
  const nomineePageSize = currentCat
    ? getNomineesPageSize(currentCat.nominees.length, stageBounds)
    : 6;
  const nomineeTotalPages = currentCat
    ? Math.max(1, Math.ceil(currentCat.nominees.length / nomineePageSize))
    : 1;

  const loadCeremonyStage = useCallback(async (galaId: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<CeremonyStageData>(`/api/galas/${galaId}/ceremony-stage`);
      setStageData(data);
    } catch (err) {
      setStageData(null);
      setError(err instanceof Error ? err.message : 'No se pudo cargar la ceremonia.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (demoStageData) {
      setStageData(demoStageData);
      return;
    }
    if (activeGala?.id && activeGala.resultsUnlocked) {
      void loadCeremonyStage(activeGala.id);
    } else {
      setStageData(null);
    }
  }, [demoStageData, activeGala?.id, activeGala?.resultsUnlocked, loadCeremonyStage]);

  useEffect(() => {
    if (!currentGala) return;
    setNarratorOn(currentGala.narratorEnabled ?? true);
    setNarratorVol(currentGala.narratorVolume ?? 0.92);
    setMusicVol(currentGala.musicVolume ?? 0.65);
    setSfxVol(currentGala.sfxVolume ?? 0.8);
    setPaEffectOn(currentGala.paEffectEnabled ?? true);
    setReverbAmt(currentGala.reverbLevel ?? 0.28);
    setNarSpeed(currentGala.narratorSpeed ?? 1.0);
    if (currentGala.narratorMode === 'auto') {
      setAutoMode(true);
    }
  }, [
    currentGala?.id,
    currentGala?.narratorEnabled,
    currentGala?.narratorVolume,
    currentGala?.musicVolume,
    currentGala?.sfxVolume,
    currentGala?.paEffectEnabled,
    currentGala?.reverbLevel,
    currentGala?.narratorSpeed,
    currentGala?.narratorMode,
  ]);

  useEffect(() => {
    galaAudio.updateMixerSettings({
      narratorEnabled: narratorOn,
      narratorVolume: narratorVol,
      musicVolume: musicVol,
      sfxVolume: sfxVol,
      paEffectEnabled: paEffectOn,
      reverbLevel: reverbAmt,
      narratorSpeed: narSpeed,
    });
  }, [narratorOn, narratorVol, musicVol, sfxVol, paEffectOn, reverbAmt, narSpeed]);

  useEffect(() => {
    galaAudio.setMusicEnabled(musicOn);
  }, [musicOn]);

  useEffect(() => {
    galaAudio.setSfxEnabled(sfxOn);
  }, [sfxOn]);

  useEffect(() => {
    galaAudio.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    const unsubSpeak = galaAudio.onSpeakingChange(setNarratorSpeaking);
    const unsubLock = galaAudio.onUnlockChange(setAudioLocked);
    return () => {
      unsubSpeak();
      unsubLock();
      galaAudio.stopSpeech();
      galaAudio.stopMusic();
    };
  }, []);

  // Preload ready narrator audio clips cleanly once stage loads
  useEffect(() => {
    if (!stageData) return;
    const urls = stageData.categories.flatMap(
      (c) =>
        c.narratorScript?.clips
          .filter((clip) => clip.status === 'ready' && clip.audioUrl)
          .map((clip) => clip.audioUrl) || []
    );
    if (urls.length > 0) {
      void galaAudio.preloadSpeechUrls(urls);
    }
  }, [stageData]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const fireVictoryConfetti = useCallback(() => {
    const colors = [accent, '#FFFFFF', '#F3E5AB', '#C81E32'];
    confetti({
      particleCount: 110,
      spread: 85,
      origin: { y: 0.62 },
      colors,
    });
    window.setTimeout(() => {
      confetti({
        particleCount: 65,
        angle: 60,
        spread: 60,
        origin: { x: 0.1, y: 0.7 },
        colors,
      });
      confetti({
        particleCount: 65,
        angle: 120,
        spread: 60,
        origin: { x: 0.9, y: 0.7 },
        colors,
      });
    }, 280);
  }, [accent]);

  const canShowReasons = useMemo(() => {
    if (!currentCat || !currentGala) return false;
    return currentGala.showReasonsInGala !== false && currentCat.winnerReasons.length > 0;
  }, [currentCat, currentGala]);

  const narratorSummary = useMemo(() => {
    let total = 0;
    let ready = 0;
    for (const c of categories) {
      for (const clip of c.narratorScript?.clips || []) {
        total++;
        if (clip.status === 'ready' && clip.audioUrl) ready++;
      }
    }
    return { total, ready };
  }, [categories]);

  const narratorScriptsReadyKey = useMemo(
    () =>
      categories
        .map((c) => c.narratorScript?.clips.filter((cl) => cl.status === 'ready' && cl.audioUrl).length || 0)
        .join(','),
    [categories]
  );

  // Refs for stable phase effects (prevents resize/bounds updates or autoMode toggles from restarting mid-speech)
  const nomineePageSizeRef = useRef(nomineePageSize);
  nomineePageSizeRef.current = nomineePageSize;
  const autoModeRef = useRef(autoMode);
  autoModeRef.current = autoMode;
  const useRevealCountdownRef = useRef(useRevealCountdown);
  useRevealCountdownRef.current = useRevealCountdown;
  const narratorOnRef = useRef(narratorOn);
  narratorOnRef.current = narratorOn;
  const currentGalaRef = useRef(currentGala);
  currentGalaRef.current = currentGala;
  const currentCatRef = useRef(currentCat);
  currentCatRef.current = currentCat;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const stageDataRef = useRef(stageData);
  stageDataRef.current = stageData;
  const demoStageDataRef = useRef(demoStageData);
  demoStageDataRef.current = demoStageData;
  const fireVictoryConfettiRef = useRef(fireVictoryConfetti);
  fireVictoryConfettiRef.current = fireVictoryConfetti;

  const goToNextCategoryOrFinale = useCallback(() => {
    galaAudio.stopSpeech();
    setSyncedNomineeCount(undefined);
    setActiveSpotlightIdx(null);
    setNomineePage(0);
    if (catIndex < categories.length - 1) {
      setCatIndex((i) => i + 1);
      setPhase('transition');
    } else {
      setPhase('finale');
    }
    setAnimKey((k) => k + 1);
  }, [catIndex, categories.length]);

  const goToNextCategoryOrFinaleRef = useRef(goToNextCategoryOrFinale);
  goToNextCategoryOrFinaleRef.current = goToNextCategoryOrFinale;

  // Trigger narrator voice sequence synchronized with current phase (ref-stable, never restarts on ResizeObserver!)
  const runPhaseNarration = useCallback(async (targetPhase: StagePhase, cat: StageCategory | undefined) => {
    const runId = ++narrationRunRef.current;
    galaAudio.stopSpeech();
    setActiveSpotlightIdx(null);

    if (!narratorOnRef.current || !cat?.narratorScript) {
      setSyncedNomineeCount(undefined);
      return;
    }

    const clips = cat.narratorScript.clips;
    const getReady = (p: string) =>
      clips.find((c) => c.phase === p && c.status === 'ready' && Boolean(c.audioUrl));

    if (targetPhase === 'category_intro') {
      setSyncedNomineeCount(undefined);
      const intro = getReady('intro');
      if (!intro) return;
      const ok = await galaAudio.playSpeechUrl(intro.audioUrl);
      if (ok && runId === narrationRunRef.current && autoModeRef.current) {
        setNomineePage(0);
        setPhase('nominees');
        setAnimKey((k) => k + 1);
      }
      return;
    }

    if (targetPhase === 'nominees') {
      const lead = getReady('nominees_lead');
      const outro = getReady('nominees_outro');
      const nomClips = clips
        .filter((c) => c.phase === 'nominee' && c.status === 'ready' && Boolean(c.audioUrl))
        .sort((a, b) => a.nomineeIndex - b.nomineeIndex);

      if (nomClips.length < cat.nominees.length) {
        setSyncedNomineeCount(undefined);
        const steps: SpeechSequenceStep[] = [];
        if (lead) steps.push({ url: lead.audioUrl, pauseAfterMs: 320 });
        nomClips.forEach((nc) => steps.push({ url: nc.audioUrl, pauseAfterMs: 360 }));
        if (outro) steps.push({ url: outro.audioUrl, pauseAfterMs: 420 });
        if (steps.length > 0) {
          const ok = await galaAudio.playSpeechSequence(steps);
          if (ok && runId === narrationRunRef.current && autoModeRef.current) {
            setRevealCountdownNum(3);
            setPhase('suspense');
            setAnimKey((k) => k + 1);
          }
        }
        return;
      }

      // Full synchronized reveal: cards light up 1-by-1 right as narrator calls each name!
      setSyncedNomineeCount(0);
      const steps: SpeechSequenceStep[] = [];
      if (lead) {
        steps.push({ url: lead.audioUrl, pauseAfterMs: 320 });
      }
      nomClips.forEach((nc) => {
        steps.push({
          url: nc.audioUrl,
          pauseAfterMs: 440,
          onStart: () => {
            if (runId !== narrationRunRef.current) return;
            const pageSz = Math.max(1, nomineePageSizeRef.current);
            const targetPage = Math.floor(nc.nomineeIndex / pageSz);
            setNomineePage(targetPage);
            setSyncedNomineeCount(nc.nomineeIndex + 1);
            setActiveSpotlightIdx(nc.nomineeIndex);
          },
        });
      });
      if (outro) {
        steps.push({
          url: outro.audioUrl,
          pauseAfterMs: 520,
          onStart: () => {
            if (runId !== narrationRunRef.current) return;
            setActiveSpotlightIdx(null);
            setSyncedNomineeCount(cat.nominees.length);
          },
        });
      }

      const ok = await galaAudio.playSpeechSequence(steps);
      if (runId === narrationRunRef.current) {
        setActiveSpotlightIdx(null);
        setSyncedNomineeCount(undefined);
        if (ok && autoModeRef.current) {
          setRevealCountdownNum(3);
          setPhase('suspense');
          setAnimKey((k) => k + 1);
        }
      }
      return;
    }

    if (targetPhase === 'suspense') {
      setSyncedNomineeCount(undefined);
      const susp = getReady('suspense');
      if (!susp) return;
      const ok = await galaAudio.playSpeechUrl(susp.audioUrl);
      if (ok && runId === narrationRunRef.current && autoModeRef.current) {
        setPhase('winner');
        setAnimKey((k) => k + 1);
      }
      return;
    }

    if (targetPhase === 'winner') {
      setSyncedNomineeCount(undefined);
      const winClip = getReady('winner');
      const showReasons = currentGalaRef.current?.showReasonsInGala !== false;
      const reasonsClip = showReasons && cat.winnerReasons.length > 0 ? getReady('reasons') : undefined;
      const closingClip = getReady('closing');

      const steps: SpeechSequenceStep[] = [];
      if (winClip) steps.push({ url: winClip.audioUrl, pauseAfterMs: 580 });
      if (reasonsClip) steps.push({ url: reasonsClip.audioUrl, pauseAfterMs: 480 });
      if (closingClip) steps.push({ url: closingClip.audioUrl, pauseAfterMs: 420 });

      if (steps.length > 0) {
        const ok = await galaAudio.playSpeechSequence(steps);
        if (ok && runId === narrationRunRef.current && autoModeRef.current) {
          window.setTimeout(() => {
            if (runId === narrationRunRef.current) {
              if (hasRunnersUpForCategory(cat)) {
                setPhase('runners_up');
                setAnimKey((k) => k + 1);
              } else {
                goToNextCategoryOrFinaleRef.current();
              }
            }
          }, 900);
        }
      }
    }
  }, []);

  // Trigger audio + persistence side effects strictly on phase / category / gala changes
  const activeStageGalaId = stageData?.gala.id || '';
  useEffect(() => {
    const gala = currentGalaRef.current;
    const cat = currentCatRef.current;
    if (!stageDataRef.current || !gala || !activeStageGalaId) return;

    const phaseKey = `${activeStageGalaId}:${catIndex}:${phase}`;
    lastNarratedPhaseKeyRef.current = phaseKey;
    lastNarratedHadReadyRef.current = Boolean(
      cat?.narratorScript?.clips.some((c) => c.status === 'ready' && Boolean(c.audioUrl))
    );

    if (phase === 'welcome') {
      galaAudio.stopSpeech();
      galaAudio.stopMusic();
    } else if (phase === 'countdown' || phase === 'transition') {
      galaAudio.stopSpeech();
      galaAudio.playIntroTheme(gala.introMusic);
    } else if (phase === 'category_intro' || phase === 'nominees') {
      galaAudio.playIntroTheme(gala.introMusic);
      galaAudio.playRevealCue();
      void runPhaseNarration(phase, cat);
    } else if (phase === 'suspense') {
      galaAudio.playSuspenseTheme(gala.suspenseMusic);
      galaAudio.playDrumroll(useRevealCountdownRef.current ? 2.1 : 1.5);
      void runPhaseNarration('suspense', cat);
    } else if (phase === 'winner' && cat) {
      galaAudio.playVictoryFanfare(gala.victoryMusic);
      fireVictoryConfettiRef.current();
      void runPhaseNarration('winner', cat);
      const key = `${gala.id}:${cat.name}`;
      if (!demoStageDataRef.current && !revealedSentRef.current.has(key)) {
        revealedSentRef.current.add(key);
        const isLast = catIndex >= categoriesRef.current.length - 1;
        void apiRequest(`/api/galas/${gala.id}/reveal-category`, {
          method: 'POST',
          body: JSON.stringify({
            categoryName: cat.name,
            markCompleted: isLast,
          }),
        });
      }
    } else if (phase === 'runners_up') {
      // 2nd and 3rd place display visually after the winner without narrator speech
      galaAudio.stopSpeech();
      galaAudio.playIntroTheme(gala.introMusic);
    } else if (phase === 'finale') {
      galaAudio.stopSpeech();
      galaAudio.playIntroTheme(gala.introMusic);
      fireVictoryConfettiRef.current();
    }
  }, [phase, catIndex, activeStageGalaId, runPhaseNarration]);

  // If narrator scripts finish loading asynchronously while already on a voice phase, start speech cleanly once
  useEffect(() => {
    const cat = currentCatRef.current;
    if (!activeStageGalaId || !cat) return;
    if (!['category_intro', 'nominees', 'suspense', 'winner'].includes(phase)) return;
    const phaseKey = `${activeStageGalaId}:${catIndex}:${phase}`;
    const hasReady = Boolean(
      cat.narratorScript?.clips.some((c) => c.status === 'ready' && Boolean(c.audioUrl))
    );
    if (
      lastNarratedPhaseKeyRef.current === phaseKey &&
      !lastNarratedHadReadyRef.current &&
      hasReady
    ) {
      lastNarratedHadReadyRef.current = true;
      void runPhaseNarration(phase, cat);
    }
  }, [narratorScriptsReadyKey, phase, catIndex, activeStageGalaId, runPhaseNarration]);

  // Welcome countdown timer
  useEffect(() => {
    if (phase !== 'countdown' || paused) return;
    galaAudio.playCountdownTick(countdownNum === 1);
    const t = window.setTimeout(() => {
      if (countdownNum > 1) {
        setCountdownNum((n) => n - 1);
      } else {
        setCatIndex(0);
        setPhase(categories.length > 0 ? 'category_intro' : 'finale');
        setAnimKey((k) => k + 1);
      }
    }, 900);
    return () => window.clearTimeout(t);
  }, [phase, countdownNum, paused, categories.length]);

  // Optional 3-2-1 suspense countdown before Winner reveal (ONLY when not waiting in manual narrator mode)
  const hasReadySuspenseNarrator = Boolean(
    narratorOn &&
      currentCat?.narratorScript?.clips.some(
        (c) => c.phase === 'suspense' && c.status === 'ready' && Boolean(c.audioUrl)
      )
  );
  useEffect(() => {
    if (phase !== 'suspense' || !useRevealCountdown || paused) return;
    if (hasReadySuspenseNarrator && !autoMode) return;
    galaAudio.playCountdownTick(revealCountdownNum === 1);
    const t = window.setTimeout(() => {
      if (revealCountdownNum > 1) {
        setRevealCountdownNum((n) => n - 1);
      } else {
        setPhase('winner');
        setAnimKey((k) => k + 1);
      }
    }, 760);
    return () => window.clearTimeout(t);
  }, [phase, useRevealCountdown, revealCountdownNum, paused, hasReadySuspenseNarrator, autoMode]);

  const unpauseAndUnlock = useCallback(() => {
    setPaused(false);
    galaAudio.setPaused(false);
    void galaAudio.unlockAudio();
  }, []);

  const startCeremony = () => {
    unpauseAndUnlock();
    setCountdownNum(3);
    setPhase('countdown');
    setAnimKey((k) => k + 1);
  };

  // Progression per Category (Winner-only announcement: NO 2nd or 3rd place):
  // 1. Category Intro -> 2. Nominees Showcase -> 3. Suspense ->
  // 4. TOP 1 Winner (+ anonymous reasons below photo & name) -> 5. Next Category Transition
  const advanceStep = useCallback(() => {
    unpauseAndUnlock();
    galaAudio.stopSpeech();
    setSyncedNomineeCount(undefined);
    setActiveSpotlightIdx(null);

    if (!currentCat) {
      setPhase('finale');
      return;
    }

    if (phase === 'welcome') {
      setCountdownNum(3);
      setPhase('countdown');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'countdown') {
      setCatIndex(0);
      setNomineePage(0);
      setPhase('category_intro');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'transition') {
      setNomineePage(0);
      setPhase('category_intro');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'category_intro') {
      setNomineePage(0);
      setPhase('nominees');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'nominees') {
      if (nomineePage < nomineeTotalPages - 1) {
        setNomineePage((p) => p + 1);
        setAnimKey((k) => k + 1);
        return;
      }
      setRevealCountdownNum(3);
      setPhase('suspense');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'suspense') {
      setPhase('winner');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'winner') {
      if (hasRunnersUpForCategory(currentCat)) {
        setPhase('runners_up');
        setAnimKey((k) => k + 1);
      } else {
        goToNextCategoryOrFinale();
      }
      return;
    }
    if (phase === 'runners_up') {
      goToNextCategoryOrFinale();
    }
  }, [
    phase,
    currentCat,
    goToNextCategoryOrFinale,
    nomineePage,
    nomineeTotalPages,
    unpauseAndUnlock,
  ]);

  // REVELAR GANADOR button: always ensures nominees are presented before revealing TOP 1
  const triggerRevealAction = useCallback(() => {
    unpauseAndUnlock();
    galaAudio.stopSpeech();
    setSyncedNomineeCount(undefined);
    setActiveSpotlightIdx(null);
    if (!currentCat) {
      setPhase('finale');
      return;
    }
    if (phase === 'welcome') {
      setCountdownNum(3);
      setPhase('countdown');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'countdown' || phase === 'transition') {
      setNomineePage(0);
      setPhase('category_intro');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'category_intro') {
      setNomineePage(0);
      setPhase('nominees');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'nominees') {
      setRevealCountdownNum(3);
      setPhase('suspense');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'suspense') {
      setPhase('winner');
      setAnimKey((k) => k + 1);
      return;
    }
    advanceStep();
  }, [phase, currentCat, advanceStep, unpauseAndUnlock]);

  const handleSkipAction = useCallback(() => {
    unpauseAndUnlock();
    galaAudio.stopSpeech();
    setSyncedNomineeCount(undefined);
    setActiveSpotlightIdx(null);
    if (phase === 'nominees') {
      setRevealCountdownNum(3);
      setPhase('suspense');
      setAnimKey((k) => k + 1);
      return;
    }
    goToNextCategoryOrFinale();
  }, [phase, goToNextCategoryOrFinale, unpauseAndUnlock]);

  const skipVoiceIntervention = useCallback(() => {
    narrationRunRef.current++;
    galaAudio.stopSpeech();
    setSyncedNomineeCount(undefined);
    setActiveSpotlightIdx(null);
  }, []);

  const prevStep = useCallback(() => {
    unpauseAndUnlock();
    galaAudio.stopSpeech();
    setSyncedNomineeCount(undefined);
    setActiveSpotlightIdx(null);
    if (phase === 'welcome') return;
    if (phase === 'countdown') {
      setPhase('welcome');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'finale' && categories.length > 0) {
      const lastCat = categories[categories.length - 1];
      setCatIndex(categories.length - 1);
      setNomineePage(0);
      setPhase(hasRunnersUpForCategory(lastCat) ? 'runners_up' : 'winner');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'runners_up') {
      setPhase('winner');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'winner') {
      setRevealCountdownNum(3);
      setPhase('suspense');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'suspense') {
      setNomineePage(Math.max(0, nomineeTotalPages - 1));
      setPhase('nominees');
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'nominees') {
      if (nomineePage > 0) {
        setNomineePage((p) => p - 1);
      } else {
        setPhase('category_intro');
      }
      setAnimKey((k) => k + 1);
      return;
    }
    if (phase === 'transition') {
      const prevIdx = catIndex > 0 ? catIndex - 1 : 0;
      const prevCat = categories[prevIdx];
      setCatIndex(prevIdx);
      setNomineePage(0);
      setPhase(hasRunnersUpForCategory(prevCat) ? 'runners_up' : 'winner');
      setAnimKey((k) => k + 1);
      return;
    }
    if (catIndex > 0) {
      setCatIndex((i) => i - 1);
      setNomineePage(0);
      setPhase('category_intro');
      setAnimKey((k) => k + 1);
    } else {
      setPhase('welcome');
      setAnimKey((k) => k + 1);
    }
  }, [phase, catIndex, categories, nomineePage, nomineeTotalPages, unpauseAndUnlock]);

  const replayAnimation = useCallback(() => {
    unpauseAndUnlock();
    setAnimKey((k) => k + 1);
    if (phase === 'category_intro') {
      galaAudio.playRevealCue();
      void runPhaseNarration('category_intro', currentCat);
    } else if (phase === 'nominees') {
      galaAudio.playRevealCue();
      void runPhaseNarration('nominees', currentCat);
    } else if (phase === 'suspense') {
      setRevealCountdownNum(3);
      galaAudio.playDrumroll(useRevealCountdown ? 2.1 : 1.5);
      void runPhaseNarration('suspense', currentCat);
    } else if (phase === 'winner') {
      fireVictoryConfetti();
      galaAudio.playVictoryFanfare(currentGala?.victoryMusic);
      void runPhaseNarration('winner', currentCat);
    } else if (phase === 'runners_up') {
      galaAudio.playRevealCue();
    }
  }, [
    phase,
    fireVictoryConfetti,
    currentGala?.victoryMusic,
    useRevealCountdown,
    runPhaseNarration,
    currentCat,
    unpauseAndUnlock,
  ]);

  const isFullScreenView = isFullscreen || projectionMode;

  const exitFullscreenView = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    if (projectionMode) {
      onExitProjection();
    }
  }, [projectionMode, onExitProjection]);

  const toggleFullscreen = useCallback(async () => {
    const target = containerRef.current || document.documentElement;
    if (!isFullscreen && !projectionMode) {
      await target.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      await exitFullscreenView();
    }
  }, [isFullscreen, projectionMode, exitFullscreenView]);

  // Auto-advance fallback timer (only when current category/phase has NO active ready narrator sequence driving it)
  const categoryHasNarrator = Boolean(
    narratorOn &&
      phase !== 'runners_up' &&
      currentCat?.narratorScript?.clips.some((c) => c.status === 'ready')
  );
  useEffect(() => {
    if (
      !autoMode ||
      paused ||
      categoryHasNarrator ||
      phase === 'welcome' ||
      phase === 'countdown' ||
      phase === 'finale' ||
      (phase === 'suspense' && useRevealCountdown)
    ) {
      return;
    }
    const extraMs = phase === 'winner' ? 2400 : 0;
    const timer = window.setTimeout(() => {
      advanceStep();
    }, autoDelaySec * 1000 + extraMs);
    return () => window.clearTimeout(timer);
  }, [autoMode, paused, categoryHasNarrator, phase, autoDelaySec, advanceStep, useRevealCountdown]);

  // Keyboard navigation
  useEffect(() => {
    if (!stageData) return;
    const handleKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        advanceStep();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevStep();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        triggerRevealAction();
      } else if (e.key.toLowerCase() === 'r') {
        replayAnimation();
      } else if (e.key.toLowerCase() === 'p') {
        setPaused((p) => !p);
      } else if (e.key.toLowerCase() === 'm') {
        setMusicOn((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        void toggleFullscreen();
      } else if (e.key === 'Escape' && isFullScreenView) {
        void exitFullscreenView();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    stageData,
    advanceStep,
    prevStep,
    triggerRevealAction,
    replayAnimation,
    toggleFullscreen,
    isFullScreenView,
    exitFullscreenView,
  ]);

  const handleGenerateGala = async (source: 'votes' | 'imported') => {
    if (!activeGala) return;
    setGenerating(true);
    setGeneratingLabel('Construyendo ceremonia...');
    setError('');
    setVoicePrepWarning('');
    try {
      await apiRequest(`/api/galas/${activeGala.id}/generate-ceremony`, {
        method: 'POST',
        body: JSON.stringify({ source }),
      });
      if (activeGala.narratorEnabled !== false) {
        setGeneratingLabel('Preparando voz del presentador...');
        try {
          const prep = await apiRequest<NarratorBundleResponse>(
            `/api/galas/${activeGala.id}/narrator/prepare-audio`,
            {
              method: 'POST',
              body: JSON.stringify({ voiceId: activeGala.narratorVoice }),
            }
          );
          if (prep.summary.errorClips > 0) {
            setVoicePrepWarning(
              `Se prepararon ${prep.summary.readyClips} de ${prep.summary.totalClips} locuciones. Pulsa «Completar voz» abajo para reintentar las pendientes.`
            );
          }
        } catch (prepErr) {
          setVoicePrepWarning(
            prepErr instanceof Error
              ? prepErr.message
              : 'No se pudo completar la preparación de voz. Puedes reintentarlo desde aquí.'
          );
        }
      }
      await onRefreshGala(activeGala.id);
      await loadCeremonyStage(activeGala.id);
      setPhase('welcome');
      setCatIndex(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la gala');
    } finally {
      setGenerating(false);
    }
  };

  const handlePrepareVoiceFromStage = async () => {
    if (!activeGala || demoStageData) return;
    setPreparingStageVoice(true);
    setError('');
    setVoicePrepWarning('');
    try {
      const prep = await apiRequest<NarratorBundleResponse>(
        `/api/galas/${activeGala.id}/narrator/prepare-audio`,
        {
          method: 'POST',
          body: JSON.stringify({ voiceId: activeGala.narratorVoice }),
        }
      );
      if (prep.summary.errorClips > 0) {
        setVoicePrepWarning(
          `Quedan ${prep.summary.errorClips} clips de voz pendientes (${prep.summary.readyClips}/${prep.summary.totalClips}). Pulsa de nuevo para reintentar.`
        );
      }
      await onRefreshGala(activeGala.id);
      await loadCeremonyStage(activeGala.id);
    } catch (err) {
      setVoicePrepWarning(
        err instanceof Error ? err.message : 'No se pudo preparar la voz del presentador'
      );
    } finally {
      setPreparingStageVoice(false);
    }
  };

  const transitionPhrase = useMemo(() => {
    const phrases = currentGala?.customPhrases?.length
      ? currentGala.customPhrases
      : ['Y el siguiente premio es para...', 'La emoción continúa', 'Pero todavía queda lo mejor'];
    return phrases[catIndex % phrases.length];
  }, [currentGala?.customPhrases, catIndex]);

  if (!activeGala && !demoStageData) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#0D0F18] p-8 text-center sm:p-10">
        <p className="font-display text-2xl text-[#F5F2EB]">Primero crea o selecciona una gala</p>
        <p className="mt-2 text-sm text-[#A39E93]">
          Configura tu gala en «Organizar Gala» antes de generar la presentación.
        </p>
      </div>
    );
  }

  if (!stageData && activeGala) {
    const hasVotes = (blindStats?.totalBallots ?? 0) > 0;
    const votingClosed = activeGala.status !== 'voting_open';

    return (
      <div className="mx-auto max-w-4xl space-y-6 pb-16 sm:space-y-8">
        <div className="border-b border-white/10 pb-5 sm:pb-6">
          <p className="text-xs font-medium tracking-wider uppercase text-[#D4AF37]">
            {activeGala.name}
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#F5F2EB] sm:text-4xl">
            Generador Automático de Gala
          </h1>
          <p className="mt-2 text-sm text-[#A39E93]">
            Construye la ceremonia interactiva con suspense de ganador primero, motivos anónimos,
            música y modo vertical o proyección 16:9.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <div className="relative overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-[#0B0D14] p-6 sm:p-12">
          <ParticleStage accentColor={accent} intensity="ceremony" />

          <div className="relative z-10 space-y-6 text-center sm:space-y-8">
            <Crown className="mx-auto h-11 w-11 text-[#D4AF37] sm:h-12 sm:w-12" />

            <div className="space-y-2">
              <h2 className="font-display text-3xl font-semibold text-[#F5F2EB] text-balance sm:text-4xl">
                El sobre permanece sellado hasta el directo
              </h2>
              <p className="mx-auto max-w-xl text-sm text-[#B6B1A6]">
                {activeGala.status === 'voting_open'
                  ? 'Las votaciones siguen abiertas. Ciérralas definitivamente en «Organizar Gala» para poder generar la ceremonia con los votos de la urna.'
                  : `Urna lista: ${blindStats?.totalBallots ?? 0} votos anónimos registrados${
                      activeGala.hasImportedResults ? ' · Resultados externos importados listos' : ''
                    }.`}
              </p>
            </div>

            <div className="flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
              {hasVotes && (
                <button
                  type="button"
                  disabled={generating || !votingClosed}
                  onClick={() => handleGenerateGala('votes')}
                  className="inline-flex min-h-[54px] w-full items-center justify-center gap-3 rounded-xl bg-[#D4AF37] px-6 py-3.5 text-sm font-bold tracking-wide text-[#07080D] shadow-lg shadow-[#D4AF37]/20 transition-transform hover:scale-[1.02] hover:bg-[#E2C25B] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto sm:px-8 sm:text-base"
                >
                  <Sparkles className="h-5 w-5" />
                  {generating ? generatingLabel : 'GENERAR GALA (Votación en vivo)'}
                </button>
              )}

              {activeGala.hasImportedResults && (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateGala('imported')}
                  className="inline-flex min-h-[54px] w-full items-center justify-center gap-3 rounded-xl border border-[#D4AF37] bg-[#D4AF37]/15 px-6 py-3.5 text-sm font-bold tracking-wide text-[#F3E5AB] transition-transform hover:scale-[1.02] hover:bg-[#D4AF37]/25 disabled:opacity-45 sm:w-auto sm:px-8 sm:text-base"
                >
                  <Play className="h-5 w-5" />
                  GENERAR GALA (Resultados importados)
                </button>
              )}

              {!hasVotes && !activeGala.hasImportedResults && (
                <div className="flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
                  <button
                    type="button"
                    onClick={() => onNavigate('organizar')}
                    className="min-h-[46px] rounded-lg bg-[#D4AF37] px-5 text-sm font-semibold text-[#07080D]"
                  >
                    Abrir votaciones
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('importar')}
                    className="min-h-[46px] rounded-lg border border-white/15 bg-white/5 px-5 text-sm font-semibold text-[#F5F2EB]"
                  >
                    Importar CSV / Excel
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowPreAudioDrawer((v) => !v)}
                className="inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-xl border border-white/20 bg-white/5 px-5 py-3.5 text-sm font-semibold text-[#F5F2EB] transition-colors hover:bg-white/10 sm:w-auto"
              >
                <Mic className="h-4 w-4 text-[#D4AF37]" />
                {showPreAudioDrawer ? 'Ocultar preparación de voz' : 'Preparar voz y guiones IA'}
              </button>
            </div>

            {loading && <p className="text-xs text-[#A39E93]">Preparando escenario...</p>}
          </div>
        </div>

        {showPreAudioDrawer && (
          <NarratorStudioPanel activeGala={activeGala} onRefreshGala={onRefreshGala} compact />
        )}
      </div>
    );
  }

  // Interactive Ceremony Stage: bounded flex-column so bottom controls stay fixed and NEVER cover presentation content
  const wrapperClass = isFullScreenView
    ? 'fixed inset-0 z-50 flex h-[100dvh] w-full flex-col justify-between overflow-hidden select-none'
    : 'relative flex h-[calc(100dvh-7.5rem)] min-h-[260px] max-h-[820px] w-full flex-col justify-between overflow-hidden rounded-2xl border border-white/15 select-none [@media(min-height:521px)]:min-h-[540px] [@media(max-height:520px)]:h-[calc(100dvh-3.75rem)]';

  const effect = currentCat?.revealEffect || 'gold_flash';

  return (
    <div ref={containerRef} style={{ backgroundColor: bg }} className={wrapperClass}>
      {/* Dynamic Stage Lighting & Particles */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <ParticleStage accentColor={accent} intensity="ceremony" />

        <motion.div
          animate={{
            rotate: [-14, 10, -14],
            opacity: phase === 'suspense' ? [0.28, 0.55, 0.28] : [0.16, 0.26, 0.16],
          }}
          transition={{ duration: phase === 'suspense' ? 3 : 8, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            background: `linear-gradient(180deg, ${accent}55 0%, transparent 75%)`,
            transformOrigin: 'top center',
          }}
          className="absolute -top-24 left-[14%] h-[130%] w-36 blur-2xl sm:w-44"
        />
        <motion.div
          animate={{
            rotate: [16, -12, 16],
            opacity: phase === 'suspense' ? [0.25, 0.52, 0.25] : [0.14, 0.24, 0.14],
          }}
          transition={{ duration: phase === 'suspense' ? 2.8 : 9, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            background: `linear-gradient(180deg, ${accent}44 0%, transparent 75%)`,
            transformOrigin: 'top center',
          }}
          className="absolute -top-24 right-[14%] h-[130%] w-36 blur-2xl sm:w-44"
        />

        <div
          style={{
            background: `radial-gradient(circle at 50% 45%, ${accent}24 0%, transparent 62%)`,
          }}
          className="absolute inset-0"
        />
      </div>

      {/* Top Subtle Stage Bar (Hidden in fullscreen except minimal top-right exit button) */}
      {isFullScreenView ? (
        <div className="pointer-events-none absolute top-3 right-3 z-30 sm:top-5 sm:right-5">
          <button
            type="button"
            onClick={() => void exitFullscreenView()}
            aria-label="Salir de pantalla completa"
            title="Salir de pantalla completa (Esc)"
            className="pointer-events-auto inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/45 text-[#F5F2EB]/80 backdrop-blur-sm transition-colors hover:bg-black/75 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/35 px-3 py-2.5 backdrop-blur-sm sm:px-6 sm:py-3 [@media(max-height:520px)]:py-1.5 [@media(max-height:520px)]:px-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {currentGala?.logoUrl && (
              <img
                src={currentGala.logoUrl}
                alt={currentGala.name}
                referrerPolicy="no-referrer"
                className="h-8 w-8 shrink-0 rounded-lg border border-white/15 object-cover sm:h-9 sm:w-9 [@media(max-height:520px)]:h-7 [@media(max-height:520px)]:w-7"
              />
            )}
            <div className="min-w-0">
              <p className="truncate font-display text-base font-semibold tracking-wide text-[#F5F2EB] sm:text-lg [@media(max-height:520px)]:text-sm">
                {currentGala?.name}
              </p>
              {currentCat && phase !== 'welcome' && phase !== 'finale' && (
                <p className="truncate font-mono-num text-[11px] text-[#A39E93] [@media(max-height:520px)]:text-[10px]">
                  Premio {catIndex + 1}/{categories.length} · {currentCat.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                if (demoStageData && onOpenProjectionDemo) {
                  onOpenProjectionDemo();
                } else {
                  onNavigate('proyeccion');
                }
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-2.5 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/25 sm:px-3 [@media(max-height:520px)]:min-h-[32px] [@media(max-height:520px)]:px-2 [@media(max-height:520px)]:text-[11px]"
            >
              <Tv className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Modo Pantalla Completa</span>
              <span className="sm:hidden">Proyectar</span>
            </button>
            {demoStageData && onCloseDemo && (
              <button
                type="button"
                onClick={onCloseDemo}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-white/20 bg-black/50 px-2.5 text-xs font-medium text-[#F5F2EB] hover:bg-white/10 sm:px-3 [@media(max-height:520px)]:min-h-[32px] [@media(max-height:520px)]:px-2 [@media(max-height:520px)]:text-[11px]"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cerrar ejemplo</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile / Fullscreen Browser Autoplay Unlock Prompt */}
      {audioLocked && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4 ${
            isFullScreenView ? 'top-3' : 'top-14 sm:top-16'
          }`}
        >
          <button
            type="button"
            onClick={() => void galaAudio.unlockAudio()}
            className="pointer-events-auto inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#D4AF37] bg-black/85 px-4 py-1.5 text-xs font-semibold text-[#F3E5AB] shadow-xl backdrop-blur-md hover:bg-[#D4AF37]/25"
          >
            <Volume2 className="h-4 w-4 text-[#D4AF37]" />
            <span>Toca aquí para activar el sonido del presentador</span>
          </button>
        </div>
      )}

      {/* Subtle stage dimming during nominees showcase */}
      <div
        className={`pointer-events-none absolute inset-0 z-[5] bg-black transition-opacity duration-500 ${
          phase === 'nominees' ? 'opacity-45' : 'opacity-0'
        }`}
      />

      {/* CENTER CEREMONY STAGE (Bounded scrollable flex-1 so controls below never overlap!) */}
      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-6xl flex-1 items-center justify-center overflow-y-auto px-4 py-3 sm:px-6 sm:py-5 [@media(max-height:520px)]:px-3 [@media(max-height:520px)]:py-1.5">
        <AnimatePresence mode="wait">
          {/* 1. WELCOME SCREEN */}
          {phase === 'welcome' && (
            <motion.div
              key={`welcome-${animKey}`}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.04 }}
              transition={{ duration: 0.6 }}
              className="my-auto w-full max-w-3xl space-y-4 text-center sm:space-y-6 [@media(max-height:520px)]:space-y-2"
            >
              {currentGala?.logoUrl ? (
                <img
                  src={currentGala.logoUrl}
                  alt={currentGala.name}
                  referrerPolicy="no-referrer"
                  className="mx-auto h-16 w-16 rounded-2xl border border-white/20 object-cover shadow-2xl sm:h-24 sm:w-24 [@media(max-height:520px)]:h-11 [@media(max-height:520px)]:w-11"
                />
              ) : (
                <Trophy
                  className="mx-auto h-12 w-12 sm:h-14 sm:w-14 [@media(max-height:520px)]:h-8 [@media(max-height:520px)]:w-8"
                  style={{ color: accent }}
                />
              )}

              <p
                className="text-xs font-medium tracking-[0.26em] uppercase sm:text-sm [@media(max-height:520px)]:text-[10px]"
                style={{ color: accent }}
              >
                Bienvenidos a los GALA AWARDS
              </p>

              <h1 className="font-display text-[clamp(2.2rem,8vw,5.25rem)] font-semibold leading-[1.02] tracking-tight text-white text-balance [@media(max-height:520px)]:text-[clamp(1.65rem,5vw,3.1rem)]">
                {currentGala?.name}
              </h1>

              <p className="mx-auto max-w-lg text-sm text-[#C5C0B6] sm:text-lg [@media(max-height:520px)]:text-xs">
                {categories.length} categorías listas. Descubre a los nominados en directo y al
                ganador oficial de cada premio junto con sus motivos anónimos.
              </p>

              <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row [@media(max-height:520px)]:pt-1">
                <button
                  type="button"
                  onClick={startCeremony}
                  style={{ backgroundColor: accent }}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-3 rounded-xl px-8 py-3.5 text-base font-bold text-[#07080D] shadow-xl transition-transform hover:scale-105 active:scale-95 sm:w-auto [@media(max-height:520px)]:min-h-[40px] [@media(max-height:520px)]:w-auto [@media(max-height:520px)]:px-6 [@media(max-height:520px)]:py-2 [@media(max-height:520px)]:text-sm"
                >
                  <Play className="h-5 w-5 [@media(max-height:520px)]:h-4 [@media(max-height:520px)]:w-4" />
                  Comenzar Ceremonia
                </button>

                {!demoStageData && narratorOn && narratorSummary.ready < narratorSummary.total && (
                  <button
                    type="button"
                    disabled={preparingStageVoice}
                    onClick={() => void handlePrepareVoiceFromStage()}
                    className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-black/50 px-5 text-xs font-semibold text-[#F3E5AB] hover:bg-white/10 disabled:opacity-50 sm:w-auto [@media(max-height:520px)]:min-h-[40px]"
                  >
                    <Mic className={`h-4 w-4 text-[#D4AF37] ${preparingStageVoice ? 'animate-pulse' : ''}`} />
                    {preparingStageVoice
                      ? 'Preparando voz...'
                      : narratorSummary.ready > 0
                        ? `Completar voz (${narratorSummary.ready}/${narratorSummary.total})`
                        : `Preparar voz (0/${narratorSummary.total})`}
                  </button>
                )}
              </div>

              {narratorOn && (
                <div className="pt-1 text-xs text-[#A39E93] [@media(max-height:520px)]:text-[11px]">
                  {demoStageData && demoAudioLoading ? (
                    <span className="inline-flex items-center gap-1.5 text-[#F3E5AB]">
                      <Mic className="h-3.5 w-3.5 animate-pulse text-[#D4AF37]" />
                      Preparando voz del presentador para la demostración...
                    </span>
                  ) : demoStageData && demoAudioError ? (
                    <span className="inline-flex flex-wrap items-center justify-center gap-2 text-amber-200">
                      <span>{demoAudioError}</span>
                      {onRetryDemoAudio && (
                        <button
                          type="button"
                          onClick={onRetryDemoAudio}
                          className="underline hover:text-white"
                        >
                          Reintentar audio
                        </button>
                      )}
                    </span>
                  ) : narratorSummary.total > 0 && narratorSummary.ready === narratorSummary.total ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300/90">
                      <Mic className="h-3.5 w-3.5" />
                      Presentador con voz en directo listo ({narratorSummary.ready} clips)
                    </span>
                  ) : narratorSummary.total > 0 && narratorSummary.ready > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-amber-200/90">
                      <Mic className="h-3.5 w-3.5" />
                      Presentador parcialmente listo ({narratorSummary.ready}/{narratorSummary.total}{' '}
                      clips)
                    </span>
                  ) : null}
                  {voicePrepWarning && (
                    <p className="mx-auto mt-2 max-w-lg rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
                      {voicePrepWarning}
                    </p>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {/* 2. OPENING COUNTDOWN */}
          {phase === 'countdown' && (
            <motion.div
              key={`countdown-${countdownNum}`}
              initial={{ opacity: 0, scale: 0.55 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.35 }}
              transition={{ duration: 0.4 }}
              className="my-auto space-y-3 text-center [@media(max-height:520px)]:space-y-1.5"
            >
              <p className="text-xs tracking-[0.3em] uppercase text-[#B6B1A6] sm:text-sm">
                La ceremonia comienza en
              </p>
              <div
                className="font-display text-[7rem] font-bold leading-none sm:text-[11rem] [@media(max-height:520px)]:text-[5rem]"
                style={{ color: accent }}
              >
                {countdownNum}
              </div>
            </motion.div>
          )}

          {/* 3. INTER-CATEGORY TRANSITION */}
          {phase === 'transition' && (
            <motion.div
              key={`trans-${catIndex}-${animKey}`}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: animSec * 0.45 }}
              className="my-auto max-w-2xl space-y-4 text-center [@media(max-height:520px)]:space-y-2"
            >
              <Sparkles
                className="mx-auto h-9 w-9 sm:h-10 sm:w-10 [@media(max-height:520px)]:h-7 [@media(max-height:520px)]:w-7"
                style={{ color: accent }}
              />
              <h2 className="font-display text-[clamp(1.85rem,6vw,3.75rem)] font-semibold italic leading-tight text-white text-balance [@media(max-height:520px)]:text-[clamp(1.5rem,4.5vw,2.6rem)]">
                «{transitionPhrase}»
              </h2>
              <p className="font-mono-num text-xs tracking-widest uppercase text-[#A39E93]">
                Siguiente premio · {catIndex + 1} de {categories.length}
              </p>
            </motion.div>
          )}

          {/* 4. CATEGORY INTRO (Clean category name + present nominees) */}
          {phase === 'category_intro' && currentCat && (
            <motion.div
              key={`intro-${currentCat.id}-${animKey}`}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              transition={{ duration: animSec * 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="my-auto w-full max-w-3xl space-y-4 text-center sm:space-y-6 [@media(max-height:520px)]:space-y-2"
            >
              <CategoryIcon
                icon={currentCat.icon}
                className="mx-auto h-10 w-10 sm:h-12 sm:w-12 [@media(max-height:520px)]:h-7 [@media(max-height:520px)]:w-7"
                style={{ color: accent }}
              />
              <p
                className="font-mono-num text-xs tracking-[0.26em] uppercase [@media(max-height:520px)]:text-[11px]"
                style={{ color: accent }}
              >
                Categoría {String(catIndex + 1).padStart(2, '0')} de {categories.length}
              </p>
              <h2 className="font-display text-[clamp(2.25rem,8vw,4.75rem)] font-semibold leading-[1.06] text-white text-balance [@media(max-height:520px)]:text-[clamp(1.65rem,5vw,3rem)]">
                {currentCat.name}
              </h2>
              {currentCat.description && (
                <p className="mx-auto max-w-xl text-sm leading-relaxed text-[#C8C3B8] sm:text-lg [@media(max-height:520px)]:text-xs">
                  {currentCat.description}
                </p>
              )}
              <div className="pt-2 [@media(max-height:520px)]:pt-1">
                <button
                  type="button"
                  onClick={advanceStep}
                  style={{ backgroundColor: accent }}
                  className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl px-7 py-3 text-sm font-bold tracking-wide text-[#07080D] shadow-lg transition-transform hover:scale-105 active:scale-95 sm:w-auto [@media(max-height:520px)]:min-h-[40px] [@media(max-height:520px)]:w-auto [@media(max-height:520px)]:px-5 [@media(max-height:520px)]:py-2"
                >
                  <Sparkles className="h-4 w-4" />
                  Presentar Nominados
                </button>
              </div>
            </motion.div>
          )}

          {/* 5. NOMINEES PRESENTATION (Always before any rank/votes are revealed) */}
          {phase === 'nominees' && currentCat && (
            <motion.div
              key={`nominees-${currentCat.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
              className="my-auto w-full"
            >
              <NomineesShowcase
                categoryId={currentCat.id}
                categoryName={currentCat.name}
                categoryIndex={catIndex}
                totalCategories={categories.length}
                nominees={currentCat.nominees}
                accentColor={accent}
                animKey={animKey}
                currentPage={nomineePage}
                revealedCount={
                  typeof syncedNomineeCount === 'number'
                    ? Math.max(0, syncedNomineeCount - nomineePage * nomineePageSize)
                    : undefined
                }
                activeSpotlightIndex={
                  activeSpotlightIdx !== null &&
                  Math.floor(activeSpotlightIdx / nomineePageSize) === nomineePage
                    ? activeSpotlightIdx - nomineePage * nomineePageSize
                    : null
                }
                onSelectPage={(pageIdx) => {
                  setSyncedNomineeCount(undefined);
                  setActiveSpotlightIdx(null);
                  setNomineePage(pageIdx);
                  setAnimKey((k) => k + 1);
                }}
                onBoundsChange={setStageBounds}
              />
            </motion.div>
          )}

          {/* 6. SUSPENSE + DRUMROLL + OPTIONAL COUNTDOWN BEFORE TOP 1 WINNER */}
          {phase === 'suspense' && currentCat && (
            <motion.div
              key={`suspense-${currentCat.id}-${animKey}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="my-auto w-full max-w-2xl space-y-5 text-center sm:space-y-7 [@media(max-height:520px)]:space-y-2.5"
            >
              <motion.div
                animate={{ scale: [1, 1.1, 1], opacity: [0.75, 1, 0.75] }}
                transition={{ duration: 1.1, repeat: Infinity }}
                className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border-2 sm:h-32 sm:w-32 [@media(max-height:520px)]:h-14 [@media(max-height:520px)]:w-14"
                style={{ borderColor: accent }}
              >
                {useRevealCountdown ? (
                  <span
                    className="font-display text-5xl font-bold sm:text-6xl [@media(max-height:520px)]:text-2xl"
                    style={{ color: accent }}
                  >
                    {revealCountdownNum}
                  </span>
                ) : (
                  <Award
                    className="h-12 w-12 sm:h-14 sm:w-14 [@media(max-height:520px)]:h-7 [@media(max-height:520px)]:w-7"
                    style={{ color: accent }}
                  />
                )}
              </motion.div>

              <div className="space-y-2.5 [@media(max-height:520px)]:space-y-1">
                <p className="text-xs tracking-[0.26em] uppercase text-[#B6B1A6] [@media(max-height:520px)]:text-[10px]">
                  {currentCat.name}
                </p>
                <h2 className="font-display text-[clamp(1.75rem,6.2vw,3.4rem)] font-semibold italic leading-tight text-white text-balance [@media(max-height:520px)]:text-[clamp(1.3rem,4.2vw,2.2rem)]">
                  «PERO SOLO UNO SE LLEVARÁ EL PREMIO...»
                </h2>
                <p className="text-xs text-[#A39E93] sm:text-sm [@media(max-height:520px)]:text-[11px]">
                  {useRevealCountdown && (!hasReadySuspenseNarrator || autoMode)
                    ? 'Redoble de tambores · Abriendo el sobre oficial del ganador'
                    : 'Redoble de tambores · Pulsa «Revelar ganador» para abrir el sobre'}
                </p>
              </div>

              <div>
                <button
                  type="button"
                  onClick={triggerRevealAction}
                  style={{ backgroundColor: accent }}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-7 text-sm font-bold tracking-wide text-[#07080D] uppercase sm:w-auto [@media(max-height:520px)]:min-h-[38px] [@media(max-height:520px)]:w-auto [@media(max-height:520px)]:px-5 [@media(max-height:520px)]:text-xs"
                >
                  <Crown className="h-4 w-4" />
                  REVELAR GANADOR
                </button>
              </div>
            </motion.div>
          )}

          {/* 6. FIRST STEP: GRAND WINNER REVEAL (TOP 1 FIRST!) */}
          {phase === 'winner' && currentCat && (
            <motion.div
              key={`winner-${currentCat.id}-${animKey}`}
              initial={
                effect === 'flip_cards'
                  ? { opacity: 0, rotateY: 90, scale: 0.85 }
                  : effect === 'cinema_zoom'
                    ? { opacity: 0, scale: 1.35 }
                    : { opacity: 0, scale: 0.82 }
              }
              animate={{ opacity: 1, rotateY: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: animSec * 0.65, ease: [0.16, 1, 0.3, 1] }}
              className="relative my-auto w-full max-w-3xl space-y-4 text-center sm:space-y-5 [@media(max-height:520px)]:space-y-2"
            >
              {effect === 'curtains' && (
                <>
                  <motion.div
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: 0.9, ease: 'easeInOut' }}
                    style={{ transformOrigin: 'left center' }}
                    className="pointer-events-none fixed inset-y-0 left-0 z-30 w-1/2 bg-gradient-to-r from-[#3D0712] to-[#7F0E22]"
                  />
                  <motion.div
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: 0.9, ease: 'easeInOut' }}
                    style={{ transformOrigin: 'right center' }}
                    className="pointer-events-none fixed inset-y-0 right-0 z-30 w-1/2 bg-gradient-to-l from-[#3D0712] to-[#7F0E22]"
                  />
                </>
              )}

              {(effect === 'gold_flash' || effect === 'countdown') && (
                <motion.div
                  initial={{ opacity: 0.9, scale: 0.6 }}
                  animate={{ opacity: 0, scale: 1.8 }}
                  transition={{ duration: 1.1 }}
                  style={{ background: `radial-gradient(circle, ${accent} 0%, transparent 70%)` }}
                  className="pointer-events-none absolute inset-0 -z-10"
                />
              )}

              <div className="space-y-1.5 [@media(max-height:520px)]:space-y-0.5">
                <p
                  className="text-xs font-semibold tracking-[0.28em] uppercase [@media(max-height:520px)]:text-[10px]"
                  style={{ color: accent }}
                >
                  {currentCat.isUnanimous
                    ? 'Victoria unánime · 100% de los votos válidos'
                    : currentCat.hasOfficialTie
                      ? '¡Empate Oficial en la Gala!'
                      : '1º Puesto · Ganador Oficial'}
                </p>
                <p className="font-display text-xl text-[#C8C3B8] sm:text-3xl [@media(max-height:520px)]:text-base">
                  {currentCat.name}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 [@media(max-height:520px)]:gap-3">
                {currentCat.winners.map((win) => (
                  <div
                    key={win.name}
                    style={{
                      borderColor: `${accent}88`,
                      boxShadow: `0 0 70px ${accent}2E`,
                    }}
                    className="flex w-full max-w-md flex-col items-center gap-3 rounded-3xl border bg-black/65 px-5 py-5 backdrop-blur-md sm:w-auto sm:min-w-[300px] sm:gap-4 sm:px-10 sm:py-7 [@media(max-height:520px)]:w-auto [@media(max-height:520px)]:max-w-lg [@media(max-height:520px)]:flex-row [@media(max-height:520px)]:gap-4 [@media(max-height:520px)]:rounded-2xl [@media(max-height:520px)]:px-5 [@media(max-height:520px)]:py-3 [@media(max-height:520px)]:text-left"
                  >
                    <div className="relative shrink-0">
                      <AvatarDisplay
                        key={`win-${win.name}-${win.photoUrl || ''}`}
                        name={win.name}
                        photoUrl={win.photoUrl}
                        size="hero"
                        accentColor={accent}
                      />
                      <div
                        style={{ backgroundColor: accent }}
                        className="absolute -top-2 -right-2 flex h-10 w-10 items-center justify-center rounded-full text-[#07080D] shadow-xl sm:h-12 sm:w-12 [@media(max-height:520px)]:h-7 [@media(max-height:520px)]:w-7"
                      >
                        <Crown className="h-5 w-5 sm:h-6 sm:w-6 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:w-3.5" />
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1 [@media(max-height:520px)]:space-y-0.5">
                      <h2 className="w-full break-words font-display text-[clamp(2rem,7vw,4rem)] font-bold leading-[1.05] tracking-tight text-white [@media(max-height:520px)]:text-[clamp(1.5rem,4.5vw,2.5rem)]">
                        {win.name}
                      </h2>

                      <div className="flex flex-wrap items-center justify-center gap-2 font-mono-num text-sm text-[#E2DDD2] sm:text-base [@media(max-height:520px)]:justify-start [@media(max-height:520px)]:text-xs">
                        <span style={{ color: accent }} className="font-semibold">
                          {win.votes} votos
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{win.percentage.toFixed(1)}% del total</span>
                      </div>

                      {currentCat.isUnanimous && (
                        <div className="mt-1 inline-block rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-3 py-1 text-xs font-semibold text-[#F3E5AB] [@media(max-height:520px)]:text-[11px]">
                          Victoria unánime · Sin 2º ni 3º puesto
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {canShowReasons && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.35, duration: 0.45 }}
                  className="mx-auto w-full max-w-2xl space-y-2 pt-1 text-center [@media(max-height:520px)]:space-y-1"
                >
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.2em] uppercase text-[#D4AF37] [@media(max-height:520px)]:text-[10px]">
                    <MessageSquareQuote className="h-3.5 w-3.5" />
                    <span>Motivos anónimos</span>
                  </div>
                  <div
                    className={`grid gap-2 text-left ${
                      currentCat.winnerReasons.length === 1
                        ? 'grid-cols-1'
                        : 'sm:grid-cols-2 [@media(max-height:520px)]:grid-cols-2'
                    }`}
                  >
                    {currentCat.winnerReasons.slice(0, 4).map((reason, rIdx) => (
                      <div
                        key={rIdx}
                        style={{ borderColor: `${accent}45` }}
                        className="rounded-xl border bg-black/55 px-3.5 py-2.5 backdrop-blur-md [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:py-1.5"
                      >
                        <p className="font-display text-sm leading-snug italic text-[#F5F2EB] sm:text-base [@media(max-height:520px)]:text-xs [@media(max-height:520px)]:line-clamp-2">
                          “{reason}”
                        </p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </motion.div>
          )}

          {/* 7. POST-WINNER PODIUM: 2ND & 3RD PLACE WITH VOTES (Shown after winner, narrator stays silent) */}
          {phase === 'runners_up' && currentCat && (
            <motion.div
              key={`runners-${currentCat.id}-${animKey}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: animSec * 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="my-auto w-full max-w-4xl space-y-4 text-center sm:space-y-6 [@media(max-height:520px)]:space-y-2"
            >
              <div className="space-y-1.5 [@media(max-height:520px)]:space-y-0.5">
                <p
                  className="text-xs font-semibold tracking-[0.26em] uppercase [@media(max-height:520px)]:text-[10px]"
                  style={{ color: accent }}
                >
                  Clasificación de la categoría · Podio completo
                </p>
                <h2 className="font-display text-[clamp(1.65rem,5.5vw,3rem)] font-semibold leading-tight text-white text-balance [@media(max-height:520px)]:text-[clamp(1.25rem,3.8vw,2rem)]">
                  {currentCat.name}
                </h2>
                {currentCat.winners.length > 0 && (
                  <div className="mx-auto inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-1 text-xs text-[#F3E5AB] [@media(max-height:520px)]:py-0.5 [@media(max-height:520px)]:text-[11px]">
                    <Crown className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                    <span className="truncate font-semibold">
                      1º {currentCat.winners.map((w) => w.name).join(' & ')}
                    </span>
                    <span className="font-mono-num opacity-85">
                      · {currentCat.winners[0].votes}{' '}
                      {currentCat.winners[0].votes === 1 ? 'voto' : 'votos'} (
                      {currentCat.winners[0].percentage.toFixed(1)}%)
                    </span>
                  </div>
                )}
              </div>

              <div
                className={`grid gap-3 sm:gap-5 [@media(max-height:520px)]:gap-2.5 ${
                  currentCat.secondPlace.length > 0 && currentCat.thirdPlace.length > 0
                    ? 'grid-cols-1 sm:grid-cols-2 [@media(max-height:520px)]:grid-cols-2'
                    : 'mx-auto max-w-xl grid-cols-1'
                }`}
              >
                {currentCat.secondPlace.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1, duration: 0.4 }}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-300/45 bg-black/65 p-4 text-left shadow-xl backdrop-blur-md sm:p-6 [@media(max-height:520px)]:gap-2 [@media(max-height:520px)]:p-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5 [@media(max-height:520px)]:pb-1.5">
                      <div className="inline-flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200/20 text-slate-200 [@media(max-height:520px)]:h-6 [@media(max-height:520px)]:w-6">
                          <Medal className="h-4 w-4 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:w-3.5" />
                        </div>
                        <span className="text-xs font-bold tracking-[0.2em] uppercase text-slate-200 [@media(max-height:520px)]:text-[11px]">
                          2º Puesto
                        </span>
                      </div>
                      {currentCat.secondPlace.length > 1 && (
                        <span className="rounded-md border border-slate-300/40 bg-slate-200/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-200">
                          Empate
                        </span>
                      )}
                    </div>

                    <div className="space-y-3 [@media(max-height:520px)]:space-y-1.5">
                      {currentCat.secondPlace.map((nom) => (
                        <div key={nom.name} className="flex items-center gap-3.5 sm:gap-4 [@media(max-height:520px)]:gap-2.5">
                          <AvatarDisplay
                            key={`p2-${nom.name}-${nom.photoUrl || ''}`}
                            name={nom.name}
                            photoUrl={nom.photoUrl}
                            size="md"
                            accentColor="#CBD5E1"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-display text-2xl font-bold text-white sm:text-3xl [@media(max-height:520px)]:text-lg">
                              {nom.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono-num text-xs text-slate-300 sm:text-sm [@media(max-height:520px)]:text-[11px]">
                              <span className="font-semibold text-white">
                                {nom.votes} {nom.votes === 1 ? 'voto' : 'votos'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{nom.percentage.toFixed(1)}% del total</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                {currentCat.thirdPlace.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.22, duration: 0.4 }}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-[#CD7F32]/50 bg-black/65 p-4 text-left shadow-xl backdrop-blur-md sm:p-6 [@media(max-height:520px)]:gap-2 [@media(max-height:520px)]:p-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5 [@media(max-height:520px)]:pb-1.5">
                      <div className="inline-flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#CD7F32]/20 text-[#E5A96D] [@media(max-height:520px)]:h-6 [@media(max-height:520px)]:w-6">
                          <Medal className="h-4 w-4 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:w-3.5" />
                        </div>
                        <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#E5A96D] [@media(max-height:520px)]:text-[11px]">
                          3º Puesto
                        </span>
                      </div>
                      {currentCat.thirdPlace.length > 1 && (
                        <span className="rounded-md border border-[#CD7F32]/40 bg-[#CD7F32]/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#E5A96D]">
                          Empate
                        </span>
                      )}
                    </div>

                    <div className="space-y-3 [@media(max-height:520px)]:space-y-1.5">
                      {currentCat.thirdPlace.map((nom) => (
                        <div key={nom.name} className="flex items-center gap-3.5 sm:gap-4 [@media(max-height:520px)]:gap-2.5">
                          <AvatarDisplay
                            key={`p3-${nom.name}-${nom.photoUrl || ''}`}
                            name={nom.name}
                            photoUrl={nom.photoUrl}
                            size="md"
                            accentColor="#CD7F32"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-display text-2xl font-bold text-white sm:text-3xl [@media(max-height:520px)]:text-lg">
                              {nom.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono-num text-xs text-[#D6C7B6] sm:text-sm [@media(max-height:520px)]:text-[11px]">
                              <span className="font-semibold text-white">
                                {nom.votes} {nom.votes === 1 ? 'voto' : 'votos'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{nom.percentage.toFixed(1)}% del total</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </div>
            </motion.div>
          )}

          {/* 10. FINALE SUMMARY */}
          {phase === 'finale' && (
            <motion.div
              key="finale"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="my-auto w-full max-w-5xl space-y-5 text-center sm:space-y-7 [@media(max-height:520px)]:space-y-2.5"
            >
              <div className="space-y-1.5 [@media(max-height:520px)]:space-y-0.5">
                <p
                  className="text-xs font-semibold tracking-[0.26em] uppercase [@media(max-height:520px)]:text-[10px]"
                  style={{ color: accent }}
                >
                  Ceremonia finalizada
                </p>
                <h2 className="font-display text-[clamp(1.85rem,6vw,3.5rem)] font-semibold leading-tight text-white [@media(max-height:520px)]:text-[clamp(1.3rem,4vw,2rem)]">
                  Cuadro de Honor · {currentGala?.name}
                </h2>
              </div>

              <div className="grid gap-3 text-left sm:grid-cols-2 lg:grid-cols-3 [@media(max-height:520px)]:grid-cols-2 [@media(max-height:520px)]:gap-2 sm:[@media(max-height:520px)]:grid-cols-3">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="space-y-2 rounded-xl border border-white/15 bg-black/55 p-4 backdrop-blur-sm [@media(max-height:520px)]:space-y-1 [@media(max-height:520px)]:p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-medium [@media(max-height:520px)]:text-[11px]" style={{ color: accent }}>
                        {cat.name}
                      </p>
                      {cat.isUnanimous && (
                        <span className="shrink-0 font-mono-num text-[10px] text-[#F3E5AB]">
                          Unánime
                        </span>
                      )}
                    </div>
                    {cat.winners.map((w) => (
                      <div key={w.name} className="flex items-center gap-3 [@media(max-height:520px)]:gap-2">
                        <AvatarDisplay
                          key={`fin-${w.name}-${w.photoUrl || ''}`}
                          name={w.name}
                          photoUrl={w.photoUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-display text-xl font-semibold text-white [@media(max-height:520px)]:text-base">
                            {w.name}
                          </p>
                          <p className="font-mono-num text-xs text-[#A39E93] [@media(max-height:520px)]:text-[11px]">
                            {w.votes} votos ({w.percentage.toFixed(1)}%)
                          </p>
                        </div>
                      </div>
                    ))}
                    {hasRunnersUpForCategory(cat) && (
                      <div className="space-y-0.5 border-t border-white/10 pt-2 font-mono-num text-[11px] text-[#A39E93] [@media(max-height:520px)]:pt-1 [@media(max-height:520px)]:text-[10px]">
                        {cat.secondPlace.length > 0 && (
                          <p className="truncate">
                            <span className="text-slate-300">2º:</span>{' '}
                            {cat.secondPlace.map((p) => `${p.name} (${p.votes})`).join(', ')}
                          </p>
                        )}
                        {cat.thirdPlace.length > 0 && (
                          <p className="truncate">
                            <span className="text-[#E5A96D]">3º:</span>{' '}
                            {cat.thirdPlace.map((p) => `${p.name} (${p.votes})`).join(', ')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* BOTTOM CONTROLS: Fullscreen shows ONLY bottom-left back arrow & bottom-right next arrow */}
      {isFullScreenView ? (
        <div className="pointer-events-none relative z-30 flex shrink-0 items-center justify-between px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-7 [@media(max-height:520px)]:px-4 [@media(max-height:520px)]:pt-1 [@media(max-height:520px)]:pb-2.5">
          <button
            type="button"
            onClick={prevStep}
            disabled={phase === 'welcome'}
            aria-label="Volver atrás"
            title="Volver atrás (←)"
            className="pointer-events-auto inline-flex h-13 w-13 items-center justify-center rounded-2xl border border-white/20 bg-black/55 text-[#F5F2EB] shadow-lg backdrop-blur-md transition-all hover:bg-white/15 active:scale-95 disabled:pointer-events-none disabled:opacity-25 sm:h-14 sm:w-14 [@media(max-height:520px)]:h-11 [@media(max-height:520px)]:w-11"
          >
            <ChevronLeft className="h-7 w-7 [@media(max-height:520px)]:h-6 [@media(max-height:520px)]:w-6" />
          </button>

          <button
            type="button"
            onClick={advanceStep}
            disabled={phase === 'finale'}
            aria-label="Continuar a lo siguiente"
            title="Continuar a lo siguiente (→)"
            style={{ backgroundColor: accent }}
            className="pointer-events-auto inline-flex h-13 w-13 items-center justify-center rounded-2xl text-[#07080D] shadow-xl transition-all hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-25 sm:h-14 sm:w-14 [@media(max-height:520px)]:h-11 [@media(max-height:520px)]:w-11"
          >
            <ChevronRight className="h-7 w-7 [@media(max-height:520px)]:h-6 [@media(max-height:520px)]:w-6" />
          </button>
        </div>
      ) : (
        /* FIXED BOTTOM TOUCH-FRIENDLY PRESENTATION DOCK (Collapses to 1 compact row on landscape mobile) */
        <div className="relative z-30 shrink-0 border-t border-white/15 bg-black/90 px-3 py-2.5 backdrop-blur-md pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:py-1.5">
          <div className="mx-auto flex max-w-6xl flex-col gap-2">
            <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-between [@media(max-height:520px)]:flex [@media(max-height:520px)]:flex-nowrap [@media(max-height:520px)]:items-center [@media(max-height:520px)]:justify-between [@media(max-height:520px)]:gap-1.5">
              {/* Primary Tactile Row: ANTERIOR · REVELAR GANADOR · SIGUIENTE */}
              <div className="col-span-3 grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:gap-2 [@media(max-height:520px)]:flex [@media(max-height:520px)]:items-center [@media(max-height:520px)]:gap-1.5">
                <button
                  type="button"
                  onClick={prevStep}
                  disabled={phase === 'welcome'}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-white/20 bg-white/5 px-2 text-[11px] font-bold tracking-wide text-[#F5F2EB] uppercase whitespace-nowrap hover:bg-white/10 disabled:opacity-35 sm:px-4 sm:text-xs [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:rounded-lg [@media(max-height:520px)]:px-2.5"
                >
                  <ChevronLeft className="h-4 w-4 shrink-0" />
                  <span>ANTERIOR</span>
                </button>

                <button
                  type="button"
                  onClick={triggerRevealAction}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/20 px-2 text-[11px] font-bold tracking-wide text-[#F3E5AB] uppercase whitespace-nowrap hover:bg-[#D4AF37]/30 sm:px-4 sm:text-xs [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:rounded-lg [@media(max-height:520px)]:px-2.5"
                >
                  <Crown className="h-4 w-4 shrink-0" />
                  <span>
                    REVELAR<span className="hidden min-[440px]:inline [@media(max-height:520px)]:hidden"> GANADOR</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={advanceStep}
                  style={{ backgroundColor: accent }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-2 text-[11px] font-bold tracking-wide text-[#07080D] uppercase whitespace-nowrap hover:opacity-90 sm:px-5 sm:text-xs [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:rounded-lg [@media(max-height:520px)]:px-2.5"
                >
                  <span>SIGUIENTE</span>
                  <ChevronRight className="h-4 w-4 shrink-0" />
                </button>
              </div>

              {/* Secondary Tactile Controls */}
              <div className="col-span-3 flex flex-wrap items-center justify-between gap-1.5 sm:justify-end [@media(max-height:520px)]:flex-nowrap [@media(max-height:520px)]:gap-1">
                <button
                  type="button"
                  onClick={replayAnimation}
                  title="Repetir animación (R)"
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 px-2.5 text-[11px] font-semibold tracking-wide text-[#E2DDD2] uppercase whitespace-nowrap hover:bg-white/10 sm:flex-none [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:px-2"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden md:inline [@media(max-height:520px)]:hidden">REPETIR ANIMACIÓN</span>
                  <span className="md:hidden [@media(max-height:520px)]:hidden">REPETIR</span>
                </button>

                <button
                  type="button"
                  onClick={handleSkipAction}
                  title="Saltar paso o ir a la siguiente categoría"
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 px-2.5 text-[11px] font-semibold tracking-wide text-[#E2DDD2] uppercase whitespace-nowrap hover:bg-white/10 sm:flex-none [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:px-2"
                >
                  <SkipForward className="h-3.5 w-3.5 shrink-0" />
                  <span className="[@media(max-height:520px)]:hidden">SALTAR</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  title="Pausar / Reanudar (P)"
                  className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold tracking-wide uppercase whitespace-nowrap sm:flex-none [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:px-2 ${
                    paused
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                      : 'border-white/15 text-[#E2DDD2] hover:bg-white/10'
                  }`}
                >
                  {paused ? (
                    <Play className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Pause className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="[@media(max-height:520px)]:hidden">{paused ? 'REANUDAR' : 'PAUSAR'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  title="Pantalla completa (F)"
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 px-2.5 text-[11px] font-semibold tracking-wide text-[#E2DDD2] uppercase whitespace-nowrap hover:bg-white/10 sm:flex-none [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:px-2"
                >
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden lg:inline [@media(max-height:520px)]:hidden">PANTALLA COMPLETA</span>
                  <span className="lg:hidden [@media(max-height:520px)]:hidden">PANTALLA</span>
                </button>

                <button
                  type="button"
                  onClick={() => setUseRevealCountdown((c) => !c)}
                  title="Cuenta atrás opcional antes de revelar al ganador"
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium [@media(max-height:520px)]:hidden ${
                    useRevealCountdown
                      ? 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F3E5AB]'
                      : 'border-white/15 text-[#8E897E]'
                  }`}
                >
                  <Timer className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">3·2·1</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutoMode((a) => !a)}
                  title="Avance automático"
                  className={`hidden min-h-[42px] items-center gap-1 rounded-lg border px-2.5 text-[11px] sm:inline-flex [@media(max-height:520px)]:hidden ${
                    autoMode
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F3E5AB]'
                      : 'border-white/15 text-[#B6B1A6]'
                  }`}
                >
                  {autoMode ? 'Auto ON' : 'Manual'}
                </button>

                {autoMode && (
                  <select
                    value={autoDelaySec}
                    onChange={(e) => setAutoDelaySec(Number(e.target.value))}
                    aria-label="Velocidad automática"
                    className="hidden min-h-[42px] rounded-lg border border-white/15 bg-black/70 px-2 font-mono-num text-xs text-white sm:block [@media(max-height:520px)]:hidden"
                  >
                    <option value={2}>2s</option>
                    <option value={4}>4s</option>
                    <option value={6}>6s</option>
                    <option value={9}>9s</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const next = !narratorOn;
                    setNarratorOn(next);
                    narratorOnRef.current = next;
                    galaAudio.updateMixerSettings({ narratorEnabled: next });
                    if (!next) {
                      narrationRunRef.current++;
                      galaAudio.stopSpeech();
                      setSyncedNomineeCount(undefined);
                      setActiveSpotlightIdx(null);
                    } else if (
                      ['category_intro', 'nominees', 'suspense', 'winner'].includes(phase) &&
                      currentCat
                    ) {
                      unpauseAndUnlock();
                      void runPhaseNarration(phase, currentCat);
                    }
                  }}
                  title="Activar o silenciar presentador IA"
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:px-2 ${
                    narratorOn
                      ? 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F3E5AB]'
                      : 'border-white/10 text-[#6E6A61]'
                  }`}
                >
                  {narratorOn ? (
                    <Mic className={`h-4 w-4 ${narratorSpeaking ? 'animate-pulse text-[#D4AF37]' : ''}`} />
                  ) : (
                    <MicOff className="h-4 w-4" />
                  )}
                </button>

                {narratorSpeaking && (
                  <button
                    type="button"
                    onClick={skipVoiceIntervention}
                    title="Saltar intervención actual del narrador"
                    className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 text-[10px] font-bold uppercase text-amber-200 hover:bg-amber-500/25 [@media(max-height:520px)]:min-h-[34px]"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Callar voz</span>
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setShowJumpMenu(false);
                      setShowAudioPopover((v) => !v);
                    }}
                    title="Mezclador de audio y acústica de sala"
                    className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-white/15 px-2.5 text-xs text-[#E2DDD2] hover:bg-white/10 [@media(max-height:520px)]:hidden"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>

                  {showAudioPopover && (
                    <div className="absolute right-0 bottom-12 z-40 w-72 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-white/15 bg-[#0D0F18] p-4 text-xs shadow-2xl">
                      <div className="flex items-center justify-between border-b border-white/10 pb-2">
                        <span className="font-semibold text-[#F5F2EB]">Mezclador en Directo</span>
                        <button
                          type="button"
                          onClick={() => setShowAudioPopover(false)}
                          className="text-[#A39E93] hover:text-white"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div>
                        <div className="flex justify-between text-[#B6B1A6]">
                          <span>Volumen narrador</span>
                          <span className="font-mono-num">{Math.round(narratorVol * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={narratorVol}
                          onChange={(e) => setNarratorVol(Number(e.target.value))}
                          className="mt-1 w-full accent-[#D4AF37]"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[#B6B1A6]">
                          <span>Volumen música</span>
                          <span className="font-mono-num">{Math.round(musicVol * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={musicVol}
                          onChange={(e) => setMusicVol(Number(e.target.value))}
                          className="mt-1 w-full accent-[#D4AF37]"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[#B6B1A6]">
                          <span>Volumen efectos / tambores</span>
                          <span className="font-mono-num">{Math.round(sfxVol * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={sfxVol}
                          onChange={(e) => setSfxVol(Number(e.target.value))}
                          className="mt-1 w-full accent-[#D4AF37]"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[#B6B1A6]">
                          <span>Velocidad voz</span>
                          <span className="font-mono-num">{narSpeed.toFixed(2)}x</span>
                        </div>
                        <input
                          type="range"
                          min={0.85}
                          max={1.2}
                          step={0.05}
                          value={narSpeed}
                          onChange={(e) => setNarSpeed(Number(e.target.value))}
                          className="mt-1 w-full accent-[#D4AF37]"
                        />
                      </div>

                      <label className="flex cursor-pointer items-center justify-between text-[#E2DDD2]">
                        <span>Megafonía / Sala PA</span>
                        <input
                          type="checkbox"
                          checked={paEffectOn}
                          onChange={(e) => setPaEffectOn(e.target.checked)}
                          className="h-4 w-4 accent-[#D4AF37]"
                        />
                      </label>

                      <div>
                        <div className="flex justify-between text-[#B6B1A6]">
                          <span>Reverberación ambiental</span>
                          <span className="font-mono-num">{Math.round(reverbAmt * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={0.85}
                          step={0.05}
                          value={reverbAmt}
                          disabled={!paEffectOn}
                          onChange={(e) => setReverbAmt(Number(e.target.value))}
                          className="mt-1 w-full accent-[#D4AF37] disabled:opacity-40"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMusicOn((m) => !m)}
                  title="Música (M)"
                  className={`inline-flex min-h-[42px] items-center justify-center rounded-lg border px-2.5 text-xs [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:px-2 ${
                    musicOn ? 'border-white/15 text-[#D4AF37]' : 'border-white/10 text-[#6E6A61]'
                  }`}
                >
                  <Music className="h-4 w-4 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setSfxOn((s) => !s)}
                  title="Efectos y tambores"
                  className={`inline-flex min-h-[42px] items-center justify-center rounded-lg border px-2.5 text-xs [@media(max-height:520px)]:hidden ${
                    sfxOn ? 'border-white/15 text-[#E2DDD2]' : 'border-white/10 text-[#6E6A61]'
                  }`}
                >
                  {sfxOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    unpauseAndUnlock();
                    galaAudio.stopSpeech();
                    setSyncedNomineeCount(undefined);
                    setActiveSpotlightIdx(null);
                    setPhase('welcome');
                    setCatIndex(0);
                    setNomineePage(0);
                  }}
                  title="Volver al inicio de la gala"
                  className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-white/15 px-2.5 text-xs text-[#E2DDD2] hover:bg-white/10 [@media(max-height:520px)]:hidden"
                >
                  <Home className="h-4 w-4" />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAudioPopover(false);
                      setShowJumpMenu((s) => !s);
                    }}
                    title="Ir a una categoría"
                    className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-white/15 px-2.5 text-xs text-[#E2DDD2] hover:bg-white/10 [@media(max-height:520px)]:min-h-[34px] [@media(max-height:520px)]:px-2"
                  >
                    <List className="h-4 w-4 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:w-3.5" />
                  </button>

                  {showJumpMenu && (
                    <div className="absolute right-0 bottom-12 z-40 max-h-56 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-white/15 bg-[#0D0F18] p-2 shadow-2xl [@media(max-height:520px)]:bottom-10 [@media(max-height:520px)]:max-h-44">
                      {categories.map((c, idx) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            unpauseAndUnlock();
                            setCatIndex(idx);
                            setNomineePage(0);
                            setPhase('category_intro');
                            setShowJumpMenu(false);
                          }}
                          className={`flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                            idx === catIndex
                              ? 'bg-[#D4AF37]/20 text-[#F3E5AB]'
                              : 'text-[#E2DDD2] hover:bg-white/5'
                          }`}
                        >
                          <span className="truncate">{c.name}</span>
                          <span className="font-mono-num text-[10px] opacity-70">{idx + 1}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
