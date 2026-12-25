const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);

const REPO = 'https://api.github.com/repos/DropsIZI/SickerBot';
const SHA = /^[0-9a-f]{40}$/;
const corta = id => id.slice(0, 8);

async function consultarMaster(actual) {
  const opciones = { cache: 'no-store', signal: AbortSignal.timeout(5000) };
  const respuesta = await fetch(`${REPO}/commits/master`, {
    ...opciones, headers: { Accept: 'application/vnd.github.sha' },
  });
  if (!respuesta.ok) throw new Error();
  const remoto = (await respuesta.text()).trim();
  if (!SHA.test(remoto)) throw new Error();
  if (remoto === actual) return remoto;

  // Justo después de un push, la respuesta anterior puede seguir en caché.
  const referencia = await fetch(`${REPO}/git/ref/heads/master`, opciones);
  if (!referencia.ok) throw new Error();
  const confirmado = (await referencia.json()).object?.sha;
  if (!SHA.test(confirmado)) throw new Error();
  return confirmado;
}

async function informarVersion(raiz = path.resolve(__dirname, '..')) {
  try {
    await fs.access(path.join(raiz, '.git'));
  } catch {
    console.warn('[version] No se encontró .git. El comando de inicio no puede actualizar esta copia con git pull.');
    return;
  }

  // Excluir los datos que el propio bot modifica durante el uso.
  let estado;
  try {
    const args = ['status', '--porcelain=v2', '--branch', '--', 'index.js', 'deploy-commands.js',
      'package.json', 'package-lock.json', 'commands', 'events', 'utils', 'assets'];
    const { stdout } = await execFile('git', args, { cwd: raiz, timeout: 5000, windowsHide: true });
    estado = stdout;
  } catch {
    console.warn('[version] No pude leer el repositorio. Revisa Git y los permisos del hosting.');
    return;
  }
  const actual = estado.match(/^# branch\.oid (\S+)/m)?.[1];
  if (!SHA.test(actual)) {
    console.warn('[version] No se encontró un commit instalado.');
    return;
  }
  const rama = estado.match(/^# branch\.head (\S+)/m)?.[1];
  const cambiosLocales = /^[12u?] /m.test(estado);
  const archivo = path.join(raiz, '.sickerbot-version');
  const anterior = await fs.readFile(archivo, 'utf8').catch(() => '');
  const cambio = !SHA.test(anterior) ? 'Primera comprobación'
    : anterior === actual ? 'Sin cambios desde el último inicio'
      : `Versión cambiada desde ${corta(anterior)}`;
  console.log(`[version] ${rama} · ${corta(actual)} · ${cambio}`);
  if (cambiosLocales) console.warn('[version] Hay archivos locales distintos del commit instalado.');
  if (process.env.AUTO_UPDATE === '0') console.warn('[version] Auto Update está desactivado.');

  await fs.writeFile(archivo, actual).catch(() => {
    console.warn('[version] No pude guardar la versión para el próximo inicio.');
  });

  // origin/master puede estar desactualizado cuando git pull no llegó a ejecutarse.
  try {
    const remoto = await consultarMaster(actual);
    if (actual !== remoto) {
      console.warn(`[version] ⚠️ No coincide con GitHub master (${corta(remoto)}). Revisa la rama y la salida de git pull.`);
    } else if (cambiosLocales) {
      console.warn('[version] El commit coincide con GitHub master, pero hay cambios locales.');
    } else {
      console.log(`[version] ✅ Al día con GitHub master (${corta(remoto)}).`);
    }
  } catch {
    console.warn('[version] GitHub no disponible. No se pudo confirmar si está al día.');
  }
}

module.exports = { informarVersion };
