# Cardoso Leilão – Central do Investidor V0.3

V0.3 desenvolvida a partir da V0.2 aprovada e preservada em `legacy/Cardoso_Leilao_V02_original.html`. Esta entrega contém uma aplicação navegável, modo demonstrativo persistente, estrutura Supabase, autenticação CPF/senha no servidor, cinco perfis, RLS, histórico e testes.

**Estado da entrega:** código preparado e testável; nenhum ambiente Supabase real foi criado ou alterado. Não use dados reais até concluir a implantação, os testes de RLS, a revisão de segurança e a validação LGPD.

## 1. Teste local simples — sem Supabase

Este teste confirma a interface e as regras operacionais. Ele não comprova autenticação, RLS, sincronização multiusuário ou segurança de produção.

1. Instale Node.js 20 ou mais recente.
2. Abra um terminal nesta pasta.
3. Execute `npm start`.
4. Abra `http://127.0.0.1:8080`.
5. Em “Contas fictícias para teste local”, escolha um dos cinco perfis e use a senha `Demo@123`.
6. Teste as jornadas, documentos, débitos, crédito, SE 091 e faturamento.
7. Os dados fictícios ficam no armazenamento local do navegador. Em Configurações, “Restaurar dados fictícios” volta ao estado inicial.

Na homologação, o mesmo modo abre sem instalar nada em `https://cardoso-leilao-central.pages.dev/?demo`. Os dados ficam só no navegador de quem abriu e não passam pelo Supabase. Sem `?demo`, o site continua ligado ao Supabase normalmente.

Nunca digite CPF, senha, documento ou dado de cliente real no modo demonstrativo.

## 2. Testes automatizados do código

Execute:

```text
npm test
npm run check
```

Esses testes cobrem as regras principais, a composição do SE 091, isolamento lógico de setores e a ausência de chaves privilegiadas no frontend.

## 3. Teste local completo — Supabase local

Este teste usa banco, Auth, Storage, Edge Functions, migrações e RLS locais. Ele exige Docker Desktop e Supabase CLI.

1. Instale Docker Desktop e a Supabase CLI conforme a documentação oficial.
2. Copie `supabase/functions/.env.example` para `supabase/functions/.env`.
3. Substitua os exemplos por três valores:
   - `CPF_PEPPER`: segredo aleatório com pelo menos 32 caracteres;
   - `BOOTSTRAP_TOKEN`: outro segredo aleatório e independente;
   - `ALLOWED_ORIGINS=http://127.0.0.1:8080,http://localhost:8080`.
4. Nunca envie esse arquivo por mensagem e nunca o adicione ao Git.
5. Execute `supabase start`.
6. Execute `supabase db reset`. Esse comando recria **somente o banco local** e aplica as migrações.
7. Execute `supabase test db` para testar as políticas RLS.
8. Execute `supabase functions serve --env-file supabase/functions/.env`.
9. Consulte `supabase status` e copie a URL local e a chave pública.
10. Em `src/config.js`, altere:
    - `mode` para `supabase`;
    - `supabaseUrl` para a URL local, normalmente `http://127.0.0.1:54321`;
    - `supabasePublishableKey` para a chave pública local.
11. Execute `npm start` em outro terminal.
12. Crie o primeiro administrador com:

```text
powershell -ExecutionPolicy Bypass -File scripts/bootstrap-owner.ps1 -SupabaseUrl http://127.0.0.1:54321 -PublishableKey SUA_CHAVE_PUBLICA_LOCAL
```

O script pede nome, CPF, senha e token sem gravar a senha em arquivo. Use somente dados fictícios no teste local.

## 4. Implantação real pelo proprietário

Faça estes passos somente depois que o teste local completo passar.

### 4.1 Criar e vincular o projeto

1. O proprietário cria a organização e o projeto no Supabase, usando uma conta institucional.
2. Escolha a região adequada e guarde a senha do banco em um gerenciador de senhas.
3. No terminal, autentique a Supabase CLI e vincule esta pasta ao `project-ref` do projeto.
4. Confirme visualmente que o projeto vinculado é o projeto vazio correto.
5. Aplique as migrações com `supabase db push --remote`.

