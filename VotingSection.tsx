import { useEffect, useState } from 'react';
import { Check, CheckCircle2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AvatarDisplay } from './AvatarDisplay';
import { CategoryIcon } from './CategoryIcon';
import type { AuthUser, GalaMembership, VotingBoothData } from '../types/gala';

interface VotingSectionProps {
  user: AuthUser | null;
  memberships: GalaMembership[];
  activeGalaId: string | null;
  initialInviteCode: string;
  onAuthSuccess: (user: AuthUser, token: string, joinedGalaId?: string) => Promise<void>;
  onOpenAuthModal: (mode: 'organizer' | 'invite') => void;
}

export function VotingSection({
  user,
  memberships,
  activeGalaId,
  initialInviteCode,
  onAuthSuccess,
  onOpenAuthModal,
}: VotingSectionProps) {
  const [selectedGalaId, setSelectedGalaId] = useState<string | null>(
    memberships[0]?.gala_id || activeGalaId
  );
  const [booth, setBooth] = useState<VotingBoothData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Inline invite code join for unauthenticated or non-member users
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [inviteInfo, setInviteInfo] = useState<{
    galaName: string;
    participantName?: string;
    alreadyRegistered?: boolean;
  } | null>(null);
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Ballot selection map: categoryId -> nomineeId
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [submittingVotes, setSubmittingVotes] = useState(false);
  const [receiptMsg, setReceiptMsg] = useState('');

  useEffect(() => {
    if (initialInviteCode) {
      setInviteCode(initialInviteCode);
    }
  }, [initialInviteCode]);

  useEffect(() => {
    if (!user) {
      setSelectedGalaId(null);
      setBooth(null);
      setInviteInfo(null);
      setSelections({});
      setReasons({});
      setReceiptMsg('');
      setError('');
      return;
    }
    if (user.role === 'participant') {
      if (memberships.length > 0 && (!selectedGalaId || !memberships.some((m) => m.gala_id === selectedGalaId))) {
        setSelectedGalaId(memberships[0].gala_id);
      }
      return;
    }
    if (!selectedGalaId && memberships.length > 0) {
      setSelectedGalaId(memberships[0].gala_id);
    } else if (!selectedGalaId && activeGalaId) {
      setSelectedGalaId(activeGalaId);
    }
  }, [user, memberships, activeGalaId, selectedGalaId]);

  const loadBooth = async (galaId: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<VotingBoothData>(`/api/vote/${galaId}`);
      setBooth(data);
    } catch (err) {
      setBooth(null);
      setError(err instanceof Error ? err.message : 'No se pudo cargar la papeleta.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && selectedGalaId) {
      void loadBooth(selectedGalaId);
    } else {
      setBooth(null);
    }
  }, [user, user?.displayName, selectedGalaId]);

  const handleValidateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setError('');
    setAuthBusy(true);
    try {
      const res = await apiRequest<{
        valid: boolean;
        kind: string;
        participantName?: string;
        alreadyRegistered?: boolean;
        gala: { id: string; name: string };
      }>('/api/auth/validate-invite', {
        method: 'POST',
        body: JSON.stringify({ code: inviteCode.trim().toUpperCase() }),
      });

      if (user) {
        await apiRequest('/api/auth/join-gala', {
          method: 'POST',
          body: JSON.stringify({ code: inviteCode.trim().toUpperCase() }),
        });
        setSelectedGalaId(res.gala.id);
        await loadBooth(res.gala.id);
      } else {
        setInviteInfo({
          galaName: res.gala.name,
          participantName: res.participantName,
          alreadyRegistered: res.alreadyRegistered,
        });
        if (res.participantName) {
          setDisplayName(res.participantName);
        }
        if (res.alreadyRegistered) {
          setAuthTab('login');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código no válido');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleInviteAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setError('');
    try {
      if (authTab === 'register') {
        const res = await apiRequest<{ user: AuthUser; token: string; galaId: string }>(
          '/api/auth/register-invite',
          {
            method: 'POST',
            body: JSON.stringify({
              code: inviteCode.trim().toUpperCase(),
              displayName,
              email,
              password,
            }),
          }
        );
        await onAuthSuccess(res.user, res.token);
        setSelectedGalaId(res.galaId);
      } else {
        const res = await apiRequest<{ user: AuthUser; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        await onAuthSuccess(res.user, res.token);
        if (inviteCode.trim()) {
          const joined = await apiRequest<{ galaId: string }>('/api/auth/join-gala', {
            method: 'POST',
            body: JSON.stringify({ code: inviteCode.trim().toUpperCase() }),
          });
          setSelectedGalaId(joined.galaId);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitBallot = async () => {
    if (!booth) return;
    const pendingVotes = Object.entries(selections)
      .filter(([catId]) => !booth.votedCategoryIds.includes(catId))
      .map(([categoryId, nomineeId]) => ({
        categoryId,
        nomineeId,
        reason: (reasons[categoryId] || '').trim().slice(0, 300),
      }));

    if (pendingVotes.length === 0) {
      setError('Selecciona al menos un nominado en una categoría abierta.');
      return;
    }

    setSubmittingVotes(true);
    setError('');
    setReceiptMsg('');
    try {
      await apiRequest(`/api/vote/${booth.gala.id}`, {
        method: 'POST',
        body: JSON.stringify({ votes: pendingVotes }),
      });
      setSelections({});
      setReasons({});
      setReceiptMsg(
        `¡Tu voto anónimo en ${pendingVotes.length} ${
          pendingVotes.length === 1 ? 'categoría' : 'categorías'
        } ha sido sellado en la urna!`
      );
      await loadBooth(booth.gala.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar tu voto');
    } finally {
      setSubmittingVotes(false);
    }
  };

  // Unauthenticated or needs to enter invite code
  if (!user || (!booth && !loading)) {
    return (
      <div className="mx-auto max-w-xl space-y-6 pb-16">
        <div className="space-y-2 text-center">
          <p className="text-xs font-medium tracking-[0.2em] uppercase text-[#D4AF37]">
            Urna anónima con invitación
          </p>
          <h1 className="font-display text-4xl font-semibold text-[#F5F2EB]">
            Cabina de Votaciones
          </h1>
          <p className="text-sm text-[#A39E93]">
            Introduce el código compartido por WhatsApp para registrarte y votar de forma anónima.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {!inviteInfo ? (
          <form
            onSubmit={handleValidateInvite}
            className="space-y-4 rounded-2xl border border-white/10 bg-[#0D0F18] p-6 sm:p-8"
          >
            <div>
              <label htmlFor="vote-code-input" className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                Código de invitación (Gala o personal)
              </label>
              <input
                id="vote-code-input"
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="Ej. GALA-ABC123 o INV-XYZ789"
                className="min-h-[48px] w-full rounded-lg border border-white/15 bg-[#07080D] px-4 font-mono-num text-base tracking-widest text-[#F5F2EB] placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-[#6E6A61] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-3 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              {authBusy ? 'Verificando código...' : 'Validar código y continuar'}
            </button>

            {!user && (
              <div className="border-t border-white/10 pt-4 text-center">
                <button
                  type="button"
                  onClick={() => onOpenAuthModal('invite')}
                  className="text-xs font-medium text-[#D4AF37] hover:underline"
                >
                  ¿Ya te registraste antes? Inicia sesión con tu correo
                </button>
              </div>
            )}
          </form>
        ) : (
          <form
            onSubmit={handleInviteAuthSubmit}
            className="space-y-5 rounded-2xl border border-white/10 bg-[#0D0F18] p-6 sm:p-8"
          >
            <div className="border-b border-white/10 pb-4">
              <p className="text-xs font-medium text-[#D4AF37]">Invitación confirmada</p>
              <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
                {inviteInfo.galaName}
              </h2>
              {inviteInfo.participantName && (
                <p className="mt-1 text-xs text-[#B6B1A6]">
                  Pase personal para: <strong>{inviteInfo.participantName}</strong>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#07080D] p-1">
              <button
                type="button"
                onClick={() => setAuthTab('register')}
                className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors ${
                  authTab === 'register'
                    ? 'bg-[#D4AF37] text-[#07080D]'
                    : 'text-[#B6B1A6] hover:text-white'
                }`}
              >
                Crear cuenta nueva
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('login')}
                className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors ${
                  authTab === 'login'
                    ? 'bg-[#D4AF37] text-[#07080D]'
                    : 'text-[#B6B1A6] hover:text-white'
                }`}
              >
                Ya tengo cuenta
              </button>
            </div>

            {authTab === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                  Tu nombre o alias
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="min-h-[46px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="min-h-[46px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#B6B1A6]">
                Contraseña (mínimo 6 caracteres)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-[46px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="min-h-[48px] w-full rounded-lg bg-[#D4AF37] px-5 py-3 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50"
            >
              {authBusy
                ? 'Accediendo...'
                : authTab === 'register'
                  ? 'Registrarme y entrar a votar'
                  : 'Iniciar sesión y votar'}
            </button>
          </form>
        )}
      </div>
    );
  }

  if (loading && !booth) {
    return (
      <div className="py-16 text-center text-sm text-[#A39E93]">
        Cargando papeleta secreta...
      </div>
    );
  }

  if (!booth) return null;

  const isOpen = booth.gala.status === 'voting_open';
  const pendingCount = Object.keys(selections).filter(
    (cid) => !booth.votedCategoryIds.includes(cid)
  ).length;
  const allVoted =
    booth.categories.length > 0 &&
    booth.categories.every((c) => booth.votedCategoryIds.includes(c.id));

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-24">
      {/* Gala Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[#D4AF37]">
            <ShieldCheck className="h-4 w-4" />
            <span>Voto 100% anónimo · Sin resultados visibles</span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#F5F2EB] sm:text-4xl">
            {booth.gala.name}
          </h1>
          <p className="text-xs text-[#A39E93]">
            {booth.votedCategoryIds.length} de {booth.categories.length} categorías votadas
          </p>
        </div>

        {memberships.length > 1 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedGalaId || ''}
              onChange={(e) => setSelectedGalaId(e.target.value)}
              className="min-h-[42px] rounded-lg border border-white/15 bg-[#0D0F18] px-3 text-xs text-[#F5F2EB]"
            >
              {memberships.map((m) => (
                <option key={m.gala_id} value={m.gala_id}>
                  {m.gala_name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!isOpen && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <Lock className="h-5 w-5 shrink-0" />
          <span>
            {booth.gala.status === 'draft'
              ? 'Las votaciones aún no han sido abiertas por el organizador.'
              : 'Las votaciones están cerradas. Los resultados se desvelarán en la gala en directo.'}
          </span>
        </div>
      )}

      {receiptMsg && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/12 p-4 text-sm text-emerald-200"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{receiptMsg}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {allVoted && (
        <div className="rounded-2xl border border-[#D4AF37]/30 bg-[#0D0F18] p-8 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#D4AF37]" />
          <h2 className="mt-3 font-display text-3xl font-semibold text-[#F5F2EB]">
            ¡Has completado todas tus votaciones!
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#A39E93]">
            Tus elecciones están cifradas en la urna secreta. Prepárate para descubrir a los
            ganadores durante la ceremonia en directo.
          </p>
        </div>
      )}

      {/* Category Ballot Cards */}
      <div className="space-y-8">
        {booth.categories.map((cat, idx) => {
          const alreadyVoted = booth.votedCategoryIds.includes(cat.id);
          const chosenNomineeId = selections[cat.id];

          return (
            <section
              key={cat.id}
              className="space-y-5 rounded-2xl border border-white/10 bg-[#0D0F18] p-5 sm:p-7"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CategoryIcon icon={cat.icon} className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span className="font-mono-num text-xs text-[#D4AF37]">
                      Categoría {String(idx + 1).padStart(2, '0')}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-semibold text-[#F5F2EB] sm:text-3xl">
                    {cat.name}
                  </h2>
                  {cat.description && (
                    <p className="text-sm text-[#A39E93]">{cat.description}</p>
                  )}
                </div>

                {alreadyVoted && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                    <Lock className="h-3.5 w-3.5" />
                    Voto sellado
                  </span>
                )}
              </div>

              {alreadyVoted ? (
                <p className="py-3 text-sm text-[#8E897E]">
                  Ya emitiste tu voto anónimo en esta categoría. Por privacidad, la opción elegida no
                  se muestra ni se asocia a tu cuenta.
                </p>
              ) : (
                <div className="space-y-4">
                  {isOpen && cat.allowReasons && (
                    <div className="rounded-xl border border-[#D4AF37]/25 bg-[#07080D] p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <label
                          htmlFor={`reason-${cat.id}`}
                          className="text-xs font-medium text-[#F3E5AB]"
                        >
                          Texto o motivo opcional (antes de votar)
                        </label>
                        <span className="font-mono-num text-[11px] text-[#8E897E]">
                          {(reasons[cat.id] || '').length}/300
                        </span>
                      </div>
                      <textarea
                        id={`reason-${cat.id}`}
                        rows={2}
                        maxLength={300}
                        value={reasons[cat.id] || ''}
                        onChange={(e) =>
                          setReasons((prev) => ({
                            ...prev,
                            [cat.id]: e.target.value,
                          }))
                        }
                        placeholder="Opcional: escribe por qué votas en esta categoría (si gana tu elegido, saldrá debajo de su foto y nombre en la gala)..."
                        className="w-full rounded-lg border border-white/15 bg-[#0D0F18] p-3 text-sm text-[#F5F2EB] placeholder:text-[#6E6A61] focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                  )}

                  {(() => {
                    const categoryParticipants =
                      cat.nomineeIds && cat.nomineeIds.length > 0
                        ? booth.participants.filter((p) => cat.nomineeIds.includes(p.id))
                        : booth.participants;

                    if (categoryParticipants.length === 0) {
                      return (
                        <p className="rounded-xl border border-dashed border-white/10 bg-[#07080D] p-4 text-xs text-[#8E897E]">
                          El organizador aún no ha asignado nominados a esta categoría.
                        </p>
                      );
                    }

                    return (
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {categoryParticipants.map((nominee) => {
                          const disabledSelf = !booth.gala.allowSelfVote && nominee.isSelf;
                          const isSelected = chosenNomineeId === nominee.id;

                          return (
                            <button
                              key={nominee.id}
                              type="button"
                              disabled={!isOpen || disabledSelf}
                              onClick={() =>
                                setSelections((prev) => ({
                                  ...prev,
                                  [cat.id]: nominee.id,
                                }))
                              }
                              className={`flex min-h-[72px] items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all active:scale-[0.99] ${
                                isSelected
                                  ? 'border-[#D4AF37] bg-[#D4AF37]/15'
                                  : 'border-white/10 bg-[#07080D] hover:border-white/25'
                              } ${disabledSelf || !isOpen ? 'cursor-not-allowed opacity-45' : ''}`}
                            >
                              <AvatarDisplay
                                key={`${nominee.id}-${nominee.name}-${nominee.photoUrl || ''}`}
                                name={nominee.name}
                                photoUrl={nominee.photoUrl}
                                size="md"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-base font-medium text-[#F5F2EB] sm:text-sm">
                                  {nominee.name}
                                </p>
                                {disabledSelf ? (
                                  <p className="text-xs text-[#8E897E]">Tu perfil (autovoto bloqueado)</p>
                                ) : nominee.bio ? (
                                  <p className="truncate text-xs text-[#8E897E]">{nominee.bio}</p>
                                ) : null}
                              </div>
                              <div
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                                  isSelected
                                    ? 'border-[#D4AF37] bg-[#D4AF37] text-[#07080D]'
                                    : 'border-white/20'
                                }`}
                              >
                                {isSelected && <Check className="h-3.5 w-3.5" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Confirm Sticky Action Bar (only when pending votes exist) */}
      {isOpen && pendingCount > 0 && (
        <div className="sticky bottom-3 z-20 mx-auto max-w-4xl rounded-xl border border-[#D4AF37]/40 bg-[#0B0D14]/95 p-3.5 shadow-2xl backdrop-blur-md sm:p-4">
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <p className="text-sm text-[#F5F2EB]">
              Tienes <strong className="font-mono-num text-[#D4AF37]">{pendingCount}</strong>{' '}
              {pendingCount === 1 ? 'voto listo' : 'votos listos'} para confirmar.
            </p>
            <button
              type="button"
              disabled={submittingVotes}
              onClick={handleSubmitBallot}
              className="min-h-[48px] w-full rounded-lg bg-[#D4AF37] px-6 py-2.5 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50 sm:w-auto"
            >
              {submittingVotes ? 'Sellando votos...' : 'Confirmar voto anónimo'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
