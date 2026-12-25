const { AttachmentBuilder } = require('discord.js');
const { generateWelcomeCard } = require('../utils/welcomeCard');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try {
      if (member.user.bot) return;
      const cfg = require('../utils/storage').getComunidad(member.guild.id);
      const channelId = cfg?.puerta || process.env.WELCOME_CHANNEL_ID;
      if (!channelId) return;

      const channel = await member.guild.channels.fetch(channelId).catch(() => null);
      if (!channel) return;

      const buffer = await generateWelcomeCard(member);
      const attachment = new AttachmentBuilder(buffer, { name: 'bienvenida.png' });

      const guia = cfg?.guia && member.guild.channels.cache.has(cfg.guia)
        ? ` En <#${cfg.guia}> puedes elegir tus intereses y encontrar tu rincón. 🎀` : '';
      await channel.send({
        content: `¡Hola, ${member}! 🍩 Te damos la bienvenida a **Sickers Community**.${guia}`,
        allowedMentions: { users: [member.id] },
        files: [attachment],
      });
    } catch (err) {
      console.error('[guildMemberAdd]', err);
    }
  },
};
