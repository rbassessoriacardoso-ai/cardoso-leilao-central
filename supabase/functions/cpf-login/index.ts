import { corsFor, cpfAlias, isValidCpf, json, publicClient } from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  if (!cors.allowed) return json({ error: 'Origem não autorizada.' }, 403, cors.headers);
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, cors.headers);

  try {
    const body = await req.json();
    if (!isValidCpf(body.cpf) || typeof body.password !== 'string') {
      return json({ error: 'CPF ou senha inválidos.' }, 401, cors.headers);
    }
    const { email } = await cpfAlias(body.cpf);
    const { data, error } = await publicClient().auth.signInWithPassword({ email, password: body.password });
    if (error || !data.session) return json({ error: 'CPF ou senha inválidos.' }, 401, cors.headers);
    return json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_in: data.session.expires_in,
      token_type: data.session.token_type,
    }, 200, cors.headers);
  } catch (error) {
    console.error('cpf-login failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'Não foi possível autenticar agora.' }, 500, cors.headers);
  }
});
