const path = require('node:path');
const { PermissionFlagsBits: P, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  EmbedBuilder, StringSelectMenuBuilder, AttachmentBuilder, MessageFlags, GuildOnboardingMode } = require('discord.js');
const { getComunidad, guardarComunidad, getConfig } = require('./storage');
const { GRUPOS, rolesDeGrupo } = require('./autoroles');
const { permisos, botonesPanel, seguro, estado } = require('./tickets');

const motivo = 'SickonCompany · Preparación de la comunidad';
const nombres = {
  reglas: 'reglassickers', puerta: 'puertadelservidor', roles: 'autoroles', chat: 'chatgeneral',
  intro: 'presentacionrosquilla', noticias: 'anunciosoeventos', redes: 'miroscanet',
  vivo: 'streamstiktoks', memes: 'memesofotitos', clips: 'clipsandmore', juegos: 'gamerzone',
  arte: 'multimedia', poemas: 'poemas', anime: 'animes', fondos: 'wallpapers', comandos: 'comandos',
};
const grupos = [
  { key: 'directos', emoji: '📺', titulo: 'Ver a Sick en directo', rol: 'Rosquitas de primera fila', destinos: ['vivo', 'noticias', 'redes'] },
  { key: 'partidas', emoji: '🎮', titulo: 'Encontrar gente para jugar', rol: 'Rosquitas gamer', destinos: ['juegos', 'chat'] },
  { key: 'taller', emoji: '🎨', titulo: 'Compartir mis creaciones', rol: 'Taller de Rosquitas', destinos: ['arte', 'poemas', 'fondos', 'clips', 'memes'] },
];
const normal = s => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
const canalPublico = (g, c) => c && !c.nsfw && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type)
  && c.permissionsFor(g.roles.everyone)?.has(P.ViewChannel);
const enlace = id => `<#${id}>`;
const destinos = (cfg, claves) => claves.map(k => cfg[k]).filter(Boolean).map(enlace).join(' · ');
const fila = (...items) => new ActionRowBuilder().addComponents(...items);

function identificar(g, cfg) {
  for (const [key, name] of Object.entries(nombres)) {
    const actual = g.channels.cache.get(cfg[key]);
    const c = actual || g.channels.cache.find(ch => normal(ch.name) === name && canalPublico(g, ch));
    if (canalPublico(g, c)) cfg[key] = c.id;
    else delete cfg[key];
  }
  const faltan = ['reglas','puerta','chat','intro','noticias'].filter(k => !cfg[k]);
  if (faltan.length) throw new Error('Faltan canales públicos de Sick: ' + faltan.join(', '));
}

