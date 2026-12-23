import { app, isId, newId, now, plain, sleep, slug, store } from './base.js';
import { ask, bot, why } from './bot.js';
import { getServer, signature } from './team.js';
import { AVATAR, BRAND, BRAND_VERSION } from './brand.js';

const HOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{5,25}\/[A-Za-z0-9_-]{20,120}$/;
const LINK = /channels\/(\d{5,25})\/(\d{5,25})/;
const Reason = { unknownChannel: 10003, unknownMessage: 10008, unknownWebhook: 10015, tooLarge: 40005, archived: 50083, needsTitle: 220001, notForum: 220003 };
const KEEP = 300;

export const TEAM_CHANNELS = ['avisos', 'daily-notes', 'ideias', 'referencias', 'game-design', 'demandas', 'qa-registros', 'changelog', 'equipes'];
const FORUMS = ['ideias', 'referencias', 'game-design', 'demandas', 'qa-registros', 'changelog', 'vendas', 'entregas'];

export const hooks = store.get('hooks', {});
const threads = store.get('threads', {});
const kinds = store.get('tipos', {});
export const sent = store.get('enviadas', []);

export const isHook = (url) => HOOK.test(url);
export const channelLink = (guild, channel, message = '') => (guild && channel ? `https://discord.com/channels/${guild}/${channel}${message && message !== channel ? `/${message}` : ''}` : '');

const saveHooks = () => store.set('hooks', hooks);
const saveThreads = () => store.set('threads', threads);
export function saveSent() {
  if (sent.length > KEEP) sent.length = KEEP;
  store.set('enviadas', sent);
}

export const sameName = (a, b) => slug(a) === slug(b);
const serverChannel = (name) => getServer()?.canais.find((c) => sameName(c.nome, name));
export const isForum = (name) => serverChannel(name)?.forum ?? (kinds[name] ? kinds[name] === 'forum' : FORUMS.includes(name));

export function destination(name) {
  if (!name) return { name: '', via: 'paste', forum: false };
  const known = serverChannel(name);
  const hook = hooks[name];
  const base = { name, forum: isForum(name), id: known?.id || '', tags: known?.tags || [], url: hook && isHook(hook.url) ? hook.url : '', guild: hook?.gid || '' };
  if (bot.linked && known && (bot.online || !base.url)) return { ...base, via: 'bot' };
  return { ...base, via: base.url ? 'hook' : 'paste' };
}

export function channelGroups() {
  const server = bot.linked ? getServer() : null;
  if (server) {
    const groups = new Map();
    for (const c of server.canais) groups.set(c.grupo || 'Canais', [...(groups.get(c.grupo || 'Canais') ?? []), c.nome]);
    return [...groups].map(([label, names]) => ({ label, names }));
  }
  const on = Object.keys(hooks);
  const off = [...TEAM_CHANNELS, 'vendas', 'entregas'].filter((n) => !on.includes(n));
  return [{ label: 'Envia direto', names: on }, { label: 'Só copia e cola', names: off }].filter((g) => g.names.length);
}

const threadKey = (channel, title) => `${channel}|${String(title || '').trim().toLowerCase()}`;
export const coreName = (s) => plain(s).replace(/\badd[\s-]?ons?\b/g, ' ').replace(/[^a-z0-9]+/g, '');
const topicCache = new Map();
const topicTime = new Map();

export const knownTopics = (channel) => {
  const mine = Object.entries(threads).filter(([k]) => k.startsWith(`${channel}|`)).map(([k, id]) => ({ id, name: k.slice(channel.length + 1) })).filter((t) => t.name);
  const live = topicCache.get(channel) ?? [];
  return [...live, ...mine.filter((t) => !live.some((x) => x.id === t.id))];
};

export async function loadTopics(channel) {
  const to = destination(channel);
  if (to.via !== 'bot' || !to.forum) return knownTopics(channel);
  const res = await ask('GET', `topicos/${to.id}`);
  if (res.ok) topicTime.set(channel, Date.now());
  if (res.ok) topicCache.set(channel, res.data.topicos.map((t) => ({ id: t.id, name: t.nome, closed: t.fechado })));
  return knownTopics(channel);
}

export function warmTopics(channels, limit = 2500) {
  const cold = channels.filter((c) => Date.now() - (topicTime.get(c) ?? 0) > 300000);
  return Promise.race([Promise.allSettled(cold.map(loadTopics)), new Promise((done) => setTimeout(done, limit))]);
}

export function findTopic(channel, text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const id = LINK.exec(raw)?.[2] ?? (isId(raw) ? raw : '');
  const list = knownTopics(channel);
  if (id) return list.find((t) => t.id === id) ?? { id, name: '' };
  const exact = list.find((t) => t.name.toLowerCase() === raw.toLowerCase());
  if (exact) return exact;
  const core = coreName(raw);
  return core.length < 3 ? null : (list.find((t) => coreName(t.name) === core) ?? null);
}

