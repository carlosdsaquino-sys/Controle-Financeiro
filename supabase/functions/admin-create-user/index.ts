// Supabase Edge Function: admin-create-user
// Cria um usuário real no Supabase Auth (service_role, só server-side) e o perfil em public.profiles.
// Somente administradores autenticados e ativos podem chamar.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ALLOWED_ROLES = ['admin', 'financeiro', 'consulta'] as const;
type Role = (typeof ALLOWED_ROLES)[number];

interface CreateUserPayload {
  full_name?: string;
  fullName?: string;
  email?: string;
  password?: string;
  role?: string;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function isRole(value: string): value is Role {
  return (ALLOWED_ROLES as readonly string[]).includes(value);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json(405, { error: 'Método não permitido.' });

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return json(500, { error: 'Ambiente da função incompleto.' });
  }

  try {
    // --- Identificar o chamador e exigir admin ativo ---
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json(401, { error: 'Não autorizado.' });

    const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerData, error: callerError } = await supabaseAdmin.auth.getUser(token);
    const caller = callerData?.user;
    if (callerError || !caller) return json(401, { error: 'Não autorizado.' });

    const { data: callerProfile, error: callerProfileError } = await supabaseAdmin
      .from('profiles')
      .select('role, active')
      .eq('id', caller.id)
      .maybeSingle();

    if (callerProfileError) return json(500, { error: 'Não foi possível verificar permissão.' });
    if (!callerProfile || callerProfile.role !== 'admin' || callerProfile.active !== true) {
      return json(403, { error: 'Não autorizado. Somente administradores ativos podem criar usuários.' });
    }

    // --- Validar entrada ---
    let payload: CreateUserPayload;
    try {
      payload = await req.json();
    } catch {
      return json(400, { error: 'Corpo da requisição inválido.' });
    }

    const email = (payload.email ?? '').trim().toLowerCase();
    const password = payload.password ?? '';
    const fullName = (payload.full_name ?? payload.fullName ?? '').trim();
    const roleInput = (payload.role ?? 'consulta').trim().toLowerCase();

    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: 'E-mail inválido.' });
    if (!password || password.length < 6) return json(400, { error: 'A senha deve ter pelo menos 6 caracteres.' });
    if (!fullName || fullName.length > 120) return json(400, { error: 'Informe o nome completo.' });
    if (!isRole(roleInput)) return json(400, { error: 'Perfil inválido.' });

    const role: Role = roleInput;

    // --- Evitar duplicados no Auth ---
    // `createUser` já rejeita e-mail existente; tratamos o erro abaixo.
    const { data: createdData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (createError || !createdData.user) {
      const raw = (createError?.message ?? '').toLowerCase();
      const alreadyExists =
        raw.includes('already') || raw.includes('registered') || raw.includes('exists') || raw.includes('duplicate');
      return json(alreadyExists ? 409 : 400, {
        error: alreadyExists ? 'Já existe um usuário com este e-mail.' : 'Não foi possível criar o usuário no Authentication.',
      });
    }

    const userId = createdData.user.id;

    // --- Criar perfil na estrutura existente (compatível com o trigger handle_new_user) ---
    const nowIso = new Date().toISOString();
    const { error: profileError } = await supabaseAdmin.from('profiles').upsert(
      {
        id: userId,
        email,
        full_name: fullName,
        role,
        active: true,
        updated_at: nowIso,
      },
      { onConflict: 'id' },
    );

    if (profileError) {
      // Evitar perfil inconsistente: reverter o usuário recém-criado no Auth.
      await supabaseAdmin.auth.admin.deleteUser(userId);
      return json(500, { error: 'Não foi possível criar o perfil. A criação foi revertida.' });
    }

    return json(200, {
      user: { id: userId, email, full_name: fullName, role, active: true },
    });
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : 'Erro interno.' });
  }
});
