import { dayOf, emitter, isId, newId, now, store, toDay, today } from './base.js';
import { ask, bot, botState, why } from './bot.js';
import { channelLink, coreName, deleteMessage, destination, editMessage, findTopic, forgetThread, hooks, isForum, knownTopics, placeOf, publish, readMessage, sameName, saveSent, sent } from './discord.js';
import { keyOf, nameOf, signature } from './team.js';
import { AREA_LABEL, STATUSES, demandBody, demandTitle, readDemand } from './templates.js';
import { MAX_LENGTH, linesOf } from './text.js';

export const MAX_ITEMS = 25;
const CHANNEL = 'demandas';
const LOG = 40;
const TEXT = ['addon', 'tarefa', 'titulo', 'area', 'oque', 'pronto', 'arquivos', 'responsaveis', 'prazo', 'data'];

export const demandsChanged = emitter();
const local = store.get('demandas', []);
let remote = store.get('demandasbot', []);
let seen = store.get('vistas', {});
let loadedAt = 0;
let loading = null;

const saveLocal = () => store.set('demandas', local);
const changed = () => demandsChanged.emit();
const stampOf = (d) => d.rev ?? d.mudou;

export const allDemands = () => [...(bot.linked ? remote : []), ...local];
export const findDemand = (id) => allDemands().find((d) => d.id === id);
export const isLocal = (d) => d.via === 'hook';
export const localCount = () => local.length;
export const progress = (d) => ({ done: d.itens.filter((i) => i.feito).length, total: d.itens.length });
export const isNew = (d) => seen[d.id] !== undefined ? seen[d.id] !== stampOf(d) : d.mudou > (store.get('vistoem', 0) || now());

export function markSeen(d) {
  if (seen[d.id] === stampOf(d)) return;
  seen[d.id] = stampOf(d);
  store.set('vistas', seen);
}

export function closeVisit() {
  const live = new Set(allDemands().map((d) => d.id));
  seen = Object.fromEntries(Object.entries(seen).filter(([id]) => live.has(id)));
  store.set('vistas', seen);
  store.set('vistoem', now());
}

export function knownAddons() {
  const names = new Map();
  for (const name of [...allDemands().map((d) => d.addon), ...sent.map((r) => r.fields?.addon)]) {
    const clean = String(name || '').trim();
    if (clean && !names.has(clean.toLowerCase())) names.set(clean.toLowerCase(), clean);
  }
  return [...names.values()].slice(0, 40);
}

export function doneOn(day) {
  const out = [];
  for (const d of allDemands()) {
    const done = d.itens.filter((i) => i.feito && i.em && dayOf(new Date(i.em * 1000)) === day).sort((a, b) => a.em - b.em);
    const known = (i) => (isId(i.quem) && nameOf(i.quem) !== 'pessoa' ? nameOf(i.quem) : i.por || '');
    for (const [who, items] of Map.groupBy(done, known)) if (who) out.push({ demand: d, who, items: items.map((i) => i.texto), at: items[0].em });
  }
  return out.sort((a, b) => a.at - b.at);
}

export function isMine(d) {
  const mine = [bot.person?.id, keyOf(signature()), signature()].filter(Boolean);
  return d.responsaveis.some((key) => mine.includes(key) || mine.includes(nameOf(key)));
}

function keepRemote(list) {
  remote = list;
  store.set('demandasbot', remote);
  changed();
}

function putRemote(d) {
  keepRemote(remote.some((x) => x.id === d.id) ? remote.map((x) => (x.id === d.id ? d : x)) : [d, ...remote]);
  markSeen(d);
  return d;
}

export async function loadDemands({ force = false } = {}) {
  if (!bot.linked || (!force && Date.now() - loadedAt < 4000)) return;
  loading ??= ask('GET', 'demandas?todas=1').finally(() => { loading = null; });
  const res = await loading;
  if (!res.ok) return;
  loadedAt = Date.now();
  if (JSON.stringify(res.data.demandas) !== JSON.stringify(remote)) keepRemote(res.data.demandas);
}

