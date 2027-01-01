import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conferir, escrever, selo } from '../skills/conferir/scripts/posso-publicar.mjs';

const PROGRAMA = fileURLToPath(new URL('../skills/conferir/scripts/posso-publicar.mjs', import.meta.url));
// Montadas em partes para este arquivo não parecer ter chaves de verdade.
const AWS = 'AKIA' + 'QWERTYUIOPASDFGH';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role) => [b64({ alg: 'HS256', typ: 'JWT' }), b64({ role, iss: 'supabase' }), 'assinatura_falsa'].join('.');

function projeto(t, arquivos, { git = false, guardar = [] } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'posso-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  for (const [c, x] of Object.entries(arquivos)) { mkdirSync(dirname(join(pasta, c)), { recursive: true }); writeFileSync(join(pasta, c), x); }
  if (git) { execFileSync('git', ['init', '-q', pasta]); if (guardar.length) execFileSync('git', ['-C', pasta, 'add', '-f', ...guardar]); }
  return pasta;
}
const regras = (r) => r.achados.map((a) => `${a.nivel}:${a.regra}`);

test('projeto limpo pode', (t) => {
  const r = conferir(projeto(t, { 'App.tsx': '<button onClick={() => salvar()}>Salvar</button>\nconst k = process.env.API_KEY' }));
  assert.equal(r.veredito, 'pode');
});
test('pasta vazia não ganha aprovação', (t) => assert.equal(conferir(projeto(t, {})).veredito, 'nada-para-conferir'));
test('chave exposta bloqueia e o valor nunca aparece', (t) => {
  const r = conferir(projeto(t, { 'a.js': `\nconst k = "${AWS}"` }));
  assert.deepEqual(regras(r), ['bloqueio:segredo']);
  assert.equal(r.achados[0].linha, 2);
  assert.ok(!(escrever(r) + JSON.stringify(r)).includes(AWS));
});
test('chave pública do Supabase passa; a mestra bloqueia', (t) => {
  assert.equal(conferir(projeto(t, { 'a.js': `"${jwt('anon')}"` })).veredito, 'pode');
  assert.equal(conferir(projeto(t, { 'a.js': `"${jwt('service_role')}"` })).veredito, 'ainda-nao');
});
test('segredo em variável pública bloqueia', (t) => assert.deepEqual(regras(conferir(projeto(t, { 'a.ts': 'process.env.NEXT_PUBLIC_STRIPE_SECRET' }))), ['bloqueio:segredo-na-tela']));
test('.env: no Git bloqueia, solto avisa, no .gitignore passa', (t) => {
  const f = { '.env': 'X=1', 'a.js': '1' };
  assert.deepEqual(regras(conferir(projeto(t, f, { git: true, guardar: ['.env'] }))), ['bloqueio:arquivo-de-senhas']);
  assert.deepEqual(regras(conferir(projeto(t, f, { git: true }))), ['aviso:arquivo-de-senhas']);
  assert.equal(conferir(projeto(t, { ...f, '.gitignore': '.env' }, { git: true })).veredito, 'pode');
});
test('.env só com valores públicos passa, mas segredo dentro dele bloqueia', (t) => {
  const g = { git: true, guardar: ['.env.production'] };
  assert.equal(conferir(projeto(t, { '.env.production': 'VITE_SITE=a', 'a.js': '1' }, g)).veredito, 'pode');
  assert.deepEqual(regras(conferir(projeto(t, { '.env.production': 'VITE_ADMIN_SECRET=a' }, g))), ['bloqueio:segredo-na-tela']);
  assert.deepEqual(regras(conferir(projeto(t, { '.env.production': 'VITE_SITE=a\nBANCO=b' }, g))), ['bloqueio:arquivo-de-senhas']);
});
test('senha de conta de teste só avisa, e pasta de teste não conta', (t) => {
  assert.deepEqual(regras(conferir(projeto(t, { 'a.ts': 'x.VITE_TEST_ADMIN_PASSWORD' }))), ['aviso:segredo-na-tela']);
  assert.equal(conferir(projeto(t, { 'e2e/a.ts': 'x.VITE_ADMIN_PASSWORD' })).veredito, 'pode');
});
test('botão morto', (t) => {
  for (const x of ['<button onClick={() => {}}>', '<B onPress={() => { /* depois */ }} />', '<B onPress={() => {\n // TODO\n}} />']) assert.deepEqual(regras(conferir(projeto(t, { 'a.tsx': x }))), ['bloqueio:botao-morto'], x);
  assert.deepEqual(regras(conferir(projeto(t, { 'a.html': '<a href="#">Entrar</a>' }))), ['aviso:botao-morto']);
  assert.equal(conferir(projeto(t, { 'a.html': '<a href="#topo">Topo</a><a href="#" onclick="abrir()">x</a>' })).veredito, 'pode');
});
test('página simples com botão vazio e chave em TOKEN não passa', (t) => {
  const r = conferir(projeto(t, { 'index.html': '<button onclick="">Salvar</button>\n<script>const TOKEN = "chave-falsa-9f8a7b6c5d"</script>' }));
  assert.deepEqual(regras(r), ['bloqueio:botao-morto', 'aviso:senha-escrita']);
  assert.equal(conferir(projeto(t, { 'a.js': 'const TOKEN = lerToken(); const token = "exemplo-123456789"; const tokenizer = "gpt-tokenizer-v12"' })).veredito, 'pode');
});
test('regras do Firestore', (t) => {
  const r = (x) => regras(conferir(projeto(t, { 'firestore.rules': x })));
  assert.deepEqual(r('allow read, write: if true;'), ['bloqueio:dado-aberto']);
  assert.deepEqual(r('allow write;'), ['bloqueio:dado-aberto']);
  assert.deepEqual(r('allow read: if true;'), ['aviso:dado-aberto']);
  assert.deepEqual(r('allow read, write: if request.auth.uid == id;\n// allow write: if true;'), []);
});
test('tabela do Supabase precisa de proteção, mesmo em outro arquivo', (t) => {
  const cria = { 'supabase/migrations/1.sql': 'create table public.notas (id int);' };
  assert.deepEqual(regras(conferir(projeto(t, cria))), ['bloqueio:dado-aberto']);
  assert.equal(conferir(projeto(t, { ...cria, 'supabase/migrations/2.sql': 'ALTER TABLE "notas" ENABLE ROW LEVEL SECURITY;' })).veredito, 'pode');
});
test('marca de ignorar tira o achado e fica contada', (t) => {
  const r = conferir(projeto(t, { 'firestore.rules': '// posso-publicar: ignorar\nallow read: if true;' }));
  assert.equal(r.veredito, 'pode'); assert.equal(r.ignorados, 1);
});
test('arquivo grande demais não vira aprovação', (t) => assert.equal(conferir(projeto(t, { 'a.js': '1', 'b.js': ' '.repeat(5_000_001) })).veredito, 'quase'));
test('linha de comando: códigos de saída e selo', (t) => {
  const p = projeto(t, { 'a.js': '1' });
  const rodar = (...a) => spawnSync(process.execPath, [PROGRAMA, ...a], { encoding: 'utf8' }).status;
  assert.equal(rodar(p), 0);
  assert.equal(rodar(projeto(t, { 'a.js': `"${AWS}"` })), 1);
  assert.equal(rodar(join(p, 'nao-existe')), 2);
  assert.equal(rodar(p, '--jsn'), 2);
  assert.match(selo(conferir(p)), /conferido em \d\d\/\d\d\/\d{4}/);
});