function tarjeta(guia, cfg) {
  const nombre = guia ? 'guia.png' : 'buzon.png';
  const imagen = new AttachmentBuilder(path.join(__dirname, '../assets', nombre), {
    name: nombre, description: guia ? 'Sick te da la bienvenida a Sickers Community' : 'SickonCompany · Buzón de Rosquitas',
  });
  const embed = new EmbedBuilder().setColor(guia ? 0xffa1c1 : 0xee6689).setImage('attachment://' + nombre);
  const components = [];
  if (guia) {
    embed.setDescription([
      '## ¡Qué gusto tenerte aquí, Rosquita! 🍩',
      'Soy Sick, la gatita de las coletas rosas. ¿Me cuentas qué te trajo por aquí?',
      '',
      `**1 · Pasa por la puerta**\nLee ${enlace(cfg.reglas)} y elige tus intereses aquí abajo.${cfg.roles ? ' Más opciones en ' + enlace(cfg.roles) + '.' : ''}`,
      `**2 · Rompe el hielo**\nPreséntate en ${enlace(cfg.intro)} o saluda en ${enlace(cfg.chat)}. ¿Qué juego te gustaría ver en directo?`,
      `**3 · No te pierdas el debut**\n${destinos(cfg, ['noticias','vivo','redes'])}`,
      `**¿Quieres colaborar o ser mod?** Pasa por ${enlace(cfg.panel)}.`,
    ].join('\n')).setFooter({ text: 'Elige todos los intereses que quieras. Puedes cambiarlos cuando quieras.' });
    const menu = new StringSelectMenuBuilder().setCustomId('sick:intereses')
      .setPlaceholder('🍓 ¿Qué te apetece hacer?').setMinValues(0).setMaxValues(grupos.length)
      .addOptions(grupos.map(o => ({ value: o.key, label: o.titulo, emoji: o.emoji, description: o.rol })));
    components.push(fila(menu));
    components.push(fila(...[['reglas','Reglas'], ['intro','Presentarme'], ['chat','Charlar'], ['panel','Tickets']].map(([k,s]) =>
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(s).setURL(`https://discord.com/channels/${cfg.guildId}/${cfg[k]}`))));
  } else {
    embed.setDescription([
      '## 💌 ¿Qué te trae por SickonCompany?',
      '🎤 **Colaboración o evento**',
      '¿Quieres hacer un directo con Sick o invitarla a un evento? Cuéntanos tu idea, cuándo sería y qué tienes pensado para ella.',
      '',
      '🛡️ **Postular a mod**',
      '¿Te gustaría cuidar el chat y dar la bienvenida a nuevas Rosquitas? Cuéntanos cómo ayudarías. Puedes postular aunque sea tu primera vez.',
      '',
      '🔒 Solo tú, el equipo y administración podrán ver tu ticket. No incluyas datos personales. Al cerrar, solo el equipo y administración conservarán acceso al historial.',
    ].join('\n')).setFooter({ text: 'SickonCompany · Una solicitud abierta por tipo y por persona' });
    components.push(botonesPanel(cfg));
  }
  return { embeds: [embed], files: [imagen], components, allowedMentions: { parse: [] }, flags: MessageFlags.SuppressNotifications };
}

async function publicar(g, cfg, guia) {
  const canal = g.channels.cache.get(guia ? cfg.guia : cfg.panel);
  if (!canalPublico(g, canal) || canal.permissionsFor(g.roles.everyone).has(P.SendMessages)) {
    throw new Error('El panel necesita un canal público de solo lectura.');
  }
  const key = guia ? 'mensajeGuia' : 'mensaje';
  const payload = tarjeta(guia, cfg);
  let previo;
  if (cfg[key]) {
    previo = await canal.messages.fetch(cfg[key]).catch(e => {
      if (e.code !== 10008) throw e;
    });
  } else {
    const anteriores = await canal.messages.fetch({ limit: 10 });
    previo = anteriores.find(m => m.author.id === g.client.user.id && m.components.some(
      row => row.components.some(item => item.customId === (guia ? 'sick:intereses' : 'sick:abrir:collab'))));
  }
  if (previo) {
    if (previo.author.id !== g.client.user.id) throw new Error('El panel pertenece a otro bot.');
    delete payload.flags;
    await previo.edit({ ...payload, attachments: [] });
    cfg[key] = previo.id;
  } else cfg[key] = (await canal.send(payload)).id;
  await guardarComunidad(cfg);
}

function preguntas(cfg) {
  const pregunta = (title, options) => ({
    title, type: 0, singleSelect: false, inOnboarding: true, required: false, options,
  });
  const canales = lista => lista.map(k => cfg[k]).filter(Boolean);
  const opciones = grupos.map(o => ({
    title: o.titulo, description: o.rol, emoji: o.emoji, roles: [cfg[o.key]], channels: canales(o.destinos),
  }));
  const rincones = [
    ['🍩','Conocer a otras Rosquitas',['intro','chat']],
    ['🍿','Ver memes y clips',['memes','clips']],
    ['🌸','Descubrir anime y fondos',['anime','fondos']],
    ['💌','Colaborar con Sick o ser mod',['panel']],
  ].map(([emoji, title, lista]) => ({ title, emoji, channels: canales(lista), roles: [] })).filter(o => o.channels.length);
  return [pregunta('¿Qué te gustaría hacer con Sick? 🍩', opciones),
    pregunta('¿Qué rincones quieres tener a mano?', rincones)];
}

