# Relatório de validação

Data: 29/11/2026

## Executado nesta entrega

- Inspeção integral do `Cardoso_Leilao_V02.html` fornecido.
- Preservação da cópia original e registro do SHA-256.
- `npm test`: 11 testes aprovados, 0 falhas.
- `npm run check`: sintaxe aprovada em `app.js`, `domain.js`, `demo-store.js` e `supabase-store.js`.
- Análise sintática aprovada para `scripts/bootstrap-owner.ps1`.
- Varredura estática sem chave `sb_secret_…`, JWT privilegiado ou chave privada no frontend.
- Servidor local iniciado corretamente em `127.0.0.1:8080`.

## Preparado, mas não executado neste computador

- `supabase db reset`.
- `supabase test db` com os 11 testes pgTAP de isolamento RLS.
- execução local das três Edge Functions.
- verificação TypeScript/Deno das Edge Functions.
- teste visual completo em navegador; o navegador isolado deste ambiente não conseguiu alcançar o servidor de loopback.

Motivo: Docker, Supabase CLI, PostgreSQL e Deno não estão instalados no ambiente desta entrega. Os comandos e pré-requisitos estão no README.

## Não executado por ser implantação real

- criação de organização ou projeto Supabase;
- aplicação de migrações em ambiente remoto;
- criação de usuário proprietário real;
- configuração de segredos reais;
- publicação em domínio HTTPS;
- importação de clientes ou documentos reais;
- backup, restauração, monitoramento, teste de carga ou auditoria independente.

Nenhuma dessas ações deve ser considerada concluída apenas porque o código foi entregue.

---

# Validação local completa (03/12/2026)

Ambiente: Supabase CLI 3.5.0 com Docker (Postgres 17), Deno 2.9.6. Somente dados fictícios.

## Correção necessária

- `202611290003_audit_and_storage.sql`: a função `storage_path_uuid(path text, position integer)` não compilava, porque `position` é palavra reservada no Postgres (`syntax error at or near "position"`). O parâmetro foi renomeado para `segment_index`. Sem essa correção, `supabase db reset` e `db push` falham na terceira migração.

## Executado

- `supabase start` / aplicação das 3 migrações e do seed vazio: aprovado (após a correção acima).
- `supabase test db`: 11/11 testes pgTAP de RLS aprovados.
- `deno check` das 3 Edge Functions: aprovado.
- Edge Functions executadas localmente com Deno (ver observação abaixo):
  - `bootstrap-owner`: sem token → 401; com token → 201; segunda execução → 409 (bloqueado).
  - `cpf-login`: senha errada e CPF inexistente → 401 com a mesma mensagem genérica; origem não autorizada → 403; login válido → token.
  - `admin-create-user`: Administrador cria Crédito, Flávia, Peterson e Investidor → 201; Crédito tentando criar acesso → 403; senha curta → 400; Investidor sem cadastro vinculado → 400.
- Isolamento por perfil via API REST, com 2 investidores e 2 imóveis fictícios (1 Financiado, 1 À vista):

| Tabela | Admin | Crédito | Flávia | Peterson | Investidor 1 |
| --- | --- | --- | --- | --- | --- |
| properties | 2 | 2 | 2 | 2 | 1 |
| journey_steps | 15 | 15 | 15 | 15 | 9 |
| documents | 13 | 3 | 13 | 0 | 7 |
| debts | 4 | 0 | 0 | 4 | 2 |
| credit_cases | 2 | 2 | 0 | 0 | 1 |
| se091 | 1 | 1 | 0 | 0 | 1 |
| billing_steps | 12 | 0 | 0 | 0 | 0 |
| audit_log | todos | setor | setor | setor | 0 |
| login_identifiers | negado | negado | negado | negado | negado |

- Escritas bloqueadas: Investidor alterando imóvel (de outro ou próprio) → 0 linhas; Peterson alterando dossiê de crédito → 0 linhas; DELETE em `audit_log` → 403.
- Regras de fluxo no banco: pular etapa → "Conclua a etapa anterior primeiro"; Lance pago sem documentos iniciais → bloqueado; Peterson concluindo etapa → bloqueado; Crédito no faturamento → bloqueado; faturamento antes do registro → bloqueado.

## Observação de ambiente

O `supabase functions serve` não carregou as funções neste ambiente de nuvem porque o proxy de rede usa um certificado próprio que o container do Edge Runtime não reconhece. As funções foram executadas com Deno diretamente, contra o mesmo Supabase local. Em um computador comum ou no Supabase hospedado isso não ocorre.

## Ainda pendente

- QA visual dos 5 perfis no navegador (desktop e celular).
- Limite de tentativas no login por CPF.
- Procedimento de redefinição de senha e desligamento de usuário.
- Toda a implantação real (Supabase hospedado, segredos, HTTPS, backups, LGPD).

---

# Etapa 3: segurança de acesso e QA visual (03/12/2026)

## Novidades

- **Limite de tentativas no login** (`202612030001_login_throttle.sql` + `cpf-login`): bloqueio de 15 minutos após 5 falhas do mesmo CPF ou 20 tentativas ruins do mesmo IP. Testado: 5 erros bloqueiam inclusive a senha correta (429); outro CPF no mesmo IP passa; após 15 minutos libera; IP com muitas falhas bloqueia CPFs novos; as funções não podem ser chamadas pelo navegador.
- **Gestão de acessos** (`admin-manage-user`): o Administrador redefine senha e desativa ou reativa usuários. Testado: Crédito recebe 403; o Admin não altera o próprio acesso; não é possível desativar o último Admin; a senha antiga deixa de funcionar; o usuário desativado não entra e o token antigo não lê mais nada; tudo vai para o histórico sem a senha.
- **Celular:** os botões das etapas da jornada ficavam cortados em telas estreitas. Corrigido em `styles.css`.

## QA visual

Os 5 perfis foram logados no modo Supabase local, e cada página de menu foi aberta em desktop (1366 px) e celular (390 px), num total de 48 capturas. Nenhum erro de JavaScript apareceu e nenhuma página rolou para o lado.

## Observações para decidir depois

- ~~O frontend carrega o `supabase-js` do CDN esm.sh.~~ Resolvido na etapa 4: a biblioteca agora fica em `vendor/supabase-js.js` (regerar com `scripts/build-vendor.sh`).
- O Investidor vê os botões "Concluir" desativados nas etapas. Funciona, mas pode confundir. Uma opção é esconder os botões para esse perfil.
- O limite por IP usa o primeiro endereço de `x-forwarded-for`. Na homologação, conferir como o Supabase hospedado preenche esse cabeçalho.
