const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Collection, PermissionsBitField, PermissionFlagsBits: P, ChannelType, Guild } = require('discord.js');
const storage = require('../utils/storage');
const cfg = { guildId:'100', rol:'200', privada:'300', panel:'400', cola:'500', mensaje:'600', mod:true, collab:true };
const guild = { id:'100', client:{user:{id:'888'}}, roles: {cache:new Collection([['200',{}]])} };
storage.getComunidad = id => id === guild.id ? cfg : null;
const tickets = require('../utils/tickets');
const comunidad = require('../utils/comunidad');
const canales = new Collection();

test('incorporación conserva las cuatro preguntas y añade solo los dos paneles una vez', async () => {
  const config = { ...cfg, guia: '401' };
  const datos = { enabled: true, prompts: new Set([1,2,3,4]),
    defaultChannels: new Collection('1234567'.split('').map(id => [id, {}])) };
  const cache = new Collection([config.guia, config.panel].map(id => [id, {
    type:ChannelType.GuildText, permissionsFor:()=>new PermissionsBitField([P.ViewChannel]),
  }]));
  let cambios = 0;
  const g = { channels:{cache}, roles:{}, fetchOnboarding:async()=>datos,
    editOnboarding:async opciones=>{
      cambios++;
      assert.deepEqual(Object.keys(opciones).sort(), ['defaultChannels','reason']);
      assert.deepEqual(opciones.defaultChannels, [...'1234567',config.guia,config.panel]);
      datos.defaultChannels = new Collection(opciones.defaultChannels.map(id=>[id,{}]));
      return datos;
    } };
  assert.match(await comunidad.incorporar(g,config), /activa con guía y buzón · 4 preguntas y 9 canales/);
  await comunidad.incorporar(g,config);
  datos.enabled = false;
  assert.match(await comunidad.incorporar(g,config), /borrador/);
  assert.equal(cambios,1);
});

