import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  History,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Play,
  Settings,
  Tv,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { apiRequest, getStyleTheme, setInMemoryToken } from './lib/api';
import { buildDemoCeremonyData } from './lib/demoGala';
import { AuthModal } from './components/AuthModal';
import { CategoriesSection } from './components/CategoriesSection';
import { CeremonyPlayer } from './components/CeremonyPlayer';
import { HistorySection } from './components/HistorySection';
import { HomeSection } from './components/HomeSection';
import { ImportResultsSection } from './components/ImportResultsSection';
import { OrganizeGalaSection } from './components/OrganizeGalaSection';
import { ParticipantsSection } from './components/ParticipantsSection';
import { VotingSection } from './components/VotingSection';
import type {
  AppSection,
  AuthUser,
  GalaDetailResponse,
  GalaMembership,
  GalaStyle,
  GalaSummary,
  NarratorCategoryScript,
} from './types/gala';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<GalaMembership[]>([]);
  const [authReady, setAuthReady] = useState(false);

  const [galas, setGalas] = useState<GalaSummary[]>([]);
  const [activeGalaId, setActiveGalaId] = useState<string | null>(null);
  const [galaDetail, setGalaDetail] = useState<GalaDetailResponse | null>(null);

  const [section, setSection] = useState<AppSection>('inicio');
  const [inviteCodeFromUrl, setInviteCodeFromUrl] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'organizer' | 'invite'>('organizer');
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoProjection, setDemoProjection] = useState(false);
  const [demoStyle, setDemoStyle] = useState<GalaStyle>('oscar');
  const [demoScriptsByCatId, setDemoScriptsByCatId] = useState<
    Record<string, NarratorCategoryScript> | undefined
  >(undefined);
  const [demoAudioLoading, setDemoAudioLoading] = useState(false);
  const [demoAudioError, setDemoAudioError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeGalaIdRef = useRef<string | null>(null);
  activeGalaIdRef.current = activeGalaId;

  // Parse ?code= from WhatsApp share links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (code && code.trim()) {
      setInviteCodeFromUrl(code.trim().toUpperCase());
      setSection('votaciones');
    }
  }, []);

  const loadGalaDetail = useCallback(async (galaId: string) => {
    try {
      const detail = await apiRequest<GalaDetailResponse>(`/api/galas/${galaId}`);
      setGalaDetail(detail);
      setActiveGalaId(galaId);
    } catch {
      setGalaDetail(null);
    }
  }, []);

  const loadGalas = useCallback(
    async (preferredId?: string) => {
      try {
        const res = await apiRequest<{ galas: GalaSummary[] }>('/api/galas');
        setGalas(res.galas);
        const currentActiveId = activeGalaIdRef.current;
        const targetId =
          preferredId && res.galas.some((g) => g.id === preferredId)
            ? preferredId
            : currentActiveId && res.galas.some((g) => g.id === currentActiveId)
              ? currentActiveId
              : res.galas[0]?.id || null;

        setActiveGalaId(targetId);
        if (targetId && user?.role === 'admin') {
          await loadGalaDetail(targetId);
        } else if (!targetId) {
          setGalaDetail(null);
        }
      } catch {
        setGalas([]);
      }
    },
    [loadGalaDetail, user?.role]
  );

  const bootstrapAuth = useCallback(async () => {
    try {
      const me = await apiRequest<{ user: AuthUser | null; memberships: GalaMembership[] }>(
        '/api/auth/me'
      );
      setUser(me.user);
      setMemberships(me.memberships || []);
    } catch {
      setUser(null);
      setMemberships([]);
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void bootstrapAuth();
  }, [bootstrapAuth]);

  useEffect(() => {
    if (user) {
      void loadGalas();
    } else {
      setGalas([]);
      setActiveGalaId(null);
      setGalaDetail(null);
    }
  }, [user, loadGalas]);

  const activeGala = galaDetail?.gala || galas.find((g) => g.id === activeGalaId) || null;
  const activeTheme = getStyleTheme(activeGala?.style || 'oscar');

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--gala-accent',
      activeGala?.primaryColor || activeTheme.accent
    );
    document.documentElement.style.setProperty(
      '--gala-bg',
      activeGala?.secondaryColor || activeTheme.bg
    );
  }, [activeGala?.primaryColor, activeGala?.secondaryColor, activeTheme]);

  const handleAuthSuccess = async (
    authedUser: AuthUser,
    token: string,
    joinedGalaId?: string
  ) => {
    setInMemoryToken(token);
    setUser(authedUser);
    const me = await apiRequest<{ user: AuthUser | null; memberships: GalaMembership[] }>(
      '/api/auth/me'
    );
    setMemberships(me.memberships || []);
    if (authedUser.role === 'admin') {
      await loadGalas(joinedGalaId);
      if (section === 'inicio') setSection('organizar');
    } else {
      if (joinedGalaId) setActiveGalaId(joinedGalaId);
      setSection('votaciones');
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setInMemoryToken(null);
    setUser(null);
    setMemberships([]);
    setGalas([]);
    setGalaDetail(null);
    setActiveGalaId(null);
    setSection('inicio');
  };

  const handleRefreshGala = async (galaId?: string) => {
    await loadGalas(galaId || activeGalaId || undefined);
  };

  const handleNavigate = (target: AppSection) => {
    if (
      ['organizar', 'categorias', 'participantes', 'importar', 'generar', 'proyeccion'].includes(
        target
      ) &&
      user?.role !== 'admin'
    ) {
      setAuthModalMode('organizer');
      setAuthModalOpen(true);
      return;
    }
    setSection(target);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleQuickInviteSubmit = (code: string) => {
    setInviteCodeFromUrl(code);
    setSection('votaciones');
  };

  const handleLaunchCeremonyFromImport = async (source: 'imported') => {
    if (!activeGala) return;
    await apiRequest(`/api/galas/${activeGala.id}/generate-ceremony`, {
      method: 'POST',
      body: JSON.stringify({ source }),
    });
    if (activeGala.narratorEnabled !== false) {
      await apiRequest(`/api/galas/${activeGala.id}/narrator/prepare-audio`, {
        method: 'POST',
        body: JSON.stringify({ voiceId: activeGala.narratorVoice }),
      }).catch(() => {});
    }
    await handleRefreshGala(activeGala.id);
    setSection('generar');
  };

  const loadDemoNarratorBundle = useCallback(async () => {
    setDemoAudioLoading(true);
    setDemoAudioError('');
    try {
      const res = await apiRequest<{
        scriptsByCatId: Record<string, NarratorCategoryScript>;
      }>('/api/narrator/demo-bundle?voiceId=male_charon');
      setDemoScriptsByCatId(res.scriptsByCatId);
    } catch (err) {
      setDemoAudioError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la voz del presentador en el ejemplo.'
      );
    } finally {
      setDemoAudioLoading(false);
    }
  }, []);

  useEffect(() => {
    if (
      (authReady || demoOpen || demoProjection) &&
      !demoScriptsByCatId &&
      !demoAudioLoading &&
      !demoAudioError
    ) {
      void loadDemoNarratorBundle();
    }
  }, [authReady, demoOpen, demoProjection, demoScriptsByCatId, demoAudioLoading, demoAudioError, loadDemoNarratorBundle]);

  const demoStageData = useMemo(
    () => buildDemoCeremonyData(demoStyle, demoScriptsByCatId),
    [demoStyle, demoScriptsByCatId]
  );

  // Dedicated full-screen 16:9 Modo Proyección (Real Gala or Demo Gala)
  if (demoProjection) {
    return (
      <CeremonyPlayer
        activeGala={null}
        blindStats={null}
        projectionMode={true}
        demoStageData={demoStageData}
        demoAudioLoading={demoAudioLoading}
        demoAudioError={demoAudioError}
        onRetryDemoAudio={loadDemoNarratorBundle}
        onExitProjection={() => setDemoProjection(false)}
        onRefreshGala={handleRefreshGala}
        onNavigate={handleNavigate}
      />
    );
  }

  if (section === 'proyeccion' && user?.role === 'admin') {
    return (
      <CeremonyPlayer
        activeGala={activeGala}
        blindStats={galaDetail?.blindStats || null}
        projectionMode={true}
        onExitProjection={() => setSection('generar')}
        onRefreshGala={handleRefreshGala}
        onNavigate={handleNavigate}
      />
    );
  }

  const organizerSections: { id: AppSection; label: string; icon: typeof Home }[] = [
    { id: 'inicio', label: 'Inicio', icon: Home },
    { id: 'organizar', label: 'Organizar Gala', icon: Settings },
    { id: 'categorias', label: 'Categorías', icon: LayoutGrid },
    { id: 'participantes', label: 'Participantes', icon: Users },
    { id: 'votaciones', label: 'Votaciones', icon: Vote },
    { id: 'importar', label: 'Importar Resultados', icon: FileSpreadsheet },
    { id: 'generar', label: 'Generar Gala', icon: Play },
    { id: 'proyeccion', label: 'Modo Proyección', icon: Tv },
    { id: 'historial', label: 'Historial de Galas', icon: History },
  ];

  const participantSections: { id: AppSection; label: string; icon: typeof Home }[] = [
    { id: 'inicio', label: 'Inicio', icon: Home },
    { id: 'votaciones', label: 'Votaciones', icon: Vote },
    { id: 'historial', label: 'Historial de Galas', icon: History },
  ];

  const visibleWorkspaceTabs = user?.role === 'admin' ? organizerSections : participantSections;

  return (
    <div
      style={{ backgroundColor: activeTheme.bg }}
      className="min-h-screen overflow-x-hidden text-[#F5F2EB] transition-colors duration-500"
    >
      {/* Top Bar Contract: 3 zones separated by gap-4 sm:gap-8 */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07080D]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:gap-8 sm:px-6 [@media(max-height:520px)]:h-11 [@media(max-height:520px)]:px-3">
          {/* Zone 1: Mobile Menu Toggle + Single-element Brand Wordmark */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú de navegación'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 text-[#F5F2EB] hover:bg-white/5 md:hidden [@media(max-height:520px)]:inline-flex [@media(max-height:520px)]:h-8 [@media(max-height:520px)]:w-8"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('inicio')}
              className="font-display text-lg font-semibold tracking-[0.14em] text-[#F5F2EB] whitespace-nowrap shrink-0 sm:text-xl [@media(max-height:520px)]:text-base"
            >
              GALA AWARDS
            </button>
          </div>

          {/* Zone 2: 4-5 concise single-line nav links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-[#B6B1A6] md:flex [@media(max-height:520px)]:hidden">
            <button
              type="button"
              onClick={() => handleNavigate('inicio')}
              className={`transition-colors hover:text-white whitespace-nowrap shrink-0 ${
                section === 'inicio' ? 'text-[#D4AF37]' : ''
              }`}
            >
              Inicio
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('organizar')}
              className={`transition-colors hover:text-white whitespace-nowrap shrink-0 ${
                ['organizar', 'categorias', 'participantes'].includes(section) ? 'text-[#D4AF37]' : ''
              }`}
            >
              Organizar
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('votaciones')}
              className={`transition-colors hover:text-white whitespace-nowrap shrink-0 ${
                section === 'votaciones' ? 'text-[#D4AF37]' : ''
              }`}
            >
              Votaciones
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('importar')}
              className={`transition-colors hover:text-white whitespace-nowrap shrink-0 ${
                section === 'importar' ? 'text-[#D4AF37]' : ''
              }`}
            >
              Importar
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('historial')}
              className={`transition-colors hover:text-white whitespace-nowrap shrink-0 ${
                section === 'historial' ? 'text-[#D4AF37]' : ''
              }`}
            >
              Historial
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            {user?.role === 'admin' ? (
              <button
                type="button"
                onClick={() => handleNavigate('generar')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-1.5 text-xs font-semibold text-[#07080D] hover:bg-[#E2C25B] whitespace-nowrap shrink-0 sm:px-4"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Generar Gala</span>
              </button>
            ) : user?.role === 'participant' ? (
              <button
                type="button"
                onClick={() => handleNavigate('votaciones')}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#D4AF37] px-3.5 py-1.5 text-xs font-semibold text-[#07080D] hover:bg-[#E2C25B] whitespace-nowrap shrink-0 sm:px-4"
              >
                Mis Votaciones
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode('organizer');
                  setAuthModalOpen(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-1.5 text-xs font-semibold text-[#07080D] hover:bg-[#E2C25B] whitespace-nowrap shrink-0"
              >
                Acceder
              </button>
            )}
          </div>
        </div>

        {/* Vertical & Short-Landscape Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <div className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-white/10 bg-[#0A0C13] px-4 py-4 md:hidden [@media(max-height:520px)]:block [@media(max-height:520px)]:max-h-[calc(100dvh-2.75rem)] [@media(max-height:520px)]:py-3">
            <div className="grid grid-cols-2 gap-2 [@media(max-height:520px)]:grid-cols-3">
              {visibleWorkspaceTabs.map((tab) => {
                const Icon = tab.icon;
                const active = section === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleNavigate(tab.id)}
                    className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-3 text-left text-xs font-medium transition-colors [@media(max-height:520px)]:min-h-[38px] ${
                      active
                        ? 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F3E5AB]'
                        : 'border-white/10 bg-[#07080D] text-[#B6B1A6]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {user?.role === 'admin' && galas.length > 0 && (
              <div className="mt-3">
                <label className="mb-1 block text-[11px] text-[#8E897E]">Gala activa</label>
                <select
                  aria-label="Seleccionar gala activa en móvil"
                  value={activeGalaId || ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id) void loadGalaDetail(id);
                  }}
                  className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3 text-xs text-[#F5F2EB]"
                >
                  {galas.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {user && (
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-[#A39E93]">
                <p className="truncate font-medium text-[#F5F2EB]">{user.displayName}</p>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs text-[#F5F2EB]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Cerrar sesión
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Secondary Workspace Navigation Bar (Desktop horizontal bar, hidden on short landscape phones) */}
      <div className="hidden border-b border-white/10 bg-[#0A0C13] md:block [@media(max-height:520px)]:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 overflow-x-auto px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-1.5">
            {visibleWorkspaceTabs.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigate(tab.id)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#D4AF37]/15 text-[#F3E5AB]'
                      : 'text-[#9F9A8F] hover:bg-white/5 hover:text-[#F5F2EB]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user?.role === 'admin' && galas.length > 0 && (
              <select
                aria-label="Seleccionar gala activa"
                value={activeGalaId || ''}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) void loadGalaDetail(id);
                }}
                className="min-h-[34px] max-w-[180px] rounded-md border border-white/15 bg-[#07080D] px-2.5 text-xs text-[#F5F2EB]"
              >
                {galas.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}

            {user && (
              <div className="flex items-center gap-2.5 text-xs text-[#A39E93] whitespace-nowrap">
                <span className="max-w-[140px] truncate font-medium text-[#F5F2EB]">
                  {user.displayName}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-white/10 px-2.5 text-xs text-[#B6B1A6] hover:bg-white/5 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Salir</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main
        className={`mx-auto max-w-7xl px-4 sm:px-6 ${
          section === 'generar'
            ? 'pt-3 pb-2 [@media(max-height:520px)]:px-2 [@media(max-height:520px)]:pt-1 [@media(max-height:520px)]:pb-1'
            : 'pt-8 [@media(max-height:520px)]:pt-3'
        }`}
      >
        {!authReady ? (
          <div className="py-20 text-center text-sm text-[#A39E93]">
            Preparando escenario de Gala Awards...
          </div>
        ) : (
          <>
            {section === 'inicio' && (
              <HomeSection
                user={user}
                activeGala={activeGala}
                onNavigate={handleNavigate}
                onOpenAuthModal={(mode) => {
                  setAuthModalMode(mode);
                  setAuthModalOpen(true);
                }}
                onSubmitInviteCode={handleQuickInviteSubmit}
              />
            )}

            {section === 'organizar' && user?.role === 'admin' && (
              <OrganizeGalaSection
                activeGala={activeGala}
                categories={galaDetail?.categories || []}
                blindStats={galaDetail?.blindStats || null}
                onRefreshGala={handleRefreshGala}
                onNavigate={handleNavigate}
              />
            )}

            {section === 'categorias' && user?.role === 'admin' && (
              <CategoriesSection
                activeGala={activeGala}
                categories={galaDetail?.categories || []}
                participants={galaDetail?.participants || []}
                onRefreshGala={handleRefreshGala}
              />
            )}

            {section === 'participantes' && user?.role === 'admin' && (
              <ParticipantsSection
                activeGala={activeGala}
                participants={galaDetail?.participants || []}
                onRefreshGala={handleRefreshGala}
              />
            )}

            {section === 'votaciones' && (
              <VotingSection
                user={user}
                memberships={memberships}
                activeGalaId={activeGalaId}
                initialInviteCode={inviteCodeFromUrl}
                onAuthSuccess={handleAuthSuccess}
                onOpenAuthModal={(mode) => {
                  setAuthModalMode(mode);
                  setAuthModalOpen(true);
                }}
              />
            )}

            {section === 'importar' && user?.role === 'admin' && (
              <ImportResultsSection
                activeGala={activeGala}
                categories={galaDetail?.categories || []}
                participants={galaDetail?.participants || []}
                savedImportedResults={galaDetail?.importedResults || null}
                onRefreshGala={handleRefreshGala}
                onLaunchCeremony={handleLaunchCeremonyFromImport}
              />
            )}

            {section === 'generar' && user?.role === 'admin' && (
              <CeremonyPlayer
                activeGala={activeGala}
                blindStats={galaDetail?.blindStats || null}
                projectionMode={false}
                onExitProjection={() => setSection('generar')}
                onRefreshGala={handleRefreshGala}
                onNavigate={handleNavigate}
              />
            )}

            {section === 'historial' && (
              <HistorySection
                user={user}
                galas={galas}
                activeGalaId={activeGalaId}
                onSelectGala={async (id) => {
                  if (user?.role === 'admin') {
                    await loadGalaDetail(id);
                  } else {
                    setActiveGalaId(id);
                  }
                }}
                onRefreshList={() => loadGalas()}
                onNavigate={handleNavigate}
              />
            )}
            {/* Bottom-of-Page Interactive Gala Demonstration */}
            {section !== 'generar' && (
              <section
                id="ejemplo-gala"
                className="mt-8 border-t border-white/10 pt-12 pb-14"
              >
                <div className="flex flex-col justify-between gap-6 rounded-2xl border border-[#D4AF37]/30 bg-[#0B0D14] p-6 sm:p-10 lg:flex-row lg:items-center">
                  <div className="max-w-2xl space-y-2">
                    <p className="text-xs font-semibold tracking-[0.2em] uppercase text-[#D4AF37]">
                      Demostración interactiva
                    </p>
                    <h2 className="font-display text-3xl font-semibold text-[#F5F2EB] text-balance sm:text-4xl">
                      Así se vive una ceremonia en directo
                    </h2>
                    <p className="text-sm leading-relaxed text-[#A39E93]">
                      Prueba ahora mismo una gala completa de ejemplo en formato vertical o pantalla
                      completa: presentación de nominados, narrador con voz en directo, redoble de
                      tambores, motivos anónimos y victoria unánime.
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-[#07080D] p-1 sm:flex sm:items-center">
                      {(
                        [
                          { id: 'oscar', label: 'Oscar' },
                          { id: 'grammy', label: 'Grammy' },
                          { id: 'red_carpet', label: 'Red Carpet' },
                        ] as { id: GalaStyle; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDemoStyle(opt.id)}
                          className={`min-h-[40px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                            demoStyle === opt.id
                              ? 'bg-[#D4AF37] font-semibold text-[#07080D]'
                              : 'text-[#A39E93] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setDemoOpen((prev) => !prev)}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-6 py-3 text-sm font-semibold text-[#07080D] transition-transform hover:bg-[#E2C25B] active:scale-[0.98] sm:w-auto sm:shrink-0"
                    >
                      <Play className="h-4 w-4" />
                      {demoOpen ? 'Ocultar ejemplo de gala' : 'Ver ejemplo de gala'}
                    </button>
                  </div>
                </div>

                {demoOpen && (
                  <div className="mt-6">
                    <CeremonyPlayer
                      activeGala={null}
                      blindStats={null}
                      projectionMode={false}
                      demoStageData={demoStageData}
                      demoAudioLoading={demoAudioLoading}
                      demoAudioError={demoAudioError}
                      onRetryDemoAudio={loadDemoNarratorBundle}
                      onOpenProjectionDemo={() => setDemoProjection(true)}
                      onCloseDemo={() => setDemoOpen(false)}
                      onExitProjection={() => setDemoProjection(false)}
                      onRefreshGala={handleRefreshGala}
                      onNavigate={handleNavigate}
                    />
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer
        className={`border-t border-white/10 text-center text-xs text-[#7B766C] ${
          section === 'generar'
            ? 'py-4 [@media(max-height:520px)]:hidden'
            : 'py-8 [@media(max-height:520px)]:py-4'
        }`}
      >
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6">
          <span className="font-display text-sm tracking-widest text-[#B6B1A6]">GALA AWARDS</span>
          <span>Votaciones anónimas selladas · Ceremonia interactiva entre amigos</span>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
