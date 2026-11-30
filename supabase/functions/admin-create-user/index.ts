import { adminClient, corsFor, cpfAlias, isValidCpf, json, normalizeCpf, validPassword } from '../_shared/security.ts';

const roles = new Set(['administrador', 'credito', 'flavia', 'peterson', 'investidor']);

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  if (!cors.allowed) return json({ error: 'Origem não autorizada.' }, 403, cors.headers);
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, cors.headers);

  const authorization = req.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Autenticação obrigatória.' }, 401, cors.headers);

  let createdUserId: string | undefined;
  const admin = adminClient();
  try {
    const token = authorization.slice('Bearer '.length);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: 'Sessão inválida.' }, 401, cors.headers);
    const { data: caller } = await admin.from('profiles').select('app_role,active').eq('user_id', authData.user.id).single();
    if (caller?.app_role !== 'administrador' || !caller.active) return json({ error: 'Apenas administradores podem criar acessos.' }, 403, cors.headers);

    const body = await req.json();
    if (!isValidCpf(body.cpf) || !validPassword(body.password) || !roles.has(body.app_role) || typeof body.display_name !== 'string') {
      return json({ error: 'Dados inválidos. Use CPF válido e senha entre 12 e 72 caracteres.' }, 400, cors.headers);
    }
    if (body.app_role === 'investidor' && !body.investor_id) return json({ error: 'O perfil Investidor exige um cadastro vinculado.' }, 400, cors.headers);
    if (body.app_role !== 'investidor' && body.investor_id) return json({ error: 'Perfis internos não podem ser vinculados a um investidor.' }, 400, cors.headers);

    const cpf = normalizeCpf(body.cpf);
    const { digest, email } = await cpfAlias(cpf);
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password: body.password,
      email_confirm: true,
      user_metadata: { display_name: body.display_name.trim(), auth_method: 'cpf_alias_v1' },
    });
    if (createError || !created.user) {
      const duplicate = /already|registered|unique/i.test(createError?.message ?? '');
      return json({ error: duplicate ? 'CPF já cadastrado.' : 'Não foi possível criar o acesso.' }, 409, cors.headers);
    }
    createdUserId = created.user.id;
    const accessLevel = body.app_role === 'administrador' ? 'admin' : body.app_role === 'investidor' ? 'investidor' : 'setor';
    const { error: profileError } = await admin.from('profiles').insert({
      user_id: created.user.id,
      display_name: body.display_name.trim(),
      access_level: accessLevel,
      app_role: body.app_role,
      investor_id: body.investor_id ?? null,
      cpf_last4: cpf.slice(-4),
    });
    if (profileError) throw profileError;
    const { error: identifierError } = await admin.from('login_identifiers').insert({ user_id: created.user.id, cpf_hash: digest });
    if (identifierError) throw identifierError;
    return json({ user_id: created.user.id, app_role: body.app_role, cpf_last4: cpf.slice(-4) }, 201, cors.headers);
  } catch (error) {
    if (createdUserId) await admin.auth.admin.deleteUser(createdUserId).catch(() => undefined);
    console.error('admin-create-user failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'Não foi possível criar o acesso.' }, 500, cors.headers);
  }
});