export function placeOf(id) {
  const channel = getServer()?.canais.find((c) => c.id === id);
  if (channel) return { channel: channel.nome, topic: '' };
  for (const [name, list] of topicCache) {
    const hit = list.find((t) => t.id === id);
    if (hit) return { channel: name, topic: hit.name };
  }
  return null;
}

function rememberThread(channel, title, id) {
  threads[threadKey(channel, title)] = id;
  saveThreads();
}

export function forgetThread(id) {
  for (const key of Object.keys(threads)) if (threads[key] === id) delete threads[key];
  for (const [channel, list] of topicCache) topicCache.set(channel, list.filter((t) => t.id !== id));
  saveThreads();
}

export const threadList = () => ({ ...threads });
export function mergeThreads(more) {
  for (const [key, id] of Object.entries(more && typeof more === 'object' ? more : {})) if (/^\d{5,25}$/.test(id)) threads[key.slice(0, 120)] = id;
  saveThreads();
}

const send = (method, url, body, files) => app.discord.send(method, url, body, files).catch(() => ({ ok: false, code: 0 }));
const nick = () => (signature() ? `${BRAND} · ${signature()}` : BRAND);
const pings = (everyone) => ({ parse: everyone ? ['users', 'roles', 'everyone'] : ['users', 'roles'] });
const tagIds = (to, names) => (names || []).map((n) => to.tags.find((t) => plain(t.name ?? t.nome) === plain(n))?.id).filter(Boolean);

export function explain(res, name) {
  if (res.timeout) return 'O Discord demorou demais. Confere no canal se chegou antes de mandar de novo.';
  if (res.reason === Reason.unknownChannel) return 'Esse tópico não existe mais no Discord.';
  if (res.reason === Reason.unknownMessage) return 'Essa mensagem não existe mais no Discord.';
  if (res.reason === Reason.tooLarge || res.code === 413) return 'Arquivo grande demais. O Discord aceita até 10 MB em cada um.';
  if (res.reason === Reason.needsTitle) return `#${name} é um fórum: o post precisa de título.`;
  if (res.code === 401 || res.code === 404) return `O webhook de #${name} não existe mais. Cadastra o link de novo em Ajustes.`;
  if (res.code === 429) return `O Discord pediu pra esperar ${Math.ceil(res.wait || 5)} segundos.`;
  if (res.code === 400) return 'O Discord recusou a mensagem. Confere o título e o texto.';
  if (res.code >= 500) return 'O Discord está instável agora. Tenta de novo daqui a pouco.';
  return 'Sem conexão com o Discord. Confere a internet.';
}

async function throughHook(to, m) {
  const opening = to.forum && !m.topic;
  const body = {
    username: nick(),
    allowed_mentions: pings(m.everyone),
    ...(m.content ? { content: m.content } : {}),
    ...(m.flags ? { flags: m.flags } : {}),
    ...(opening ? { thread_name: m.title.slice(0, 100), ...(tagIds(to, m.tags).length ? { applied_tags: tagIds(to, m.tags) } : {}) } : {})
  };
  const res = await send('POST', `${to.url}?wait=true${m.topic ? `&thread_id=${m.topic}` : ''}`, body, m.files);
  if (res.ok) return { ok: true, id: res.id, place: res.channel };
  return { ok: false, res, error: explain(res, to.name) };
}

async function throughBot(to, m) {
  const message = { allowed_mentions: pings(m.everyone), ...(m.content ? { content: m.content } : {}), ...(m.flags ? { flags: m.flags } : {}) };
  const opening = to.forum && !m.topic;
  const body = opening ? { name: m.title.slice(0, 100), auto_archive_duration: 10080, applied_tags: tagIds(to, m.tags), message } : message;
  const res = await ask('POST', `enviar/${m.topic || to.id}`, body, m.files, m.template);
  if (res.ok) return { ok: true, id: res.data.mensagem, place: res.data.canal, link: res.data.link };
  return { ok: false, res, error: why(res) };
}

