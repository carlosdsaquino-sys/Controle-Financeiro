import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';

interface LoginLocationState {
  from?: { pathname?: string };
}

function translateAuthError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const code = (error as { code?: string } | null)?.code;
  const normalized = message.toLowerCase();

  if (code === 'invalid_credentials' || normalized.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos. Verifique os dados e tente novamente.';
  }
  if (code === 'email_not_confirmed' || normalized.includes('email not confirmed')) {
    return 'Seu e-mail ainda não foi confirmado. Confirme o e-mail antes de entrar.';
  }
  if (
    code === 'over_request_rate_limit' ||
    normalized.includes('rate limit') ||
    normalized.includes('too many requests')
  ) {
    return 'Muitas tentativas de acesso. Aguarde alguns instantes e tente novamente.';
  }
  if (normalized.includes('failed to fetch') || normalized.includes('network error')) {
    return 'Não foi possível conectar ao servidor. Verifique sua internet.';
  }
  return 'Não foi possível entrar. Tente novamente.';
}

export default function LoginPage() {
  const { signIn, session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sendingRecovery, setSendingRecovery] = useState(false);
  const [recoverySent, setRecoverySent] = useState(false);

  const from = (location.state as LoginLocationState | null)?.from?.pathname;
  const redirectTo = from && from !== '/login' ? from : '/';

  useEffect(() => {
    if (session) navigate(redirectTo, { replace: true });
  }, [session, navigate, redirectTo]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword() {
    setError(null);
    setRecoverySent(false);
    const target = email.trim();
    if (!target) {
      setError('Informe seu e-mail para receber o link de recuperação.');
      return;
    }
    setSendingRecovery(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(target, {
        redirectTo: `${window.location.origin}/redefinir-senha`,
      });
      if (resetError) throw resetError;
      setRecoverySent(true);
    } catch {
      setError('Não foi possível enviar o link de recuperação. Tente novamente.');
    } finally {
      setSendingRecovery(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute -left-32 top-0 h-96 w-96 rounded-full bg-primary-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-32 bottom-0 h-96 w-96 rounded-full bg-primary-500/10 blur-3xl" />

      <div className="relative w-full max-w-md animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="relative grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-br from-primary-500 to-primary-600 text-white shadow-glow">
            <img src="/logo-zuno.png" alt="ZUNO" className="h-16 w-16 rounded-3xl object-contain" />
            <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-[3px] border-ink-50 bg-primary-400 dark:border-ink-950 dark:bg-primary-500" />
          </div>
          <p className="mt-5 text-[10px] font-extrabold uppercase tracking-[0.25em] text-primary-600 dark:text-ink-200">
            Controle Financeiro
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink-900 dark:text-white">
            ZUNO
          </h1>
          <p className="mt-1.5 text-sm text-ink-500 dark:text-ink-400">
            Acesse com suas credenciais corporativas
          </p>
        </div>

        <div className="card p-6 shadow-lg sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="label">E-mail</label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                className="input"
                placeholder="voce@empresa.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="password" className="label">Senha</label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  className="input pr-11"
                  placeholder="Sua senha"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  disabled={loading}
                  title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-ink-400 transition hover:text-ink-700 disabled:opacity-50 dark:hover:text-ink-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="alert-error" role="alert">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Entrando...
                </>
              ) : (
                <>
                  Entrar
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={loading || sendingRecovery}
                className="text-xs font-semibold text-primary-700 transition hover:text-primary-800 disabled:opacity-50 dark:text-ink-200 dark:hover:text-white"
              >
                {sendingRecovery ? 'Enviando link...' : 'Esqueci minha senha'}
              </button>
              {recoverySent && (
                <p className="rounded-xl bg-positive-50 px-3 py-2 text-center text-xs leading-relaxed text-positive-700 dark:bg-positive-500/10 dark:text-positive-300">
                  Se o e-mail estiver cadastrado, enviamos um link de recuperação. Verifique sua
                  caixa de entrada.
                </p>
              )}
            </div>
          </form>

          <p className="mt-6 flex items-start gap-2 rounded-xl bg-info-50/80 p-3 text-xs leading-relaxed text-info-700 dark:bg-primary-500/10 dark:text-ink-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            Acesso restrito a usuários cadastrados. Não há cadastro público; novas contas são
            criadas por um administrador.
          </p>
        </div>
      </div>
    </div>
  );
}