const clip = (s, max) => (s.length > max ? `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…` : s);

function bodyFor(d) {
  const tail = d.marcas ? `\n${d.marcas}` : '';
  let text = demandBody(d) + tail;
  if (text.length <= MAX_LENGTH) return text;
  text = demandBody({ ...d, oque: clip(d.oque, Math.max(20, d.oque.length - (text.length - MAX_LENGTH) - 2)) }) + tail;
  return clip(text, MAX_LENGTH);
}

const syncing = new Map();
const again = new Set();

function sync(d) {
  if (syncing.has(d.id)) {
    again.add(d.id);
    return syncing.get(d.id);
  }
  const job = (async () => {
    let res;
    do {
      again.delete(d.id);
      res = await editMessage(d.canal, d.msg, d.topico, bodyFor(d));
    } while (again.has(d.id));
    syncing.delete(d.id);
    d.atrasada = res.ok ? '' : res.error;
    d.sumiu = !!res.gone;
    saveLocal();
    changed();
    return res;
  })();
  syncing.set(d.id, job);
  return job;
}

function note(d, oque, antes = null) {
  d.log = [{ em: now(), por: signature() || 'você', oque, antes }, ...(d.log ?? [])].slice(0, LOG);
  d.mudou = now();
  saveLocal();
  markSeen(d);
  changed();
}

export const retrySync = (d) => sync(d);

const payloadOf = (d, title) => ({
  addon: d.addon,
  tarefa: d.tarefa || title || 'Tarefa',
  titulo: title && title !== demandTitle(d) ? title : '',
  area: d.area,
  oque: d.oque,
  pronto: d.pronto,
  arquivos: d.arquivos,
  responsaveis: d.responsaveis.filter(isId),
  prazo: d.prazo,
  data: d.data,
  itens: d.itens.map((i) => ({ texto: i.texto, feito: i.feito, por: i.por || null, em: i.em || null })),
  status: d.status
});

const nameOnly = (d) => d.tarefa || d.titulo || '';
const partBase = (name) => name.replace(/\s*\(\d{1,2}\)$/, '');
const partNumber = (name) => Number(/\((\d{1,2})\)$/.exec(name)?.[1] ?? 1);
const partName = (name, n) => `${clip(partBase(name), 84)} (${n})`;

export const channelOf = (d) => d.canal || placeOf(topicOf(d))?.channel || CHANNEL;
export const inThread = (d) => (isLocal(d) ? !!d.topico : placeOf(topicOf(d))?.topic !== '');
export const opensTopic = (d) => (d.msg || topicOf(d)) === topicOf(d);

async function createOne(d, { channel, title, topic, files, pings, fields, quiet, everyone }) {
  const to = destination(channel);
  if (to.via === 'bot' || (topic && bot.linked && bot.online)) {
    const place = topic ? { topico: topic } : sameName(channel, CHANNEL) ? {} : { canal: to.id };
    const res = await ask('POST', 'demandas', { ...payloadOf(d, title), ...place, avisar: !quiet });
    if (!res.ok) return { ok: false, error: why(res) };
    const made = putRemote(res.data);
    if (files.length) {
      const more = await ask('POST', `enviar/${topicOf(made)}`, { allowed_mentions: { parse: [] } }, files, 'dem');
      if (!more.ok) return { ok: true, demand: made, record: { link: made.link }, lostFiles: true, warning: `A demanda saiu, mas os arquivos não: ${why(more)}` };
    }
    return { ok: true, demand: made, record: { link: made.link } };
  }
  const name = title || demandTitle(d) || clip(d.oque.split('\n')[0] || d.itens[0]?.texto || 'Demanda', 90);
  const fresh = { ...d, id: `l${newId()}`, via: 'hook', titulo: name, autor: { nome: signature() }, canal: channel, marcas: quiet ? '' : pings, criada: now(), mudou: now() };
  const res = await publish(to, { parts: [bodyFor(fresh)], files, everyone, title: name, key: name, topic, tags: ['a fazer', d.area].filter(Boolean), template: 'dem', fields: structuredClone(fields) });
  if (!res.record) return res;
  Object.assign(fresh, { topico: res.record.topic, msg: res.record.parts[0].id, link: res.record.link });
  res.record.demand = fresh.id;
  if (res.record.via === 'hook') saveSent();
  local.unshift(fresh);
  note(fresh, 'criou');
  return { ok: true, demand: fresh, record: res.record };
}

