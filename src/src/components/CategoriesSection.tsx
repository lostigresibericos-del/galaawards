import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AvatarDisplay } from './AvatarDisplay';
import { CATEGORY_ICON_OPTIONS, CategoryIcon } from './CategoryIcon';
import type { CategoryItem, GalaSummary, ParticipantItem, RevealEffect } from '../types/gala';

interface CategoriesSectionProps {
  activeGala: GalaSummary | null;
  categories: CategoryItem[];
  participants: ParticipantItem[];
  onRefreshGala: (galaId?: string) => Promise<void>;
}

const EFFECT_OPTIONS: { value: RevealEffect; label: string }[] = [
  { value: 'auto', label: 'Variado automático' },
  { value: 'curtains', label: 'Cortinas que se abren' },
  { value: 'gold_flash', label: 'Destellos dorados' },
  { value: 'flip_cards', label: 'Tarjetas que giran' },
  { value: 'cinema_zoom', label: 'Zoom cinematográfico' },
  { value: 'stage_lights', label: 'Luces de escenario' },
  { value: 'countdown', label: 'Cuenta atrás' },
];

export function CategoriesSection({
  activeGala,
  categories,
  participants,
  onRefreshGala,
}: CategoriesSectionProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('trophy');
  const [revealEffect, setRevealEffect] = useState<RevealEffect>('auto');
  const [allowReasons, setAllowReasons] = useState(true);
  const [selectedNomineeIds, setSelectedNomineeIds] = useState<string[]>([]);
  const [newNomineeName, setNewNomineeName] = useState('');
  const [newNomineeBio, setNewNomineeBio] = useState('');
  const [newNomineePhotoUrl, setNewNomineePhotoUrl] = useState('');
  const [uploadingQuickPhoto, setUploadingQuickPhoto] = useState(false);
  const [uploadingParticipantId, setUploadingParticipantId] = useState<string | null>(null);
  const [addingNominee, setAddingNominee] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const formRef = useRef<HTMLFormElement | null>(null);
  const activeGalaId = activeGala?.id;

  const resetForm = () => {
    setName('');
    setDescription('');
    setIcon('trophy');
    setRevealEffect('auto');
    setAllowReasons(true);
    setSelectedNomineeIds([]);
    setNewNomineeName('');
    setNewNomineeBio('');
    setNewNomineePhotoUrl('');
    setEditingId(null);
  };

  useEffect(() => {
    resetForm();
    setError('');
  }, [activeGalaId]);

  if (!activeGala) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#0D0F18] p-8 text-center sm:p-10">
        <p className="font-display text-2xl text-[#F5F2EB]">Primero crea o selecciona una gala</p>
        <p className="mt-2 text-sm text-[#A39E93]">
          Ve a «Organizar Gala» para crear tu evento y configurar sus categorías.
        </p>
      </div>
    );
  }

  const toggleNominee = (participantId: string) => {
    setSelectedNomineeIds((prev) =>
      prev.includes(participantId)
        ? prev.filter((id) => id !== participantId)
        : [...prev, participantId]
    );
  };

  const uploadImageFile = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        reject(new Error('Usa una imagen PNG, JPG o WEBP.'));
        return;
      }
      if (file.size > 2.5 * 1024 * 1024) {
        reject(new Error('La imagen debe pesar menos de 2.5 MB.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const res = await apiRequest<{ url: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({ dataUrl: reader.result, filename: file.name }),
          });
          resolve(res.url);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('No se pudo subir la foto'));
        }
      };
      reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      reader.readAsDataURL(file);
    });

  const handleQuickPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingQuickPhoto(true);
    setError('');
    try {
      const url = await uploadImageFile(file);
      setNewNomineePhotoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir fotografía');
    } finally {
      setUploadingQuickPhoto(false);
    }
  };

  const handleParticipantPhotoUpdate = async (
    participantId: string,
    file: File | null
  ) => {
    setUploadingParticipantId(participantId);
    setError('');
    try {
      const nextPhotoUrl = file ? await uploadImageFile(file) : '';
      await apiRequest(`/api/galas/${activeGala.id}/participants/${participantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ photoUrl: nextPhotoUrl }),
      });
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la foto');
    } finally {
      setUploadingParticipantId(null);
    }
  };

  const handleQuickAddNominee = async () => {
    const cleanName = newNomineeName.trim();
    if (cleanName.length < 2) {
      setError('El nombre del nominado debe tener al menos 2 caracteres.');
      return;
    }
    setAddingNominee(true);
    setError('');
    try {
      const res = await apiRequest<{ participant: ParticipantItem }>(
        `/api/galas/${activeGala.id}/participants`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            bio: newNomineeBio.trim(),
            photoUrl: newNomineePhotoUrl,
          }),
        }
      );
      setNewNomineeName('');
      setNewNomineeBio('');
      setNewNomineePhotoUrl('');
      setSelectedNomineeIds((prev) =>
        prev.includes(res.participant.id) ? prev : [...prev, res.participant.id]
      );
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo añadir el nominado');
    } finally {
      setAddingNominee(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      if (editingId) {
        await apiRequest(`/api/galas/${activeGala.id}/categories/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            description,
            icon,
            revealEffect,
            allowReasons,
            nomineeIds: selectedNomineeIds,
          }),
        });
      } else {
        await apiRequest(`/api/galas/${activeGala.id}/categories`, {
          method: 'POST',
          body: JSON.stringify({
            name,
            description,
            icon,
            revealEffect,
            allowReasons,
            active: true,
            nomineeIds: selectedNomineeIds,
          }),
        });
      }
      resetForm();
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar categoría');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditCategory = (cat: CategoryItem) => {
    setEditingId(cat.id);
    setName(cat.name);
    setDescription(cat.description);
    setIcon(cat.icon);
    setRevealEffect(cat.revealEffect);
    setAllowReasons(cat.allowReasons);
    setSelectedNomineeIds(cat.nomineeIds || []);
    setError('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleToggleActive = async (cat: CategoryItem) => {
    setError('');
    try {
      await apiRequest(`/api/galas/${activeGala.id}/categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !cat.active }),
      });
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el estado de la categoría');
    }
  };

  const handleToggleReasons = async (cat: CategoryItem) => {
    setError('');
    try {
      await apiRequest(`/api/galas/${activeGala.id}/categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ allowReasons: !cat.allowReasons }),
      });
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar los motivos');
    }
  };

  const handleDelete = async (catId: string) => {
    setError('');
    try {
      await apiRequest(`/api/galas/${activeGala.id}/categories/${catId}`, {
        method: 'DELETE',
      });
      if (editingId === catId) resetForm();
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la categoría');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    setError('');
    try {
      const next = [...categories];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      await apiRequest(`/api/galas/${activeGala.id}/categories/reorder`, {
        method: 'POST',
        body: JSON.stringify({ orderedIds: next.map((c) => c.id) }),
      });
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reordenar la categoría');
    }
  };

  const participantById = new Map(participants.map((p) => [p.id, p]));

  return (
    <div className="space-y-6 pb-16 sm:space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-end sm:pb-6">
        <div>
          <p className="text-xs font-medium tracking-wider uppercase text-[#D4AF37]">
            {activeGala.name}
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#F5F2EB] sm:text-4xl">
            Categorías y Participantes
          </h1>
          <p className="mt-1 text-xs text-[#A39E93] sm:text-sm">
            Ve añadiendo cada categoría, sus participantes nominados y la foto junto a cada nombre
            para la ceremonia.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Add / Edit Category + Nominees Form */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-white/10 bg-[#0D0F18] p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
            {editingId ? 'Editar categoría y sus nominados' : 'Nueva categoría con nominados'}
          </h2>
          {editingId && (
            <span className="text-xs font-medium text-[#D4AF37]">Modo edición activo</span>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-7">
            <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Nombre del premio
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. El más gracioso"
              className="min-h-[46px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Animación de revelación
            </label>
            <select
              value={revealEffect}
              onChange={(e) => setRevealEffect(e.target.value as RevealEffect)}
              className="min-h-[46px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            >
              {EFFECT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-12">
            <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Icono de la categoría
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {CATEGORY_ICON_OPTIONS.map((opt) => {
                const selected = icon === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIcon(opt.value)}
                    className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3E5AB]'
                        : 'border-white/10 bg-[#07080D] text-[#B6B1A6] hover:border-white/25 hover:text-[#F5F2EB]'
                    }`}
                  >
                    <CategoryIcon
                      icon={opt.value}
                      className={`h-4 w-4 shrink-0 ${selected ? 'text-[#D4AF37]' : 'text-[#A39E93]'}`}
                    />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="md:col-span-12">
            <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Descripción para los votantes
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explica brevemente qué se premia en esta categoría..."
              className="min-h-[46px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          {/* Per-category Nominees Assignment Block */}
          <div className="space-y-3 rounded-xl border border-white/10 bg-[#07080D] p-4 md:col-span-12">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold text-[#F5F2EB]">
                  <Users className="h-4 w-4 text-[#D4AF37]" />
                  <span>Nominados de esta categoría</span>
                </p>
                <p className="mt-0.5 text-xs text-[#8E897E]">
                  {selectedNomineeIds.length === 0
                    ? 'Si no marcas ninguno concreto, competirán todos los participantes de la gala.'
                    : `${selectedNomineeIds.length} ${
                        selectedNomineeIds.length === 1
                          ? 'nominado seleccionado'
                          : 'nominados seleccionados'
                      } específicamente para este premio.`}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedNomineeIds([])}
                  className={`min-h-[34px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                    selectedNomineeIds.length === 0
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3E5AB]'
                      : 'border-white/15 text-[#B6B1A6] hover:text-white'
                  }`}
                >
                  Todos abiertos
                </button>
                {participants.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedNomineeIds(participants.map((p) => p.id))}
                    className="min-h-[34px] rounded-lg border border-white/15 px-3 text-xs font-medium text-[#B6B1A6] hover:border-white/30 hover:text-white"
                  >
                    Marcar todos ({participants.length})
                  </button>
                )}
              </div>
            </div>

            {participants.length > 0 ? (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {participants.map((p) => {
                  const isChecked = selectedNomineeIds.includes(p.id);
                  const isUploadingThis = uploadingParticipantId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`flex min-h-[60px] items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors ${
                        isChecked
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15'
                          : 'border-white/10 bg-[#0D0F18] hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleNominee(p.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <AvatarDisplay
                          key={`cat-pick-${p.id}-${p.name}-${p.photoUrl || ''}`}
                          name={p.name}
                          photoUrl={p.photoUrl}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-[#F5F2EB]">{p.name}</p>
                          {p.bio && <p className="truncate text-[11px] text-[#8E897E]">{p.bio}</p>}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <label
                          title={p.photoUrl ? `Cambiar foto de ${p.name}` : `Subir foto de ${p.name}`}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-[#07080D] text-[#D4AF37] hover:border-[#D4AF37]"
                        >
                          <Camera className={`h-3.5 w-3.5 ${isUploadingThis ? 'animate-pulse' : ''}`} />
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={isUploadingThis}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = '';
                              if (file) void handleParticipantPhotoUpdate(p.id, file);
                            }}
                            className="sr-only"
                          />
                        </label>

                        {p.photoUrl && (
                          <button
                            type="button"
                            disabled={isUploadingThis}
                            onClick={() => void handleParticipantPhotoUpdate(p.id, null)}
                            title={`Quitar foto de ${p.name} (usar iniciales)`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#07080D] text-[#B6B1A6] hover:text-rose-300"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => toggleNominee(p.id)}
                          aria-label={isChecked ? `Quitar a ${p.name}` : `Seleccionar a ${p.name}`}
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                            isChecked
                              ? 'border-[#D4AF37] bg-[#D4AF37] text-[#07080D]'
                              : 'border-white/20'
                          }`}
                        >
                          {isChecked && <Check className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-white/10 p-3 text-xs text-[#8E897E]">
                Todavía no hay participantes registrados en la gala. Añade el primero abajo con su
                nombre y foto opcional.
              </p>
            )}

            {selectedNomineeIds.length === 1 && (
              <p className="text-xs text-amber-300/90">
                Consejo: añade o selecciona al menos 2 nominados para que los invitados puedan elegir.
              </p>
            )}

            {/* Quick-add nominee + creator photo directly inside category editor */}
            <div className="border-t border-white/10 pt-3">
              <p className="mb-2 text-xs font-medium text-[#B6B1A6]">
                Añadir participante / nominado con su foto
              </p>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="flex items-center gap-2 shrink-0">
                  <AvatarDisplay
                    key={`quick-add-${newNomineeName}-${newNomineePhotoUrl}`}
                    name={newNomineeName || 'NO'}
                    photoUrl={newNomineePhotoUrl}
                    size="sm"
                  />
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#0D0F18] px-3 text-xs font-medium text-[#F5F2EB] hover:border-[#D4AF37]">
                    <Camera className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>{uploadingQuickPhoto ? 'Subiendo...' : newNomineePhotoUrl ? 'Cambiar foto' : 'Foto'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingQuickPhoto}
                      onChange={handleQuickPhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  {newNomineePhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setNewNomineePhotoUrl('')}
                      title="Usar iniciales"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 text-[#B6B1A6] hover:text-rose-300"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  value={newNomineeName}
                  onChange={(e) => setNewNomineeName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickAddNominee();
                    }
                  }}
                  placeholder="Nombre del nominado (ej. Laura Gómez)"
                  className="min-h-[42px] flex-1 rounded-lg border border-white/15 bg-[#0D0F18] px-3 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
                <input
                  type="text"
                  value={newNomineeBio}
                  onChange={(e) => setNewNomineeBio(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickAddNominee();
                    }
                  }}
                  placeholder="Apodo opcional"
                  className="min-h-[42px] sm:w-40 rounded-lg border border-white/15 bg-[#0D0F18] px-3 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={addingNominee || uploadingQuickPhoto || newNomineeName.trim().length < 2}
                  onClick={handleQuickAddNominee}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-4 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/25 disabled:opacity-45"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {addingNominee ? 'Añadiendo...' : 'Añadir nominado'}
                </button>
              </div>
            </div>
          </div>

          <div className="md:col-span-12">
            <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#07080D] px-4 py-2.5">
              <div>
                <p className="text-sm font-medium text-[#F5F2EB]">
                  ¿Permitir motivos de nominación?
                </p>
                <p className="text-xs text-[#8E897E]">
                  Los votantes podrán escribir opcionalmente un texto antes de votar; si su elegido
                  gana, aparecerá debajo de su foto y nombre en la gala.
                </p>
              </div>
              <input
                type="checkbox"
                checked={allowReasons}
                onChange={(e) => setAllowReasons(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#D4AF37]"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[44px] w-full rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-[#B6B1A6] hover:bg-white/5 sm:w-auto"
            >
              Cancelar edición
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            {editingId ? 'Guardar categoría y nominados' : 'Añadir categoría'}
          </button>
        </div>
      </form>

      {/* Category Cards List */}
      {categories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#0D0F18]/50 p-10 text-center">
          <p className="font-display text-xl text-[#F5F2EB]">Gala vacía · Lista para personalizar</p>
          <p className="mt-1 text-sm text-[#A39E93]">
            Usa el formulario de arriba para ir añadiendo cada categoría y sus participantes con foto.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {categories.map((cat, idx) => {
            const assignedNominees = (cat.nomineeIds || [])
              .map((nid) => participantById.get(nid))
              .filter((p): p is ParticipantItem => Boolean(p));

            return (
              <div
                key={cat.id}
                className={`flex flex-col justify-between rounded-xl border p-4 transition-colors sm:p-5 ${
                  cat.active
                    ? 'border-white/12 bg-[#0D0F18]'
                    : 'border-white/5 bg-[#090A10] opacity-60'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CategoryIcon icon={cat.icon} className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                      <span className="font-mono-num text-xs text-[#A39E93]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <h3 className="truncate font-display text-xl font-semibold text-[#F5F2EB] sm:text-2xl">
                        {cat.name}
                      </h3>
                    </div>
                    <span className="shrink-0 font-mono-num text-xs text-[#D4AF37]">
                      {cat.voteCountOnly} votos
                    </span>
                  </div>

                  {cat.description && (
                    <p className="text-sm leading-relaxed text-[#A39E93]">{cat.description}</p>
                  )}

                  {/* Nominees assigned to this category */}
                  <div className="rounded-lg border border-white/8 bg-[#07080D] p-2.5">
                    {assignedNominees.length === 0 ? (
                      <p className="text-xs text-[#9F9A8F]">
                        Nominados:{' '}
                        <strong className="font-medium text-[#E2DDD2]">
                          Todos los participantes ({participants.length})
                        </strong>
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-[#D4AF37]">
                          Nominados ({assignedNominees.length}):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {assignedNominees.map((nom) => (
                            <span
                              key={nom.id}
                              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0D0F18] px-2 py-1 text-xs text-[#F5F2EB]"
                            >
                              <AvatarDisplay
                                key={`chip-${nom.id}-${nom.name}-${nom.photoUrl || ''}`}
                                name={nom.name}
                                photoUrl={nom.photoUrl}
                                size="sm"
                                className="h-5 w-5 text-[9px]"
                              />
                              <span className="max-w-[140px] truncate">{nom.name}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#8E897E]">
                    <span>
                      Efecto: {EFFECT_OPTIONS.find((e) => e.value === cat.revealEffect)?.label || 'Automático'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{cat.active ? 'Activa en votaciones' : 'Desactivada'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{cat.allowReasons ? 'Con motivos' : 'Sin motivos'}</span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleMove(idx, -1)}
                      disabled={idx === 0}
                      title="Subir orden"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 text-[#B6B1A6] hover:bg-white/5 disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, 1)}
                      disabled={idx === categories.length - 1}
                      title="Bajar orden"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 text-[#B6B1A6] hover:bg-white/5 disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleReasons(cat)}
                      className="inline-flex min-h-[40px] items-center rounded-lg border border-white/10 px-3 text-xs text-[#B6B1A6] hover:bg-white/5"
                    >
                      {cat.allowReasons ? 'Motivos: ON' : 'Motivos: OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(cat)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs text-[#B6B1A6] hover:bg-white/5"
                    >
                      {cat.active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {cat.active ? 'Desactivar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditCategory(cat)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-3 text-xs font-medium text-[#F3E5AB] hover:bg-[#D4AF37]/20"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar / Nominados
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(cat.id)}
                      aria-label={`Eliminar ${cat.name}`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rose-500/20 text-rose-300 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