async function incorporar(g, cfg) {
  const previo = await g.fetchOnboarding();
  // No reenviar preguntas existentes: Discord limita las previas y cada respuesta
  // conserva sus propias asignaciones de canales y roles.
  if (previo.enabled || previo.prompts.size || previo.defaultChannels.size) {
    if (!previo.enabled) return 'Se conservó el borrador de incorporación. Actívalo desde Discord.';
    const base = new Set(previo.defaultChannels.keys());
    for (const id of [cfg.guia, cfg.panel]) {
      if (!canalPublico(g, g.channels.cache.get(id))) throw new Error('El panel debe ser público.');
      base.add(id);
    }
    const actual = base.size === previo.defaultChannels.size ? previo :
      await g.editOnboarding({ defaultChannels: [...base], reason: motivo });
    return resumenIncorporacion(actual, cfg);
  }
  const ids = ['guia','reglas','puerta','noticias','vivo','intro','chat','roles','panel','memes','clips','juegos','comandos'];
  const base = new Set([...previo.defaultChannels.keys(), ...ids.map(k => cfg[k]).filter(Boolean)]);
  const canales = [...base].map(id => g.channels.cache.get(id)).filter(c => canalPublico(g, c));
  if (canales.length < 7 || canales.filter(c => c.permissionsFor(g.roles.everyone).has(P.SendMessages)).length < 5) {
    return 'Discord necesita más canales públicos disponibles. La guía sigue activa.';
  }
  const resultado = await g.editOnboarding({
    enabled: true, mode: GuildOnboardingMode.OnboardingDefault,
    defaultChannels: canales, prompts: preguntas(cfg), reason: motivo,
  });
  return resumenIncorporacion(resultado, cfg);
}

function resumenIncorporacion(datos, cfg) {
  const lista = datos.enabled && [cfg.guia, cfg.panel].every(id => datos.defaultChannels.has(id));
  return `Incorporación ${lista ? 'activa con guía y buzón' : 'pendiente de revisión'} · ${datos.prompts.size} preguntas y ${datos.defaultChannels.size} canales predeterminados.`;
}

async function intereses(i, cfg) {
  if (i.channelId !== cfg.guia || i.message.id !== cfg.mensajeGuia) return i.editReply('Usa el menú de la guía actual.');
  const elegidos = grupos.filter(o => i.values.includes(o.key));
  const roles = grupos.map(o => i.guild.roles.cache.get(cfg[o.key]));
  if (roles.some(r => !r?.editable || r.permissions.bitfield !== 0n || r.id === cfg.rol ||
      i.guild.channels.cache.some(c => c.permissionOverwrites?.cache.get(r.id)?.allow.bitfield))) {
    return i.editReply('Un rol de intereses requiere revisión. Avisa a administración.');
  }
  for (const o of grupos) {
    const id = cfg[o.key];
    if (elegidos.includes(o) && !i.member.roles.cache.has(id)) await i.member.roles.add(id);
    if (!elegidos.includes(o) && i.member.roles.cache.has(id)) await i.member.roles.remove(id);
  }
  const ruta = o => {
    const visibles = o.destinos.map(k => i.guild.channels.cache.get(cfg[k]) ||
      i.guild.channels.cache.find(c => normal(c.name) === nombres[k]))
      .filter(c => c && !c.nsfw && c.isTextBased() && !c.isThread() && c.permissionsFor(i.member)?.has(P.ViewChannel));
    return visibles.map(c => enlace(c.id)).join(' · ') || enlace(cfg.chat);
  };
  return i.editReply(elegidos.length ? '🎀 Tus rincones para empezar\n' + elegidos.map(o =>
    `${o.emoji} **${o.rol}** · ${ruta(o)}`).join('\n') +
    '\nEn **Canales y roles** puedes cambiar tus avisos de directos y el acceso a juegos y autoroles.'
    : 'Quité tus roles de intereses. Puedes volver a elegirlos cuando quieras.');
}