const numbered = (itens) => itens.map((i, n) => ({ feito: false, ...i, id: n + 1 }));

export async function createDemand(d, { channel = CHANNEL, title = '', topic = '', files = [], pings = '', fields = {}, quiet = false, everyone = false } = {}) {
  const first = await createOne({ ...d, itens: numbered(d.itens.slice(0, MAX_ITEMS)) }, { channel, title, topic, files, pings, fields, quiet, everyone });
  if (!first.ok) return first;
  const place = first.demand.topico || (isForum(channel) ? topicOf(first.demand) : '');
  const name = nameOnly(d) || title || 'Checklist';
  const demands = [first.demand];
  for (let at = MAX_ITEMS; at < d.itens.length; at += MAX_ITEMS) {
    const next = { ...d, tarefa: partName(name, partNumber(name) + demands.length), titulo: '', oque: '', pronto: '', arquivos: '', itens: numbered(d.itens.slice(at, at + MAX_ITEMS)) };
    const res = await createOne(next, { channel, title: '', topic: place, files: [], pings: '', fields, quiet: true });
    if (!res.ok) return { ...first, demands, left: { tarefa: next.tarefa, itens: d.itens.slice(at).map((i) => i.texto) }, warning: [first.warning, `Saíram ${at} itens e parei aí: ${res.error}`].filter(Boolean).join(' ') };
    demands.push(res.demand);
  }
  return { ...first, demands };
}

export const siblingsOf = (d) => {
  const place = topicOf(d);
  return place ? allDemands().filter((x) => x.id !== d.id && topicOf(x) === place).sort((a, b) => a.criada - b.criada) : [];
};

const emptiesTopic = (d) => inThread(d) && opensTopic(d) && !siblingsOf(d).length;

export async function continueDemand(d, itens) {
  const base = partBase(nameOnly(d));
  const family = [d, ...siblingsOf(d)].filter((x) => partBase(nameOnly(x)) === base);
  const room = family.find((x) => x.id !== d.id && x.status !== 'pronta' && x.itens.length + itens.length <= MAX_ITEMS);
  if (room) {
    const had = new Set(room.itens.map((i) => i.id));
    const res = await changeItems(room.id, (list) => [...list, ...itens]);
    return { ...res, demands: [], added: res.ok ? res.demand.itens.filter((i) => !had.has(i.id)).map((i) => i.id) : [] };
  }
  const { addon, area, responsaveis, prazo } = d;
  return createDemand(
    { addon, area, responsaveis: [...responsaveis], prazo, data: today(), tarefa: partName(base || 'Checklist', Math.max(...family.map((x) => partNumber(nameOnly(x)))) + 1), oque: '', pronto: '', arquivos: '', status: 'a fazer', itens },
    { channel: channelOf(d), topic: isLocal(d) ? d.topico : topicOf(d), quiet: true }
  );
}

export function openDemandsOf(addon) {
  const core = coreName(addon);
  return core.length < 3 ? [] : allDemands().filter((d) => d.status !== 'pronta' && coreName(d.addon) === core).sort((a, b) => b.mudou - a.mudou);
}

const NAMES = { addon: 'o addon', tarefa: 'a tarefa', titulo: 'o título', area: 'a área', oque: 'a descrição', pronto: 'o pronto quando', arquivos: 'os arquivos', responsaveis: 'os responsáveis', prazo: 'o prazo', data: 'a data', itens: 'o checklist' };
export const naming = (keys) => keys.map((k) => NAMES[k]).join(', ');
const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const GONE = { ok: false, error: 'Essa demanda não existe mais.' };

