import { filesMoved } from './activity.js';
import { dayFull, dayOf, emitter, now, plain, store } from './base.js';
import { ask, bot, botState, cleanName, why } from './bot.js';
import { allDemands, demandsChanged, knownAddons, topicOf } from './demandstore.js';
import { coreName } from './discord.js';
import { getServer, idOf, nameOf, team } from './team.js';

export const KINDS = [
  { id: 'modelo', label: 'Modelos', icon: 'cube', goesIn: true, ext: 'bbmodel obj fbx gltf glb blend stl dae jem jpm' },
  { id: 'estrutura', label: 'Estruturas', icon: 'blocks', goesIn: true, ext: 'mcstructure schem schematic litematic nbt bp mcworld mctemplate' },
  { id: 'arte', label: 'Arte', icon: 'look', goesIn: true, ext: 'png aseprite ase psd psb kra tga xcf ai svg clip pdn tif tiff exr hdr' },
  { id: 'som', label: 'Sons', icon: 'music', goesIn: true, ext: 'ogg wav mp3 flac fsb m4a aif aiff mid' },
  { id: 'codigo', label: 'Código', icon: 'code', goesIn: true, ext: 'js ts json mcfunction lang material molang py html css' },
  { id: 'pacote', label: 'Zips', icon: 'zip', goesIn: true, ext: 'zip rar 7z tar gz' },
  { id: 'addon', label: 'Addons', icon: 'puzzle', ext: 'mcaddon mcpack' },
  { id: 'link', label: 'Links', icon: 'link' },
  { id: 'outro', label: 'Outros', icon: 'file' },
  { id: 'imagem', label: 'Imagens', icon: 'image' },
  { id: 'video', label: 'Vídeos', icon: 'film' }
];
export const kindBy = new Map(KINDS.map((k) => [k.id, k]));

const BY_EXT = new Map(KINDS.flatMap((k) => (k.ext ?? '').split(' ').map((ext) => [ext, k.id])));
const MODEL_JSON = /\.(?:geo|geometry|animations?|animation_controllers?)\.json$/i;
const VIDEO = /\.(?:mp4|mov|webm|mkv|avi|m4v)$/i;
const PARTS = /^(.+?)((?:\.[a-z_]+(?=\.json$))?\.[a-z0-9]{1,12})$/i;
const VERSION = /(?:\s*\(\d+\)|[\s_.-]*v(?:ersao)?[\s_.-]*\d+(?:[._]\d+)*|[\s_.-]+(?:final|corrigid[oa]|fix(?:ed)?|atualizad[oa]|copia|copy|rev)\d*)+$/;
const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const MIN_NAME = 4;
const RENEW = 600000;
const BLANK = { rev: 0, ligado: false, completo: false, erro: '', arquivos: [], lugares: {}, conversa: 0 };

export const libraryChanged = emitter();
let shelf = { ...BLANK, ...store.get('arquivos', {}) };
let talk = [];
let built = null;
let loading = null;
let seenAt = store.get('arquivosvistos', null);

function changed() {
  built = null;
  libraryChanged.emit();
}

export const shelfState = () => shelf;
export const placeAddon = (id) => shelf.lugares[id]?.addon ?? '';
export const isOn = () => bot.linked && shelf.ligado;
export const kindLabel = (id) => kindBy.get(id).label;
export const goesIn = (e) => !!kindBy.get(e.kind).goesIn;

function kindOf({ nome, midia, url }) {
  if (url) return 'link';
  if (midia) return VIDEO.test(nome) ? 'video' : 'imagem';
  return MODEL_JSON.test(nome) ? 'modelo' : (BY_EXT.get(nome.split('.').pop().toLowerCase()) ?? 'outro');
}

export function addonNames() {
  const names = new Map();
  const chosen = [...shelf.arquivos, ...Object.values(shelf.lugares)].map((x) => x.addon);
  for (const name of [...knownAddons(), ...chosen]) {
    const core = coreName(name);
    if (core && !names.has(core)) names.set(core, name.trim());
  }
  return names;
}

