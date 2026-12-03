import { adminClient, corsFor, cpfAlias, isValidCpf, json, publicClient } from '../_shared/security.ts';

const GENERIC_ERROR = 'CPF ou senha inválidos.';
const BLOCKED_ERROR = 'Muitas tentativas. Aguarde 15 minutos e tente de novo.';

function clientIp(req: Request): string | null {
  const forwarded = req.headers.get('x-forwarded-for');
  return forwarded ? forwarded.split(',')[0].trim() || null : null;
}

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  if (!cors.allowed) return json({ error: 'Origem não autorizada.' }, 403, cors.headers);
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, cors.headers);

  try {
    const body = await req.json();
    if (!isValidCpf(body.cpf) || typeof body.password !== 'string') {
      return json({ error: GENERIC_ERROR }, 401, cors.headers);
    }
    const { digest, email } = await cpfAlias(body.cpf);
    const ip = clientIp(req);
    const admin = adminClient();

    const { data: blocked, error: blockError } = await admin.rpc('login_is_blocked', { p_cpf_hash: digest, p_ip: ip });
    if (blockError) throw blockError;
    if (blocked) {
      await admin.rpc('login_record_attempt', { p_cpf_hash: digest, p_ip: ip, p_success: false, p_blocked: true });
      return json({ error: BLOCKED_ERROR }, 429, { ...cors.headers, 'Retry-After': '900' });
    }

    const { data, error } = await publicClient().auth.signInWithPassword({ email, password: body.password });
    const success = !error && !!data.session;
    await admin.rpc('login_record_attempt', { p_cpf_hash: digest, p_ip: ip, p_success: success });
    if (!success) return json({ error: GENERIC_ERROR }, 401, cors.headers);

    return json({
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
      expires_in: data.session!.expires_in,
      token_type: data.session!.token_type,
    }, 200, cors.headers);
  } catch (error) {
    console.error('cpf-login failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'Não foi possível autenticar agora.' }, 500, cors.headers);
  }
});
