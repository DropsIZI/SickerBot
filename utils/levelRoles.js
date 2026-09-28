// Roles de rango por nivel.
//
// Antes el rol se daba solo en el instante exacto de subir de nivel y solo el
// del nivel justo alcanzado. Eso dejaba fuera a dos grupos: a quien ya estaba
// por encima cuando se configuro el rango, que no volvia a pasar por ahi
// nunca, y a quien saltaba un tramo sin recoger los rangos anteriores.
//
// Aqui se calcula el estado completo —todos los rangos que le corresponden a
// un nivel— en vez de reaccionar al momento del salto, asi que aplicarlo dos
// veces no cambia nada y se puede usar tanto al subir como para poner al dia a
// todo el servidor de golpe.
const { PermissionFlagsBits } = require('discord.js');

// Todos los rangos configurados hasta ese nivel, de menor a mayor
function rolesGanados(config, nivel) {
  const roles = config?.levelRoles || {};
  return Object.entries(roles)
    .map(([lvl, roleId]) => ({ nivel: Number(lvl), roleId }))
    .filter(r => Number.isFinite(r.nivel) && r.nivel <= nivel)
    .sort((a, b) => a.nivel - b.nivel);
}

// Por que el bot no puede dar un rol, o null si si puede
function motivoSiNoPuede(guild, role) {
  const yo = guild.members.me;
  if (!yo) return 'no encuentro mi propio miembro en el servidor';
  if (!yo.permissions.has(PermissionFlagsBits.ManageRoles)) return 'me falta el permiso **Gestionar roles**';
  if (role.managed) return 'es un rol gestionado por una integración y no se puede asignar a mano';
  if (role.id === guild.id) return 'es el rol @everyone';
  if (yo.roles.highest.comparePositionTo(role) <= 0) {
    return `está **por encima de mi rol** en la lista (${yo.roles.highest.name}); muévelo por debajo`;
  }
  return null;
}

// Deja al miembro con el rango que le toca por su nivel.
//
// modo 'reemplazar' (por defecto): escalafon. Solo se lleva un rango a la vez,
//   el mas alto alcanzado, y al subir se retira el anterior.
// modo 'acumular': conserva tambien los rangos de abajo y no quita nada.
async function aplicarRoles(member, nivel, config, modo = 'reemplazar') {
  const ganados = rolesGanados(config, nivel);
  const resultado = { anadidos: [], quitados: [], problemas: [] };
  if (!ganados.length) return resultado;

  const aTener = modo === 'reemplazar'
    ? ganados.slice(-1)
    : ganados;

  const idsATener = new Set(aTener.map(r => r.roleId));

  for (const { roleId, nivel: lvl } of aTener) {
    if (member.roles.cache.has(roleId)) continue;

    const role = await member.guild.roles.fetch(roleId).catch(() => null);
    if (!role) {
      resultado.problemas.push(`nivel ${lvl}: el rol ya no existe (se borró del servidor)`);
      continue;
    }

    const motivo = motivoSiNoPuede(member.guild, role);
    if (motivo) {
      resultado.problemas.push(`**${role.name}**: ${motivo}`);
      continue;
    }

    try {
      await member.roles.add(role, `Rango por alcanzar el nivel ${lvl}`);
      resultado.anadidos.push(role.name);
    } catch (err) {
      resultado.problemas.push(`**${role.name}**: ${err.message}`);
    }
  }

  // En modo escalafon se retira cualquier otro rango, no solo los de abajo:
  // la idea es que solo se lleve uno puesto. Se recorren todos los rangos
  // configurados —no unicamente los ganados— para corregir tambien el caso de
  // quien tenga uno por encima de su nivel. Nunca se toca un rol que no este
  // configurado como rango, asi que el resto de roles del miembro no corren
  // ningun riesgo.
  if (modo === 'reemplazar') {
    const todosLosRangos = Object.values(config?.levelRoles || {});
    for (const roleId of todosLosRangos) {
      if (idsATener.has(roleId) || !member.roles.cache.has(roleId)) continue;

      const role = await member.guild.roles.fetch(roleId).catch(() => null);
      if (!role || motivoSiNoPuede(member.guild, role)) continue;

      try {
        await member.roles.remove(role, 'Sustituido por un rango superior');
        resultado.quitados.push(role.name);
      } catch { /* si no se puede quitar, no es motivo para fallar */ }
    }
  }

  return resultado;
}

module.exports = { rolesGanados, motivoSiNoPuede, aplicarRoles };
