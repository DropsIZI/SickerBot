const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const { loadConfig } = require('../utils/levelManager');
const { rolesGanados, motivoSiNoPuede, aplicarRoles } = require('../utils/levelRoles');
const storage = require('../utils/storage');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('sync-level-roles')
    .setDescription('Reparte los rangos de nivel a quienes ya se los ganaron')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption(o =>
      o.setName('simular')
        .setDescription('Solo mostrar qué haría, sin tocar ningún rol')
    ),

  async execute(interaction) {
    const config = loadConfig();
    const configurados = Object.keys(config.levelRoles || {}).length;

    if (!configurados) {
      return interaction.reply({
        content: 'No hay ningún rango configurado. Usa `/set-level-role` primero.',
        flags: MessageFlags.Ephemeral,
      });
    }

    // Repasar a todo el servidor tarda bastante mas de los 3s de Discord
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const simular = interaction.options.getBoolean('simular') === true;

    // Primero se avisa de los rangos que el bot no puede dar de ninguna manera,
    // que es la causa habitual de que no se repartan
    const rotos = [];
    for (const [lvl, roleId] of Object.entries(config.levelRoles)) {
      const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
      if (!role) { rotos.push(`nivel ${lvl}: el rol ya no existe`); continue; }
      const motivo = motivoSiNoPuede(interaction.guild, role);
      if (motivo) rotos.push(`**${role.name}** (nivel ${lvl}): ${motivo}`);
    }

    const niveles = storage.getLevels();
    await interaction.guild.members.fetch().catch(() => {});

    let revisados = 0, actualizados = 0, sinCuenta = 0;
    const cambios = [];
    const problemas = new Set();

    for (const [userId, datos] of Object.entries(niveles)) {
      const nivel = datos?.level || 0;
      if (!nivel) continue;

      const member = interaction.guild.members.cache.get(userId);
      if (!member) { sinCuenta++; continue; }

      revisados++;

      // Escalafon: solo le toca el rango mas alto alcanzado
      const ganados = rolesGanados(config, nivel);
      const leToca = ganados[ganados.length - 1];
      const sobran = Object.values(config.levelRoles)
        .filter(id => id !== leToca.roleId && member.roles.cache.has(id));
      const leFalta = !member.roles.cache.has(leToca.roleId);

      if (!leFalta && !sobran.length) continue;

      if (simular) {
        actualizados++;
        if (cambios.length < 15) {
          const rol = interaction.guild.roles.cache.get(leToca.roleId);
          cambios.push(
            `${member.user.username} (nivel ${nivel}): ` +
            (leFalta ? `le falta **${rol?.name || leToca.roleId}**` : 'rango correcto') +
            (sobran.length ? ` · sobran ${sobran.length}` : '')
          );
        }
        continue;
      }

      const r = await aplicarRoles(member, nivel, config);
      r.problemas.forEach(p => problemas.add(p));
      if (r.anadidos.length || r.quitados.length) {
        actualizados++;
        if (cambios.length < 15) {
          const detalle = [
            r.anadidos.length ? `+${r.anadidos.join(', ')}` : null,
            r.quitados.length ? `−${r.quitados.join(', ')}` : null,
          ].filter(Boolean).join(' · ');
          cambios.push(`${member.user.username} (nivel ${nivel}): ${detalle}`);
        }
      }
    }

    const embed = new EmbedBuilder()
      .setColor(actualizados ? 0x2ECC71 : 0x87AFC7)
      .setTitle(simular ? '🔍 Simulación de rangos' : '🎖️ Rangos repartidos')
      .setDescription(
        `**${configurados}** rango(s) configurado(s) · **${revisados}** miembro(s) con nivel revisados\n` +
        (simular
          ? `A **${actualizados}** les falta algún rango.`
          : `Se actualizaron **${actualizados}** miembro(s).`)
      );

    if (cambios.length) {
      embed.addFields({
        name: simular ? 'Les faltan' : 'Actualizados',
        value: cambios.join('\n').slice(0, 1024),
      });
    }
    if (sinCuenta) {
      embed.addFields({
        name: 'Ya no están en el servidor',
        value: `${sinCuenta} usuario(s) con nivel guardado pero fuera del servidor. Se ignoran.`,
      });
    }
    if (rotos.length || problemas.size) {
      embed.addFields({
        name: '⚠️ Rangos que no puedo dar',
        value: [...rotos, ...problemas].join('\n').slice(0, 1024),
      });
      embed.setColor(0xE67E22);
    }

    await interaction.editReply({ embeds: [embed] });
  },
};
