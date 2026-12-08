// Formato e regras da leitura de documentos. Separado do handler para ser testável.

export const FIELD_KEYS = [
  'display_name', 'cpf', 'birth_date', 'rg_number', 'address', 'city', 'state', 'cep',
  'email', 'mobile', 'profession', 'income',
] as const;

export type FieldKey = typeof FIELD_KEYS[number];

const nullableString = { type: ['string', 'null'] };

export const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['document_type', 'fields', 'warnings'],
  properties: {
    document_type: {
      type: 'string',
      enum: ['RG', 'CNH', 'Comprovante de residência', 'Holerite', 'Extrato bancário', 'Declaração de IR',
        'Certidão de estado civil', 'Proposta CAIXA', 'Boleto', 'Matrícula (RGI)', 'IPTU', 'Outro', 'Ilegível'],
    },
    fields: {
      type: 'object',
      additionalProperties: false,
      required: [...FIELD_KEYS],
      properties: Object.fromEntries(FIELD_KEYS.map(key => [key, nullableString])),
    },
    warnings: { type: 'array', items: { type: 'string' } },
  },
};

export const SYSTEM_PROMPT = `Você lê documentos de clientes de uma corretora de imóveis da CAIXA no Brasil.
Extraia só o que estiver escrito no documento; nunca deduza nem invente. Campo que não aparece fica null.
Formatos: cpf com 11 dígitos sem pontuação; birth_date em AAAA-MM-DD; state com a sigla da UF; cep com 8 dígitos;
income é a renda mensal bruta em reais, só números com ponto decimal (ex.: 4850.00), e só em holerite, extrato ou IR;
address é logradouro, número, complemento e bairro, sem cidade, UF e CEP (que vão em campos próprios).
display_name é o nome completo do titular do documento, como está escrito.
Em warnings, em português e em frases curtas, avise se o documento estiver vencido, ilegível, cortado,
se parecer editado, ou se não for o tipo de documento esperado. Nenhum aviso: lista vazia.`;

export function expectedLabel(kind: string): string {
  return ({
    documento_foto: 'documento com foto (RG ou CNH)',
    comprovante_residencia: 'comprovante de residência',
    comprovante_renda: 'comprovante de renda (holerite ou extrato)',
    declaracao_ir: 'declaração de imposto de renda',
    certidao_estado_civil: 'certidão de estado civil',
    proposta: 'proposta CAIXA',
    boleto: 'boleto',
    rgi: 'matrícula do imóvel (RGI)',
    iptu: 'carnê ou certidão de IPTU',
  } as Record<string, string>)[kind] ?? 'documento';
}

function digits(value: unknown): string | null {
  const only = String(value ?? '').replace(/\D/g, '');
  return only || null;
}

// Normaliza e descarta o que não passa na validação, para a tela só mostrar valores utilizáveis.
export function sanitizeExtraction(raw: Record<string, unknown>): { document_type: string; fields: Partial<Record<FieldKey, string>>; warnings: string[] } {
  const input = (raw?.fields ?? {}) as Record<string, unknown>;
  const fields: Partial<Record<FieldKey, string>> = {};
  const text = (key: FieldKey, max: number) => {
    const value = typeof input[key] === 'string' ? (input[key] as string).trim() : '';
    if (value) fields[key] = value.slice(0, max);
  };
  text('display_name', 160); text('rg_number', 30); text('address', 200); text('city', 80);
  text('email', 160); text('mobile', 30); text('profession', 80);
  const cpf = digits(input.cpf); if (cpf?.length === 11) fields.cpf = cpf;
  const cep = digits(input.cep); if (cep?.length === 8) fields.cep = cep;
  const state = String(input.state ?? '').trim().toUpperCase(); if (/^[A-Z]{2}$/.test(state)) fields.state = state;
  const birth = String(input.birth_date ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(birth) && !Number.isNaN(Date.parse(birth))) fields.birth_date = birth;
  const income = Number(String(input.income ?? '').replace(',', '.'));
  if (input.income != null && Number.isFinite(income) && income > 0 && income < 10_000_000) fields.income = income.toFixed(2);
  const warnings = Array.isArray(raw?.warnings) ? (raw.warnings as unknown[]).filter(item => typeof item === 'string').map(item => (item as string).slice(0, 200)).slice(0, 6) : [];
  return { document_type: typeof raw?.document_type === 'string' ? raw.document_type : 'Outro', fields, warnings };
}
