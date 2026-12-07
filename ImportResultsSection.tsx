import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  CategoryItem,
  GalaSummary,
  ImportedCategoryResult,
  ParticipantItem,
} from '../types/gala';

interface ImportResultsSectionProps {
  activeGala: GalaSummary | null;
  categories: CategoryItem[];
  participants: ParticipantItem[];
  savedImportedResults: ImportedCategoryResult[] | null;
  onRefreshGala: (galaId?: string) => Promise<void>;
  onLaunchCeremony: (source: 'imported') => Promise<void>;
}

function recalculateCategory(cat: ImportedCategoryResult): ImportedCategoryResult {
  const sorted = [...cat.entries].sort(
    (a, b) => b.votes - a.votes || a.participantName.localeCompare(b.participantName, 'es')
  );
  const totalVotes = sorted.reduce((acc, e) => acc + e.votes, 0);
  const counts = new Map<number, number>();
  for (const e of sorted) {
    counts.set(e.votes, (counts.get(e.votes) || 0) + 1);
  }
  let rank = 1;
  const entries = sorted.map((e, idx) => {
    if (idx > 0 && e.votes < sorted[idx - 1].votes) {
      rank = idx + 1;
    }
    return {
      ...e,
      rank,
      percentage: totalVotes > 0 ? Math.round((e.votes / totalVotes) * 1000) / 10 : 0,
      isTied: (counts.get(e.votes) || 0) > 1 && e.votes > 0,
    };
  });
  const topVotes = entries[0]?.votes ?? 0;
  const tiedWinners =
    topVotes > 0 ? entries.filter((e) => e.votes === topVotes).map((e) => e.participantName) : [];
  const hasTopTie = tiedWinners.length > 1;
  return {
    ...cat,
    totalVotes,
    entries,
    hasTopTie,
    tiedWinners,
  };
}

