import { useState, useEffect } from 'react';
import {
  Check,
  Copy,
  Eye,
  Lock,
  MessageSquareQuote,
  Play,
  Plus,
  Share2,
  ShieldAlert,
  Sparkles,
  Unlock,
  Upload,
} from 'lucide-react';
import { apiRequest, copyTextSafely } from '../lib/api';
import { NarratorStudioPanel } from './NarratorStudioPanel';
import type {
  AppSection,
  BlindStats,
  CategoryItem,
  GalaStyle,
  GalaSummary,
  PrivateCategoryReasons,
} from '../types/gala';

interface OrganizeGalaSectionProps {
  activeGala: GalaSummary | null;
  categories: CategoryItem[];
  blindStats: BlindStats | null;
  onRefreshGala: (galaId?: string) => Promise<void>;
  onNavigate: (section: AppSection) => void;
}

export function OrganizeGalaSection({
  activeGala,
  categories,
  blindStats,
  onRefreshGala,
  onNavigate,
}: OrganizeGalaSectionProps) {
  const [newName, setNewName] = useState('');
  const [newStyle, setNewStyle] = useState<GalaStyle>('oscar');
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState('');
  const [style, setStyle] = useState<GalaStyle>('oscar');
  const [primaryColor, setPrimaryColor] = useState('#D4AF37');
  const [secondaryColor, setSecondaryColor] = useState('#07080D');
  const [votingStart, setVotingStart] = useState('');
  const [votingEnd, setVotingEnd] = useState('');
  const [allowSelfVote, setAllowSelfVote] = useState(false);
  const [oneVotePerCategory, setOneVotePerCategory] = useState(true);
  const [showReasonsInGala, setShowReasonsInGala] = useState(true);
  const [nomineesCount, setNomineesCount] = useState(6);
  const [introMusic, setIntroMusic] = useState('orchestral_grand');
  const [suspenseMusic, setSuspenseMusic] = useState('heartbeat_strings');
  const [victoryMusic, setVictoryMusic] = useState('golden_fanfare');
  const [animDurationMs, setAnimDurationMs] = useState(1800);
  const [revealStyle, setRevealStyle] = useState('varied');
  const [phrasesText, setPhrasesText] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [privateReasons, setPrivateReasons] = useState<PrivateCategoryReasons[] | null>(null);
  const [loadingReasons, setLoadingReasons] = useState(false);

  useEffect(() => {
    if (!activeGala) return;
    setName(activeGala.name);
    setStyle(activeGala.style);
    setPrimaryColor(activeGala.primaryColor);
    setSecondaryColor(activeGala.secondaryColor);
    setVotingStart(activeGala.votingStart);
    setVotingEnd(activeGala.votingEnd);
    setAllowSelfVote(activeGala.allowSelfVote);
    setOneVotePerCategory(activeGala.oneVotePerCategory);
    setShowReasonsInGala(activeGala.showReasonsInGala);
    setNomineesCount(activeGala.nomineesCount);
    setIntroMusic(activeGala.introMusic);
    setSuspenseMusic(activeGala.suspenseMusic);
    setVictoryMusic(activeGala.victoryMusic);
    setAnimDurationMs(activeGala.animDurationMs);
    setRevealStyle(activeGala.revealStyle);
    setPhrasesText(activeGala.customPhrases.join('\n'));
    setLogoUrl(activeGala.logoUrl);
    setPrivateReasons(null);
  }, [activeGala]);

  const handleCreateGala = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ gala: GalaSummary }>('/api/galas', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          style: newStyle,
          withStarterTemplate: false,
        }),
      });
      setNewName('');
      await onRefreshGala(res.gala.id);
      onNavigate('categorias');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Error al crear gala' });
    } finally {
      setCreating(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Usa una imagen PNG, JPG o WEBP para el logotipo.' });
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'El logotipo debe pesar menos de 2.5 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ url: string }>('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result, filename: file.name }),
        });
        setLogoUrl(res.url);
        if (activeGala) {
          await apiRequest(`/api/galas/${activeGala.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ logoUrl: res.url }),
          });
          await onRefreshGala(activeGala.id);
        }
      } catch (err) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Error al subir logotipo' });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGala) return;
    setSaving(true);
    setFeedback(null);
    try {
      const customPhrases = phrasesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      await apiRequest(`/api/galas/${activeGala.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          style,
          primaryColor,
          secondaryColor,
          votingStart,
          votingEnd,
          allowSelfVote,
          oneVotePerCategory,
          showReasonsInGala,
          nomineesCount,
          introMusic,
          suspenseMusic,
          victoryMusic,
          animDurationMs,
          revealStyle,
          customPhrases,
          logoUrl,
        }),
      });
      await onRefreshGala(activeGala.id);
      setFeedback({ type: 'ok', text: 'Configuración de la gala guardada correctamente.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo guardar' });
    } finally {
      setSaving(false);
    }
  };

  const handleLoadPrivateReasons = async () => {
    if (!activeGala) return;
    if (privateReasons) {
      setPrivateReasons(null);
      return;
    }
    setLoadingReasons(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ categories: PrivateCategoryReasons[] }>(
        `/api/galas/${activeGala.id}/reasons`
      );
      setPrivateReasons(res.categories);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudieron consultar los motivos',
      });
    } finally {
      setLoadingReasons(false);
    }
  };

  const handleStatusChange = async (newStatus: 'voting_open' | 'voting_closed') => {
    if (!activeGala) return;
    setFeedback(null);
    try {
      await apiRequest(`/api/galas/${activeGala.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      await onRefreshGala(activeGala.id);
      setFeedback({
        type: 'ok',
        text:
          newStatus === 'voting_open'
            ? 'Votaciones abiertas. Comparte el enlace de invitación con tus amigos.'
            : 'Votaciones cerradas definitivamente. Los resultados permanecen sellados hasta generar la gala.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Error al cambiar estado' });
    }
  };

  const shareUrl = activeGala
    ? `${window.location.origin}/?code=${encodeURIComponent(activeGala.inviteCode)}`
    : '';
  const whatsappUrl = activeGala
    ? `https://wa.me/?text=${encodeURIComponent(
        `¡Ya están abiertas las votaciones de ${activeGala.name}! Entra con el código ${activeGala.inviteCode} aquí: ${shareUrl}`
      )}`
    : '#';

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setFeedback({ type: 'err', text: 'No se pudo copiar el enlace automáticamente.' });
    }
  };

  const applyPresetStyle = (nextStyle: GalaStyle) => {
    setStyle(nextStyle);
    if (nextStyle === 'oscar') {
      setPrimaryColor('#D4AF37');
      setSecondaryColor('#07080D');
    } else if (nextStyle === 'grammy') {
      setPrimaryColor('#E2E8F0');
      setSecondaryColor('#090C14');
    } else {
      setPrimaryColor('#C81E32');
      setSecondaryColor('#0A0608');
    }
  };

  const statusLabels: Record<string, string> = {
    draft: 'Borrador · Preparando gala',
    voting_open: 'Urnas abiertas · Recibiendo votos',
    voting_closed: 'Urnas cerradas · Resultados sellados',
    ceremony_ready: 'Ceremonia lista para presentar',
    completed: 'Gala celebrada',
  };

  return (
    <div className="space-y-10 pb-16">
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium tracking-wider uppercase text-[#D4AF37]">
            Panel privado del organizador
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#F5F2EB] sm:text-4xl">
            Organizar Gala
          </h1>
        </div>
        {activeGala && (
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <span className="text-xs font-medium text-[#B6B1A6]">
              Estado: <strong className="text-[#F5F2EB]">{statusLabels[activeGala.status]}</strong>
            </span>
            {activeGala.status === 'draft' && (
              <button
                type="button"
                onClick={() => handleStatusChange('voting_open')}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#07080D] hover:bg-[#E2C25B] sm:w-auto sm:shrink-0"
              >
                <Unlock className="h-3.5 w-3.5" />
                Abrir votaciones
              </button>
            )}
            {activeGala.status === 'voting_open' && (
              <button
                type="button"
                onClick={() => handleStatusChange('voting_closed')}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 sm:w-auto sm:shrink-0"
              >
                <Lock className="h-3.5 w-3.5" />
                Cerrar votaciones definitivamente
              </button>
            )}
            {(activeGala.status === 'voting_closed' || activeGala.status === 'ceremony_ready' || activeGala.status === 'completed') && (
              <button
                type="button"
                onClick={() => onNavigate('generar')}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#07080D] hover:bg-[#E2C25B] sm:w-auto sm:shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                Ir a Generar Gala
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Create New Gala Card */}
      <section className="rounded-xl border border-white/10 bg-[#0D0F18] p-6">
        <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
          Crear nueva gala personalizada
        </h2>
        <p className="mt-1 text-sm text-[#A39E93]">
          Empieza con una gala limpia y sin categorías para ir añadiendo solo los premios y
          participantes que quieras.
        </p>

        <form onSubmit={handleCreateGala} className="mt-5 grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-6">
            <label htmlFor="new-gala-name" className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Nombre de la gala
            </label>
            <input
              id="new-gala-name"
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Premios Fin de Año 2026"
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] placeholder:text-[#6E6A61] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="new-gala-style" className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Estilo visual
            </label>
            <select
              id="new-gala-style"
              value={newStyle}
              onChange={(e) => setNewStyle(e.target.value as GalaStyle)}
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            >
              <option value="oscar">Oscar (Negro y dorado)</option>
              <option value="grammy">Grammy (Moderno y luces)</option>
              <option value="red_carpet">Red Carpet (Alfombra roja)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              {creating ? 'Creando...' : 'Crear gala'}
            </button>
          </div>
        </form>
      </section>

      {activeGala && (
        <>
          {/* Blinded Urn Stats & WhatsApp Share */}
          <section className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 rounded-xl border border-white/10 bg-[#0D0F18] p-6 lg:col-span-7">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                    Estado de la urna sellada
                  </h2>
                  <p className="text-xs text-[#A39E93]">
                    Por seguridad, solo se muestra el volumen total de participación sin revelar
                    ganadores ni porcentajes.
                  </p>
                </div>
                <Lock className="h-5 w-5 shrink-0 text-[#D4AF37]" />
              </div>

              <div className="grid grid-cols-3 gap-4 border-y border-white/10 py-4">
                <div>
                  <p className="text-xs text-[#A39E93]">Votos recibidos</p>
                  <p className="font-mono-num text-2xl font-semibold text-[#F5F2EB]">
                    {blindStats?.totalBallots ?? 0}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#A39E93]">Votantes únicos</p>
                  <p className="font-mono-num text-2xl font-semibold text-[#F5F2EB]">
                    {blindStats?.uniqueVoters ?? 0}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#A39E93]">Invitados registrados</p>
                  <p className="font-mono-num text-2xl font-semibold text-[#F5F2EB]">
                    {blindStats?.registeredParticipants ?? 0}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#B6B1A6]">Recuento ciego por categoría</p>
                {categories.length === 0 ? (
                  <p className="text-xs text-[#7B766C]">
                    Añade categorías para empezar a recibir votos.
                  </p>
                ) : (
                  <div className="divide-y divide-white/5">
                    {categories.map((cat) => (
                      <div key={cat.id} className="flex items-center justify-between py-2 text-sm">
                        <span className={cat.active ? 'text-[#F5F2EB]' : 'text-[#7B766C] line-through'}>
                          {cat.name}
                        </span>
                        <span className="font-mono-num text-xs text-[#D4AF37]">
                          {cat.voteCountOnly} votos emitidos
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-5 rounded-xl border border-white/10 bg-[#0D0F18] p-6 lg:col-span-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D4AF37]">
                  <Share2 className="h-4 w-4" />
                  <span>Invitación pública por WhatsApp</span>
                </div>
                <h3 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                  Código de Gala: <span className="font-mono-num text-[#D4AF37]">{activeGala.inviteCode}</span>
                </h3>
                <p className="text-sm text-[#A39E93]">
                  Comparte este enlace para que tus amigos accedan desde el móvil, se registren con
                  el código y emitan su voto secreto. También puedes enviar códigos individuales desde
                  la sección Participantes.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#07080D] p-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    aria-label="Enlace de votación"
                    className="w-full bg-transparent px-2 font-mono-num text-xs text-[#B6B1A6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={copyShareUrl}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-medium text-[#F5F2EB] hover:bg-white/15 whitespace-nowrap shrink-0"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Copiado' : 'Copiar'}
                  </button>
                </div>

                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
                >
                  <Share2 className="h-4 w-4" />
                  Compartir enlace por WhatsApp
                </a>
              </div>
            </div>
          </section>

          {/* Full Customization Form */}
          <form
            onSubmit={handleSaveSettings}
            className="space-y-8 rounded-xl border border-white/10 bg-[#0D0F18] p-6 sm:p-8"
          >
            <div className="border-b border-white/10 pb-4">
              <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                Personalización, reglas y puesta en escena
              </h2>
              <p className="text-sm text-[#A39E93]">
                Ajusta las reglas de votación, la estética de la ceremonia, música y tiempos de
                revelación.
              </p>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Nombre oficial de la gala
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Estilo visual de ceremonia
                </label>
                <select
                  value={style}
                  onChange={(e) => applyPresetStyle(e.target.value as GalaStyle)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="oscar">Oscar · Negro y dorado</option>
                  <option value="grammy">Grammy · Moderno y luces</option>
                  <option value="red_carpet">Red Carpet · Alfombra roja</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Logotipo personalizado
                </label>
                <div className="flex items-center gap-3">
                  {logoUrl && (
                    <img
                      src={logoUrl}
                      alt="Logotipo de la gala"
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-lg border border-white/15 object-cover"
                    />
                  )}
                  <label className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#07080D] px-3 text-xs font-medium text-[#F5F2EB] hover:border-[#D4AF37]">
                    <Upload className="h-3.5 w-3.5 text-[#D4AF37]" />
                    Subir logotipo (PNG/JPG)
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} className="sr-only" />
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Color principal
                </label>
                <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#07080D] px-3 py-1.5">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-8 w-10 cursor-pointer border-0 bg-transparent"
                  />
                  <span className="font-mono-num text-xs text-[#F5F2EB]">{primaryColor}</span>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Color secundario (fondo)
                </label>
                <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#07080D] px-3 py-1.5">
                  <input
                    type="color"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="h-8 w-10 cursor-pointer border-0 bg-transparent"
                  />
                  <span className="font-mono-num text-xs text-[#F5F2EB]">{secondaryColor}</span>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Máximo de nominados mostrados por categoría
                </label>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={nomineesCount}
                  onChange={(e) => setNomineesCount(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 font-mono-num text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Fecha de inicio de votaciones
                </label>
                <input
                  type="datetime-local"
                  value={votingStart}
                  onChange={(e) => setVotingStart(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 font-mono-num text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Fecha límite de votaciones
                </label>
                <input
                  type="datetime-local"
                  value={votingEnd}
                  onChange={(e) => setVotingEnd(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 font-mono-num text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Tipo de revelación global
                </label>
                <select
                  value={revealStyle}
                  onChange={(e) => setRevealStyle(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="varied">Variado automático (recomendado)</option>
                  <option value="curtains">Cortinas que se abren</option>
                  <option value="gold_flash">Destellos dorados</option>
                  <option value="flip_cards">Tarjetas que giran 3D</option>
                  <option value="cinema_zoom">Zoom cinematográfico</option>
                  <option value="stage_lights">Luces de escenario</option>
                  <option value="countdown">Cuenta atrás dramática</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Música de introducción
                </label>
                <select
                  value={introMusic}
                  onChange={(e) => setIntroMusic(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="orchestral_grand">Obertura Orquestal Dorada</option>
                  <option value="velvet_piano">Piano Terciopelo Nocturno</option>
                  <option value="red_carpet_brass">Metales de Alfombra Roja</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Música de suspense
                </label>
                <select
                  value={suspenseMusic}
                  onChange={(e) => setSuspenseMusic(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="heartbeat_strings">Latido y Cuerdas de Tensión</option>
                  <option value="timpani_pulse">Timbal de Ceremonia</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Música de victoria
                </label>
                <select
                  value={victoryMusic}
                  onChange={(e) => setVictoryMusic(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="golden_fanfare">Fanfarria Triunfal de Gala</option>
                  <option value="symphony_chime">Acorde Sinfónico y Campanas</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Duración de animaciones ({(animDurationMs / 1000).toFixed(1)}s)
                </label>
                <input
                  type="range"
                  min={800}
                  max={4500}
                  step={200}
                  value={animDurationMs}
                  onChange={(e) => setAnimDurationMs(Number(e.target.value))}
                  className="mt-3 w-full accent-[#D4AF37]"
                />
              </div>

              <div className="flex flex-col justify-center gap-3 md:col-span-2">
                <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-[#F5F2EB]">
                  <input
                    type="checkbox"
                    checked={allowSelfVote}
                    onChange={(e) => setAllowSelfVote(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#D4AF37]"
                  />
                  Permitir que un participante se vote a sí mismo
                </label>
                <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-[#F5F2EB]">
                  <input
                    type="checkbox"
                    checked={oneVotePerCategory}
                    onChange={(e) => setOneVotePerCategory(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#D4AF37]"
                  />
                  Limitar estrictamente a un voto por participante en cada categoría
                </label>
                <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-[#F5F2EB]">
                  <input
                    type="checkbox"
                    checked={showReasonsInGala}
                    onChange={(e) => setShowReasonsInGala(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#D4AF37]"
                  />
                  Mostrar motivos anónimos debajo del ganador en la gala
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                Frases de transición entre categorías (una por línea)
              </label>
              <textarea
                rows={4}
                value={phrasesText}
                onChange={(e) => setPhrasesText(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#07080D] p-3 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-4 border-t border-white/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-2 text-xs text-[#A39E93]">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                Los cambios se guardan inmediatamente en la base de datos.
              </p>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-2.5 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50 sm:w-auto"
              >
                <Sparkles className="h-4 w-4" />
                {saving ? 'Guardando...' : 'Guardar configuración'}
              </button>
            </div>
          </form>

          {/* AI Presenter Voice, Auditorium PA Acoustics & Pre-Generated Audio Studio */}
          <NarratorStudioPanel activeGala={activeGala} onRefreshGala={onRefreshGala} />

          {/* Post-Voting Private Reasons Archive (strictly unavailable while voting is open) */}
          {(activeGala.status === 'voting_closed' ||
            activeGala.status === 'ceremony_ready' ||
            activeGala.status === 'completed') && (
            <section className="space-y-4 rounded-xl border border-white/10 bg-[#0D0F18] p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-[#D4AF37]">
                    <MessageSquareQuote className="h-4 w-4" />
                    <span>Motivos anónimos de nominación</span>
                  </div>
                  <p className="text-xs text-[#A39E93]">
                    Disponible ahora que las votaciones están cerradas. Nunca se muestra qué
                    persona escribió cada comentario.
                    {!activeGala.resultsUnlocked &&
                      ' Aviso: consultarlos ahora puede darte pistas antes de proyectar la gala.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleLoadPrivateReasons}
                  disabled={loadingReasons}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/20 sm:w-auto sm:shrink-0"
                >
                  <Eye className="h-4 w-4" />
                  {loadingReasons
                    ? 'Cargando...'
                    : privateReasons
                      ? 'Ocultar motivos'
                      : 'Consultar motivos recibidos'}
                </button>
              </div>

              {privateReasons && (
                <div className="space-y-4 border-t border-white/10 pt-4">
                  {privateReasons.length === 0 ? (
                    <p className="text-sm text-[#8E897E]">
                      No se escribieron motivos opcionales durante esta votación.
                    </p>
                  ) : (
                    privateReasons.map((cat) => (
                      <div
                        key={cat.categoryId}
                        className="space-y-3 rounded-xl border border-white/10 bg-[#07080D] p-4"
                      >
                        <h3 className="font-display text-xl font-semibold text-[#D4AF37]">
                          {cat.categoryName}
                        </h3>
                        <div className="space-y-3">
                          {cat.nominees.map((nom) => (
                            <div key={nom.nomineeName} className="space-y-1.5">
                              <p className="text-xs font-semibold text-[#F5F2EB]">
                                Para {nom.nomineeName}
                              </p>
                              <ul className="space-y-1.5">
                                {nom.reasons.map((r, rIdx) => (
                                  <li
                                    key={rIdx}
                                    className="rounded-lg border border-white/5 bg-[#0D0F18] px-3 py-2 text-xs leading-relaxed text-[#C8C3B8]"
                                  >
                                    «{r}»
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
