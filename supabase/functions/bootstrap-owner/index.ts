import { adminClient, cpfAlias, isValidCpf, json, normalizeCpf, validPassword } from '../_shared/security.ts';

function timingSafeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) difference |= (a[i % a.length] ?? 0) ^ (b[i % b.length] ?? 0);
  return difference === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, { 'Content-Type': 'application/json' });
  const expected = Deno.env.get('BOOTSTRAP_TOKEN') ?? '';
  const supplied = req.headers.get('x-bootstrap-token') ?? '';
  if (!expected || !supplied || !timingSafeEqual(expected, supplied)) return json({ error: 'Não autorizado.' }, 401);

  const admin = adminClient();
  let createdUserId: string | undefined;
  try {
    const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true });
    if ((count ?? 0) > 0) return json({ error: 'Bootstrap encerrado: já existe um perfil.' }, 409);
    const body = await req.json();
    if (!isValidCpf(body.cpf) || !validPassword(body.password) || typeof body.display_name !== 'string') {
      return json({ error: 'Use nome, CPF válido e senha entre 12 e 72 caracteres.' }, 400);
    }
    const cpf = normalizeCpf(body.cpf);
    const { digest, email } = await cpfAlias(cpf);
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password: body.password, email_confirm: true,
      user_metadata: { display_name: body.display_name.trim(), auth_method: 'cpf_alias_v1' },
    });
    if (createError || !created.user) throw createError ?? new Error('Usuário não criado');
    createdUserId = created.user.id;
    const { error: profileError } = await admin.from('profiles').insert({
      user_id: created.user.id, display_name: body.display_name.trim(), access_level: 'admin',
      app_role: 'administrador', cpf_last4: cpf.slice(-4),
    });
    if (profileError) throw profileError;
    const { error: identifierError } = await admin.from('login_identifiers').insert({ user_id: created.user.id, cpf_hash: digest });
    if (identifierError) throw identifierError;
    return json({ created: true, user_id: created.user.id, cpf_last4: cpf.slice(-4) }, 201);
  } catch (error) {
    if (createdUserId) await admin.auth.admin.deleteUser(createdUserId).catch(() => undefined);
    console.error('bootstrap-owner failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'Falha no bootstrap.' }, 500);
  }
});
