import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  Music,
  Play,
  Radio,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Volume2,
  Wand2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { galaAudio } from '../lib/audio';
import type {
  GalaSummary,
  NarratorBundleResponse,
  NarratorCategoryScript,
  NarratorMode,
  NarratorVoiceId,
} from '../types/gala';

interface NarratorStudioPanelProps {
  activeGala: GalaSummary;
  onRefreshGala: (galaId?: string) => Promise<void>;
  compact?: boolean;
}

const VOICE_OPTIONS: { id: NarratorVoiceId; label: string; hint: string }[] = [
  {
    id: 'male_charon',
    label: 'Presentador Clásico (Hombre · Castellano)',
    hint: 'Timbre cálido, ligeramente grave y sereno de ceremonia',
  },
  {
    id: 'male_fenrir',
    label: 'Presentador Dinámico (Hombre · Castellano)',
    hint: 'Voz firme, cercana y con energía natural de escenario',
  },
  {
    id: 'female_kore',
    label: 'Presentadora Estelar (Mujer · Castellano)',
    hint: 'Voz cálida, elegante y con presencia de auditorio',
  },
  {
    id: 'female_zephyr',
    label: 'Presentadora Cercana (Mujer · Castellano)',
    hint: 'Tono luminoso, expresivo y muy natural',
  },
];

