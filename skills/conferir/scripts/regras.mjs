// O que o conferente sabe procurar. Cada regra olha o texto de um arquivo.
// nivel: "bloqueio" impede o selo; "aviso" pede uma olhada.

const CODIGO = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|php|py|rb|go|java|kt|swift|dart|cs)$/i;
const TELA = /\.(?:[cm]?[jt]sx|vue|svelte|astro|html?)$/i;
const TESTE = /(?:^|\/)(?:__tests__|tests?|testes|specs?|e2e|fixtures|mocks?|__mocks__|\w+Tests)\/|\.(?:test|spec|stories)\.[^/]+$/i;
const EXEMPLO = /exampl|exemplo|sample|placeholder|changeme|your[-_ ]|sua[-_ ]|seu[-_ ]|xxxx|\*{3}|<[^>]+>|\$\{|process\.env|import\.meta/i;

const SEGREDOS = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----(?=[\s\\]*n?[A-Za-z0-9+/]{20})/g, 'Chave privada'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, 'Chave da AWS'],
  [/\bsk-ant-[\w-]{20,}/g, 'Chave da Anthropic'],
  [/\bsk-(?:proj-|svcacct-|or-v1-)?[A-Za-z0-9_-]{32,}/g, 'Chave de serviço de IA'],
  [/\b[sr]k_live_[A-Za-z0-9]{16,}/g, 'Chave de pagamento (Stripe)'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,})/g, 'Chave do GitHub'],
  [/\bxox[abprs]-[A-Za-z0-9-]{20,}/g, 'Chave do Slack'],
  [/\bsb_secret_[\w-]{20,}/g, 'Chave secreta do Supabase'],
  [/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:/@"'`]+:([^\s@"'`]{4,})@(?!localhost|127\.0\.0\.1|db\b|postgres\b)/g, 'Endereço de banco com senha'],
];
const SENHA_ESCRITA = /(?<![a-z])(?:[\w-]*[_-])?(?:password|passwd|senha|secret|token|(?:api|secret|private)_?key|(?:access|auth|api)token|clientsecret)["']?\s*[:=]\s*(["'`])([^"'`\s]{12,})\1/gi;
const JWT = /\beyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{10,}/g;

// Arquivo .env só com nomes públicos não guarda segredo: esses valores já vão para o navegador.
export const envSoPublico = (texto) => {
  const nomes = [...texto.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)].map((m) => m[1]);
  return nomes.length > 0 && nomes.every((n) => /^(?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP|NUXT_PUBLIC|PUBLIC)_/.test(n));
};

const linhaDe = (texto, i) => texto.slice(0, i).split('\n').length;
const todos = (texto, re, criar) => [...texto.matchAll(re)].map((m) => {
  const achado = criar(m);
  return achado && { linha: linhaDe(texto, m.index), ...achado };
}).filter(Boolean);

function segredos({ texto, caminho }) {
  const ensaio = TESTE.test(caminho) || /\.(?:example|sample|exemplo)$/i.test(caminho);
  const saida = [];
  for (const [re, nome] of SEGREDOS) saida.push(...todos(texto, re, (m) => EXEMPLO.test(m[0]) ? null : {
    regra: 'segredo', nivel: ensaio ? 'aviso' : 'bloqueio', titulo: `${nome} escrita no projeto`,
    corrigir: 'Troque essa chave no site do serviço e guarde a nova fora do código. Só apagar a linha não resolve.',
  }));
  saida.push(...todos(texto, JWT, (m) => {
    try {
      const papel = JSON.parse(Buffer.from(m[1], 'base64url').toString()).role;
      return papel === 'service_role' && { regra: 'segredo', nivel: 'bloqueio', titulo: 'Chave mestra do Supabase escrita no projeto', corrigir: 'Troque a chave no painel do Supabase. Ela ignora todas as regras de acesso e só pode ficar no servidor.' };
    } catch { return null; }
  }));
  if (!ensaio && CODIGO.test(caminho)) saida.push(...todos(texto, SENHA_ESCRITA, (m) => {
    const v = m[2];
    if (EXEMPLO.test(v) || !/\d/.test(v) || !/[a-z]/i.test(v) || /^(?:https?:|\/|\.|AIza)/.test(v)) return null;
    return { regra: 'senha-escrita', nivel: 'aviso', titulo: 'Parece uma senha escrita no código', corrigir: 'Se for senha de verdade, troque e guarde fora do código.' };
  }));
  return saida;
}

const segredoNaTela = ({ texto, caminho }) => TESTE.test(caminho) || (!CODIGO.test(caminho) && !/(?:^|\/)\.env/.test(caminho)) ? [] :
  todos(texto, /\b(?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP|NUXT_PUBLIC|PUBLIC)_\w*(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|PASSWORD|SENHA)\w*/g, (m) => ({
    regra: 'segredo-na-tela', nivel: /(?:^|_)(?:TEST|E2E)_/.test(m[0]) ? 'aviso' : 'bloqueio', titulo: `${m[0]} vai para o navegador de todo mundo`,
    corrigir: 'Nome com esse começo é público. Use a chave só no servidor, com outro nome, e troque a atual.',
  }));

function botaoMorto({ texto, caminho }) {
  if (!TELA.test(caminho) || TESTE.test(caminho)) return [];
  const morto = (nivel, titulo) => () => ({ regra: 'botao-morto', nivel, titulo, corrigir: 'Ligue o botão ou tire da tela.' });
  return [
    ...todos(texto, /\bon(?:Click|Press|Submit|click|submit|tap)\s*=\s*\{\s*(?:\(\s*\w*\s*\)|\w+)\s*=>\s*(?:\{\s*(?:\/\/[^\n]*\n\s*|\/\*.*?\*\/\s*)*\}|undefined|null)\s*\}/g, morto('bloqueio', 'Botão que não faz nada')),
    ...todos(texto, /\bon(?:Click|Press|Submit)\s*=\s*\{\s*\(\s*\w*\s*\)\s*=>\s*\{?\s*(?:console\.log|alert)\([^)]*\)\s*;?\s*\}?\s*\}/g, morto('aviso', 'Botão que só mostra uma mensagem de teste')),
    ...todos(texto, /<(?:button|a|input)\b[^>]*\bonclick\s*=\s*(["'])\s*\1[^>]*>/gi, morto('bloqueio', 'Botão que não faz nada')),
    ...todos(texto, /<a\b[^>]*\bhref\s*=\s*(?:\{\s*)?["'](?:#|javascript:void\(0\);?|)["'][^>]*>/gi, (m) => /on(?:click|Click)|@click|v-on|role=|data-/.test(m[0]) ? null : morto('aviso', 'Link que não leva a lugar nenhum')()),
  ];
}

const sobras = ({ texto, caminho }) => !TELA.test(caminho) || TESTE.test(caminho) ? [] : [
  ...todos(texto, /lorem ipsum/gi, () => ({ regra: 'sobra', nivel: 'aviso', titulo: 'Texto de enchimento na tela', corrigir: 'Troque pelo texto de verdade.' })),
  ...todos(texto, /["'`]https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/g, () => ({ regra: 'so-no-seu-computador', nivel: 'aviso', titulo: 'Endereço que só funciona no seu computador', corrigir: 'Use o endereço publicado, vindo da configuração.' })),
];

