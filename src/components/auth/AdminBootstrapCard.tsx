import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import type { Profile } from '@/types';

type BootstrapState = 'checking' | 'eligible' | 'hidden';

interface Props {
  profile: Profile;
}

function translateBootstrapError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('já existe um administrador')) {
    return 'Um administrador já foi configurado. Suas permissões serão atualizadas.';
  }
  if (normalized.includes('não autorizado') || normalized.includes('nao autorizado')) {
    return 'Esta conta não é elegível para a configuração inicial de administrador.';
  }
  if (normalized.includes('conta desativada')) {
    return 'Esta conta está desativada e não pode concluir a configuração inicial.';
  }
  if (normalized.includes('não autenticado') || normalized.includes('nao autenticado') || normalized.includes('jwt')) {
    return 'Sua sessão expirou. Entre novamente para continuar.';
  }
  if (normalized.includes('failed to fetch') || normalized.includes('network')) {
    return 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.';
  }
  return 'Não foi possível concluir a configuração inicial. Tente novamente.';
}

export default function AdminBootstrapCard({ profile }: Props) {
  const { refreshProfile } = useAuth();
  const [state, setState] = useState<BootstrapState>('checking');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkedForUser = useRef<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // Guard: roda uma vez por usuário autenticado (evita loop/repetição).
    if (checkedForUser.current === profile.id) return;
    checkedForUser.current = profile.id;

    let cancelled = false;
    setError(null);

    async function checkEligibility() {
      // Candidato local: ativo e ainda não admin.
      if (!profile.active || profile.role === 'admin') {
        if (!cancelled && mounted.current) setState('hidden');
        return;
      }

      // Fonte de verdade no banco: só o primeiro usuário do Auth é elegível.
      const { data, error: rpcError } = await supabase.rpc('can_bootstrap_first_admin');

      if (cancelled || !mounted.current) return;

      if (rpcError || data !== true) {
        // Não elegível ou falha de verificação: não expor convite sem certeza.
        // Se já existe admin, atualiza estado local.
        if (!rpcError) {
          await refreshProfile();
        }
        if (!cancelled && mounted.current) setState('hidden');
        return;
      }

      setState('eligible');
    }

    void checkEligibility();
    return () => {
      cancelled = true;
    };
  }, [profile.active, profile.id, profile.role, refreshProfile]);

  async function handlePromote() {
    setConfirming(true);
    setError(null);
    try {
      const { error: rpcError } = await supabase.rpc('promote_first_admin');
      if (rpcError) {
        const msg = rpcError.message ?? '';
        // Condição esperada de corrida/estado: já existe admin.
        if (msg.toLowerCase().includes('já existe um administrador')) {
          await refreshProfile();
          if (mounted.current) setState('hidden');
          return;
        }
        if (mounted.current) setError(translateBootstrapError(msg));
        return;
      }

      await refreshProfile();
      if (mounted.current) setState('hidden');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (mounted.current) setError(translateBootstrapError(msg));
    } finally {
      if (mounted.current) setConfirming(false);
    }
  }

  if (state !== 'eligible') return null;

  return (
    <div
      className="mb-5 animate-fade-up rounded-2xl border border-primary-200/70 bg-gradient-to-r from-primary-50/90 via-white to-info-50/70 p-4 shadow-soft dark:border-primary-500/25 dark:from-primary-500/10 dark:via-ink-900 dark:to-info-500/10 sm:p-5"
      role="region"
      aria-label="Configuração inicial do administrador"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-100 text-primary-700 dark:bg-primary-500/20 dark:text-primary-200">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-primary-700 dark:text-primary-200">
              Configuração inicial
            </p>
            <h2 className="mt-1 text-sm font-semibold text-ink-900 dark:text-ink-50">
              Este ambiente ainda não possui administrador
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-600 dark:text-ink-300">
              O primeiro usuário do sistema pode assumir o perfil de administrador para concluir a
              configuração. Isso concede acesso administrativo (gestão de usuários, categorias,
              equipes e configurações). Só prossiga se esta for a conta responsável.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:pt-1">
          <button
            type="button"
            onClick={handlePromote}
            disabled={confirming}
            className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-primary-700 focus:outline-none focus:ring-4 focus:ring-primary-500/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {confirming ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Confirmando...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                Tornar-me administrador
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div
          className="mt-3 flex items-start gap-2 rounded-xl bg-danger-50 px-3 py-2 text-xs text-danger-700 dark:bg-danger-500/10 dark:text-danger-300"
          role="alert"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