export async function publish(to, m, onStep = () => {}) {
  let via = to.via;
  let target = to;
  const step = (extra) => (via === 'bot' ? throughBot : throughHook)(target, { ...m, ...extra });
  const [first = '', ...rest] = m.parts;
  let topic = m.topic || '';
  let out = await step({ content: first, topic });
  if (!out.ok && via === 'bot' && out.res.offline && !out.res.timeout && to.url) {
    via = 'hook';
    out = await step({ content: first, topic });
  }
  if (!out.ok && via === 'hook' && !topic && [Reason.needsTitle, Reason.notForum].includes(out.res.reason)) {
    const forum = out.res.reason === Reason.needsTitle;
    kinds[to.name] = forum ? 'forum' : 'text';
    store.set('tipos', kinds);
    target = { ...to, forum };
    if (!forum || m.title) out = await step({ content: first, topic });
  }
  if (!out.ok) {
    if (topic && out.res.reason === Reason.unknownChannel) forgetThread(topic);
    return { ok: false, error: out.error, gone: out.res.reason === Reason.unknownChannel };
  }
  const opened = target.forum && !topic;
  if (opened) {
    topic = out.place;
    rememberThread(to.name, m.key || m.title, topic);
  }
  const parts = [{ id: out.id, text: first }];
  let failed = '';
  for (const [i, content] of rest.entries()) {
    onStep(i + 2, m.parts.length);
    await sleep(600);
    const next = await step({ content, topic, files: [], everyone: false });
    if (!next.ok) {
      failed = next.error;
      break;
    }
    parts.push({ id: next.id, text: content });
  }
  const guild = to.guild || Object.values(hooks).find((h) => h.gid)?.gid || '';
  const record = {
    id: newId(),
    via,
    channel: to.name,
    guild,
    topic,
    title: opened ? m.title : m.topicName || '',
    opened,
    template: m.template,
    who: signature(),
    at: now(),
    parts,
    files: (m.files || []).map((f) => f.name),
    fields: m.fields,
    link: out.link || channelLink(guild, topic || out.place, opened ? '' : out.id)
  };
  if (via === 'hook') {
    sent.unshift(record);
    saveSent();
  }
  return { ok: !failed, error: failed, record, fellBack: via !== to.via };
}

const messageUrl = (hook, id, topic) => `${hook}/messages/${id}${topic ? `?thread_id=${topic}` : ''}`;

async function wake(hook, topic) {
  const res = await send('POST', `${hook}?wait=true&thread_id=${topic}`, { content: '-# atualizando', flags: 4096, allowed_mentions: { parse: [] } });
  if (res.ok) await send('DELETE', messageUrl(hook, res.id, topic));
  return res.ok;
}

export async function editMessage(channel, id, topic, content) {
  const hook = hooks[channel]?.url;
  if (!hook) return { ok: false, error: `Falta o webhook de #${channel}. Cadastra em Ajustes.` };
  const change = () => send('PATCH', messageUrl(hook, id, topic), { content, allowed_mentions: { parse: [] } });
  let res = await change();
  if (!res.ok && topic && res.reason === Reason.archived && (await wake(hook, topic))) res = await change();
  return res.ok ? { ok: true } : { ok: false, gone: [Reason.unknownMessage, Reason.unknownChannel].includes(res.reason), offline: res.code === 0, error: explain(res, channel) };
}

export async function deleteMessage(channel, id, topic) {
  const hook = hooks[channel]?.url;
  if (!hook) return { ok: false, error: `Falta o webhook de #${channel}. Cadastra em Ajustes.` };
  const drop = () => send('DELETE', messageUrl(hook, id, topic));
  let res = await drop();
  if (!res.ok && topic && res.reason === Reason.archived && (await wake(hook, topic))) res = await drop();
  const gone = [Reason.unknownMessage, Reason.unknownChannel].includes(res.reason);
  return res.ok || gone ? { ok: true } : { ok: false, error: explain(res, channel) };
}

export async function readMessage(channel, id, topic) {
  const hook = hooks[channel]?.url;
  return hook ? send('GET', messageUrl(hook, id, topic)) : { ok: false, code: 0 };
}

export async function addHook(channel, raw) {
  const url = String(raw || '').trim().replace(/\?.*$/, '');
  if (!isHook(url)) return { ok: false, error: 'Isso não é um link de webhook.' };
  const res = await send('GET', url);
  if (!res.ok) return { ok: false, error: res.code === 404 || res.code === 401 ? 'Esse webhook não existe mais.' : 'Sem conexão com o Discord.' };
  const twin = Object.keys(hooks).find((k) => k !== channel && hooks[k].cid && hooks[k].cid === res.channel);
  if (twin) return { ok: false, error: `Esse é o webhook de #${twin}.` };
  hooks[channel] = { url, cid: res.channel, gid: res.guild };
  saveHooks();
  send('PATCH', url, { name: BRAND, avatar: AVATAR });
  return { ok: true };
}

export function dropHook(channel) {
  delete hooks[channel];
  saveHooks();
}

export function mergeHooks(more) {
  let count = 0;
  for (const [name, hook] of Object.entries(more && typeof more === 'object' ? more : {})) {
    const channel = String(name).trim().toLowerCase().slice(0, 60);
    if (!channel || !hook || !isHook(hook.url)) continue;
    hooks[channel] = { url: hook.url, cid: String(hook.cid || '').replace(/\D/g, ''), gid: String(hook.gid || '').replace(/\D/g, '') };
    count++;
  }
  if (count) saveHooks();
  return count;
}

export async function freshenHooks() {
  const stale = store.get('brand', '') !== BRAND_VERSION;
  let missed = 0;
  for (const hook of Object.values(hooks)) {
    if (!isHook(hook.url) || (hook.gid && !stale)) continue;
    const res = stale ? await send('PATCH', hook.url, { name: BRAND, avatar: AVATAR }) : await send('GET', hook.url);
    if (res.ok) hook.gid = res.guild || hook.gid || '';
    else missed++;
  }
  saveHooks();
  if (stale && !missed) store.set('brand', BRAND_VERSION);
}
