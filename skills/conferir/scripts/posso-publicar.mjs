#!/usr/bin/env node
// Posso publicar? Confere o projeto no seu computador. Não usa internet e não muda nada.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envSoPublico, regrasPorArquivo, tabelasSemProtecao } from './regras.mjs';

const PULAR = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.expo', 'coverage', 'vendor', 'venv', '.venv', '__pycache__', 'Pods', 'target']);
const MIDIA = /\.(?:png|jpe?g|gif|webp|avif|ico|icns|pdf|zip|gz|mp[34]|mov|wav|ogg|woff2?|ttf|otf|eot|wasm|so|dylib|dll|exe|jar|aab|apk|keystore|jks|p12)$/i;
const ENV = /(?:^|\/)\.env(?:\.[\w.-]+)?$/, ENV_MODELO = /\.(?:example|sample|template|exemplo|dist)$/i;
const MARCA = 'posso-publicar: ignorar';
const MAX = 5_000_000;
const ler = (c) => { try { return readFileSync(c, 'utf8'); } catch { return ''; } };

const git = (pasta, ...args) => {
  try { return execFileSync('git', ['-C', pasta, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
};

function listar(pasta) {
  const rastreados = git(pasta, 'ls-files', '-z');
  if (rastreados !== null) {
    const novos = git(pasta, 'ls-files', '-z', '--others', '--exclude-standard') ?? '';
    const separar = (t) => t.split('\0').filter(Boolean);
    const conjunto = new Set(separar(rastreados));
    return { usaGit: true, rastreados: conjunto, caminhos: [...new Set([...conjunto, ...separar(novos)])].filter((c) => !c.split('/').some((p) => p === 'node_modules')) };
  }
  const caminhos = [];
  const andar = (d) => {
    for (const item of readdirSync(d, { withFileTypes: true })) {
      if (item.isDirectory() && !PULAR.has(item.name)) andar(join(d, item.name));
      else if (item.isFile()) caminhos.push(relative(pasta, join(d, item.name)).split(sep).join('/'));
    }
  };
  andar(pasta);
  return { usaGit: false, rastreados: new Set(), caminhos };
}

export function conferir(alvo) {
  const pasta = resolve(alvo);
  if (!lstatSync(realpathSync(pasta)).isDirectory()) throw new Error('Indique uma pasta.');
  const { usaGit, rastreados, caminhos } = listar(pasta);
  const achados = [], arquivos = [], pulados = [];
  let ignorados = 0;
  for (const caminho of caminhos) {
    if (ENV.test(caminho) && !ENV_MODELO.test(caminho) && !envSoPublico(ler(join(pasta, caminho)))) {
      const noGit = rastreados.has(caminho);
      achados.push({ caminho, linha: 1, regra: 'arquivo-de-senhas', nivel: noGit ? 'bloqueio' : 'aviso',
        titulo: noGit ? 'Arquivo de senhas guardado junto com o código' : 'Arquivo de senhas pode ir junto sem querer',
        corrigir: noGit ? 'Tire do Git (git rm --cached), ponha no .gitignore e troque as senhas que estavam nele.' : 'Ponha este arquivo no .gitignore.' });
      continue;
    }
    if (/\.(?:keystore|jks|p12|p8|pem)$/i.test(caminho) && rastreados.has(caminho) && !/cert|public|ca[-_.]/i.test(caminho)) {
      achados.push({ caminho, linha: 1, regra: 'arquivo-de-senhas', nivel: 'aviso', titulo: 'Arquivo que costuma guardar chave secreta', corrigir: 'Se for chave secreta, tire do Git e troque a chave.' });
    }
    if (MIDIA.test(caminho)) continue;
    let texto;
    try {
      const info = lstatSync(join(pasta, caminho));
      if (!info.isFile()) continue;
      if (info.size > MAX) { pulados.push(caminho); continue; }
      texto = readFileSync(join(pasta, caminho), 'utf8');
    } catch (erro) { if (erro.code !== 'ENOENT') pulados.push(caminho); continue; }
    if (texto.includes('\0')) continue;
    arquivos.push({ caminho, texto });
    for (const regra of regrasPorArquivo) for (const a of regra({ caminho, texto })) achados.push({ caminho, ...a });
  }
  achados.push(...tabelasSemProtecao(arquivos));
  const linhas = new Map(arquivos.map((a) => [a.caminho, a.texto.split('\n')]));
  const validos = achados.filter((a) => {
    const l = linhas.get(a.caminho);
    const sai = l && [l[a.linha - 1], l[a.linha - 2]].some((t) => t?.includes(MARCA));
    if (sai) ignorados++;
    return !sai;
  }).sort((a, b) => a.nivel === b.nivel ? a.caminho.localeCompare(b.caminho) || a.linha - b.linha : a.nivel === 'bloqueio' ? -1 : 1);
  const bloqueios = validos.filter((a) => a.nivel === 'bloqueio').length, avisos = validos.length - bloqueios;
  const veredito = !arquivos.length && !validos.length ? 'nada-para-conferir' : bloqueios ? 'ainda-nao' : avisos || pulados.length ? 'quase' : 'pode';
  return { veredito, bloqueios, avisos, arquivos: arquivos.length, pulados, ignorados, usaGit, achados: validos };
}

const FRASE = { pode: 'PODE, PELO QUE EU SEI PROCURAR', quase: 'QUASE: OLHE OS AVISOS', 'ainda-nao': 'AINDA NÃO', 'nada-para-conferir': 'NÃO ACHEI ARQUIVOS PARA CONFERIR' };

// Nome de arquivo pode trazer códigos de terminal.
const limpo = (t) => t.replace(/[\x00-\x1f\x7f-\x9f]/g, '?');

export function escrever(r) {
  const s = [`Posso publicar?  ${r.veredito === 'quase' && !r.avisos ? 'QUASE: FALTOU LER ARQUIVO' : FRASE[r.veredito]}`, `${r.arquivos} arquivos lidos, ${r.bloqueios} para corrigir antes, ${r.avisos} avisos.`, ''];
  for (const a of r.achados) s.push(`${a.nivel === 'bloqueio' ? '[CORRIGIR]' : '[AVISO]   '} ${a.titulo}`, `            ${limpo(a.caminho)}:${a.linha}`, `            ${a.corrigir}`, '');
  if (r.pulados.length) s.push(`Não li ${r.pulados.length} arquivo(s), por tamanho ou permissão: ${r.pulados.slice(0, 5).map(limpo).join(', ')}`);
  if (r.ignorados) s.push(`${r.ignorados} achado(s) marcado(s) para ignorar.`);
  if (!r.usaGit) s.push('Esta pasta não usa Git, então não deu para saber o que já foi guardado no histórico.');
  s.push('Procurei só problemas comuns. Não olhei o histórico do Git e não testei o app. Não é garantia de segurança.');
  return s.join('\n');
}

export function selo(r) {
  const [texto, cor] = { pode: ['conferido', '#1f6b4a'], quase: ['com avisos', '#8a5200'], 'ainda-nao': ['ainda não', '#a3262a'], 'nada-para-conferir': ['sem arquivos', '#555'] }[r.veredito];
  const dia = new Date().toISOString().slice(0, 10).split('-').reverse().join('/');
  const esquerda = 'posso publicar?', direita = `${texto} em ${dia}`;
  const a = esquerda.length * 7 + 14, b = direita.length * 7 + 14;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${a + b}" height="24" role="img" aria-label="${esquerda} ${direita}"><title>${esquerda} ${direita}</title><rect width="${a}" height="24" fill="#2b2b2b"/><rect x="${a}" width="${b}" height="24" fill="${cor}"/><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"><text x="${a / 2}" y="16">${esquerda}</text><text x="${a + b / 2}" y="16">${direita}</text></g></svg>\n`;
}

const direto = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (direto()) {
  const args = process.argv.slice(2);
  if (args.includes('--ajuda') || args.includes('--help')) {
    console.log('Uso: posso-publicar [pasta] [--json] [--selo arquivo.svg]\nSaída: 0 pode ou quase, 1 ainda não, 2 não deu para conferir.');
    process.exit(0);
  }
  try {
    const i = args.indexOf('--selo');
    const destino = i >= 0 ? args.splice(i, 2)[1] : null;
    if (i >= 0 && (!destino || destino.startsWith('--'))) throw new Error('Diga o nome do arquivo do selo.');
    const json = args.includes('--json');
    const estranho = args.find((a) => a.startsWith('--') && a !== '--json');
    if (estranho) throw new Error(`Não conheço a opção ${estranho}.`);
    const r = conferir(args.find((a) => !a.startsWith('--')) ?? '.');
    if (destino) writeFileSync(destino, selo(r));
    console.log(json ? JSON.stringify(r, null, 2) : escrever(r));
    process.exitCode = { 'ainda-nao': 1, 'nada-para-conferir': 2 }[r.veredito] ?? 0;
  } catch (erro) { console.error(`Não deu para conferir: ${erro.message}`); process.exitCode = 2; }
}
