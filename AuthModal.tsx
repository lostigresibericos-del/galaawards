import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthUser } from '../types/gala';

interface AuthModalProps {
  open: boolean;
  initialMode: 'organizer' | 'invite';
  onClose: () => void;
  onSuccess: (user: AuthUser, token: string, joinedGalaId?: string) => Promise<void>;
}

export function AuthModal({ open, initialMode, onClose, onSuccess }: AuthModalProps) {
  const [roleTab, setRoleTab] = useState<'organizer' | 'invite'>(initialMode);
  const [subMode, setSubMode] = useState<'register' | 'login'>('register');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setRoleTab(initialMode);
      setError('');
    }
  }, [open, initialMode]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (subMode === 'login') {
        const res = await apiRequest<{ user: AuthUser; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        let joinedId: string | undefined;
        if (roleTab === 'invite' && inviteCode.trim()) {
          const j = await apiRequest<{ galaId: string }>('/api/auth/join-gala', {
            method: 'POST',
            body: JSON.stringify({ code: inviteCode.trim().toUpperCase() }),
          });
          joinedId = j.galaId;
        }
        await onSuccess(res.user, res.token, joinedId);
        onClose();
        return;
      }

      if (roleTab === 'organizer') {
        const res = await apiRequest<{ user: AuthUser; token: string }>(
          '/api/auth/register-organizer',
          {
            method: 'POST',
            body: JSON.stringify({
              displayName,
              email,
              password,
            }),
          }
        );
        await onSuccess(res.user, res.token);
        onClose();
      } else {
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
        await onSuccess(res.user, res.token, res.galaId);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0D0F18] p-5 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3.5">
          <div>
            <p className="text-xs font-medium tracking-wider uppercase text-[#D4AF37]">
              Acceso a Gala Awards
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#F5F2EB]">
              {roleTab === 'organizer' ? 'Organizador de Gala' : 'Invitado con Código'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#A39E93] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Role Selector */}
        <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-[#07080D] p-1">
          <button
            type="button"
            onClick={() => {
              setRoleTab('organizer');
              setError('');
            }}
            className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors ${
              roleTab === 'organizer'
                ? 'bg-[#D4AF37] text-[#07080D]'
                : 'text-[#A39E93] hover:text-white'
            }`}
          >
            Soy Organizador
          </button>
          <button
            type="button"
            onClick={() => {
              setRoleTab('invite');
              setError('');
            }}
            className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors ${
              roleTab === 'invite'
                ? 'bg-[#D4AF37] text-[#07080D]'
                : 'text-[#A39E93] hover:text-white'
            }`}
          >
            Tengo Invitación
          </button>
        </div>

        <div className="mt-3 flex items-center justify-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => setSubMode('register')}
            className={subMode === 'register' ? 'font-semibold text-[#D4AF37]' : 'text-[#8E897E]'}
          >
            Registrar cuenta
          </button>
          <span className="text-white/20">|</span>
          <button
            type="button"
            onClick={() => setSubMode('login')}
            className={subMode === 'login' ? 'font-semibold text-[#D4AF37]' : 'text-[#8E897E]'}
          >
            Iniciar sesión
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {roleTab === 'invite' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#B6B1A6]">
                Código de invitación
              </label>
              <div className="relative">
                <KeyRound className="absolute top-3 left-3 h-4 w-4 text-[#D4AF37]" />
                <input
                  type="text"
                  required={subMode === 'register'}
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="Ej. GALA-ABC123"
                  className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] pr-3 pl-9 font-mono-num text-sm tracking-wider text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            </div>
          )}

          {subMode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#B6B1A6]">
                Nombre o alias
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. Carlos Mendoza"
                className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#B6B1A6]">
              Correo electrónico
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nombre@correo.com"
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#B6B1A6]">
              Contraseña
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#07080D] px-3.5 text-sm text-[#F5F2EB] focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2.5 text-sm font-semibold text-[#07080D] hover:bg-[#E2C25B] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {busy
              ? 'Procesando...'
              : subMode === 'login'
                ? 'Entrar'
                : roleTab === 'organizer'
                  ? 'Crear cuenta de organizador'
                  : 'Registrarme con invitación'}
          </button>
        </form>
      </div>
    </div>
  );
}
