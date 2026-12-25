const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MessagePayload } = require('discord.js');
const redes = require('../commands/redes');
const { REDES, textoHorario } = require('../utils/redes');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const banner = {
  url: 'https://cdn.discordapp.com/attachments/1/2/Mi%20banner.png?ex=temporal',
  contentType: 'image/png', size: png.length,
};

async function ejecutar(adjunto, errorEnvio) {
  let mensaje, respuesta;
  await redes.execute({
    options: { getAttachment: () => adjunto },
    deferReply: async () => {},
    editReply: async texto => { respuesta = texto; },
    channel: {
      async send(opciones) {
        if (errorEnvio) throw errorEnvio;
        const payload = new MessagePayload({ client: { options: {} } }, opciones);
        mensaje = await payload.resolveBody().resolveFiles();
      },
    },
  });
  return { mensaje, respuesta };
}

test('/redes adjunta la imagen a la publicación y conserva horario y enlaces', async t => {
  const descarga = t.mock.method(globalThis, 'fetch', async () => new Response(png));
  const { mensaje, respuesta } = await ejecutar(banner);
  assert.equal(descarga.mock.calls[0].arguments[0], banner.url);
  assert.equal(mensaje.files.length, 1);
  assert.deepEqual(mensaje.files[0].data, png);
  assert.equal(mensaje.files[0].name, 'redes.png');
  assert.equal(mensaje.body.embeds[0].image.url, 'attachment://redes.png');
  assert.equal(mensaje.body.embeds[0].fields[0].value, textoHorario());
  assert.deepEqual(mensaje.body.components.flatMap(f => f.components.map(b => b.url)), REDES.map(r => r.url));
  assert.match(respuesta, /Publicado/);
});

test('/redes sin banner sigue publicando sin imagen', async () => {
  const { mensaje } = await ejecutar(null);
  assert.equal(mensaje.files.length, 0);
  assert.equal(mensaje.body.embeds[0].image, undefined);
});

test('/redes no publica una imagen caducada, incompleta o de formato inválido', async t => {
  t.mock.method(console, 'error', () => {});
  for (const respuesta of [new Response(null, { status: 403 }), new Response(png.subarray(0, 12)), new Response(Buffer.alloc(png.length))]) {
    const descarga = t.mock.method(globalThis, 'fetch', async () => respuesta);
    const resultado = await ejecutar(banner);
    assert.equal(resultado.mensaje, undefined);
    assert.match(resultado.respuesta, /❌/);
    descarga.mock.restore();
  }
});

test('/redes explica los errores de permisos y tamaño', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(png));
  assert.match((await ejecutar(banner, { code: 50013 })).respuesta, /permisos/);
  assert.match((await ejecutar(banner, { status: 413 })).respuesta, /demasiado grande/);
});
