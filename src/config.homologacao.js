// Configuração do ambiente de homologação (somente dados fictícios).
// A hospedagem copia este arquivo para src/config.js na publicação.
// Apenas a URL do projeto e a chave pública; nunca coloque chave secreta aqui.
// Endereço com ?demo abre a demonstração: dados fictícios guardados só neste navegador,
// sem conversar com o Supabase. Serve para apresentar as jornadas completas.
const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');

export const APP_CONFIG = Object.freeze({
  mode: demo ? 'demo' : 'supabase',
  supabaseUrl: 'https://sruuikvvyatuqbjcyvhy.supabase.co',
  supabasePublishableKey: 'sb_publishable_7_4U9B6hFKZMLWx1w4G9ug_LGfJWYt7',
  cpfLoginFunction: 'cpf-login',
  appName: demo ? 'Cardoso Leilão – Central do Investidor (Demonstração)' : 'Cardoso Leilão – Central do Investidor (Homologação)',
});