export function NarratorStudioPanel({
  activeGala,
  onRefreshGala,
  compact = false,
}: NarratorStudioPanelProps) {
  const [narratorEnabled, setNarratorEnabled] = useState(activeGala.narratorEnabled);
  const [narratorVoice, setNarratorVoice] = useState<NarratorVoiceId>(activeGala.narratorVoice);
  const [narratorMode, setNarratorMode] = useState<NarratorMode>(activeGala.narratorMode);
  const [narratorVolume, setNarratorVolume] = useState(activeGala.narratorVolume);
  const [musicVolume, setMusicVolume] = useState(activeGala.musicVolume);
  const [sfxVolume, setSfxVolume] = useState(activeGala.sfxVolume);
  const [narratorSpeed, setNarratorSpeed] = useState(activeGala.narratorSpeed);
  const [paEffectEnabled, setPaEffectEnabled] = useState(activeGala.paEffectEnabled);
  const [reverbLevel, setReverbLevel] = useState(activeGala.reverbLevel);

  const [bundle, setBundle] = useState<NarratorBundleResponse | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);
  const [generatingScripts, setGeneratingScripts] = useState(false);
  const [preparingAudio, setPreparingAudio] = useState(false);
  const [retryingClipKey, setRetryingClipKey] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const [testingSample, setTestingSample] = useState(false);
  const [playingSample, setPlayingSample] = useState(false);
  const [sampleStepLabel, setSampleStepLabel] = useState('');

  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);
  const [revealWinnerSpoilers, setRevealWinnerSpoilers] = useState(false);
  const [editingScripts, setEditingScripts] = useState<Record<string, NarratorCategoryScript>>({});
  const [savingCatId, setSavingCatId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    setNarratorEnabled(activeGala.narratorEnabled);
    setNarratorVoice(activeGala.narratorVoice);
    setNarratorMode(activeGala.narratorMode);
    setNarratorVolume(activeGala.narratorVolume);
    setMusicVolume(activeGala.musicVolume);
    setSfxVolume(activeGala.sfxVolume);
    setNarratorSpeed(activeGala.narratorSpeed);
    setPaEffectEnabled(activeGala.paEffectEnabled);
    setReverbLevel(activeGala.reverbLevel);
  }, [activeGala]);

  // Apply live audio settings directly to Web Audio engine so test button reflects slider tweaks immediately
  useEffect(() => {
    galaAudio.updateMixerSettings({
      narratorEnabled,
      narratorVolume,
      musicVolume,
      sfxVolume,
      narratorSpeed,
      paEffectEnabled,
      reverbLevel,
    });
  }, [
    narratorEnabled,
    narratorVolume,
    musicVolume,
    sfxVolume,
    narratorSpeed,
    paEffectEnabled,
    reverbLevel,
  ]);

  const loadBundle = useCallback(async () => {
    setLoadingBundle(true);
    try {
      const data = await apiRequest<NarratorBundleResponse>(`/api/galas/${activeGala.id}/narrator`);
      setBundle(data);
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo cargar el estado del narrador.',
      });
    } finally {
      setLoadingBundle(false);
    }
  }, [activeGala.id]);

  useEffect(() => {
    void loadBundle();
  }, [loadBundle]);

  const persistAudioSettings = async (override?: Partial<{
    narratorEnabled: boolean;
    narratorVoice: NarratorVoiceId;
    narratorMode: NarratorMode;
    narratorVolume: number;
    musicVolume: number;
    sfxVolume: number;
    narratorSpeed: number;
    paEffectEnabled: boolean;
    reverbLevel: number;
  }>) => {
    setSavingConfig(true);
    setStatusMessage(null);
    try {
      await apiRequest(`/api/galas/${activeGala.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          narratorEnabled,
          narratorVoice,
          narratorMode,
          narratorVolume,
          musicVolume,
          sfxVolume,
          narratorSpeed,
          paEffectEnabled,
          reverbLevel,
          ...override,
        }),
      });
      await onRefreshGala(activeGala.id);
      await loadBundle();
      setStatusMessage({ type: 'ok', text: 'Ajustes de voz y acústica guardados.' });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al guardar ajustes del narrador.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleListenPresenterSample = async () => {
    if (playingSample) {
      galaAudio.stopSpeech();
      galaAudio.stopMusic();
      setPlayingSample(false);
      setSampleStepLabel('');
      return;
    }

    setTestingSample(true);
    setStatusMessage(null);
    try {
      await galaAudio.unlockAudio();
      const sample = await apiRequest<{
        voiceId: NarratorVoiceId;
        categoryName: string;
        clips: { phase: string; label: string; text: string; audioUrl: string }[];
      }>('/api/narrator/sample-test', {
        method: 'POST',
        body: JSON.stringify({ voiceId: narratorVoice }),
      });

      setTestingSample(false);
      setPlayingSample(true);
      galaAudio.setMusicEnabled(true);
      galaAudio.updateMixerSettings({
        narratorEnabled: true,
        narratorVolume,
        musicVolume,
        sfxVolume,
        narratorSpeed,
        paEffectEnabled,
        reverbLevel,
      });

      galaAudio.playIntroTheme(activeGala.introMusic);

      const completed = await galaAudio.playSpeechSequence(
        sample.clips.map((clip) => ({
          url: clip.audioUrl,
          pauseAfterMs: clip.phase === 'suspense' ? 750 : 480,
          onStart: () => {
            setSampleStepLabel(`${clip.label}: "${clip.text}"`);
            if (clip.phase === 'suspense') {
              galaAudio.playSuspenseTheme(activeGala.suspenseMusic);
              galaAudio.playDrumroll(1.3);
            } else if (clip.phase === 'winner') {
              galaAudio.playVictoryFanfare(activeGala.victoryMusic);
            }
          },
        }))
      );

      if (completed) {
        window.setTimeout(() => {
          galaAudio.stopMusic();
          setPlayingSample(false);
          setSampleStepLabel('');
        }, 1200);
      } else {
        galaAudio.stopMusic();
        setPlayingSample(false);
        setSampleStepLabel('');
      }
    } catch (err) {
      galaAudio.stopMusic();
      setTestingSample(false);
      setPlayingSample(false);
      setSampleStepLabel('');
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo reproducir la prueba.',
      });
    }
  };

  const handleGenerateScripts = async (forceRegenerate = false, categoryId?: string) => {
    setGeneratingScripts(true);
    setStatusMessage(null);
    try {
      const next = await apiRequest<NarratorBundleResponse>(
        `/api/galas/${activeGala.id}/narrator/generate-scripts`,
        {
          method: 'POST',
          body: JSON.stringify({ forceRegenerate, categoryId }),
        }
      );
      setBundle(next);
      setEditingScripts({});
      setStatusMessage({
        type: 'ok',
        text: categoryId
          ? 'Guion regenerado para la categoría seleccionada.'
          : 'Guiones de gala generados con IA sobre los datos reales.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudieron generar los guiones.',
      });
    } finally {
      setGeneratingScripts(false);
    }
  };

  const handlePrepareAllAudio = async (forceRegenerate = false) => {
    setPreparingAudio(true);
    setStatusMessage(null);
    try {
      await apiRequest(`/api/galas/${activeGala.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          narratorEnabled,
          narratorVoice,
          narratorMode,
          narratorVolume,
          musicVolume,
          sfxVolume,
          narratorSpeed,
          paEffectEnabled,
          reverbLevel,
        }),
      });
      const next = await apiRequest<NarratorBundleResponse>(
        `/api/galas/${activeGala.id}/narrator/prepare-audio`,
        {
          method: 'POST',
          body: JSON.stringify({ voiceId: narratorVoice, forceRegenerate }),
        }
      );
      setBundle(next);
      await onRefreshGala(activeGala.id);
      if (next.summary.errorClips > 0) {
        setStatusMessage({
          type: 'err',
          text: `${next.summary.readyClips}/${next.summary.totalClips} audios listos. Hay ${next.summary.errorClips} clips con error que puedes reintentar abajo.`,
        });
      } else {
        setStatusMessage({
          type: 'ok',
          text: `¡Audio preparado! ${next.summary.readyClips}/${next.summary.totalClips} locuciones listas y guardadas para la gala en directo.`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo preparar el audio de la gala.',
      });
    } finally {
      setPreparingAudio(false);
    }
  };

  const handleRetryClip = async (categoryId: string, clipKey: string) => {
    const key = `${categoryId}::${clipKey}`;
    setRetryingClipKey(key);
    setStatusMessage(null);
    try {
      const next = await apiRequest<NarratorBundleResponse>(
        `/api/galas/${activeGala.id}/narrator/prepare-clip`,
        {
          method: 'POST',
          body: JSON.stringify({ categoryId, clipKey, voiceId: narratorVoice }),
        }
      );
      setBundle(next);
      setStatusMessage({ type: 'ok', text: 'Intervención regenerada correctamente.' });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo regenerar esa intervención.',
      });
    } finally {
      setRetryingClipKey(null);
    }
  };

  const getEditableScript = (s: NarratorCategoryScript): NarratorCategoryScript =>
    editingScripts[s.categoryId] || s;

  const updateEditableField = (
    script: NarratorCategoryScript,
    patch: Partial<NarratorCategoryScript>
  ) => {
    const current = getEditableScript(script);
    setEditingScripts((prev) => ({
      ...prev,
      [script.categoryId]: { ...current, ...patch },
    }));
  };

  const handleSaveManualScript = async (categoryId: string) => {
    const draft = editingScripts[categoryId];
    if (!draft) return;
    setSavingCatId(categoryId);
    setStatusMessage(null);
    try {
      const next = await apiRequest<NarratorBundleResponse>(
        `/api/galas/${activeGala.id}/narrator/scripts/${categoryId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            introText: draft.introText,
            nomineesLeadText: draft.nomineesLeadText,
            nomineeLines: draft.nomineeLines,
            nomineesOutroText: draft.nomineesOutroText,
            suspenseText: draft.suspenseText,
            winnerText: draft.winnerText,
            reasonsText: draft.reasonsText,
            closingText: draft.closingText,
          }),
        }
      );
      setBundle(next);
      setEditingScripts((prev) => {
        const clone = { ...prev };
        delete clone[categoryId];
        return clone;
      });
      setStatusMessage({
        type: 'ok',
        text: 'Guion actualizado. Pulsa «PREPARAR AUDIO DE LA GALA» para regenerar solo las frases modificadas.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo guardar el guion.',
      });
    } finally {
      setSavingCatId(null);
    }
  };

  const readyCount = bundle?.summary.readyClips ?? 0;
  const totalCount = bundle?.summary.totalClips ?? 0;
  const pendingCount = bundle?.summary.pendingClips ?? 0;
  const errorCount = bundle?.summary.errorClips ?? 0;

  return (
    <section
      className={`space-y-6 rounded-xl border border-[#D4AF37]/30 bg-[#0D0F18] ${
        compact ? 'p-4 sm:p-5' : 'p-5 sm:p-8'
      }`}
    >
      {/* Header + Main Action Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 lg:flex-row lg:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-[#D4AF37]">
            <Mic className="h-4 w-4" />
            <span>Presentador de Gala IA y Acústica de Sala</span>
          </div>
          <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
            Narrador Profesional y Megafonía de Ceremonia
          </h2>
          <p className="text-xs leading-relaxed text-[#A39E93] sm:text-sm">
            Voz humana en español de España sincronizada con cada nominado y efecto acústico realista
            de altavoces de sala. Pre-genera los audios antes de empezar para evitar esperas en
            directo.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            disabled={testingSample}
            onClick={() => void handleListenPresenterSample()}
            className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold tracking-wide uppercase transition-all ${
              playingSample
                ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                : 'border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F3E5AB] hover:bg-[#D4AF37]/25'
            }`}
          >
            {testingSample ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : playingSample ? (
              <Square className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            <span>
              {testingSample
                ? 'Preparando prueba...'
                : playingSample
                  ? 'Detener prueba'
                  : 'ESCUCHAR PRUEBA DE PRESENTADOR'}
            </span>
          </button>

          <button
            type="button"
            disabled={preparingAudio}
            onClick={() => void handlePrepareAllAudio(false)}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-5 py-2.5 text-xs font-bold tracking-wide text-[#07080D] uppercase shadow-lg shadow-[#D4AF37]/20 hover:bg-[#E2C25B] disabled:opacity-50"
          >
            {preparingAudio ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>
              {preparingAudio ? 'Generando audios...' : 'PREPARAR AUDIO DE LA GALA'}
            </span>
          </button>
        </div>
      </div>

      {/* Live Sample Subtitles */}
      {playingSample && sampleStepLabel && (
        <div className="flex items-center gap-3 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-3 text-xs text-[#F5F2EB]">
          <Radio className="h-4 w-4 shrink-0 animate-pulse text-[#D4AF37]" />
          <p className="leading-snug">{sampleStepLabel}</p>
        </div>
      )}

      {statusMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${
            statusMessage.type === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Voice, Mode, Mixers & PA Acoustics Grid */}
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {/* Enable & Mode */}
        <div className="space-y-3 rounded-xl border border-white/10 bg-[#07080D] p-4">
          <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-3 text-sm font-medium text-[#F5F2EB]">
            <span>Activar presentador con voz</span>
            <input
              type="checkbox"
              checked={narratorEnabled}
              onChange={(e) => {
                const v = e.target.checked;
                setNarratorEnabled(v);
                void persistAudioSettings({ narratorEnabled: v });
              }}
              className="h-4 w-4 accent-[#D4AF37]"
            />
          </label>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B6B1A6]">
              Modo de narración en ceremonia
            </label>
            <select
              value={narratorMode}
              onChange={(e) => {
                const val = e.target.value as NarratorMode;
                setNarratorMode(val);
                void persistAudioSettings({ narratorMode: val });
              }}
              className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#0D0F18] px-3 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            >
              <option value="manual">Manual · El organizador pulsa Revelar / Siguiente</option>
              <option value="auto">Automático · Avanza al terminar cada locución</option>
            </select>
          </div>

          <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-3 pt-1 text-xs font-medium text-[#E2DDD2]">
            <span>Efecto megafonía / altavoces de sala</span>
            <input
              type="checkbox"
              checked={paEffectEnabled}
              onChange={(e) => {
                const v = e.target.checked;
                setPaEffectEnabled(v);
                void persistAudioSettings({ paEffectEnabled: v });
              }}
              className="h-4 w-4 accent-[#D4AF37]"
            />
          </label>
        </div>

        {/* Voice Identity */}
        <div className="space-y-3 rounded-xl border border-white/10 bg-[#07080D] p-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B6B1A6]">
              Voz del presentador (misma identidad en toda la gala)
            </label>
            <select
              value={narratorVoice}
              onChange={(e) => {
                const val = e.target.value as NarratorVoiceId;
                setNarratorVoice(val);
                void persistAudioSettings({ narratorVoice: val });
              }}
              className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#0D0F18] px-3 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[11px] leading-relaxed text-[#A39E93]">
            {VOICE_OPTIONS.find((v) => v.id === narratorVoice)?.hint}
          </p>
          <div>
            <div className="flex items-center justify-between text-xs text-[#B6B1A6]">
              <span>Velocidad de locución</span>
              <span className="font-mono-num text-[#D4AF37]">{narratorSpeed.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.85}
              max={1.2}
              step={0.05}
              value={narratorSpeed}
              onChange={(e) => setNarratorSpeed(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#D4AF37]"
            />
          </div>
        </div>

        {/* Audio Mixers & Reverb */}
        <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#07080D] p-4 md:col-span-2 lg:col-span-1">
          <div>
            <div className="flex items-center justify-between text-xs text-[#B6B1A6]">
              <span className="inline-flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5 text-[#D4AF37]" /> Volumen narrador
              </span>
              <span className="font-mono-num">{Math.round(narratorVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={narratorVolume}
              onChange={(e) => setNarratorVolume(Number(e.target.value))}
              className="mt-1 w-full accent-[#D4AF37]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-[#B6B1A6]">
              <span className="inline-flex items-center gap-1.5">
                <Music className="h-3.5 w-3.5 text-[#D4AF37]" /> Volumen música (auto-ducking)
              </span>
              <span className="font-mono-num">{Math.round(musicVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={musicVolume}
              onChange={(e) => setMusicVolume(Number(e.target.value))}
              className="mt-1 w-full accent-[#D4AF37]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-0.5">
            <div>
              <div className="flex items-center justify-between text-[11px] text-[#B6B1A6]">
                <span>Efectos / SFX</span>
                <span className="font-mono-num">{Math.round(sfxVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sfxVolume}
                onChange={(e) => setSfxVolume(Number(e.target.value))}
                className="mt-1 w-full accent-[#D4AF37]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-[#B6B1A6]">
                <span>Reverb sala</span>
                <span className="font-mono-num">{Math.round(reverbLevel * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                value={reverbLevel}
                disabled={!paEffectEnabled}
                onChange={(e) => setReverbLevel(Number(e.target.value))}
                className="mt-1 w-full accent-[#D4AF37] disabled:opacity-40"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={savingConfig}
            onClick={() => void persistAudioSettings()}
            className="mt-1 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-[#F5F2EB] hover:bg-white/10 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5 text-[#D4AF37]" />
            {savingConfig ? 'Guardando niveles...' : 'Guardar niveles de audio'}
          </button>
        </div>
      </div>

      {/* Audio Readiness & AI Scripts Toolbar */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-[#07080D] p-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#F5F2EB]">
            {loadingBundle ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
            ) : errorCount > 0 ? (
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            ) : totalCount > 0 && readyCount === totalCount ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <Radio className="h-4 w-4 text-[#D4AF37]" />
            )}
            <span>
              Estado de audios pre-generados: {readyCount} de {totalCount} clips listos
            </span>
            {pendingCount > 0 && (
              <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono-num text-[11px] text-amber-200">
                {pendingCount} por preparar
              </span>
            )}
            {errorCount > 0 && (
              <span className="rounded bg-rose-500/15 px-2 py-0.5 font-mono-num text-[11px] text-rose-200">
                {errorCount} con error
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#A39E93]">
            {bundle && !bundle.canRevealWinners
              ? 'Las votaciones siguen abiertas: puedes preparar intros y nominados. Al cerrar votaciones se desbloquearán las frases de ganador.'
              : 'Se reutilizan automáticamente los audios que no han cambiado; solo se regenera lo modificado.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generatingScripts}
            onClick={() => void handleGenerateScripts(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 text-xs font-semibold text-[#E2DDD2] hover:bg-white/10 disabled:opacity-50"
          >
            {generatingScripts ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5 text-[#D4AF37]" />
            )}
            <span>{generatingScripts ? 'Redactando...' : 'Regenerar guiones IA'}</span>
          </button>

          {bundle?.canRevealWinners && !activeGala.resultsUnlocked && (
            <button
              type="button"
              onClick={() => setRevealWinnerSpoilers((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-medium text-[#B6B1A6] hover:text-white"
            >
              {revealWinnerSpoilers ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Ocultar ganador en guion</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Ver/editar texto del ganador</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Category Scripts & Per-Clip Cache Inspection */}
      {bundle && bundle.scripts.length > 0 && (
        <div className="space-y-2.5">
          {bundle.scripts.map((script, idx) => {
            const isOpen = expandedCatId === script.categoryId;
            const draft = getEditableScript(script);
            const hasEdits = Boolean(editingScripts[script.categoryId]);
            const catReady = script.clips.filter((c) => c.status === 'ready').length;
            const catErrors = script.clips.filter((c) => c.status === 'error').length;
            const showWinnerFields =
              bundle.canRevealWinners && (activeGala.resultsUnlocked || revealWinnerSpoilers);

            return (
              <div
                key={script.categoryId}
                className="overflow-hidden rounded-xl border border-white/10 bg-[#07080D]"
              >
                <button
                  type="button"
                  onClick={() => setExpandedCatId(isOpen ? null : script.categoryId)}
                  className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-[11px] text-[#D4AF37]">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate font-display text-lg font-semibold text-[#F5F2EB]">
                        {script.categoryName}
                      </span>
                      {script.manuallyEdited && (
                        <span className="rounded border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-1.5 py-0.5 text-[10px] text-[#F3E5AB]">
                          Editado
                        </span>
                      )}
                      {catErrors > 0 && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-200">
                          {catErrors} error
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5 text-xs text-[#A39E93]">
                    <span className="font-mono-num">
                      {catReady}/{script.clips.length} audios
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="space-y-4 border-t border-white/10 p-4">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#B6B1A6]">
                          1. Introducción de categoría
                        </label>
                        <textarea
                          rows={2}
                          value={draft.introText}
                          onChange={(e) =>
                            updateEditableField(script, { introText: e.target.value })
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#B6B1A6]">
                          2a. Entrada de nominados
                        </label>
                        <textarea
                          rows={2}
                          value={draft.nomineesLeadText}
                          onChange={(e) =>
                            updateEditableField(script, { nomineesLeadText: e.target.value })
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="mb-1.5 block text-[11px] font-medium text-[#B6B1A6]">
                          2b. Nominados (cada clip sincroniza con su tarjeta en pantalla)
                        </label>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {draft.nomineeLines.map((nl, nIdx) => (
                            <div key={`${nl.name}-${nIdx}`} className="space-y-1">
                              <span className="block truncate text-[10px] text-[#A39E93]">
                                Tarjeta {nIdx + 1}: {nl.name}
                              </span>
                              <input
                                type="text"
                                value={nl.text}
                                onChange={(e) => {
                                  const nextLines = draft.nomineeLines.map((item, k) =>
                                    k === nIdx ? { ...item, text: e.target.value } : item
                                  );
                                  updateEditableField(script, { nomineeLines: nextLines });
                                }}
                                className="min-h-[38px] w-full rounded-lg border border-white/15 bg-[#0D0F18] px-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#B6B1A6]">
                          2c. Cierre de nominados
                        </label>
                        <textarea
                          rows={2}
                          value={draft.nomineesOutroText}
                          onChange={(e) =>
                            updateEditableField(script, { nomineesOutroText: e.target.value })
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#B6B1A6]">
                          3. Momento de suspense (sin revelar ganador)
                        </label>
                        <textarea
                          rows={2}
                          value={draft.suspenseText}
                          onChange={(e) =>
                            updateEditableField(script, { suspenseText: e.target.value })
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                        />
                      </div>

                      {showWinnerFields ? (
                        <>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-[#D4AF37]">
                              4. Anuncio del ganador (solo TOP 1)
                            </label>
                            <textarea
                              rows={2}
                              value={draft.winnerText}
                              onChange={(e) =>
                                updateEditableField(script, { winnerText: e.target.value })
                              }
                              className="w-full rounded-lg border border-[#D4AF37]/35 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-[#B6B1A6]">
                              5a. Lectura de motivos anónimos (opcional)
                            </label>
                            <textarea
                              rows={2}
                              value={draft.reasonsText}
                              placeholder="Si no hubo motivos escritos para el ganador, déjalo vacío."
                              onChange={(e) =>
                                updateEditableField(script, { reasonsText: e.target.value })
                              }
                              className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                            />
                          </div>
                        </>
                      ) : (
                        <div className="rounded-lg border border-white/10 bg-black/40 p-3 text-xs text-[#A39E93] md:col-span-2">
                          {bundle.canRevealWinners
                            ? 'Texto de ganador protegido contra spoilers. Pulsa «Ver/editar texto del ganador» arriba si quieres editarlo manualmente.'
                            : 'El texto del ganador se desbloqueará automáticamente cuando cierres las votaciones.'}
                        </div>
                      )}

                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-[#B6B1A6]">
                          5b. Despedida y transición a la siguiente categoría
                        </label>
                        <textarea
                          rows={2}
                          value={draft.closingText}
                          onChange={(e) =>
                            updateEditableField(script, { closingText: e.target.value })
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-2.5 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                      <button
                        type="button"
                        disabled={generatingScripts}
                        onClick={() => void handleGenerateScripts(true, script.categoryId)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs text-[#B6B1A6] hover:bg-white/5 hover:text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Regenerar solo esta categoría</span>
                      </button>

                      {hasEdits && (
                        <button
                          type="button"
                          disabled={savingCatId === script.categoryId}
                          onClick={() => void handleSaveManualScript(script.categoryId)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#D4AF37] px-4 text-xs font-bold text-[#07080D] hover:bg-[#E2C25B]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>
                            {savingCatId === script.categoryId ? 'Guardando...' : 'Guardar guion editado'}
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Per-clip status & manual play/retry */}
                    <div className="space-y-1.5 border-t border-white/10 pt-3">
                      <p className="text-[11px] font-medium text-[#B6B1A6]">
                        Audios generados de esta categoría:
                      </p>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {script.clips
                          .filter(
                            (c) =>
                              showWinnerFields || (c.phase !== 'winner' && c.phase !== 'reasons')
                          )
                          .map((clip) => {
                            const key = `${script.categoryId}::${clip.clipKey}`;
                            const isRetrying = retryingClipKey === key;
                            return (
                              <div
                                key={clip.clipKey}
                                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0D0F18] px-3 py-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-medium text-[#E2DDD2]">{clip.text}</p>
                                  <p className="text-[10px] text-[#A39E93]">
                                    {clip.phase} ·{' '}
                                    {clip.status === 'ready'
                                      ? 'Listo'
                                      : clip.status === 'error'
                                        ? `Error: ${clip.errorMessage || 'Fallo'}`
                                        : clip.isStale
                                          ? 'Desactualizado (regenerar)'
                                          : 'Pendiente de preparar'}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  {clip.status === 'ready' && clip.audioUrl && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void galaAudio.unlockAudio().then(() =>
                                          galaAudio.playSpeechUrl(clip.audioUrl)
                                        );
                                      }}
                                      title="Escuchar intervención"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/15 text-[#D4AF37] hover:bg-white/10"
                                    >
                                      <Play className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isRetrying}
                                    onClick={() =>
                                      void handleRetryClip(script.categoryId, clip.clipKey)
                                    }
                                    title="Regenerar esta intervención"
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-white/15 px-2 text-[10px] text-[#B6B1A6] hover:bg-white/10 hover:text-white disabled:opacity-50"
                                  >
                                    {isRetrying ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