async function patchRemote(id, build) {
  for (let left = 4; left; left--) {
    const mine = structuredClone(findDemand(id) ?? null);
    if (!mine) return GONE;
    const body = build(mine);
    if (!Object.keys(body).length) return { ok: true, demand: findDemand(id) };
    const res = await ask('PATCH', `demandas/${id}`, { ...body, rev: mine.rev });
    if (res.ok) return { ok: true, demand: putRemote(res.data) };
    if (res.code === 404) dropRemote(id);
    if (res.code !== 409 || !res.data?.demanda) return { ok: false, error: why(res) };
    const theirs = putRemote(res.data.demanda);
    const clash = Object.keys(body).filter((k) => k !== 'itens' && !same(mine[k], theirs[k]));
    if (clash.length) return { ok: false, clash, error: `Alguém mudou ${naming(clash)} enquanto você editava. O seu texto continua aqui: salva de novo pra valer o seu, ou descarta pra ficar com o que está no Discord.` };
  }
  return { ok: false, error: 'Tem muita gente mexendo nessa demanda agora. Tenta de novo.' };
}

const labels = (items) => items.map(({ id, texto }) => [id, texto]);
const asSent = (items) => items.map(({ id, ...i }) => (id ? { id, texto: i.texto } : i));

export async function editDemand(id, { fields = {}, items = (now) => now }) {
  const d = findDemand(id);
  if (!d) return GONE;
  const shape = (now) => items(structuredClone(now)).slice(0, MAX_ITEMS);
  if (!isLocal(d))
    return patchRemote(id, (mine) => {
      const body = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, k === 'responsaveis' ? v.filter(isId) : v]).filter(([k, v]) => !same(v, mine[k])));
      const next = shape(mine.itens);
      return same(labels(next), labels(mine.itens)) ? body : { ...body, itens: asSent(next) };
    });
  const keys = Object.keys(fields).filter((k) => TEXT.includes(k) && !same(fields[k], d[k]));
  const before = Object.fromEntries(keys.map((k) => [k, structuredClone(d[k])]));
  let number = Math.max(0, ...d.itens.map((i) => i.id)) + 1;
  const next = shape(d.itens).map((i) => ({ feito: false, ...i, id: i.id || number++ }));
  if (!same(labels(next), labels(d.itens))) {
    keys.push('itens');
    before.itens = structuredClone(d.itens);
    if (complete(d) && next.some((i) => !i.feito)) reopen(d);
    d.itens = next;
  }
  if (!keys.length) return { ok: true, demand: d };
  for (const k of keys) if (k !== 'itens') d[k] = fields[k];
  note(d, `mudou ${naming(keys)}`, before);
  const res = await sync(d);
  return { ok: true, demand: d, warning: res.ok ? '' : res.error };
}

const complete = (d) => d.itens.length > 0 && d.itens.every((i) => i.feito);
const reopen = (d) => { if (d.status === 'em revisão') d.status = 'fazendo'; };

export const changeDemand = (id, fields) => editDemand(id, { fields });
export const changeItems = (id, items) => editDemand(id, { items });

export const doer = () => bot.person?.nome || signature() || 'alguém';

function tick(d, itemId, on) {
  const item = d.itens.find((i) => i.id === itemId);
  if (!item) return null;
  const old = { ...item };
  Object.assign(item, on ? { feito: true, por: doer(), em: now() } : { feito: false, por: null, em: null });
  return old;
}

