import { emitter, isId, plural, store } from './base.js';
import { ask, bot, botState } from './bot.js';
import { nameOf } from './team.js';

export const activityChanged = emitter();
export const filesMoved = emitter();

let feed = store.get('novidades', { ate: 0, agora: 0, lista: [] });
let read = store.get('lidas', null);
let heard = 0;
let pulling = null;

const me = () => bot.person?.id ?? store.get('eu', '');
const saveRead = () => store.set('lidas', read);
const readUpTo = (id) => Math.max(read?.ate ?? feed.ate, read?.demandas[id] ?? 0);

export const stories = () => (bot.linked ? feed.lista : []);
export const findStory = (id) => stories().find((s) => String(s.id) === String(id));
export const lastStory = () => feed.ate;
export const clock = () => feed.agora + (heard ? Math.round((Date.now() - heard) / 1000) : 0);
export const byMe = (s) => !!me() && s.por.id === me();
export const isUnread = (s) => !byMe(s) && s.ate > readUpTo(s.demanda.id);
export const unread = () => stories().filter(isUnread);
export const calledMe = (s) => s.chamados.includes(me());
export const forMe = (s) => [...s.demanda.responsaveis, ...s.chamados, s.demanda.autor].includes(me());
export const latestOf = (id) => stories().find((s) => s.demanda.id === id);

async function pull() {
  const res = await ask('GET', `novidades?depois=${feed.ate}`);
  if (!res.ok) return false;
  const { ate, agora, arquivos, novidades } = res.data;
  if (arquivos) filesMoved.emit(arquivos);
  const moved = ate !== feed.ate;
  heard = Date.now();
  feed = { ate, agora, lista: novidades ?? feed.lista };
  if (!read) {
    read = { ate, demandas: {} };
    saveRead();
  }
  if (moved) store.set('novidades', feed);
  if (moved || novidades) activityChanged.emit();
  return moved;
}

export function refreshActivity() {
  if (!bot.linked) return Promise.resolve(false);
  pulling ??= pull().finally(() => { pulling = null; });
  return pulling;
}

export function readAll() {
  if (!unread().length) return;
  read = { ate: feed.ate, demandas: {} };
  saveRead();
  activityChanged.emit();
}

export function readDemand(id) {
  if (!unread().some((s) => s.demanda.id === id)) return;
  read.demandas[id] = feed.ate;
  saveRead();
  activityChanged.emit();
}

const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const joined = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`);
const items = (n) => plural(n, 'item', 'itens');
const one = (text) => `“${fit(text, 60)}”`;
const counted = (list) => (list.length === 1 ? one(list[0]) : items(list.length));
const person = (id) => (id === me() ? 'você' : isId(id) ? nameOf(id) : id);

export const whoDid = (s) => (byMe(s) ? 'Você' : s.por.id ? (nameOf(s.por.id) === 'pessoa' ? s.por.nome : nameOf(s.por.id)) : s.por.nome);
export const finished = (s) => s.tipo === 'check' && s.marcados.length > 0 && s.total > 0 && s.feitos === s.total;

function moveOf(s) {
  if (s.status === 'em revisão') return ['mandou', '', ' pra revisão'];
  if (s.status === 'pronta') return ['deixou', '', ' pronta'];
  if (s.status === 'fazendo' && s.antes === 'a fazer') return [s.pegou ? 'pegou' : 'começou'];
  return ['voltou', '', ` pra “${s.status}”`];
}

function deedOf(s) {
  const labels = (list) => list.map((i) => i.texto);
  if (s.tipo === 'new') return ['criou', '', s.demanda.responsaveis.includes(me()) && !byMe(s) ? ' pra você' : ''];
  if (s.tipo === 'gone') return ['apagou'];
  if (s.tipo === 'lost') return ['apagou', '', ' no Discord'];
  if (s.tipo === 'status') return moveOf(s);
  if (finished(s)) return ['terminou o checklist', 'de'];
  if (s.tipo === 'check') return s.marcados.length ? [`marcou ${counted(labels(s.marcados))}`, 'em'] : [`desmarcou ${counted(labels(s.desmarcados))}`, 'em'];
  if (s.novos.length) return [`colocou ${counted(s.novos)}`, 'em'];
  if (s.tirados.length) return [`tirou ${counted(s.tirados)}`, 'de'];
  if (s.trocados.length) return [`trocou o texto de ${items(s.trocados.length)}`, 'em'];
  if (s.chamados.length) return [`colocou ${joined(s.chamados.map(person))}`, 'em'];
  return [`mudou ${joined(s.partes)}`, 'de'];
}

export function tellStory(s) {
  const [deed, link = '', tail = ''] = deedOf(s);
  return { who: s.tipo === 'lost' ? 'Alguém' : whoDid(s), deed, link: link ? ` ${link} ` : ' ', whole: !link, name: fit(s.demanda.nome, 80), tail };
}

export function plainStory(s) {
  const t = tellStory(s);
  return `${t.who} ${t.deed}${t.link}“${t.name}”${t.tail}`;
}

export const shortStory = (s) => {
  const t = tellStory(s);
  return `${t.who} ${t.deed}${t.tail}`;
};

export function detailsOf(s, max = 4) {
  const some = (list) => (list.length > max ? `${list.slice(0, max).join(', ')} e mais ${list.length - max}` : joined(list));
  const listed = s.tipo === 'check' ? (s.marcados.length ? s.marcados : s.desmarcados).map((i) => i.texto) : s.tipo === 'edit' ? (s.novos.length ? s.novos : s.tirados) : [];
  if (listed.length > 1 || (listed.length && finished(s))) return some(listed);
  if (s.tipo !== 'new') return s.demanda.addon;
  const owners = s.demanda.responsaveis;
  return [s.demanda.addon, s.total ? items(s.total) : '', owners.length ? `com ${joined(owners.map(person))}` : ''].filter(Boolean).join(', ');
}

botState.on(() => { if (bot.person) store.set('eu', bot.person.id); });
