const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags} = require('discord.js');
const { REDES, textoHorario } = require('../utils/redes');

// Usa un nombre estable en el embed aunque el original tenga espacios o tildes.
function extensionBanner(datos) {
  if (datos.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (datos[0] === 0xff && datos[1] === 0xd8 && datos[2] === 0xff) return 'jpg';
  if (['GIF87a', 'GIF89a'].includes(datos.toString('latin1', 0, 6))) return 'gif';
  if (datos.toString('latin1', 0, 4) === 'RIFF' && datos.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('redes')
    .setDescription('Publica las redes de Sick con botones')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addAttachmentOption(o =>
      o.setName('banner').setDescription('Imagen de cabecera (PNG, JPG, GIF o WebP)')
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!REDES.length) {
      return interaction.editReply('❌ No hay redes configuradas en `utils/redes.js`.');
    }

    const banner = interaction.options.getAttachment('banner');
    if (banner?.contentType && !banner.contentType.startsWith('image/')) {
      return interaction.editReply('❌ El banner tiene que ser una imagen.');
    }

    const embed = new EmbedBuilder()
      .setColor(0xFF85A1)
      .setDescription(
        '## 🩷 Mis Redes OwO\n\n' +
        'Sígueme en todas para no perderte nada 🍩\n' +
        'Los directos los aviso por aquí en cuanto empiezan ✨'
      )
      .addFields({ name: '🕐 Horario de directos', value: textoHorario() })
      .setFooter({ text: 'SickerBot 🍩 • Comunidad Rosquita' });

    // El enlace del adjunto del comando es temporal. El mensaje público
    // debe tener su propia copia del archivo para poder mostrarlo después.
    const files = [];
    if (banner) {
      let datos;
      try {
        const respuesta = await fetch(banner.url, { signal: AbortSignal.timeout(15000) });
        if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
        datos = Buffer.from(await respuesta.arrayBuffer());
        if (datos.length !== banner.size) throw new Error('Descarga incompleta');
      } catch (err) {
        console.error('[redes] Error al descargar el banner:', err.message);
        return interaction.editReply('❌ No pude descargar el banner. Vuelve a adjuntarlo en `/redes`.');
      }

      const extension = extensionBanner(datos);
      if (!extension) return interaction.editReply('❌ Usa un banner en formato PNG, JPG, GIF o WebP.');
      const name = `redes.${extension}`;
      files.push({ attachment: datos, name });
      embed.setImage(`attachment://${name}`);
    }

    // Los botones de enlace no necesitan manejador: Discord abre la URL
    const filas = [];
    for (let i = 0; i < REDES.length; i += 5) {
      filas.push(new ActionRowBuilder().addComponents(
        REDES.slice(i, i + 5).map(r =>
          new ButtonBuilder()
            .setLabel(r.nombre)
            .setEmoji(r.emoji)
            .setStyle(ButtonStyle.Link)
            .setURL(r.url)
        )
      ));
    }

    try {
      await interaction.channel.send({ embeds: [embed], components: filas, files });
    } catch (err) {
      if (banner && err.code === 50013) {
        return interaction.editReply('❌ Revisa mis permisos para enviar mensajes, insertar enlaces y adjuntar archivos en este canal.');
      }
      if (banner && (err.code === 40005 || err.status === 413)) {
        return interaction.editReply('❌ El banner es demasiado grande. Prueba con una imagen más pequeña.');
      }
      throw err;
    }

    await interaction.editReply(
      `✅ Publicado con **${REDES.length}** red(es).\n` +
      'Para añadir más, edita `utils/redes.js` y vuelve a lanzar el comando.'
    );
  },
};