const tareas = new Set();
async function instalar(g, opciones = {}) {
  if (g.id !== process.env.GUILD_ID) throw new Error('Servidor no configurado.');
  if (tareas.has(g.id)) throw new Error('Ya hay una configuración en curso.');
  tareas.add(g.id);
  try {
    await g.channels.fetch();
    await g.roles.fetch();
    const cfg = structuredClone(getComunidad(g.id) || { guildId: g.id, collab: true, mod: true });
    identificar(g, cfg);
    const me = g.members.me;
    if (!me.permissions.has([P.ManageRoles, P.ManageChannels])) throw new Error('Faltan Gestionar roles o Gestionar canales.');
    if (opciones.rol && opciones.rol.id !== cfg.rol) {
      const automaticos = Object.keys(GRUPOS).flatMap(rolesDeGrupo);
      const nativos = await g.fetchOnboarding();
      if (automaticos.includes(opciones.rol.name) || Object.values(getConfig().levelRoles || {}).includes(opciones.rol.id)
        || nativos.prompts.some(p => p.options.some(o => o.roles.has(opciones.rol.id)))
        || opciones.rol.managed || opciones.rol.id === g.id || grupos.some(o => cfg[o.key] === opciones.rol.id)
        || g.channels.cache.some(c => estado(c, cfg))) throw new Error('Elige un rol exclusivo del equipo y sin tickets previos.');
      cfg.rol = opciones.rol.id;
    }
    for (const k of ['mod','collab']) if (typeof opciones[k] === 'boolean') cfg[k] = opciones[k];
    await guardarComunidad(cfg);
    async function rol(key, name) {
      if (cfg[key]) {
        if (!g.roles.cache.has(cfg[key])) throw new Error('Falta el rol ' + name);
        return;
      }
      if (g.roles.cache.some(r => r.name === name)) throw new Error('Ya existe un rol sin vincular: ' + name);
      const r = await g.roles.create({ name, permissions: [], mentionable: false, reason: motivo });
      cfg[key] = r.id;
      await guardarComunidad(cfg);
    }
    await rol('rol', '🎀 Equipo SickonCompany');
    for (const o of grupos) await rol(o.key, o.emoji + ' ' + o.rol);
    async function crear(key, name, parent, publico, topic) {
      const type = parent ? ChannelType.GuildText : ChannelType.GuildCategory;
      let canal = g.channels.cache.get(cfg[key]);
      if (!canal) {
        if (g.channels.cache.some(c => c.name === name)) throw new Error('Hay un canal sin vincular: ' + name);
        canal = await g.channels.create({ name, type, parent, topic, reason: motivo,
          permissionOverwrites: permisos(g, cfg.rol, null, publico) });
        cfg[key] = canal.id;
        await guardarComunidad(cfg);
      }
      if (!publico && !seguro(canal, cfg)) {
        if (!opciones.rol) throw new Error('Revisa los permisos de ' + name);
        await canal.permissionOverwrites.set(permisos(g, cfg.rol), motivo);
      }
    }
    await crear('privada', '🔒│SickonCompany • Equipo', null, false);
    await crear('cola', '🎀│bandeja-equipo', cfg.privada, false, 'Solo el equipo y administración. Abre cada enlace para responder en el ticket.');
    await crear('publica', '💌│SickonCompany', null, true);
    await crear('panel', '🎟️│abrir-ticket', cfg.publica, true, 'Colaboraciones, eventos y postulaciones a moderación. Usa los botones de Rosquita.');
    await crear('guia', '🍩│empieza-aquí', g.channels.cache.get(cfg.reglas).parentId || cfg.publica,
      true, 'Tu primera parada en Sickers Community. Elige tus intereses y encuentra tus canales.');
    await publicar(g, cfg, false);
    await publicar(g, cfg, true);
    let onboarding;
    try { onboarding = await incorporar(g, cfg); }
    catch (e) {
      console.warn('[sickon] Incorporación', e.code, e.message.slice(0, 350));
      onboarding = 'Incorporación pendiente (' + (e.code || 'revisar consola') + '). La guía y los tickets funcionan.';
    }
    return `🍩 Guía ${enlace(cfg.guia)} · Buzón ${enlace(cfg.panel)} · Bandeja ${enlace(cfg.cola)}\nEquipo <@&${cfg.rol}>\n${onboarding}`;
  } finally { tareas.delete(g.id); }
}

module.exports = { instalar, intereses, preguntas, identificar, tarjeta, grupos, incorporar, resumenIncorporacion };