Não execute `db reset --remote` em produção: esse comando apaga os dados remotos.

### 4.2 Configurar os segredos do servidor

1. Gere `CPF_PEPPER` e `BOOTSTRAP_TOKEN` novos; não reutilize senhas pessoais.
2. Configure-os em Edge Function Secrets, junto com `ALLOWED_ORIGINS=https://SEU-DOMINIO`.
3. Segredos ficam somente no Supabase. Não os coloque em `src/config.js`.
4. Implante `cpf-login`, `admin-create-user` e, temporariamente, `bootstrap-owner`.
5. Leitura de documentos por IA (opcional): cadastre `ANTHROPIC_API_KEY` em Edge Function Secrets. Sem ela, os anexos são guardados normalmente e aparecem como "Leitura automática desligada". `ANTHROPIC_MODEL` troca o modelo (padrão `claude-opus-5-5`).

### 4.3 Criar o primeiro proprietário

1. No menu “Connect” do projeto, copie apenas a Project URL e a chave `sb_publishable_…`.
2. Execute `scripts/bootstrap-owner.ps1` informando a URL e essa chave pública.
3. Digite o nome, CPF, uma senha forte e o `BOOTSTRAP_TOKEN` quando solicitado.
4. Confirme que o administrador consegue entrar.
5. Imediatamente depois, exclua a função `bootstrap-owner` e remova o segredo `BOOTSTRAP_TOKEN` no painel Supabase.
6. A partir de então, novos acessos são criados na página “Usuários e permissões” por um administrador autenticado.

### 4.4 Configurar e publicar o frontend

1. Em `src/config.js`, use `mode: 'supabase'`.
2. Preencha somente a Project URL e a chave pública `sb_publishable_…`.
3. Publique esta pasta em hospedagem estática com HTTPS.
4. Atualize `ALLOWED_ORIGINS` para o domínio final exato e remova origens locais se não forem necessárias.
5. Teste novamente os cinco perfis com cadastros fictícios.

## Crédito e jornadas

- O crédito é do cliente, não do imóvel. Status: Solicitado, Aguardando documentos, Documentos recebidos, Em análise, Com pendências, Aprovado e Reprovado.
- Aprovar exige valor aprovado e validade (a tela sugere 90 dias quando a data fica vazia). Reprovar exige motivo.
- Um imóvel Financiado só pode ser vinculado, e a etapa de proposta só pode ser concluída, com crédito aprovado e dentro da validade. A modalidade não muda depois do vínculo.
- O boleto (5% no Financiado e no FGTS) tem valor, emissão, vencimento e pagamento. A etapa de boleto pago só conclui com a data de pagamento registrada.
- Jornadas: À vista (proposta, boleto, ITBI, escritura, registro); Financiado (proposta, boleto 5%, formulários CAIXA, envio de documentos, conformidade, contrato gerado e assinado, ITBI, registro); FGTS (proposta, boleto ou recursos próprios, controle do FGTS, minuta CAIXA gerada e assinada, ITBI, escritura, registro).

## Regularização e SE 091

- A página Documentação abre com a fila da regularização: ITBI, Escritura, Entrada no registro, Em registro e IPTU.
- ITBI tem valor da guia, emissão, vencimento e pagamento. A etapa só conclui com a data de pagamento.
- Escritura (à vista e FGTS) exige a data de assinatura. Entrada no registro exige protocolo e data de entrada.
- Exigências do cartório têm status (aberta, em cumprimento, cumprida) e prazo. Exigência não cumprida segura o registro.
- Concluir o registro exige a matrícula atualizada arquivada como RGI. A conclusão marca o RGI registrado (e o contrato CAIXA registrado no financiado) e abre o SE 091.
- A jornada termina com o IPTU atualizado, que exige o IPTU arquivado e marca o documento correspondente.

## Débitos