const semComentario = (t) => t.replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' ')).replace(/(^|[^:])\/\/[^\n]*/g, (x, a) => a + ' '.repeat(x.length - a.length));

function dadoAberto({ texto, caminho }) {
  const saida = [];
  if (/\.rules$/.test(caminho)) saida.push(...todos(semComentario(texto), /\ballow\s+([\w,\s]+?)\s*(?::\s*if\s+true\s*)?;/g, (m) => {
    const escreve = /write|create|update|delete/.test(m[1]);
    return { regra: 'dado-aberto', nivel: escreve ? 'bloqueio' : 'aviso', titulo: escreve ? 'Qualquer pessoa pode mudar ou apagar estes dados' : 'Qualquer pessoa pode ler estes dados', corrigir: 'Exija login e confira se o dado é da própria pessoa. Se for público de propósito, marque a linha para ignorar.' };
  }));
  if (/database\.rules\.json$/.test(caminho)) saida.push(...todos(texto, /"\.(read|write)"\s*:\s*(?:true|"true")/g, (m) => ({
    regra: 'dado-aberto', nivel: m[1] === 'write' ? 'bloqueio' : 'aviso', titulo: m[1] === 'write' ? 'Qualquer pessoa pode mudar ou apagar estes dados' : 'Qualquer pessoa pode ler estes dados', corrigir: 'Exija login e confira se o dado é da própria pessoa.',
  })));
  return saida;
}

// Precisa ver todas as migrações juntas: a proteção pode estar em outro arquivo.
export function tabelasSemProtecao(arquivos) {
  const sql = arquivos.filter((a) => /(?:^|\/)supabase\/.*\.sql$/i.test(a.caminho))
    .map((a) => ({ ...a, texto: a.texto.replace(/--[^\n]*/g, (x) => ' '.repeat(x.length)) }));
  const nome = (esquema, tabela) => [(esquema ?? 'public'), tabela].join('.').replace(/"/g, '').toLowerCase();
  const N = '(?:("?[\\w]+"?)\\.)?("?[\\w]+"?)';
  const estado = new Map();
  for (const a of sql.sort((x, y) => x.caminho.localeCompare(y.caminho))) {
    const re = new RegExp(`\\bcreate\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${N}|\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${N}\\s+(enable|disable)\\s+row\\s+level\\s+security|\\bdrop\\s+table\\s+(?:if\\s+exists\\s+)?${N}`, 'gi');
    for (const m of a.texto.matchAll(re)) {
      if (m[2]) { const k = nome(m[1], m[2]); if (k.startsWith('public.') && !estado.has(k)) estado.set(k, { caminho: a.caminho, linha: linhaDe(a.texto, m.index), ok: false }); }
      else if (m[4]) { const t = estado.get(nome(m[3], m[4])); if (t) t.ok = m[5].toLowerCase() === 'enable'; }
      else if (m[7]) estado.delete(nome(m[6], m[7]));
    }
  }
  return [...estado].filter(([, t]) => !t.ok).map(([k, t]) => ({
    caminho: t.caminho, linha: t.linha, regra: 'dado-aberto', nivel: 'bloqueio',
    titulo: `Tabela ${k.replace('public.', '')} sem proteção por linha`,
    corrigir: 'Ligue o Row Level Security e crie uma regra que mostre a cada pessoa só o que é dela.',
  }));
}

export const regrasPorArquivo = [segredos, segredoNaTela, botaoMorto, sobras, dadoAberto];
