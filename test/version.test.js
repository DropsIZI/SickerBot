const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { informarVersion } = require('../utils/version');

async function entorno(t) {
  const raiz = await fs.mkdtemp(path.join(os.tmpdir(), 'sickerbot-test-'));
  t.after(() => fs.rm(raiz, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, {
    cwd: raiz, encoding: 'utf8', windowsHide: true,
  }).trim();
  const salida = [];
  for (const metodo of ['log', 'warn']) t.mock.method(console, metodo, texto => salida.push(texto));
  const comprobar = async () => {
    salida.length = 0;
    await informarVersion(raiz);
    return salida.join('\n');
  };
  function commit() {
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com',
      '-c', 'commit.gpgSign=false', 'commit', '--allow-empty', '-qm', 'prueba');
    return git('rev-parse', 'HEAD');
  }
  return { raiz, git, commit, comprobar };
}

test('distingue primer arranque, reinicio y cambio de versión', async t => {
  const { git, commit, comprobar } = await entorno(t);
  git('init', '-q', '-b', 'master');
  const primero = commit();
  t.mock.method(globalThis, 'fetch', async () => new Response(git('rev-parse', 'HEAD')));
  const salida = await comprobar();
  assert.match(salida, /Primera comprobación/);
  assert.match(salida, /✅ Al día/);
  assert.match(await comprobar(), /Sin cambios desde el último inicio/);
  const segundo = commit();
  const nueva = await comprobar();
  assert.ok(nueva.includes(primero.slice(0, 8)) && nueva.includes(segundo.slice(0, 8)));
  assert.match(nueva, /Versión cambiada/);
});

test('avisa si falta .git, si GitHub no coincide o si no se puede consultar', async t => {
  const { git, commit, comprobar } = await entorno(t);
  const sha = 'a'.repeat(40);
  const remoto = t.mock.method(globalThis, 'fetch', async url => url.includes('/git/ref/')
    ? Response.json({ object: { sha } }) : new Response(sha));
  assert.match(await comprobar(), /No se encontró \.git/);
  assert.equal(remoto.mock.callCount(), 0);
  git('init', '-q', '-b', 'master');
  const actual = commit();
  assert.match(await comprobar(), /No coincide.*aaaaaaaa/);
  remoto.mock.mockImplementation(async url => url.includes('/git/ref/')
    ? Response.json({ object: { sha: actual } }) : new Response(sha));
  assert.match(await comprobar(), /✅ Al día/);
  remoto.mock.mockImplementation(async () => new Response(null, { status: 403 }));
  assert.match(await comprobar(), /No se pudo confirmar/);
});

test('un cambio local en el código evita el aviso verde aunque el commit coincida', async t => {
  const { raiz, git, commit, comprobar } = await entorno(t);
  git('init', '-q', '-b', 'master');
  const sha = commit();
  t.mock.method(globalThis, 'fetch', async () => new Response(sha));
  await fs.writeFile(path.join(raiz, 'index.js'), '// copia modificada');
  const salida = await comprobar();
  assert.match(salida, /hay cambios locales/);
  assert.doesNotMatch(salida, /✅/);
});