function personOf({ id, nome }) {
  const key = id || idOf(nome);
  const known = key ? nameOf(key) : '';
  return { id: key, name: known && known !== 'pessoa' ? known : nome };
}

function placeOf(id, demand, addon) {
  const channels = getServer()?.canais ?? [];
  const own = channels.find((c) => c.id === id);
  const saved = shelf.lugares[id];
  if (own || !saved?.topico) return { id, channel: own?.nome || cleanName(saved?.nome ?? ''), topic: '' };
  const name = saved.nome.replace(/\s*\(\d{2}\/\d{2}\)$/, '');
  const [first, ...rest] = name.split(' — ');
  const short = rest.length && coreName(first) === coreName(addon) ? rest.join(' — ') : name;
  return { id, channel: channels.find((c) => c.id === saved.pai)?.nome ?? '', topic: demand?.tarefa || short };
}

export function addonsIn(text, names) {
  const core = coreName(text);
  return [...names.keys()].filter((name) => name.length >= MIN_NAME && core.includes(name)).sort((a, b) => b.length - a.length);
}

function entryOf(f, demands, names) {
  const guess = (text) => names.get(addonsIn(text, names)[0]) ?? '';
  const demand = demands.get(f.lugar);
  const saved = shelf.lugares[f.lugar];
  const chosen = f.addon ?? saved?.addon ?? null;
  const known = (name) => names.get(coreName(name)) ?? name;
  const addon = chosen === null ? known(demand?.addon ?? '') || guess(saved?.topico ? saved.nome : '') || guess(f.nome) || guess(f.nota) : known(chosen);
  const [, base = f.nome, ext = ''] = f.url ? [] : (PARTS.exec(f.nome) ?? []);
  return {
    id: f.id,
    name: f.nome,
    base,
    ext,
    kind: kindOf(f),
    size: f.tamanho,
    note: f.nota,
    who: personOf(f.quem),
    at: f.em,
    day: dayOf(new Date(f.em * 1000)),
    addon,
    place: placeOf(f.lugar, demand, addon),
    demand: demand?.id ?? '',
    link: f.link,
    url: f.url,
    inside: f.dentro,
    used: f.usado,
    shot: f.midia ? { id: f.id, link: f.link, name: f.nome, src: f.mini, ratio: f.largura && f.altura ? f.largura / f.altura : 16 / 9, film: VIDEO.test(f.nome) } : null
  };
}

function family(e) {
  if (e.shot) return ['shot', e.kind, e.place.id, e.who.name, e.day].join('|');
  if (e.kind === 'link') return e.id;
  const stem = plain(e.base).replace(VERSION, '') || plain(e.base);
  return [stem.replace(/[\s_.-]+/g, ' ').trim(), plain(e.ext), coreName(e.addon) || e.place.id].join('|');
}

const newestFirst = (a, b) => b.at - a.at || b.name.localeCompare(a.name, 'pt', { numeric: true });

function gather(files) {
  const names = addonNames();
  const demands = new Map();
  for (const d of allDemands()) if (!demands.get(topicOf(d))?.addon) demands.set(topicOf(d), d);
  const groups = new Map();
  for (const f of files) {
    const e = entryOf(f, demands, names);
    const key = family(e);
    if (groups.has(key)) groups.get(key).push(e);
    else groups.set(key, [e]);
  }
  return [...groups.values()].map((all) => {
    if (!all[0].shot) all.sort(newestFirst);
    const [e, ...older] = all;
    const words = all.flatMap((x) => [x.name, x.note, x.who.name, x.place.channel, x.place.topic, dayFull(x.day), ...(x.inside?.names ?? [])]);
    return {
      ...e,
      ids: all.map((x) => x.id),
      shots: e.shot ? all.map((x) => x.shot) : null,
      older: e.shot ? [] : older,
      waiting: goesIn(e) && !e.used,
      renewed: goesIn(e) && !e.used && older.some((x) => x.used),
      hay: plain([e.addon, kindBy.get(e.kind).label, MONTH.format(e.at * 1000), ...words].join(' '))
    };
  });
}

export function library() {
  if (!bot.linked) return [];
  built ??= gather(shelf.arquivos);
  return built;
}

