import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  Lock,
  Play,
  Trash2,
  Trophy,
  Tv,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AvatarDisplay } from './AvatarDisplay';
import type { AppSection, AuthUser, GalaHistorySummary, GalaSummary } from '../types/gala';

interface HistorySectionProps {
  user: AuthUser | null;
  galas: GalaSummary[];
  activeGalaId: string | null;
  onSelectGala: (galaId: string) => Promise<void>;
  onRefreshList: () => Promise<void>;
  onNavigate: (section: AppSection) => void;
}

export function HistorySection({
  user,
  galas,
  activeGalaId,
  onSelectGala,
  onRefreshList,
  onNavigate,
}: HistorySectionProps) {
  const [selectedSummary, setSelectedSummary] = useState<GalaHistorySummary | null>(null);
  const [summaryError, setSummaryError] = useState('');
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const handleViewResults = async (galaId: string) => {
    setLoadingId(galaId);
    setSummaryError('');
    setSelectedSummary(null);
    try {
      const data = await apiRequest<GalaHistorySummary>(`/api/galas/${galaId}/history-summary`);
      setSelectedSummary(data);
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Los resultados aún permanecen sellados.'
      );
    } finally {
      setLoadingId(null);
    }
  };

  const handleDuplicate = async (galaId: string) => {
    setSummaryError('');
    try {
      const res = await apiRequest<{ gala: GalaSummary }>(`/api/galas/${galaId}/duplicate`, {
        method: 'POST',
      });
      await onRefreshList();
      await onSelectGala(res.gala.id);
      onNavigate('organizar');
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'No se pudo duplicar la gala.');
    }
  };

  const handleDelete = async (galaId: string) => {
    setSummaryError('');
    try {
      await apiRequest(`/api/galas/${galaId}`, { method: 'DELETE' });
      if (selectedSummary?.gala.id === galaId) setSelectedSummary(null);
      await onRefreshList();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'No se pudo eliminar la gala.');
    }
  };

  const handleTogglePublicResults = async (gala: GalaSummary) => {
    try {
      await apiRequest(`/api/galas/${gala.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ publicResultsPublished: !gala.publicResultsPublished }),
      });
      await onRefreshList();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'No se pudo actualizar');
    }
  };

  const statusText: Record<string, string> = {
    draft: 'Borrador',
    voting_open: 'Votaciones abiertas',
    voting_closed: 'Urna sellada',
    ceremony_ready: 'Ceremonia lista',
    completed: 'Celebrada',
  };

  return (
    <div className="space-y-8 pb-16">
      <div className="border-b border-white/10 pb-6">
        <p className="text-xs font-medium tracking-wider uppercase text-[#D4AF37]">
          Archivo de ediciones
        </p>
        <h1 className="font-display text-3xl font-semibold text-[#F5F2EB] sm:text-4xl">
          Historial de Galas
        </h1>
        <p className="mt-1 text-sm text-[#A39E93]">
          Consulta las galas organizadas, duplica ediciones anteriores o revisa los ganadores ya
          desvelados en ceremonia.
        </p>
      </div>

      {summaryError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <Lock className="h-4 w-4 shrink-0" />
          <span>{summaryError}</span>
        </div>
      )}

      {galas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#0D0F18]/60 p-10 text-center">
          <p className="font-display text-2xl text-[#F5F2EB]">Aún no tienes galas registradas</p>
          <p className="mt-2 text-sm text-[#A39E93]">
            {user?.role === 'admin'
              ? 'Crea tu primera gala en «Organizar Gala».'
              : 'Únete a una gala usando un código de invitación.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {galas.map((gala) => {
            const isActive = gala.id === activeGalaId;
            return (
              <div
                key={gala.id}
                className={`flex flex-col justify-between rounded-xl border p-4 transition-colors sm:p-6 ${
                  isActive
                    ? 'border-[#D4AF37]/50 bg-[#101320]'
                    : 'border-white/10 bg-[#0D0F18]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[#D4AF37]">
                        {statusText[gala.status]} · Código{' '}
                        <span className="font-mono-num">{gala.inviteCode}</span>
                      </p>
                      <h2 className="truncate font-display text-2xl font-semibold text-[#F5F2EB]">
                        {gala.name}
                      </h2>
                    </div>
                    {isActive && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Activa
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#A39E93]">
                    {gala.categoryCount ?? 0} categorías · {gala.participantCount ?? 0} participantes
                    · {gala.totalVotesCount ?? 0} votos en urna
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
                  {user?.role === 'admin' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await onSelectGala(gala.id);
                          onNavigate('organizar');
                        }}
                        className="min-h-[40px] rounded-lg border border-white/15 px-3 text-xs font-medium text-[#F5F2EB] hover:bg-white/5"
                      >
                        Gestionar
                      </button>

                      {gala.resultsUnlocked && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await onSelectGala(gala.id);
                              onNavigate('proyeccion');
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 text-xs font-semibold text-[#07080D] hover:bg-[#E2C25B]"
                          >
                            <Tv className="h-3.5 w-3.5" />
                            Proyectar
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTogglePublicResults(gala)}
                            className="min-h-[40px] rounded-lg border border-white/15 px-3 text-xs text-[#B6B1A6] hover:bg-white/5"
                          >
                            {gala.publicResultsPublished
                              ? 'Ocultar a invitados'
                              : 'Publicar a invitados'}
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDuplicate(gala.id)}
                        title="Duplicar edición"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-white/10 px-2.5 text-xs text-[#B6B1A6] hover:bg-white/5"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Duplicar
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(gala.id)}
                        title="Eliminar gala"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rose-500/20 text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => handleViewResults(gala.id)}
                    disabled={loadingId === gala.id}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/20"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {loadingId === gala.id ? 'Consultando...' : 'Ver ganadores desvelados'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Gala Revealed Winners */}
      {selectedSummary && (
        <section className="space-y-5 rounded-2xl border border-[#D4AF37]/30 bg-[#0D0F18] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <p className="text-xs font-medium text-[#D4AF37]">Palmarés oficial desvelado</p>
              <h2 className="font-display text-3xl font-semibold text-[#F5F2EB]">
                {selectedSummary.gala.name}
              </h2>
            </div>
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={async () => {
                  await onSelectGala(selectedSummary.gala.id);
                  onNavigate('generar');
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#D4AF37] px-4 text-xs font-semibold text-[#07080D]"
              >
                <Play className="h-3.5 w-3.5" />
                Repetir ceremonia
              </button>
            )}
          </div>

          {selectedSummary.winnersByCategory.length === 0 ? (
            <p className="py-4 text-sm text-[#A39E93]">
              Todavía no se ha desvelado ninguna categoría en el escenario de esta gala. Inicia la
              presentación para descubrir a los ganadores en directo.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {selectedSummary.winnersByCategory.map((item) => (
                <div
                  key={item.categoryName}
                  className="space-y-3 rounded-xl border border-white/10 bg-[#07080D] p-5"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
                    <Trophy className="h-3.5 w-3.5" />
                    <span>{item.categoryName}</span>
                  </div>

                  <div className="space-y-3">
                    {item.winners.map((w) => (
                      <div key={w.name} className="flex items-center gap-3">
                        <AvatarDisplay
                          key={`hist-${w.name}-${w.photoUrl || ''}`}
                          name={w.name}
                          photoUrl={w.photoUrl}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-xl font-semibold text-[#F5F2EB]">
                            {w.name}
                          </p>
                          <p className="font-mono-num text-xs text-[#A39E93]">
                            {w.votes} votos ({w.percentage.toFixed(1)}%)
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
