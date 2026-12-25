const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags} = require('discord.js');
const { loadConfig, saveConfig } = require('../utils/levelManager');
const { motivoSiNoPuede } = require('../utils/levelRoles');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('set-level-role')
    .setDescription('Asigna un rol que se dará automáticamente al llegar a un nivel')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption(o =>
      o.setName('nivel').setDescription('Nivel requerido').setRequired(true).setMinValue(1)
    )
    .addRoleOption(o =>
      o.setName('rol').setDescription('Rol a asignar (deja vacío para quitar)').setRequired(false)
    ),

  async execute(interaction) {
    const nivel = interaction.options.getInteger('nivel');
    const rol = interaction.options.getRole('rol');
    if (rol && rol.id === require('../utils/storage').getComunidad(interaction.guildId)?.rol) {
      return interaction.reply({ content: 'El rol del equipo de tickets no se puede asignar por nivel.', flags: MessageFlags.Ephemeral });
    }

    const config = loadConfig();
    if (!config.levelRoles) config.levelRoles = {};

    if (rol) {
      config.levelRoles[nivel] = rol.id;
      await saveConfig(config);

      // Se avisa aqui si el bot no va a poder darlo: antes se confirmaba igual
      // y el fallo solo aparecia en la consola cuando alguien subia de nivel
      const motivo = motivoSiNoPuede(interaction.guild, rol);
      await interaction.reply({
        content: motivo
          ? `⚠️ Guardado: **nivel ${nivel}** → **${rol.name}**.\n` +
            `Pero **no voy a poder darlo**, porque ${motivo}.\n` +
            'Arréglalo y luego usa `/sync-level-roles` para repartirlo.'
          : `✅ Al llegar al **nivel ${nivel}** se asignará el rol **${rol.name}**, ` +
            'retirando el rango anterior: solo se lleva uno puesto a la vez.\n' +
            'Quien ya esté en ese nivel lo recibirá al escribir, o ya mismo con `/sync-level-roles`.',
        flags: MessageFlags.Ephemeral,
      });
    } else {
      delete config.levelRoles[nivel];
      await saveConfig(config);
      await interaction.reply({
        content: `✅ Se quitó el rol configurado para el **nivel ${nivel}**.\n` +
          'A quien ya lo tenga no se le retira; quítalo a mano si hace falta.',
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