test('el menú solo sugiere canales a los que el miembro tiene acceso', async () => {
  const config = {...cfg, guia:'410', mensajeGuia:'411', directos:'21', partidas:'22', taller:'23', chat:'32'};
  const cache = new Collection(['21','22','23'].map(id=>[id,{id,editable:true,permissions:{bitfield:0n}}]));
  const juegos = { id:'900', name:'🎮│gamer-zone', isTextBased:()=>true, isThread:()=>false,
    permissionsFor:m=>m.permissions };
  const i = {guild:{roles:{cache},channels:{cache:new Collection([[juegos.id,juegos]])}},
    member:{roles:{cache:new Collection(),add:async id=>assert.equal(id,'22')},permissions:new PermissionsBitField()},
    message:{id:config.mensajeGuia},channelId:config.guia,values:['partidas'],editReply:async t=>t};
  assert.doesNotMatch(await comunidad.intereses(i,config), /<#900>/);
  i.member.permissions.add(P.ViewChannel);
  assert.match(await comunidad.intereses(i,config), /<#900>/);
});

function canal(id, permisos, topic = null) {
  const c = { id, guild, parentId:cfg.privada, topic, enviados:[], permissionOverwrites:{},
    async send(p) { this.enviados.push(p); },
    async edit(datos) {
      this.topic = datos.topic;
      this.permisos(datos.permissionOverwrites);
    },
    async setTopic(topic) { this.topic = topic; },
    permisos(lista) {
      this.permissionOverwrites.cache = new Collection(lista.map(o => [o.id, {
        id:o.id, allow: new PermissionsBitField(o.allow), deny: new PermissionsBitField(o.deny),
      }]));
    },
  };
  c.permisos(permisos);
  canales.set(id,c);
  return c;
}

test('ambos formularios se serializan y las imágenes viajan como adjuntos', () => {
  for (const id of ['collab','mod']) {
    const modal = tickets.formulario(id).toJSON();
    assert.equal(modal.components.length,4);
    assert.equal(modal.custom_id, 'sick:enviar:' + id);
  }
  for (const guia of [true,false]) {
    const p = comunidad.tarjeta(guia, { ...cfg, guia:'1', reglas:'2', intro:'3', chat:'4', noticias:'5' });
    const e = p.embeds[0].toJSON();
    assert.equal(e.image.url,'attachment://' + p.files[0].name);
    assert.ok(require('node:fs').existsSync(p.files[0].attachment));
    assert.ok(!e.description.includes('undefined'));
    p.components.forEach(f => f.toJSON());
    assert.deepEqual(p.allowedMentions.parse, []);
  }
  const botones = tickets.botonesPanel({...cfg, mod:false}).toJSON().components;
  assert.deepEqual(botones.map(b=>b.disabled), [false,true]);
});

test('un ticket privado solo admite al autor, al rol de atención y al bot', () => {
  const c = canal('777', tickets.permisos(guild,cfg.rol,'123'));
  assert.ok(tickets.seguro(c,cfg,'123'));
  assert.ok(!tickets.seguro(c,cfg,'999'));
  assert.deepEqual([...c.permissionOverwrites.cache.keys()].sort(),['100','123','200','888']);
  c.permissionOverwrites.cache.get('100').allow.add(P.ViewChannel);
  assert.ok(!tickets.seguro(c,cfg,'123'));
});

test('enviar, evitar duplicados, atender, cerrar y reabrir sin publicar respuestas', async () => {
  canales.clear();
  canal('300',tickets.permisos(guild,cfg.rol));
  const bandeja=canal('500',tickets.permisos(guild,cfg.rol));
  guild.channels = {
    cache:canales,
    fetch:async id=>canales.get(id),
    create:async data=>canal('700',data.permissionOverwrites,data.topic),
  };
  const mensaje = { author:guild.client.user, id:'600', edit: async p=>{mensaje.ultimo=p;} };
  const i = { customId:'sick:enviar:mod', channelId:'400', guildId:'100', guild, client:guild.client,
    id:'12345678999', user:{id:'123'}, member:{roles:{cache:new Collection()}},
    memberPermissions:new PermissionsBitField(), message:mensaje, fields:{getTextInputValue:()=> 'dato privado @everyone'},
    inCachedGuild:()=>true,isModalSubmit:()=>true, deferReply:async()=>{}, deferUpdate:async()=>{},
    editReply:async p=>p, reply:async p=>p,
  };
  assert.match(await tickets.interactuar(i), /700/);
  assert.match(await tickets.interactuar(i), /Ya tienes/);
  const c = canales.get('700');
  assert.equal(c.enviados.length,1);
  assert.ok(tickets.seguro(c,cfg,i.user.id));
  assert.ok(!JSON.stringify(bandeja.enviados).includes('dato privado'));
  assert.deepEqual(c.enviados[0].allowedMentions.parse,[]);
  i.channel=c; i.channelId=c.id; c.messages={fetch:async()=>mensaje};
  i.customId='sick:tomar';
  assert.match(await tickets.interactuar(i),/Solo el equipo/);
  const equipo={...i,user:{id:'345'},member:{roles:{cache:new Collection([[cfg.rol,{}]])}}};
  await tickets.interactuar(equipo);
  assert.equal(tickets.estado(c,cfg).agente,'345');
  i.customId='sick:cerrar';
  assert.match((await tickets.interactuar(i)).content,/perderá/);
  assert.ok(tickets.seguro(c,cfg,'123'));
  i.customId='sick:confirmar:600';
  await tickets.interactuar(i);
  assert.ok(tickets.estado(c,cfg).cerrado);
  assert.ok(!c.permissionOverwrites.cache.has('123'));
  equipo.customId='sick:reabrir';
  await tickets.interactuar(equipo);
  assert.ok(tickets.seguro(c,cfg,'123'));
  assert.ok(!tickets.estado(c,cfg).cerrado);
});

test('identifica canales con letras decorativas y excluye los privados', () => {
  const mapa = {};
  const names = ['💭𝐶𝐻𝐴𝑇-𝐺𝐸𝑁𝐸𝑅𝐴𝐿💬','→-📜-│-reglas-sickers','→-🌙-│-puerta-del-servidor',
    '🍩│presentación-rosquilla','→-🔔-│-anuncios-o-eventos','🎀│autoroles','multimedia'];
  const cache = new Collection(names.map((name,n)=>[String(n), {name, id:String(n), type:ChannelType.GuildText,
    permissionsFor:()=>new PermissionsBitField(n===6?[]:[P.ViewChannel])}]));
  comunidad.identificar({channels:{cache},roles:{}},mapa);
  assert.equal(mapa.chat,'0');
  assert.equal(mapa.roles,'5');
  assert.equal(mapa.arte,undefined);
});

test('las preguntas opcionales asignan solo roles de intereses y canales públicos', async () => {
  const preguntas=comunidad.preguntas({...cfg,directos:'21',partidas:'22',taller:'23',vivo:'31',chat:'32',arte:'33',intro:'34'});
  let datos;
  const g={id:'100',channels:{resolveId:x=>x},roles:{resolveId:x=>x},
    client:{guilds:{cache:new Map()},rest:{put:async (_,r)=>{
      datos=r.body;
      return {guild_id:'100',prompts:[],default_channel_ids:[]};
    }}}};
  await Guild.prototype.editOnboarding.call(g,{prompts:preguntas});
  assert.equal(datos.prompts.length,2);
  assert.ok(datos.prompts.every(p=>p.in_onboarding && !p.required));
  assert.deepEqual(datos.prompts.flatMap(p=>p.options.flatMap(o=>o.role_ids)),['21','22','23']);
  assert.ok(!datos.prompts.flatMap(p=>p.options.flatMap(o=>o.channel_ids)).includes(cfg.privada));
});
