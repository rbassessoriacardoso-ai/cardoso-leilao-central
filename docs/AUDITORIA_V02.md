# Auditoria da base V0.2

- Arquivo inspecionado: `Cardoso_Leilao_V02.html`
- SHA-256: `A75F124285C4225A1723518F10537C7CA04D6F2CD8FAED761ADF4AA6AF330FA9`
- Tamanho: 797.990 bytes
- Cópia preservada: `legacy/Cardoso_Leilao_V02_original.html`

## Funcionalidades identificadas e preservadas

- identidade visual azul-petróleo, dourado e logomarca incorporada;
- exclusividade operacional CAIXA;
- três níveis: administrador, setor e investidor;
- cinco perfis: Administrador, Crédito, Flávia, Peterson e Investidor;
- jornadas À vista, FGTS e Financiado, com dependências sequenciais;
- checklists iniciais, finais, de proposta e de aprovação de crédito;
- contratação e liberação para regularização;
- débitos de IPTU e condomínio em paralelo, com responsabilidades CAIXA, Arrematante, Compartilhada ou Sem débitos;
- exigências de cartório;
- SE 091 exigindo somente Contrato CAIXA registrado e RGI registrado em nome do comprador;
- faturamento, ateste, lote de nota fiscal, envio e recebimento da comissão;
- ausência deliberada de Gmail, WhatsApp e conexão automática com a CAIXA.

## Correção visual

O `<title>` da base informava V0.2, mas o subtítulo visível do cabeçalho ainda dizia V0.1. A V0.3 corrige o subtítulo sem alterar a identidade visual.

## Mudança arquitetural necessária

A V0.2 guardava todo o estado somente em variáveis JavaScript. A V0.3 separa interface, regras, armazenamento demonstrativo e armazenamento Supabase. Isso permite persistência e RLS sem colocar chaves privilegiadas no navegador.
