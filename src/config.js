// Configuração segura para demonstração local.
// Para implantação real, copie os valores públicos do seu projeto Supabase.
// Nunca coloque uma chave secreta/service_role neste arquivo.
export const APP_CONFIG = Object.freeze({
  mode: 'demo', // 'demo' ou 'supabase'
  supabaseUrl: 'https://SEU-PROJETO.supabase.co',
  supabasePublishableKey: 'sb_publishable_SUBSTITUA_AQUI',
  cpfLoginFunction: 'cpf-login',
  appName: 'Cardoso Leilão – Central do Investidor',
});
