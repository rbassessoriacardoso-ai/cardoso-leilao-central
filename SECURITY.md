# Segurança da V0.3

## Decisões implementadas

- O frontend aceita apenas URL do projeto e chave `sb_publishable_…`.
- Chaves `sb_secret_…` ou `service_role` são recusadas e nunca devem ser publicadas.
- O login por CPF ocorre na Edge Function `cpf-login`.
- O CPF normalizado vira um HMAC-SHA-256 com `CPF_PEPPER`; o banco da aplicação guarda apenas o hash e os quatro últimos dígitos.
- A senha é armazenada e verificada pelo Supabase Auth, não pelo código da aplicação.
- Mensagens de login são genéricas para reduzir enumeração de contas.
- O primeiro proprietário é criado por uma função temporária protegida por token de uso único.
- Novos usuários só podem ser criados por um administrador autenticado.
- RLS isola o investidor e os setores Crédito, Regularização e Débitos.
- O histórico é gravado por gatilhos do banco e não pode ser alterado por usuários autenticados.
- O bucket de documentos é privado e limita tipo e tamanho, mas o upload ainda não foi liberado na interface.

## Obrigações antes de produção

1. Usar HTTPS e restringir `ALLOWED_ORIGINS` ao domínio real.
2. Gerar `CPF_PEPPER` e `BOOTSTRAP_TOKEN` independentes, aleatórios e longos.
3. Remover `bootstrap-owner` e `BOOTSTRAP_TOKEN` após o primeiro acesso.
4. Configurar backups, alertas, retenção, logs e plano de resposta a incidentes.
5. Realizar revisão independente de segurança e LGPD.
6. Definir recuperação de senha e desligamento de colaboradores.
7. Antes de habilitar anexos reais, adicionar antivírus, política de retenção, classificação e descarte.

## Rotação do CPF_PEPPER

Não troque `CPF_PEPPER` sem um plano de migração: o alias de autenticação derivado do CPF mudaria e os usuários existentes deixariam de entrar. Em caso de comprometimento, faça uma migração controlada dos aliases no Supabase Auth e dos hashes em `login_identifiers`.
