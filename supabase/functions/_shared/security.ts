import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

export function normalizeCpf(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

export function isValidCpf(value: unknown): boolean {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(cpf[i]) * (length + 1 - i);
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

export async function cpfDigest(cpf: string): Promise<string> {
  const pepper = Deno.env.get('CPF_PEPPER');
  if (!pepper || pepper.length < 32) throw new Error('CPF_PEPPER ausente ou fraco');
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(normalizeCpf(cpf)));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function cpfAlias(cpf: string): Promise<{ digest: string; email: string }> {
  const digest = await cpfDigest(cpf);
  return { digest, email: `${digest}@cpf.cardoso.invalid` };
}

function namedKey(variable: string): string | undefined {
  const raw = Deno.env.get(variable);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    const candidate = parsed.default ?? Object.values(parsed)[0];
    return typeof candidate === 'string' ? candidate : undefined;
  } catch {
    return raw;
  }
}

export function publicClient(authorization?: string) {
  const url = Deno.env.get('SUPABASE_URL');
  const key = namedKey('SUPABASE_PUBLISHABLE_KEYS') ?? Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !key) throw new Error('Configuração pública do Supabase ausente');
  return createClient(url, key, authorization ? { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } } : { auth: { persistSession: false } });
}

export function adminClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = namedKey('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Configuração secreta do Supabase ausente');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function corsFor(req: Request): { allowed: boolean; headers: HeadersInit } {
  const origin = req.headers.get('origin');
  const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:8080,http://127.0.0.1:8080')
    .split(',').map(value => value.trim()).filter(Boolean);
  const allowed = !origin || allowedOrigins.includes(origin);
  return {
    allowed,
    headers: {
      'Access-Control-Allow-Origin': allowed && origin ? origin : 'null',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Vary': 'Origin',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  };
}

export function json(body: unknown, status: number, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

export function validPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 12 && password.length <= 72;
}