- Todo imóvel negociado nasce com IPTU e condomínio em triagem, no painel de Débitos.
- Status da tratativa: Triagem, Aguardando documentos, Pronto para envio, Enviado à CAIXA e Concluído.
- Cada débito tem valor total, parcela do investidor e parcela da CAIXA (precisam fechar o total), período e contato de quem cobra.
- Só vai à CAIXA o débito com parcela da CAIXA, e o envio libera depois do lance pago (à vista), do contrato assinado (financiado) ou da minuta assinada (FGTS).
- Concluir exige a certidão; com parcela da CAIXA, exige também o envio e o pagamento confirmado.

## Financeiro (só administrador)

- Previsão: comissão (taxa do imóvel, 5% por padrão) de todo imóvel ainda sem nota, com a etapa atual e a previsão próxima (aptos ou já no cartório).
- Aptos a faturar: o imóvel só fica apto com o registro concluído e o RGI e o IPTU arquivados. Ali ficam conferência, envio à CAIXA, ateste e o registro da nota fiscal em lote.
- Faturamento: notas emitidas aguardando recebimento, registro do recebimento com valor e data (diferença do previsto aparece) e a lista de recebidos.

## 5. Matriz de acesso

| Perfil | Nível | Acesso principal |
|---|---|---|
| Administrador | admin | gestão completa, acessos e faturamento |
| Analista de crédito (`credito`) | setor | aprovação, contratação e SE 091 |
| Regularização documental (`flavia`) | setor | jornada, documentos e regularização |
| Débitos (`peterson`) | setor | IPTU, condomínio e certidões |
| Investidor | investidor | somente os próprios imóveis |

Os nomes entre crases são os valores internos gravados no banco; a interface mostra só o nome da função. O isolamento é aplicado no banco. Esconder um botão na interface não é usado como controle de segurança.

## 6. Validação obrigatória antes de dados reais

1. `supabase db reset` e `supabase test db` passam localmente.
2. Um investidor não enxerga outro investidor, nem faturamento interno.
3. Peterson não enxerga crédito; Crédito não enxerga débitos; Flávia não altera SE 091.
4. Apenas o administrador cria acessos e opera faturamento.
5. O SE 091 não avança sem Contrato CAIXA registrado e RGI registrado.
6. O histórico registra alterações e não aceita edição pelo frontend.
7. A chave publicada começa com `sb_publishable_`; nenhuma `sb_secret_` aparece no navegador.
8. Backup e restauração são testados em ambiente de homologação.

## 7. Limitações atuais

- Não existe integração com Gmail, WhatsApp ou sistemas da CAIXA.
- Aprovações, atestes, pagamentos e baixas são confirmações manuais.
- Anexos ficam no bucket privado `cardoso-private-documents`, pasta `people/<investidor>/`, com acesso por função (Débitos vê só proposta e boleto; o investidor só os próprios). Faltam antivírus, política de retenção e a atualização do documento LGPD antes de receber documentos reais.
- A leitura por IA envia o arquivo à API da Anthropic (operadora de dados). Os dados lidos ficam como sugestão e só entram na ficha depois da conferência de alguém da equipe.
- Não há recuperação autônoma de senha porque o login não usa e-mail ou telefone. Até existir um fluxo dedicado, a redefinição deve ser administrativa e auditada.
- Não há MFA nesta versão.
- A aplicação ainda precisa de homologação multiusuário, teste de carga, monitoramento e auditoria independente antes de produção.
- Alterar `CPF_PEPPER` sem migração interrompe o login dos usuários existentes.
- Esta entrega não cria conta, domínio, hospedagem, backups ou projeto Supabase em nome do proprietário.

## 8. Referências oficiais

- Supabase — proteção de dados e RLS: https://supabase.com/docs/guides/database/secure-data
- Supabase — chaves públicas e secretas: https://supabase.com/docs/guides/getting-started/api-keys
- Supabase — desenvolvimento local: https://supabase.com/docs/guides/local-development
- Supabase — testes pgTAP: https://supabase.com/docs/guides/local-development/cli/testing-and-linting
- Supabase — segredos de Edge Functions: https://supabase.com/docs/guides/functions/secrets
