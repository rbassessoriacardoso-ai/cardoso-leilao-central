import Anthropic from 'npm:@anthropic-ai/sdk@1.18.0';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import { adminClient, corsFor, json, publicClient } from '../_shared/security.ts';
import { EXTRACTION_SCHEMA, SYSTEM_PROMPT, expectedLabel, sanitizeExtraction } from './extraction.ts';

// Lê um anexo com a IA e guarda os dados sugeridos em attachments.ai_extracted.
// Nada vai para a ficha aqui: a equipe confere e aplica na tela.
// Sem ANTHROPIC_API_KEY nos segredos do Supabase, o anexo fica como "indisponivel" e o resto do sistema segue normal.

const BUCKET = 'cardoso-private-documents';
const MODEL = Deno.env.get('ANTHROPIC_MODEL') || 'claude-opus-5-5';

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: cors.allowed ? 204 : 403, headers: cors.headers });
  if (!cors.allowed) return json({ error: 'Origem não autorizada.' }, 403, cors.headers);
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405, cors.headers);

  const authorization = req.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Autenticação obrigatória.' }, 401, cors.headers);

  const admin = adminClient();
  let attachmentId = '';
  try {
    const body = await req.json().catch(() => ({}));
    attachmentId = typeof body.attachment_id === 'string' ? body.attachment_id : '';
    if (!/^[0-9a-f-]{36}$/i.test(attachmentId)) return json({ error: 'Anexo não informado.' }, 400, cors.headers);

    // A consulta com o token de quem chamou passa pela RLS: só lê quem pode ver o anexo.
    const asCaller = publicClient(authorization);
    const { data: attachment } = await asCaller.from('attachments')
      .select('id,kind,mime_type,size_bytes,storage_path,ai_status').eq('id', attachmentId).maybeSingle();
    if (!attachment) return json({ error: 'Anexo não encontrado.' }, 404, cors.headers);
    if (['lido', 'conferido', 'descartado'].includes(attachment.ai_status)) return json({ ok: true, status: attachment.ai_status }, 200, cors.headers);
    if (attachment.ai_status === 'lendo') return json({ ok: true, status: 'lendo' }, 200, cors.headers);

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) {
      await admin.from('attachments').update({ ai_status: 'indisponivel', ai_error: null }).eq('id', attachmentId);
      return json({ ok: true, status: 'indisponivel' }, 200, cors.headers);
    }

    await admin.from('attachments').update({ ai_status: 'lendo', ai_error: null }).eq('id', attachmentId);
    const { data: file, error: downloadError } = await admin.storage.from(BUCKET).download(attachment.storage_path);
    if (downloadError || !file) throw new Error('arquivo não encontrado no armazenamento');
    const data = encodeBase64(new Uint8Array(await file.arrayBuffer()));
    const source = attachment.mime_type === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
      : { type: 'image', source: { type: 'base64', media_type: attachment.mime_type, data } };

    const client = new Anthropic({ apiKey });
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: EXTRACTION_SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{
        role: 'user',
        content: [source, { type: 'text', text: `Documento enviado como: ${expectedLabel(attachment.kind)}. Extraia os campos.` }],
      }],
    // deno-lint-ignore no-explicit-any
    } as any);

    if (response.stop_reason === 'refusal') throw new Error('a IA não conseguiu ler este documento');
    if (response.stop_reason === 'max_tokens') throw new Error('leitura interrompida');
    // deno-lint-ignore no-explicit-any
    const text = (response.content as any[]).filter(block => block.type === 'text').map(block => block.text).join('');
    const extracted = sanitizeExtraction(JSON.parse(text));

    const { error: saveError } = await admin.from('attachments').update({
      ai_status: 'lido', ai_extracted: extracted, ai_read_at: new Date().toISOString(), ai_error: null,
    }).eq('id', attachmentId);
    if (saveError) throw saveError;
    return json({ ok: true, status: 'lido' }, 200, cors.headers);
  } catch (error) {
    const reason = error instanceof Anthropic.APIError ? `serviço de IA respondeu ${error.status}` : (error instanceof Error ? error.message : 'erro desconhecido');
    console.error('document-read failed', reason);
    if (attachmentId) await admin.from('attachments').update({ ai_status: 'erro', ai_error: reason.slice(0, 200) }).eq('id', attachmentId);
    return json({ ok: false, status: 'erro', error: 'Não foi possível ler o documento agora. Você pode tentar de novo ou preencher à mão.' }, 200, cors.headers);
  }
});
