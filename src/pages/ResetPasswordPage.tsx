import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';

export default function ResetPasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => navigate('/', { replace: true }), 1800);
    return () => window.clearTimeout(timer);
  }, [success, navigate]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('As senhas não coincidem.');
      return;
    }
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setSuccess(true);
    } catch {
      setError('Não foi possível redefinir a senha. Solicite um novo link de recuperação.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute -left-32 top-0 h-96 w-96 rounded-full bg-primary-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-32 bottom-0 h-96 w-96 rounded-full bg-primary-500/10 blur-3xl" />

      <div className="relative w-full max-w-md animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-br from-primary-500 to-primary-600 text-white shadow-glow">
            <KeyRound className="h-8 w-8" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-ink-900 dark:text-white">
            Redefinir senha
          </h1>
          <p className="mt-1.5 text-sm text-ink-500 dark:text-ink-400">
            Defina uma nova senha para acessar sua conta.
          </p>
        </div>

        <div className="card p-6 shadow-lg sm:p-8">
          {success ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="h-10 w-10 text-positive-600" />
              <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">
                Senha alterada com sucesso.
              </p>
              <p className="text-xs text-ink-500 dark:text-ink-400">
                Você será redirecionado(a) para o painel.
              </p>
            </div>
          ) : !session ? (
            <div className="space-y-4 text-center">
              <div className="alert-error justify-center" role="alert">
                <Lock className="h-4 w-4 shrink-0" />
                Link inválido ou expirado.
              </div>
              <p className="text-xs leading-relaxed text-ink-500 dark:text-ink-400">
                Solicite um novo link de recuperação na tela de login.
              </p>
              <button
                type="button"
                className="btn-primary w-full"
                onClick={() => navigate('/login', { replace: true })}
              >
                Voltar para o login
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="new-password" className="label">Nova senha</label>
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="input"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="confirm-password" className="label">Confirmar nova senha</label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="input"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                />
              </div>

              {error && (
                <div className="alert-error" role="alert">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <button type="submit" disabled={saving} className="btn-primary w-full">
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Salvando...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" /> Redefinir senha
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
