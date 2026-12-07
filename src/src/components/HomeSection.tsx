import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  KeyRound,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import { GENERATED_ASSETS } from '../lib/api';
import { ParticleStage } from './ParticleStage';
import type { AppSection, AuthUser, GalaSummary } from '../types/gala';

interface HomeSectionProps {
  user: AuthUser | null;
  activeGala: GalaSummary | null;
  onNavigate: (section: AppSection) => void;
  onOpenAuthModal: (mode: 'organizer' | 'invite') => void;
  onSubmitInviteCode: (code: string) => void;
}

export function HomeSection({
  user,
  activeGala,
  onNavigate,
  onOpenAuthModal,
  onSubmitInviteCode,
}: HomeSectionProps) {
  const [quickCode, setQuickCode] = useState('');

  const handleQuickInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCode.trim()) return;
    onSubmitInviteCode(quickCode.trim().toUpperCase());
  };

  return (
    <div className="space-y-12 pb-12 sm:space-y-16 sm:pb-16">
      {/* Hero Stage Split */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B0D14]">
        <ParticleStage accentColor="#D4AF37" intensity="subtle" />

        <div className="relative z-10 grid items-stretch lg:grid-cols-12">
          <div className="flex flex-col justify-between p-5 sm:p-10 lg:col-span-7 lg:p-12">
            <div className="space-y-4 sm:space-y-6">
              <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#D4AF37]">
                Ceremonia privada entre amigos
              </p>

              <h1 className="font-display text-3xl font-semibold leading-[1.08] tracking-tight text-[#F5F2EB] text-balance sm:text-5xl lg:text-6xl">
                Convierte vuestras votaciones en una noche de premios inolvidable
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[#B6B1A6] sm:text-base">
                Organiza categorías personalizadas, comparte códigos de invitación por WhatsApp,
                mantén los resultados bajo secreto absoluto y genera una ceremonia animada en
                vertical u horizontal con música, motivos anónimos y confeti.
              </p>
            </div>

            <div className="mt-6 space-y-5 sm:mt-8 sm:space-y-6">
              {/* Primary Actions */}
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                {user?.role === 'admin' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate(activeGala ? 'generar' : 'organizar')}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3 text-sm font-semibold text-[#07080D] transition-transform hover:bg-[#E2C25B] active:scale-[0.98] sm:w-auto sm:shrink-0"
                    >
                      <Play className="h-4 w-4" />
                      {activeGala ? 'Ir a Generar Gala' : 'Crear mi primera gala'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('organizar')}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-5 py-3 text-sm font-medium text-[#F5F2EB] transition-colors hover:bg-white/10 sm:w-auto sm:shrink-0"
                    >
                      Panel de organización
                    </button>
                  </>
                ) : user?.role === 'participant' ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('votaciones')}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3 text-sm font-semibold text-[#07080D] transition-transform hover:bg-[#E2C25B] active:scale-[0.98] sm:w-auto sm:shrink-0"
                  >
                    Ir a mis votaciones
                    <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenAuthModal('organizer')}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3 text-sm font-semibold text-[#07080D] transition-transform hover:bg-[#E2C25B] active:scale-[0.98] sm:w-auto sm:shrink-0"
                    >
                      Organizar una Gala
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAuthModal('invite')}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-5 py-3 text-sm font-medium text-[#F5F2EB] transition-colors hover:bg-white/10 sm:w-auto sm:shrink-0"
                    >
                      <KeyRound className="h-4 w-4 text-[#D4AF37]" />
                      Tengo un código de invitación
                    </button>
                  </>
                )}
              </div>

              {/* Quick Invite Code Entry */}
              <form
                onSubmit={handleQuickInvite}
                className="flex flex-col gap-2 rounded-xl border border-white/10 bg-[#07080D]/80 p-3 sm:flex-row sm:items-center"
              >
                <label htmlFor="quick-invite-code" className="sr-only">
                  Código de invitación
                </label>
                <input
                  id="quick-invite-code"
                  type="text"
                  value={quickCode}
                  onChange={(e) => setQuickCode(e.target.value.toUpperCase())}
                  placeholder="Introduce tu código (ej. GALA-A1B2C3)"
                  className="min-h-[44px] flex-1 bg-transparent px-3 font-mono-num text-sm tracking-wider text-[#F5F2EB] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#7B766C] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-2 text-xs font-semibold text-[#F3E5AB] transition-colors hover:bg-[#D4AF37]/20 sm:w-auto sm:shrink-0"
                >
                  Entrar a votar
                </button>
              </form>
            </div>
          </div>

          <div className="relative min-h-[280px] overflow-hidden border-t border-white/10 lg:col-span-5 lg:border-t-0 lg:border-l">
            <img
              src={GENERATED_ASSETS.heroStage}
              alt="Escenario de gala de premios con focos dorados"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D14] via-[#0B0D14]/35 to-transparent lg:bg-gradient-to-r lg:from-[#0B0D14] lg:via-[#0B0D14]/20 lg:to-transparent" />
            <div className="absolute right-6 bottom-6 left-6 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#D4AF37]">Modo ceremonia</p>
                <p className="font-display text-xl font-semibold text-white">
                  {activeGala ? activeGala.name : 'Escenario preparado para el directo'}
                </p>
              </div>
              <img
                src={GENERATED_ASSETS.trophyEmblem}
                alt="Estatuilla Gala Awards"
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-lg border border-white/15 object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Architectural Guarantees Strip */}
      <section className="grid gap-6 border-y border-white/10 py-8 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[#D4AF37]">
            <ShieldCheck className="h-4 w-4" />
            <span className="text-xs font-semibold tracking-wider uppercase">Anonimato real</span>
          </div>
          <p className="text-sm leading-relaxed text-[#B6B1A6]">
            La identidad del votante y su papeleta se guardan en tablas separadas mediante hash
            criptográfico de un solo uso.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[#D4AF37]">
            <Lock className="h-4 w-4" />
            <span className="text-xs font-semibold tracking-wider uppercase">Sobre sellado</span>
          </div>
          <p className="text-sm leading-relaxed text-[#B6B1A6]">
            Ni los participantes ni el creador ven ganadores, porcentajes ni clasificaciones hasta el
            momento exacto de la presentación.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[#D4AF37]">
            <Sparkles className="h-4 w-4" />
            <span className="text-xs font-semibold tracking-wider uppercase">CSV, XLSX o manual</span>
          </div>
          <p className="text-sm leading-relaxed text-[#B6B1A6]">
            Importa votaciones externas desde Excel o CSV con detección automática de podios,
            porcentajes y resolución de empates.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[#D4AF37]">
            <Tv className="h-4 w-4" />
            <span className="text-xs font-semibold tracking-wider uppercase">Proyección 16:9</span>
          </div>
          <p className="text-sm leading-relaxed text-[#B6B1A6]">
            Conecta el ordenador al televisor o proyector y dirige las revelaciones con teclado,
            mando o botones táctiles desde el móvil.
          </p>
        </div>
      </section>

      {/* Workflow Overview */}
      <section className="space-y-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <h2 className="font-display text-3xl font-semibold text-[#F5F2EB]">
              Flujo completo de la ceremonia
            </h2>
            <p className="text-sm text-[#A39E93]">
              Desde el reparto de invitaciones por WhatsApp hasta la entrega de premios en pantalla grande.
            </p>
          </div>
          {activeGala && user?.role === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigate('proyeccion')}
              className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-[#D4AF37] hover:underline whitespace-nowrap shrink-0"
            >
              Abrir Modo Proyección
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => (user?.role === 'admin' ? onNavigate('organizar') : onOpenAuthModal('organizer'))}
            className="group flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D0F18] p-6 text-left transition-colors hover:border-[#D4AF37]/40"
          >
            <div className="space-y-3">
              <span className="font-mono-num text-xs text-[#D4AF37]">01. Preparación</span>
              <h3 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                Organizar Gala y Nominados
              </h3>
              <p className="text-sm leading-relaxed text-[#A39E93]">
                Define estilo Oscar, Grammy o Red Carpet, añade categorías, sube fotos de tus amigos
                y genera códigos de invitación personales.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF37]">
              Configurar gala <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => onNavigate('votaciones')}
            className="group flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D0F18] p-6 text-left transition-colors hover:border-[#D4AF37]/40"
          >
            <div className="space-y-3">
              <span className="font-mono-num text-xs text-[#D4AF37]">02. Urna secreta</span>
              <h3 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                Votación Móvil Anónima
              </h3>
              <p className="text-sm leading-relaxed text-[#A39E93]">
                Cada invitado entra con su código desde WhatsApp, se registra en segundos y vota una
                sola vez por categoría sin ver resultados.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF37]">
              Acceder a votaciones <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => (user?.role === 'admin' ? onNavigate('generar') : onOpenAuthModal('organizer'))}
            className="group flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D0F18] p-6 text-left transition-colors hover:border-[#D4AF37]/40"
          >
            <div className="space-y-3">
              <span className="font-mono-num text-xs text-[#D4AF37]">03. Directo</span>
              <h3 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                Generar Gala Interactiva
              </h3>
              <p className="text-sm leading-relaxed text-[#A39E93]">
                Cierra las urnas o importa un Excel y lanza la ceremonia con cuenta atrás, cortinas,
                luces de escenario y fanfarria ganadora.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF37]">
              Preparar ceremonia <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </span>
          </motion.button>
        </div>
      </section>

      {/* Visual Showcase Banner */}
      <section className="grid items-center gap-8 rounded-2xl border border-white/10 bg-[#0D0F18] p-6 sm:p-10 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-white/10 lg:col-span-6">
          <img
            src={GENERATED_ASSETS.redCarpet}
            alt="Alfombra roja nocturna de gala cinematográfica"
            referrerPolicy="no-referrer"
            className="aspect-video w-full object-cover"
          />
        </div>
        <div className="space-y-4 lg:col-span-6">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-[#D4AF37]">
            <Award className="h-4 w-4" />
            <span>Sin sorpresas filtradas</span>
          </div>
          <h2 className="font-display text-3xl font-semibold text-[#F5F2EB] text-balance">
            El organizador también vive la emoción en directo
          </h2>
          <p className="text-sm leading-relaxed text-[#B6B1A6]">
            Durante todo el proceso de votación, el panel privado solo muestra cuántos votos totales
            se han recibido por categoría. Al cerrar las urnas, los ganadores permanecen sellados en
            el servidor hasta que pulsas «GENERAR GALA» frente a todos tus amigos.
          </p>
          <div className="flex flex-wrap gap-6 pt-2 text-xs text-[#A39E93]">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[#D4AF37]" />
              Códigos únicos por invitado
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#D4AF37]" />
              Bloqueo backend hasta el directo
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
