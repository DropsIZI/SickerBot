const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  MessageFlags, ModalBuilder, OverwriteType, PermissionFlagsBits: P,
  TextInputBuilder, TextInputStyle, escapeMarkdown } = require('discord.js');
const { getComunidad } = require('./storage');

const tipos = {
  collab: {
    nombre: 'Colaboración o evento', emoji: '🎤', color: 0xff85a1,
    preguntas: [
      ['¿Cómo se llama tu canal o tu evento?', 'Tu alias de streamer o el nombre del proyecto'],
      ['¿Qué te gustaría hacer con Sick?', 'Cuéntanos la idea, la plataforma y qué haría Sick.', true],
      ['¿Cuándo sería?', 'Fecha, hora y zona horaria, o “por definir”'],
      ['Enlace público de referencia', 'Solo tu canal o el anuncio del evento', false, true],
    ],
  },
  mod: {
    nombre: 'Postular a mod', emoji: '🛡️', color: 0xb797f6,
    preguntas: [
      ['¿Por qué quieres ser mod de Sick?', 'Cuéntanos cómo te gustaría ayudar a las Rosquitas.', true],
      ['¿En qué horarios podrías ayudar?', 'Días, franjas horarias y zona horaria'],
      ['¿Has moderado alguna comunidad?', 'Si es tu primera vez, cuéntanos qué te gustaría aprender.', true],
      ['Dos personas se insultan. ¿Qué harías?', 'Explica cómo cuidarías el chat durante un directo.', true],
    ],
  },
};
const sinPing = { parse: [], repliedUser: false };
const fila = (...componentes) => new ActionRowBuilder().addComponents(...componentes);
const boton = (id, texto, estilo = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId('sick:' + id).setLabel(texto).setStyle(estilo);
const ocupados = new Set();

function formulario(tipo) {
  const def = tipos[tipo];
  const modal = new ModalBuilder().setCustomId('sick:enviar:' + tipo).setTitle(def.nombre);
  def.preguntas.forEach(([titulo, ejemplo, largo, opcional], i) => {
    modal.addComponents(fila(new TextInputBuilder()
      .setCustomId('r' + i).setLabel(titulo).setPlaceholder(ejemplo)
      .setStyle(largo ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(!opcional).setMaxLength(largo ? 480 : 160)));
  });
  return modal;
}

function botonesPanel(cfg) {
  return fila(...Object.entries(tipos).map(([id, t]) =>
    boton('abrir:' + id, t.nombre + (cfg[id] ? '' : ' · En pausa'),
      id === 'collab' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji(t.emoji).setDisabled(!cfg[id])));
}

const lectura = [P.ViewChannel, P.ReadMessageHistory];
const escribir = [...lectura, P.SendMessages, P.AttachFiles, P.EmbedLinks];
function permisos(guild, rol, autor = null, publico = false) {
  const lista = [
    { id: guild.id, type: OverwriteType.Role, allow: publico ? lectura : [],
      deny: [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads,
        P.MentionEveryone, P.AddReactions, ...(publico ? [] : [P.ViewChannel])] },
    { id: guild.client.user.id, type: OverwriteType.Member, allow: [...escribir, P.ManageChannels, P.ManageRoles] },
  ];
  if (!publico) {
    lista.push({ id: rol, type: OverwriteType.Role, allow: escribir });
    if (autor) lista.push({ id: autor, type: OverwriteType.Member, allow: escribir });
  }
  return lista;
}

// El tema guarda solo el estado del ticket. Sus respuestas se quedan en Discord.
function estado(canal, cfg) {
  if (!cfg || !canal || canal.parentId !== cfg.privada) return null;
  const m = /^sick:v1:(collab|mod):(\d+):(abierto|cerrado):(\d+)$/.exec(canal.topic);
  return m && { tipo: m[1], autor: m[2], cerrado: m[3] === 'cerrado', agente: m[4] };
}
function tema(t) {
  return `sick:v1:${t.tipo}:${t.autor}:${t.cerrado ? 'cerrado' : 'abierto'}:${t.agente}`;
}
function existente(guild, cfg, t) {
  return guild.channels.cache.find(c => {
    const dato = estado(c, cfg);
    return dato && !dato.cerrado && dato.autor === t.autor && dato.tipo === t.tipo;
  });
}
function seguro(canal, cfg, autor) {
  const lista = canal.permissionOverwrites.cache;
  const acceso = [cfg.rol, canal.guild.client.user.id, autor].filter(Boolean);
  return lista.get(canal.guild.id)?.deny.has(P.ViewChannel, false) &&
    acceso.every(id => lista.get(id)?.allow.has(P.ViewChannel, false)) &&
    lista.every(o => acceso.includes(o.id) || !o.allow.has(P.ViewChannel, false));
}
function controles(t) {
  if (t.cerrado) return fila(boton('reabrir', 'Reabrir · Equipo', ButtonStyle.Success));
  return fila(boton('tomar', 'Atender · Equipo', ButtonStyle.Primary).setDisabled(t.agente !== '0'),
    boton('cerrar', 'Cerrar ticket', ButtonStyle.Danger));
}
function resumen(t) {
  if (t.cerrado) return '🔒 Cerrado · Solo el equipo conserva acceso al historial.';
  if (t.agente !== '0') return `🎀 <@${t.agente}> está atendiendo esta solicitud.`;
  return `¡Gracias, <@${t.autor}>! 🍩 El equipo te responderá aquí. Puedes añadir detalles en este canal.`;
}
async function avisar(canal, cfg, texto) {
  const cola = canal.guild.channels.cache.get(cfg.cola);
  if (!cola || !seguro(cola, cfg)) {
    console.warn('[tickets] Revisa los permisos de la bandeja privada.');
    return;
  }
  await cola.send({ content: `${texto} · <#${canal.id}>`, allowedMentions: sinPing })
    .catch(e => console.warn('[tickets] Aviso pendiente', e.code));
}
async function exclusivo(clave, i, tarea) {
  if (ocupados.has(clave)) return i.editReply('Ya estoy procesando esa solicitud. Espera un momento.');
  ocupados.add(clave);
  try { return await tarea(); } finally { ocupados.delete(clave); }
}

async function abrir(i, cfg, tipo) {
  const def = tipos[tipo];
  const t = { tipo, autor: i.user.id, cerrado: false, agente: '0' };
  const campos = [];
  for (const [n, [name,,, opcional]] of def.preguntas.entries()) {
    const valor = i.fields.getTextInputValue('r' + n).trim();
    if (!opcional && !valor) return i.editReply('Completa las preguntas obligatorias e inténtalo de nuevo.');
    if (valor) campos.push({ name, value: escapeMarkdown(valor).slice(0, 1024) });
  }
  return exclusivo(t.autor + tipo, i, async () => {
    const previo = existente(i.guild, cfg, t);
    if (previo) return i.editReply(`Ya tienes un ticket abierto en <#${previo.id}>.`);
    const categoria = i.guild.channels.cache.get(cfg.privada);
    if (!categoria || !seguro(categoria, cfg) || !i.guild.roles.cache.has(cfg.rol)) {
      return i.editReply('La bandeja privada necesita revisión. Avisa a administración sin compartir tus respuestas.');
    }
    const ficha = new EmbedBuilder().setTitle(def.emoji + ' ' + def.nombre)
      .setColor(def.color).addFields(campos)
      .setFooter({ text: 'SickonCompany · No compartas contraseñas ni datos personales' }).setTimestamp();
    ficha.toJSON();
    const canal = await i.guild.channels.create({
      name: `${tipo}-${i.id.slice(-8)}`, type: ChannelType.GuildText, parent: cfg.privada,
      topic: tema(t), permissionOverwrites: permisos(i.guild, cfg.rol, t.autor),
      reason: 'SickonCompany · Solicitud privada',
    });
    if (!seguro(canal, cfg, t.autor)) throw new Error('permisos');
    try {
      await canal.send({ content: resumen(t), embeds: [ficha], components: [controles(t)], allowedMentions: sinPing });
    } catch (error) {
      console.error('[tickets] Ficha sin publicar', error.code);
      await avisar(canal, cfg, '⚠️ Ticket sin ficha. Solicita los detalles en el canal.');
      return i.editReply(`El canal <#${canal.id}> se creó, pero la ficha no se publicó. Escribe allí tu solicitud.`);
    }
    await avisar(canal, cfg, def.emoji + ' Nueva solicitud de ' + def.nombre.toLowerCase());
    return i.editReply(`🍩 ¡Listo! Continúa en <#${canal.id}>. Solo tú, el equipo y administración pueden entrar.`);
  });
}

async function gestionar(i, cfg, accion, idMensaje) {
  const canal = i.channel;
  const previo = estado(canal, cfg);
  if (!previo) return i.editReply('Este canal no es un ticket de SickonCompany.');
  return exclusivo(previo.autor + previo.tipo, i, async () => {
    const actual = await i.guild.channels.fetch(canal.id, { force: true });
    const t = estado(actual, cfg);
    if (!t || !seguro(actual, cfg, t.cerrado ? null : t.autor)) return i.editReply('Revisa los permisos del ticket.');
    const equipo = i.memberPermissions.has(P.Administrator) || i.member.roles.cache.has(cfg.rol);
    if (!equipo && (i.user.id !== t.autor || !['cerrar', 'confirmar'].includes(accion))) {
      return i.editReply('Solo el equipo puede usar ese botón.');
    }
    if (t.cerrado !== (accion === 'reabrir')) return i.editReply('Este ticket ya cambió de estado.');
    if (accion === 'cerrar') {
      return i.editReply({ content: '¿Cerrar el ticket? El solicitante perderá el acceso y el equipo conservará el historial.',
        components: [fila(boton('confirmar:' + i.message.id, 'Confirmar cierre', ButtonStyle.Danger),
          boton('cancelar', 'Cancelar'))] });
    }
    const mensaje = accion === 'confirmar' ? await actual.messages.fetch(idMensaje) : i.message;
    if (mensaje.author.id !== i.client.user.id) return i.editReply('Mensaje no válido.');
    if (accion === 'tomar') {
      if (t.agente !== '0') return i.editReply('Alguien ya está atendiendo este ticket.');
      t.agente = i.user.id;
      await actual.setTopic(tema(t));
    } else if (accion === 'confirmar' || accion === 'reabrir') {
      if (accion === 'reabrir' && existente(i.guild, cfg, t)) return i.editReply('Ya existe otra solicitud abierta de este tipo.');
      t.cerrado = accion === 'confirmar';
      t.agente = '0';
      await actual.edit({ topic: tema(t), permissionOverwrites: permisos(i.guild, cfg.rol, t.cerrado ? null : t.autor) });
    } else return i.editReply('Acción no válida.');
    await mensaje.edit({ content: resumen(t), components: [controles(t)], allowedMentions: sinPing });
    const resultado = { tomar: '🎀 En atención', confirmar: '🔒 Ticket cerrado', reabrir: '🔓 Ticket reabierto' }[accion];
    await avisar(actual, cfg, resultado);
    return i.editReply({ content: resultado, components: [] });
  });
}

async function interactuar(i) {
  const cfg = getComunidad(i.guildId);
  const [, accion, dato] = i.customId.split(':');
  const privado = content => i.reply({ content, flags: MessageFlags.Ephemeral });
  if (!cfg || !i.inCachedGuild()) return privado('El buzón no está disponible.');
  if (accion === 'abrir' || accion === 'enviar') {
    if (!Object.hasOwn(tipos, dato) || !cfg[dato] || i.channelId !== cfg.panel ||
        (accion === 'abrir' && i.message.id !== cfg.mensaje)) return privado('Esta opción no está disponible.');
    if (accion === 'abrir' && i.isButton()) {
      const previo = existente(i.guild, cfg, { tipo: dato, autor: i.user.id });
      return previo ? privado(`Ya tienes un ticket en <#${previo.id}>.`) : i.showModal(formulario(dato));
    }
    if (!i.isModalSubmit()) return privado('Usa el formulario del buzón.');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    return abrir(i, cfg, dato);
  }
  if (accion === 'cancelar') return i.update({ content: 'El ticket sigue abierto.', components: [] });
  if (accion === 'confirmar') await i.deferUpdate();
  else await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (accion === 'intereses') return require('./comunidad').intereses(i, cfg);
  return gestionar(i, cfg, accion, dato);
}

module.exports = { interactuar, botonesPanel, formulario, permisos, seguro, estado, tema, existente, controles, tipos };
