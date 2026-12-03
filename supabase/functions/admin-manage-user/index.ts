import { adminClient, corsFor, json, validPassword } from '../_shared/security.ts';

// Ações administrativas sobre acessos existentes:
// - reset_password: define uma nova senha (o Administrador repassa ao usuário fora do sistema).
// - set_active: desativa ou reativa o acesso. Desativar bloqueia o login no Auth e zera as permissões (RLS usa profiles.active).
// Cada ação gera um registro no histórico (audit_log), sem guardar a senha.

const BAN_FOREVER = '876000h';

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  if (!cors.allowed) return json({ error: 'Origem não autorizada.' }, 403, cors.headers);
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, cors.headers);

  const authorization = req.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Autenticação obrigatória.' }, 401, cors.headers);

  const admin = adminClient();
  try {
    const { data: authData, error: authError } = await admin.auth.getUser(authorization.slice('Bearer '.length));
    if (authError || !authData.user) return json({ error: 'Sessão inválida.' }, 401, cors.headers);
    const callerId = authData.user.id;
    const { data: caller } = await admin.from('profiles').select('app_role,active,display_name').eq('user_id', callerId).single();
    if (caller?.app_role !== 'administrador' || !caller.active) return json({ error: 'Apenas administradores podem gerenciar acessos.' }, 403, cors.headers);

    const body = await req.json();
    const targetId = typeof body.user_id === 'string' ? body.user_id : '';
    if (!targetId) return json({ error: 'Acesso não informado.' }, 400, cors.headers);
    if (targetId === callerId) return json({ error: 'Use outro Administrador para alterar o seu próprio acesso.' }, 400, cors.headers);
    const { data: target } = await admin.from('profiles').select('user_id,display_name,app_role,active').eq('user_id', targetId).single();
    if (!target) return json({ error: 'Acesso não encontrado.' }, 404, cors.headers);

    let summary: string;
    let newData: Record<string, unknown>;
    if (body.action === 'reset_password') {
      if (!validPassword(body.password)) return json({ error: 'A nova senha precisa ter entre 12 e 72 caracteres.' }, 400, cors.headers);
      const { error } = await admin.auth.admin.updateUserById(targetId, { password: body.password });
      if (error) throw error;
      summary = `Senha redefinida: ${target.display_name}`;
      newData = { password_reset: true };
    } else if (body.action === 'set_active') {
      if (typeof body.active !== 'boolean') return json({ error: 'Informe se o acesso fica ativo.' }, 400, cors.headers);
      if (!body.active && target.app_role === 'administrador') {
        const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true })
          .eq('app_role', 'administrador').eq('active', true);
        if ((count ?? 0) <= 1) return json({ error: 'Não é possível desativar o último Administrador ativo.' }, 400, cors.headers);
      }
      const { error: banError } = await admin.auth.admin.updateUserById(targetId, { ban_duration: body.active ? 'none' : BAN_FOREVER });
      if (banError) throw banError;
      const { error: profileError } = await admin.from('profiles').update({ active: body.active }).eq('user_id', targetId);
      if (profileError) throw profileError;
      summary = `${body.active ? 'Acesso reativado' : 'Acesso desativado'}: ${target.display_name}`;
      newData = { active: body.active };
    } else {
      return json({ error: 'Ação desconhecida.' }, 400, cors.headers);
    }

    const { error: auditError } = await admin.from('audit_log').insert({
      actor_user_id: callerId, actor_name: caller.display_name ?? 'Administrador', table_name: 'profiles',
      record_id: targetId, action: 'UPDATE', sector: 'geral', summary,
      old_data: { active: target.active }, new_data: newData,
    });
    if (auditError) console.error('admin-manage-user audit failed', auditError.message);

    return json({ ok: true, user_id: targetId, action: body.action }, 200, cors.headers);
  } catch (error) {
    console.error('admin-manage-user failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'Não foi possível concluir a operação.' }, 500, cors.headers);
  }
});
