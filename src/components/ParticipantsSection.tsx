import { useEffect, useState } from 'react';
import { Check, Copy, Edit3, Plus, Share2, Trash2, Upload, UserCheck } from 'lucide-react';
import { apiRequest, copyTextSafely, GENERATED_ASSETS } from '../lib/api';
import { AvatarDisplay } from './AvatarDisplay';
import type { GalaSummary, ParticipantItem } from '../types/gala';

interface ParticipantsSectionProps {
  activeGala: GalaSummary | null;
  participants: ParticipantItem[];
  onRefreshGala: (galaId?: string) => Promise<void>;
}

export function ParticipantsSection({
  activeGala,
  participants,
  onRefreshGala,
}: ParticipantsSectionProps) {
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const activeGalaId = activeGala?.id;

  const resetForm = () => {
    setName('');
    setBio('');
    setPhotoUrl('');
    setEditingId(null);
  };

  useEffect(() => {
    resetForm();
    setError('');
  }, [activeGalaId]);

  if (!activeGala) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#0D0F18] p-10 text-center">
        <p className="font-display text-2xl text-[#F5F2EB]">Primero crea o selecciona una gala</p>
        <p className="mt-2 text-sm text-[#A39E93]">
          Ve a «Organizar Gala» para dar de alta tu evento y después añadir a los nominados.
        </p>
      </div>
    );
  }

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Usa una imagen PNG, JPG o WEBP.');
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      setError('La imagen debe pesar menos de 2.5 MB.');
      return;
    }
    setUploadingPhoto(true);
    setError('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ url: string }>('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result, filename: file.name }),
        });
        setPhotoUrl(res.url);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al subir fotografía');
      } finally {
        setUploadingPhoto(false);
      }
    };
    reader.onerror = () => {
      setUploadingPhoto(false);
      setError('No se pudo leer el archivo de imagen.');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await apiRequest(`/api/galas/${activeGala.id}/participants/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, bio, photoUrl }),
        });
      } else {
        await apiRequest(`/api/galas/${activeGala.id}/participants`, {
          method: 'POST',
          body: JSON.stringify({ name, bio, photoUrl }),
        });
      }
      resetForm();
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar participante');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (partId: string) => {
    setError('');
    try {
      await apiRequest(`/api/galas/${activeGala.id}/participants/${partId}`, {
        method: 'DELETE',
      });
      if (editingId === partId) resetForm();
      await onRefreshGala(activeGala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el participante');
    }
  };

  const handleCopyInvite = async (p: ParticipantItem) => {
    const url = `${window.location.origin}/?code=${encodeURIComponent(p.inviteCode)}`;
    const ok = await copyTextSafely(url);
    if (ok) {
      setCopiedId(p.id);
      setTimeout(() => setCopiedId(null), 2000);
    } else {
      setError('No se pudo copiar el enlace al portapapeles.');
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
            Participantes y Códigos de Invitación
          </h1>
        </div>
        <span className="font-mono-num text-sm text-[#B6B1A6]">
          {participants.length} participantes ·{' '}
          {participants.filter((p) => p.isRegistered).length} registrados
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Add / Edit Participant */}
      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-white/10 bg-[#0D0F18] p-4 sm:p-6"
      >
        <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
          {editingId ? 'Editar participante' : 'Añadir participante'}
        </h2>

        <div className="grid gap-5 md:grid-cols-12 md:items-center">
          <div className="flex items-center gap-4 md:col-span-4">
            <AvatarDisplay
              key={`form-part-${editingId || 'new'}-${name}-${photoUrl}`}
              name={name || 'NG'}
              photoUrl={photoUrl}
              size="lg"
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-[#07080D] px-3.5 py-2 text-xs font-medium text-[#F5F2EB] hover:border-[#D4AF37]">
                  <Upload className={`h-3.5 w-3.5 text-[#D4AF37] ${uploadingPhoto ? 'animate-pulse' : ''}`} />
                  {uploadingPhoto ? 'Subiendo...' : photoUrl ? 'Cambiar foto' : 'Subir foto'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingPhoto}
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-white/15 px-3 text-xs text-[#B6B1A6] hover:text-rose-300"
                  >
                    Quitar foto
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-[#8E897E]">
                <button
                  type="button"
                  onClick={() => setPhotoUrl(GENERATED_ASSETS.avatar1)}
                  className="hover:text-[#D4AF37]"
                >
                  Retrato 1
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setPhotoUrl(GENERATED_ASSETS.avatar2)}
                  className="hover:text-[#D4AF37]"
                >
                  Retrato 2
                </button>
              </div>
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Nombre del participante
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Lucía Fernández"
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
              Apodo o descripción breve (opcional)
            </label>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Ej. Directora de memes oficiales"
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[44px] w-full rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-[#B6B1A6] sm:w-auto"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            {editingId ? 'Guardar cambios' : 'Añadir y generar código'}
          </button>
        </div>
      </form>

      {/* Participants Grid */}
      {participants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#0D0F18]/50 p-10 text-center">
          <p className="font-display text-xl text-[#F5F2EB]">Aún no has añadido participantes</p>
          <p className="mt-1 text-sm text-[#A39E93]">
            Cada participante recibirá un código personal de invitación para registrarse y votar sin
            autovoto.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {participants.map((p) => {
            const inviteLink = `${window.location.origin}/?code=${encodeURIComponent(p.inviteCode)}`;
            const waHref = `https://wa.me/?text=${encodeURIComponent(
              `Hola ${p.name}, aquí tienes tu invitación personal para votar en ${activeGala.name}. Tu código único es ${p.inviteCode}: ${inviteLink}`
            )}`;

            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D0F18] p-5"
              >
                <div className="flex items-start gap-4">
                  <AvatarDisplay
                    key={`${p.id}-${p.name}-${p.photoUrl || ''}`}
                    name={p.name}
                    photoUrl={p.photoUrl}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="truncate font-display text-2xl font-semibold text-[#F5F2EB]">
                      {p.name}
                    </h3>
                    {p.bio && <p className="line-clamp-2 text-xs text-[#A39E93]">{p.bio}</p>}
                    <div className="pt-1 text-xs text-[#8E897E]">
                      <span>Código: </span>
                      <span className="font-mono-num font-semibold text-[#D4AF37]">
                        {p.inviteCode}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      {p.isRegistered ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <UserCheck className="h-3.5 w-3.5" />
                          Cuenta registrada
                        </span>
                      ) : (
                        <span className="text-[#8E897E]">Pendiente de registro</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyInvite(p)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs text-[#F5F2EB] hover:bg-white/5"
                    >
                      {copiedId === p.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === p.id ? 'Copiado' : 'Enlace'}
                    </button>

                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(p.id);
                        setName(p.name);
                        setBio(p.bio);
                        setPhotoUrl(p.photoUrl);
                      }}
                      aria-label={`Editar a ${p.name}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-[#B6B1A6] hover:bg-white/5"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id)}
                      aria-label={`Eliminar a ${p.name}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/20 text-rose-300 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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