export async function toggleItem(id, itemId, on) {
  const d = findDemand(id);
  if (!d) return { ok: false, error: 'Essa demanda não existe mais.' };
  const before = d.status;
  const whole = complete(d);
  const old = tick(d, itemId, on);
  if (!old) return { ok: false, error: 'Esse item não existe mais.' };
  if (isLocal(d)) {
    let finished = false;
    if (!on && whole) reopen(d);
    if (on && d.status === 'a fazer') d.status = 'fazendo';
    if (on && complete(d) && ['a fazer', 'fazendo'].includes(d.status)) {
      d.status = 'em revisão';
      finished = true;
    }
    note(d, `${on ? 'marcou' : 'desmarcou'}: ${old.texto}`);
    const res = await sync(d);
    return { ok: true, demand: d, finished, moved: d.status !== before, warning: res.ok ? '' : res.error };
  }
  changed();
  const res = await ask('POST', `demandas/${id}/itens/${itemId}`, { feito: on });
  if (res.ok) {
    const made = putRemote(res.data);
    return { ok: true, demand: made, finished: made.status === 'em revisão' && before !== 'em revisão', moved: made.status !== before };
  }
  Object.assign(d.itens.find((i) => i.id === itemId) ?? {}, old);
  changed();
  return { ok: false, error: why(res) };
}

export async function setStatus(id, status) {
  const d = findDemand(id);
  if (!d || !STATUSES.includes(status) || d.status === status) return { ok: true, demand: d };
  const before = d.status;
  if (isLocal(d)) {
    d.status = status;
    note(d, `mudou pra ${status}`, { status: before });
    const res = await sync(d);
    return { ok: true, demand: d, warning: res.ok ? '' : res.error };
  }
  d.status = status;
  changed();
  const res = await ask('POST', `demandas/${id}/status`, { status });
  if (res.ok) return { ok: true, demand: putRemote(res.data) };
  d.status = before;
  changed();
  return { ok: false, error: why(res) };
}

function dropRemote(id) {
  keepRemote(remote.filter((d) => d.id !== id));
}

export async function removeDemand(id) {
  const d = findDemand(id);
  if (!d) return { ok: true };
  if (isLocal(d)) {
    const res = await deleteMessage(d.canal, d.msg, d.topico);
    if (!res.ok) return res;
    const leftover = emptiesTopic(d);
    forgetDemand(id);
    return { ok: true, leftover, link: d.link };
  }
  const whole = emptiesTopic(d);
  const res = await ask('DELETE', `demandas/${id}`);
  if (!res.ok && res.code !== 404) return { ok: false, error: why(res) };
  dropRemote(id);
  if (whole) forgetThread(topicOf(d));
  return { ok: true };
}

export function forgetDemand(id) {
  const i = local.findIndex((d) => d.id === id);
  if (i < 0) return;
  if (emptiesTopic(local[i])) forgetThread(local[i].topico);
  local.splice(i, 1);
  const r = sent.findIndex((x) => x.demand === id);
  if (r >= 0) sent.splice(r, 1);
  saveSent();
  saveLocal();
  changed();
}

export async function historyOf(d) {
  if (isLocal(d)) return d.log ?? [];
  const res = await ask('GET', `demandas/${d.id}`);
  return res.ok ? res.data.historico.map((h) => ({ em: h.em, por: h.por, oque: h.oque, antes: h.antes })) : [];
}

const pastItems = (old, current) => {
  const left = [...current];
  return old.map((item) => {
    const texto = typeof item === 'string' ? item : item.texto;
    let at = left.findIndex((i) => i.id === item.id);
    if (at < 0) at = left.findIndex((i) => i.texto === texto);
    return at < 0 ? { ...(typeof item === 'string' ? {} : item), id: 0, texto } : { ...left.splice(at, 1)[0], texto };
  });
};

export async function restore(id, before) {
  const { status, itens, ...fields } = before;
  let res = await editDemand(id, { fields, items: (now) => (itens ? pastItems(itens, now) : now) });
  if (res.ok && status) res = await setStatus(id, status);
  return res;
}

export const callQa = (d, role) =>
  publish(destination(d.canal || CHANNEL), { parts: [`${role ? `<@&${role}> ` : ''}**${d.tarefa || d.titulo}** está com tudo marcado. Pode revisar.`], topic: d.topico, topicName: d.titulo, files: [], template: 'dem', title: '' });

