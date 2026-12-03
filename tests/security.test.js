import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('frontend não contém chave privilegiada', async () => {
  const files = await Promise.all([
    read('../src/config.js'), read('../src/config.example.js'), read('../src/config.homologacao.js'), read('../src/app.js'), read('../src/supabase-store.js'),
  ]);
  const joined = files.join('\n');
  assert.doesNotMatch(joined, /sb_secret_[A-Za-z0-9_-]{10,}/);
  assert.doesNotMatch(joined, /eyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}/);
  assert.match(joined, /Chave privilegiada recusada|Nunca coloque uma chave secreta/);
});

test('todas as tabelas sensíveis têm RLS habilitada', async () => {
  const sql = await read('../supabase/migrations/202611290002_rls_and_workflows.sql');
  for (const table of ['profiles', 'login_identifiers', 'properties', 'documents', 'debts', 'credit_cases', 'se091', 'billing_steps', 'audit_log']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  assert.match(sql, /revoke all on public\.login_identifiers from authenticated/i);
});

test('login CPF transforma identificador no servidor', async () => {
  const login = await read('../supabase/functions/cpf-login/index.ts');
  const shared = await read('../supabase/functions/_shared/security.ts');
  assert.match(login, /cpfAlias/);
  assert.match(shared, /HMAC/);
  assert.match(shared, /CPF_PEPPER/);
  assert.doesNotMatch(login, /service_role/i);
});
