const { SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const { instalar, resumenIncorporacion } = require('../utils/comunidad');
const { getComunidad, guardarComunidad } = require('../utils/storage');
const { botonesPanel, seguro, estado } = require('../utils/tickets');

module.exports = {
  data: new SlashCommandBuilder().setName('sickon').setDescription('Paneles de SickonCompany')
    .setDefaultMemberPermissions(P.Administrator)
    .addSubcommand(s => s.setName('preparar').setDescription('Instala o repara los paneles y la incorporación sin duplicarlos'))
    .addSubcommand(s => s.setName('estado').setDescription('Verifica accesos, canales y solicitudes abiertas'))
    .addSubcommand(s => s.setName('opciones').setDescription('Abre o pausa cada tipo de solicitud')
      .addBooleanOption(o => o.setName('collab').setDescription('Aceptar colaboraciones y eventos'))
      .addBooleanOption(o => o.setName('mod').setDescription('Aceptar postulaciones de moderación')))
    .addSubcommand(s => s.setName('equipo').setDescription('Cambia el rol de atención antes de recibir tickets')
      .addRoleOption(o => o.setName('rol').setDescription('Rol exclusivo del equipo, nunca un autorrol').setRequired(true))),
  async execute(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (!i.memberPermissions?.has(P.Administrator) || i.guildId !== process.env.GUILD_ID) {
      return i.editReply('Solo administración puede configurar este servidor.');
    }
    const sub = i.options.getSubcommand();
    const cfg = structuredClone(getComunidad(i.guildId));
    try {
      if (sub === 'preparar') return await i.editReply(await instalar(i.guild));
      if (!cfg?.mensaje) return i.editReply('Primero usa /sickon preparar.');
      if (sub === 'equipo') return await i.editReply(await instalar(i.guild, { rol: i.options.getRole('rol') }));
      if (sub === 'opciones') {
        for (const k of ['collab', 'mod']) cfg[k] = i.options.getBoolean(k) ?? cfg[k];
        const msg = await i.guild.channels.cache.get(cfg.panel).messages.fetch(cfg.mensaje);
        await msg.edit({ components: [botonesPanel(cfg)] });
        await guardarComunidad(cfg);
      }
      const canales = i.guild.channels.cache;
      const abiertos = canales.filter(c => estado(c, cfg)?.cerrado === false).size;
      const bien = i.guild.roles.cache.has(cfg.rol) &&
        [cfg.privada, cfg.cola].every(id => canales.has(id) && seguro(canales.get(id), cfg));
      const incorporacion = await i.guild.fetchOnboarding().then(datos => resumenIncorporacion(datos, cfg))
        .catch(() => 'No se pudo comprobar la incorporación.');
      return i.editReply([
        `**SickonCompany** · ${abiertos} abiertos`,
        `Guía <#${cfg.guia}> · Panel <#${cfg.panel}> · Bandeja <#${cfg.cola}>`,
        `Colaboraciones ${cfg.collab ? '🟢' : '⏸️'} · Postulaciones ${cfg.mod ? '🟢' : '⏸️'}`,
        `Equipo <@&${cfg.rol}> · ${bien ? '🔒 Bandeja privada' : '⚠️ Revisa los permisos'}`,
        incorporacion,
      ].join('\n'));
    } catch (e) {
      console.error('[sickon]', e.code, e.message.slice(0, 380));
      return i.editReply('⚠️ No pude completar la configuración. ' + e.message.slice(0, 300));
    }
  },
};