function readOwners(text) {
  const ids = [...String(text || '').matchAll(/<@!?(\d+)>/g)].map((m) => m[1]);
  if (ids.length) return ids;
  return String(text || '').split(',').map((x) => x.trim().replace(/^@/, '')).filter(Boolean).map(keyOf);
}

function readItems(found) {
  const source = found.checklist ? found.checklist.split('\n').slice(1).join('\n') : (found.oque || '').split('\n').filter((x) => /^\s*[-*•]\s+/.test(x)).join('\n');
  return linesOf(source)
    .slice(0, MAX_ITEMS)
    .map((raw, i) => {
      const m = /^~~(.+)~~(?: \((.+)\))?$/.exec(raw);
      return m ? { id: i + 1, texto: m[1], feito: true, por: m[2] || '', em: now() } : { id: i + 1, texto: raw, feito: false };
    });
}

export const oldTopics = () => (hooks[CHANNEL] ? knownTopics(CHANNEL).filter((t) => !allDemands().some((d) => d.topico === t.id || d.link?.includes(t.id))) : []);

export async function importOld(onStep) {
  const list = oldTopics();
  let found = 0;
  let missed = 0;
  for (const [i, topic] of list.entries()) {
    onStep?.(i + 1, list.length);
    const res = await readMessage(CHANNEL, topic.id, topic.id);
    if (!res.ok) {
      if (res.code === 404) forgetThread(topic.id);
      else missed++;
      continue;
    }
    const f = readDemand(res.content);
    const items = readItems(f);
    const area = Object.keys(AREA_LABEL).find((k) => AREA_LABEL[k].toLowerCase() === (f.area || '').toLowerCase()) || '';
    const status = STATUSES.find((s) => s === (f.status || '').toLowerCase()) || 'a fazer';
    const tail = res.content.split('\n').filter((x) => /^<@&?\d+>(\s*<@&?\d+>)*$/.test(x.trim())).join(' ');
    local.push({
      id: `l${newId()}`,
      via: 'hook',
      addon: f.addon || '',
      tarefa: f.tarefa || topic.name,
      titulo: topic.name || f.tarefa || 'Demanda',
      area,
      oque: f.checklist ? f.oque || '' : (f.oque || '').split('\n').filter((x) => !/^\s*[-*•]\s+/.test(x)).join('\n').trim(),
      pronto: f.pronto || '',
      arquivos: f.arquivos || '',
      status,
      responsaveis: readOwners(f.responsavel),
      prazo: toDay(f.prazo) || null,
      data: toDay(f.data) || null,
      autor: { nome: '' },
      itens: items,
      marcas: tail,
      canal: CHANNEL,
      topico: topic.id,
      msg: topic.id,
      link: channelLink(hooks[CHANNEL].gid, topic.id),
      criada: res.at || now(),
      mudou: res.at || now(),
      log: []
    });
    found++;
  }
  local.sort((a, b) => b.criada - a.criada);
  saveLocal();
  changed();
  return { found, missed };
}

export async function moveToBot(onStep) {
  const list = [...local];
  let moved = 0;
  let error = '';
  for (const [i, d] of list.entries()) {
    onStep?.(i + 1, list.length);
    const res = await ask('POST', 'demandas', { ...payloadOf(d, d.titulo), topico: topicOf(d) });
    if (!res.ok) {
      error = why(res);
      if (res.offline || res.code === 401) break;
      continue;
    }
    putRemote(res.data);
    await editMessage(d.canal, d.msg, d.topico, clip(`-# A versão com check está mais abaixo neste tópico.\n${bodyFor(d)}`, MAX_LENGTH));
    local.splice(local.indexOf(d), 1);
    saveLocal();
    moved++;
  }
  changed();
  return { moved, left: local.length, error };
}

export const topicOf = (d) => d.topico || /channels\/\d+\/(\d+)/.exec(d.link || '')?.[1] || '';
export { findTopic };
botState.on(() => { if (bot.linked && bot.online) loadDemands(); else changed(); });