export function ImportResultsSection({
  activeGala,
  categories,
  participants,
  savedImportedResults,
  onRefreshGala,
  onLaunchCeremony,
}: ImportResultsSectionProps) {
  const [previewCats, setPreviewCats] = useState<ImportedCategoryResult[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState('');

  // Manual entry controls
  const [manualCatName, setManualCatName] = useState('');
  const [manualParticipantName, setManualParticipantName] = useState('');
  const [manualVotes, setManualVotes] = useState('0');
  const [selectedCatIndex, setSelectedCatIndex] = useState(0);

  useEffect(() => {
    if (savedImportedResults && savedImportedResults.length > 0) {
      setPreviewCats(savedImportedResults);
    } else {
      setPreviewCats([]);
    }
  }, [savedImportedResults, activeGala?.id]);

  if (!activeGala) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#0D0F18] p-10 text-center">
        <p className="font-display text-2xl text-[#F5F2EB]">Primero crea o selecciona una gala</p>
        <p className="mt-2 text-sm text-[#A39E93]">
          Ve a «Organizar Gala» para crear tu gala antes de importar resultados.
        </p>
      </div>
    );
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrors([]);
    setWarnings([]);
    setSavedFeedback('');

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resultStr = String(reader.result || '');
        const base64Data = resultStr.includes(',') ? resultStr.split(',')[1] : '';
        const parsed = await apiRequest<{
          categories: ImportedCategoryResult[];
          warnings: string[];
          errors: string[];
        }>(`/api/galas/${activeGala.id}/import/parse`, {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, base64Data }),
        });

        setWarnings(parsed.warnings || []);
        setErrors(parsed.errors || []);
        if (parsed.categories && parsed.categories.length > 0) {
          setPreviewCats(parsed.categories);
          setSelectedCatIndex(0);
        }
      } catch (err) {
        setErrors([err instanceof Error ? err.message : 'Error al procesar archivo']);
      } finally {
        setUploading(false);
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setUploading(false);
      e.target.value = '';
      setErrors(['No se pudo leer el archivo seleccionado.']);
    };
    reader.readAsDataURL(file);
  };

  const handleAddManualCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCatName.trim();
    if (!clean) return;
    if (previewCats.some((c) => c.categoryName.toLowerCase() === clean.toLowerCase())) {
      setErrors(['Esa categoría ya existe en la vista previa.']);
      return;
    }
    const seedEntries =
      participants.length > 0
        ? participants.map((p) => ({
            participantName: p.name,
            votes: 0,
            percentage: 0,
            rank: 1,
            isTied: false,
          }))
        : [];
    const nextCat = recalculateCategory({
      categoryName: clean,
      totalVotes: 0,
      entries: seedEntries,
      hasTopTie: false,
      tiedWinners: [],
      tieMode: 'official_tie',
    });
    const next = [...previewCats, nextCat];
    setPreviewCats(next);
    setSelectedCatIndex(next.length - 1);
    setManualCatName('');
    setErrors([]);
  };

  const handleInitFromGalaCategories = () => {
    if (categories.length === 0) {
      setErrors(['No hay categorías configuradas en la gala todavía.']);
      return;
    }
    const next: ImportedCategoryResult[] = categories
      .filter((c) => c.active)
      .map((c) =>
        recalculateCategory({
          categoryName: c.name,
          totalVotes: 0,
          entries: participants.map((p) => ({
            participantName: p.name,
            votes: 0,
            percentage: 0,
            rank: 1,
            isTied: false,
          })),
          hasTopTie: false,
          tiedWinners: [],
          tieMode: 'official_tie',
        })
      );
    setPreviewCats(next);
    setSelectedCatIndex(0);
    setErrors([]);
  };

  const handleAddParticipantScore = (e: React.FormEvent) => {
    e.preventDefault();
    const target = previewCats[selectedCatIndex];
    if (!target) return;
    const pName = manualParticipantName.trim();
    const votes = Math.max(0, Math.round(Number(manualVotes || 0)));
    if (!pName) return;

    const existingIdx = target.entries.findIndex(
      (entry) => entry.participantName.toLowerCase() === pName.toLowerCase()
    );
    const updatedEntries = [...target.entries];
    if (existingIdx >= 0) {
      updatedEntries[existingIdx] = { ...updatedEntries[existingIdx], votes };
    } else {
      updatedEntries.push({
        participantName: pName,
        votes,
        percentage: 0,
        rank: 1,
        isTied: false,
      });
    }

    const updated = [...previewCats];
    updated[selectedCatIndex] = recalculateCategory({ ...target, entries: updatedEntries });
    setPreviewCats(updated);
    setManualParticipantName('');
    setManualVotes('0');
  };

  const handleUpdateVoteCell = (catIdx: number, participantName: string, nextVotes: number) => {
    const updated = [...previewCats];
    const target = updated[catIdx];
    const nextEntries = target.entries.map((entry) =>
      entry.participantName === participantName
        ? { ...entry, votes: Math.max(0, Math.round(nextVotes || 0)) }
        : entry
    );
    updated[catIdx] = recalculateCategory({ ...target, entries: nextEntries });
    setPreviewCats(updated);
  };

  const handleDeleteEntry = (catIdx: number, participantName: string) => {
    const updated = [...previewCats];
    const target = updated[catIdx];
    const nextEntries = target.entries.filter((e) => e.participantName !== participantName);
    updated[catIdx] = recalculateCategory({ ...target, entries: nextEntries });
    setPreviewCats(updated);
  };

  const handleDeleteCategory = (catIdx: number) => {
    const updated = previewCats.filter((_, i) => i !== catIdx);
    setPreviewCats(updated);
    setSelectedCatIndex((prev) => Math.min(prev, Math.max(0, updated.length - 1)));
  };

  const handleTieResolution = (
    catIdx: number,
    tieMode: 'official_tie' | 'manual_winner',
    manualWinnerName?: string
  ) => {
    const updated = [...previewCats];
    updated[catIdx] = {
      ...updated[catIdx],
      tieMode,
      manualWinnerName,
    };
    setPreviewCats(updated);
  };

  const handleSaveResults = async (andGenerate = false) => {
    if (previewCats.length === 0) {
      setErrors(['Añade o sube resultados antes de guardar.']);
      return;
    }
    setSaving(true);
    setErrors([]);
    setSavedFeedback('');
    try {
      const res = await apiRequest<{ ok: boolean; categories: ImportedCategoryResult[] }>(
        `/api/galas/${activeGala.id}/import/save`,
        {
          method: 'POST',
          body: JSON.stringify({ categories: previewCats }),
        }
      );
      setPreviewCats(res.categories);
      await onRefreshGala(activeGala.id);
      setSavedFeedback('Resultados guardados permanentemente en la base de datos.');
      if (andGenerate) {
        await onLaunchCeremony('imported');
      }
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Error al guardar resultados']);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 pb-16">
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium tracking-wider uppercase text-[#D4AF37]">
            {activeGala.name}
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#F5F2EB] sm:text-4xl">
            Importar Resultados
          </h1>
          <p className="mt-1 text-sm text-[#A39E93]">
            Sube un archivo CSV o Excel (.xlsx) o introduce los votos manualmente para calcular
            podios, porcentajes y empates.
          </p>
        </div>

        <a
          href={`/api/galas/${activeGala.id}/import/template`}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-[#F5F2EB] hover:bg-white/10 whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4 text-[#D4AF37]" />
          Descargar plantilla Excel (.xlsx)
        </a>
      </div>

      {/* Upload & Manual Starter Row */}
      <div className="grid gap-6 lg:grid-cols-12">
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#D4AF37]/40 bg-[#0D0F18] p-8 text-center transition-colors hover:border-[#D4AF37] hover:bg-[#121521] lg:col-span-7">
          <FileSpreadsheet className="h-10 w-10 text-[#D4AF37]" />
          <p className="mt-3 font-display text-2xl font-semibold text-[#F5F2EB]">
            {uploading ? 'Analizando archivo...' : 'Subir archivo CSV o Excel (.xlsx)'}
          </p>
          <p className="mt-1 max-w-md text-xs text-[#A39E93]">
            Admite columnas <span className="font-mono-num text-[#F5F2EB]">Categoría · Participante · Votos</span> o
            una tabla matriz con categorías en filas y participantes en columnas.
          </p>
          <span className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2 text-xs font-semibold text-[#07080D]">
            <Upload className="h-3.5 w-3.5" />
            Seleccionar archivo
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.txt"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-white/10 bg-[#0D0F18] p-6 lg:col-span-5">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
              Introducción manual
            </h2>
            <p className="text-xs leading-relaxed text-[#A39E93]">
              Carga tus categorías actuales de la gala con los participantes o añade una nueva
              categoría manualmente para escribir sus votos.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleInitFromGalaCategories}
              className="min-h-[42px] w-full rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-[#F5F2EB] hover:bg-white/10"
            >
              Cargar categorías y participantes de esta gala
            </button>

            <form onSubmit={handleAddManualCategory} className="flex gap-2">
              <input
                type="text"
                value={manualCatName}
                onChange={(e) => setManualCatName(e.target.value)}
                placeholder="Nueva categoría manual..."
                className="min-h-[42px] flex-1 rounded-lg border border-white/15 bg-[#07080D] px-3 text-xs text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-white/10 px-3.5 text-xs font-semibold text-[#F5F2EB] hover:bg-white/15"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Validation Errors & Warnings */}
      {errors.length > 0 && (
        <div className="space-y-1 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {errors.map((err, i) => (
            <p key={i} className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {err}
            </p>
          ))}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <p className="font-semibold">Avisos detectados durante la lectura:</p>
          {warnings.map((w, i) => (
            <p key={i}>• {w}</p>
          ))}
        </div>
      )}

      {savedFeedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {savedFeedback}
        </div>
      )}

      {/* Preview & Tie Resolver */}
      {previewCats.length > 0 && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
              Vista previa de resultados ({previewCats.length} categorías)
            </h2>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveResults(false)}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-5 py-2 text-xs font-semibold text-[#F5F2EB] hover:bg-white/10 disabled:opacity-50 sm:w-auto"
              >
                <Save className="h-4 w-4 text-[#D4AF37]" />
                {saving ? 'Guardando...' : 'Guardar resultados'}
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveResults(true)}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-2 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50 sm:w-auto"
              >
                <Play className="h-4 w-4" />
                GENERAR GALA
              </button>
            </div>
          </div>

          {/* Add Manual Score to Selected Category */}
          <form
            onSubmit={handleAddParticipantScore}
            className="grid gap-3 rounded-xl border border-white/10 bg-[#0D0F18] p-4 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs text-[#A39E93]">Categoría destino</label>
              <select
                value={selectedCatIndex}
                onChange={(e) => setSelectedCatIndex(Number(e.target.value))}
                className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3 text-xs text-[#F5F2EB]"
              >
                {previewCats.map((c, idx) => (
                  <option key={c.categoryName} value={idx}>
                    {c.categoryName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs text-[#A39E93]">Participante</label>
              <input
                type="text"
                required
                value={manualParticipantName}
                onChange={(e) => setManualParticipantName(e.target.value)}
                placeholder="Nombre del nominado..."
                className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3 text-xs text-[#F5F2EB]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-[#A39E93]">Votos</label>
              <input
                type="number"
                min={0}
                value={manualVotes}
                onChange={(e) => setManualVotes(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3 font-mono-num text-xs text-[#F5F2EB]"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="min-h-[42px] w-full rounded-lg bg-white/10 px-3 text-xs font-semibold text-[#F5F2EB] hover:bg-white/15"
              >
                Añadir fila
              </button>
            </div>
          </form>

          {/* Category Tables */}
          <div className="space-y-6">
            {previewCats.map((cat, catIdx) => {
              const winnerDisplay =
                cat.hasTopTie && cat.tieMode === 'manual_winner' && cat.manualWinnerName
                  ? cat.manualWinnerName
                  : cat.tiedWinners.join(' & ') || 'Sin votos';

              return (
                <div
                  key={`${cat.categoryName}-${catIdx}`}
                  className="overflow-hidden rounded-xl border border-white/10 bg-[#0D0F18]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-5 py-4">
                    <div>
                      <h3 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                        {cat.categoryName}
                      </h3>
                      <p className="text-xs text-[#A39E93]">
                        Total:{' '}
                        <span className="font-mono-num text-[#F5F2EB]">{cat.totalVotes} votos</span>
                        <span aria-hidden="true"> · </span>
                        1º puesto: <strong className="text-[#D4AF37]">{winnerDisplay}</strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(catIdx)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/20 px-3 text-xs text-rose-300 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Quitar
                    </button>
                  </div>

                  {/* Tie Resolution Banner */}
                  {cat.hasTopTie && (
                    <div className="border-b border-amber-400/20 bg-amber-500/10 px-5 py-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-2 text-xs text-amber-200">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <p className="font-semibold">
                              Empate detectado en el primer puesto: {cat.tiedWinners.join(', ')}
                            </p>
                            <p className="text-amber-200/80">
                              Elige si deseas anunciar un empate oficial o designar un ganador único.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleTieResolution(catIdx, 'official_tie')}
                            className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${
                              cat.tieMode === 'official_tie'
                                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#07080D]'
                                : 'border-white/15 text-[#F5F2EB]'
                            }`}
                          >
                            Empate oficial
                          </button>
                          {cat.tiedWinners.map((wName) => (
                            <button
                              key={wName}
                              type="button"
                              onClick={() => handleTieResolution(catIdx, 'manual_winner', wName)}
                              className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${
                                cat.tieMode === 'manual_winner' && cat.manualWinnerName === wName
                                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#07080D]'
                                  : 'border-white/15 text-[#F5F2EB]'
                              }`}
                            >
                              Ganador: {wName}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Standings Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-white/10 text-xs text-[#8E897E]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Puesto</th>
                          <th className="px-5 py-3 font-medium">Participante</th>
                          <th className="px-5 py-3 text-right font-medium">Votos</th>
                          <th className="px-5 py-3 text-right font-medium">Porcentaje</th>
                          <th className="px-5 py-3 text-right font-medium">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {cat.entries.map((entry) => (
                          <tr key={entry.participantName} className="hover:bg-white/[0.02]">
                            <td className="px-5 py-3 font-mono-num text-xs text-[#D4AF37]">
                              {entry.rank}º {entry.isTied ? '(Empate)' : ''}
                            </td>
                            <td className="px-5 py-3 font-medium text-[#F5F2EB]">
                              {entry.participantName}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <input
                                type="number"
                                min={0}
                                value={entry.votes}
                                onChange={(e) =>
                                  handleUpdateVoteCell(
                                    catIdx,
                                    entry.participantName,
                                    Number(e.target.value)
                                  )
                                }
                                aria-label={`Votos de ${entry.participantName}`}
                                className="w-20 rounded-md border border-white/15 bg-[#07080D] px-2 py-1 text-right font-mono-num text-xs text-[#F5F2EB]"
                              />
                            </td>
                            <td className="px-5 py-3 text-right font-mono-num text-xs text-[#B6B1A6]">
                              {entry.percentage.toFixed(1)}%
                            </td>
                            <td className="px-5 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteEntry(catIdx, entry.participantName)}
                                className="text-xs text-rose-300 hover:underline"
                              >
                                Quitar
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