export const talkFiles = () => gather(talk);
export const filesAt = (place) => library().filter((e) => [e, ...e.older].some((x) => x.place.id === place));
export const wordsOf = (text) => plain(text).split(/\s+/).filter(Boolean);
export const matches = (e, words) => words.every((w) => e.hay.includes(w));

const byMe = (e) => e.who.id === (bot.person?.id ?? store.get('eu', ''));
const isFresh = (e, since) => since !== null && e.at > since && !byMe(e);
export const freshCount = () => (isOn() ? library().filter((e) => isFresh(e, seenAt)).length : 0);

export function startVisit() {
  const since = seenAt;
  if (shelf.arquivos.length) {
    seenAt = shelf.arquivos.reduce((top, f) => Math.max(top, f.em), seenAt ?? 0);
    store.set('arquivosvistos', seenAt);
  }
  return (e) => isFresh(e, since);
}

function take({ arquivos, lugares, conversa, ...state }) {
  shelf = { ...shelf, ...state, ...(arquivos ? { arquivos, lugares, conversa } : {}) };
  if (seenAt === null) startVisit();
  store.set('arquivos', shelf);
  changed();
}

async function request(method, route, body, rev = shelf.rev) {
  const res = await ask(method, `${route}?rev=${rev}`, body);
  if (res.ok) take(res.data);
  return res;
}

export function loadLibrary(rev) {
  if (!bot.linked) return Promise.resolve(null);
  if (loading && rev === 0) return loading.then(() => loadLibrary(rev));
  loading ??= request('GET', 'arquivos', undefined, rev).finally(() => { loading = null; });
  return loading;
}

export const expired = (link) => Number.parseInt(/[?&]ex=([0-9a-f]+)/.exec(link)?.[1] ?? '0', 16) < now() + 60;

let renewedAt = 0;
export function renewLinks() {
  if (Date.now() - renewedAt < RENEW) return;
  renewedAt = Date.now();
  loadLibrary(0);
}

export const searchNow = () => request('POST', 'arquivos/procurar', {});
export const turnLibrary = (on) => request('POST', 'arquivos/ligar', { ligado: on });

export async function loadTalk() {
  const res = await ask('GET', 'arquivos/conversa');
  if (res.ok) talk = res.data.arquivos;
  return res;
}

async function change(next, method, route, body) {
  const before = shelf;
  shelf = { ...shelf, ...next };
  changed();
  const res = await ask(method, route, body);
  if (!res.ok) {
    shelf = before;
    changed();
    return { ok: false, error: why(res) };
  }
  if (res.data.rev === shelf.rev + 1 && body.escondido === undefined) shelf.rev++;
  else await loadLibrary();
  store.set('arquivos', shelf);
  return { ok: true };
}

const some = (ids, edit) => ({ arquivos: shelf.arquivos.map((f) => (ids.includes(f.id) ? { ...f, ...edit } : f)) });
const me = () => ({ id: bot.person?.id ?? '', nome: bot.person?.nome ?? '', em: now() });

export const markUsed = (ids, on) => change(some(ids, { usado: on ? me() : null }), 'PATCH', 'arquivos', { ids, usado: on });
export const setAddon = (ids, addon) => change(some(ids, { addon }), 'PATCH', 'arquivos', { ids, addon });
export const setPlaceAddon = (id, addon) => change({ lugares: { ...shelf.lugares, [id]: { ...shelf.lugares[id], addon } } }, 'PATCH', `lugares/${id}`, { addon });
export const hideFiles = (ids, on) => change(on ? { arquivos: shelf.arquivos.filter((f) => !ids.includes(f.id)) } : {}, 'PATCH', 'arquivos', { ids, escondido: on });

let linked = false;
botState.on(() => {
  if (linked && !bot.linked) {
    shelf = BLANK;
    store.set('arquivos', shelf);
  }
  linked = bot.linked;
});
for (const source of [demandsChanged, team, botState]) source.on(() => { built = null; });
filesMoved.on((rev) => { if (rev !== shelf.rev) loadLibrary(); });
