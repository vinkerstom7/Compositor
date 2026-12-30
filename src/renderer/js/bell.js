import { $, ago, app, clockOf, dayFull, dayOf, esc, plural, store } from './base.js';
import { activityChanged, byMe, calledMe, clock, detailsOf, findStory, finished, forMe, isUnread, lastStory, plainStory, readAll, refreshActivity, stories, tellStory, unread, whoDid } from './activity.js';
import { bot, botState } from './bot.js';
import { onScreen } from './demands.js';
import { findDemand, loadDemands } from './demandstore.js';
import { icon } from './icons.js';
import { go } from './nav.js';
import { COLOR } from './preview.js';
import { team } from './team.js';
import { STATUS_LABEL } from './templates.js';
import { closePop, el, popover, segment, toast, toastOn } from './ui.js';

export const LEVELS = [{ id: 'tudo', label: 'Tudo' }, { id: 'meu', label: 'Só o que é meu' }, { id: 'nada', label: 'Nada' }];
const QUIET = 20;
const PATIENCE = 90;
const MANY = 3;
const SLOW = 2;
const OFFLINE = 4;
const SAFETY = 20;
const AFTER_SHOW = 200;
const SUMMARY = 'resumo';
const TEST = 'teste';

export const choice = () => ({ nivel: 'tudo', som: false, ...store.get('avisos', {}) });
export const choose = (change) => store.set('avisos', { ...choice(), ...change });

let panel = null;
let filter = 'tudo';
let fresh = new Set();
let beats = 0;
let timer = 0;
let marked = '';
let told = store.get('avisado', null);
const voiced = new Map();

const ICON = { new: 'plus', check: 'check', edit: 'write', gone: 'trash', lost: 'trash' };

function face(s) {
  if (s.tipo === 'status') return `<span class="storyicon ring${s.status === 'pronta' ? ' full' : ''}" style="--c:${COLOR[s.status]};--p:100" title="${STATUS_LABEL[s.status]}">${s.status === 'pronta' ? icon('check', 10) : ''}</span>`;
  const loud = s.tipo === 'new' || (s.tipo === 'check' && s.marcados.length);
  return `<span class="storyicon${loud ? ' loud' : ''}">${icon(s.tipo === 'check' && !s.marcados.length ? 'undo' : ICON[s.tipo], 14)}</span>`;
}

const isToday = (at) => dayOf(new Date(at * 1000)) === dayOf(new Date());

function rowFor(s) {
  const t = tellStory(s);
  const detail = detailsOf(s);
  const score = s.tipo === 'check' && s.total ? `<em>${s.feitos}/${s.total}</em>` : '';
  return `<button type="button" class="story" data-story="${s.id}"${s.demanda.existe ? '' : ' disabled'}>${face(s)}<span class="storytext"><span>${fresh.has(s.id) || isUnread(s) ? '<i class="fresh" title="Nova"></i>' : ''}<b>${esc(t.who)}</b> ${esc(t.deed)}${esc(t.link)}<b>${esc(t.name)}</b>${esc(t.tail)}</span>${detail ? `<small>${esc(detail)}</small>` : ''}</span><span class="rowend"><small>${isToday(s.em) ? ago(s.em) : clockOf(s.em)}</small>${score}</span></button>`;
}

const dayName = (at) => {
  const day = dayOf(new Date(at * 1000));
  if (isToday(at)) return 'Hoje';
  return day === dayOf(new Date(Date.now() - 864e5)) ? 'Ontem' : dayFull(day);
};

function filters(all) {
  const people = [...new Map(all.filter((s) => s.por.id && !byMe(s)).map((s) => [s.por.id, whoDid(s)])).entries()].map(([id, label]) => ({ id, label }));
  return [{ id: 'tudo', label: 'Tudo' }, { id: 'meu', label: 'Comigo' }, ...(people.length > 1 ? people : [])];
}

function draw() {
  if (!panel) return;
  const all = stories();
  const options = filters(all);
  if (!options.some((o) => o.id === filter)) filter = 'tudo';
  const shown = all.filter((s) => filter === 'tudo' || (filter === 'meu' ? forMe(s) : s.por.id === filter));
  let day = '';
  const list = shown.map((s) => {
    const name = dayName(s.em);
    const head = name === day ? '' : `<div class="group">${name}</div>`;
    day = name;
    return head + rowFor(s);
  });
  const none = !bot.linked
    ? '<p class="none">Aqui aparece quem criou e quem marcou cada demanda. Pra isso o app precisa do bot, que junta a equipe toda.</p><button type="button" class="btn small" data-act="bot">Conectar ao bot</button>'
    : `<p class="none">${all.length ? 'Nada seu por aqui.' : 'Quando alguém criar uma demanda ou marcar um item, aparece aqui.'}</p>`;
  const top = panel.querySelector('.storylist')?.scrollTop ?? 0;
  panel.innerHTML = `<header><h3>Notificações</h3><button type="button" class="round" data-act="tune" title="Ajustar as notificações" aria-label="Ajustar as notificações">${icon('gear', 14)}</button></header>${all.length ? `<div class="pills" role="radiogroup" aria-label="Mostrar">${segment('novidades', options, filter)}</div>` : ''}<div class="storylist">${list.join('') || `<div class="storynone">${none}</div>`}</div>`;
  panel.querySelector('.storylist').scrollTop = top;
}

function lookAtPanel() {
  const list = panel && document.hasFocus() ? unread() : [];
  for (const s of list) fresh.add(s.id);
  if (list.length) readAll();
  return list.length > 0;
}

export function openBell() {
  if (panel) return closePop();
  const box = el('<div class="bellbox" role="dialog" aria-label="Notificações" tabindex="-1"></div>');
  fresh = new Set(unread().map((s) => s.id));
  panel = box;
  draw();
  const width = Math.min(360, innerWidth - 16);
  if (!popover($('bell'), box, { width, end: true, onClose: () => { panel = null; } })) return;
  box.addEventListener('click', onClick);
  box.addEventListener('keydown', onKey);
  box.focus({ preventScroll: true });
  readAll();
  sync();
}

function onClick(e) {
  const story = e.target.closest('[data-story]');
  if (story) return openStory(findStory(story.dataset.story));
  const seg = e.target.closest('[data-seg]');
  if (seg) {
    filter = seg.dataset.id;
    draw();
    return panel.querySelector(`[data-seg][data-id="${CSS.escape(filter)}"]`)?.focus();
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  closePop();
  go('ajustes', { section: act === 'bot' ? 'bot' : 'avisos' });
}

function onKey(e) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    closePop();
    return $('bell').focus();
  }
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const all = [...panel.querySelectorAll('.story:not(:disabled)')];
  const at = all.indexOf(document.activeElement);
  all[at < 0 ? 0 : Math.min(all.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
}

export async function openStory(s) {
  closePop();
  if (!s) return openBell();
  if (s.demanda.tipo !== 'demanda') return app.openDiscord(s.demanda.link);
  if (!findDemand(s.demanda.id)) await loadDemands({ force: true });
  const d = findDemand(s.demanda.id);
  if (!d) return s.demanda.existe ? app.openDiscord(s.demanda.link) : openBell();
  const named = [...s.marcados, ...s.desmarcados];
  const lit = d.itens.filter((i) => named.some((x) => x.id === i.id || (!x.id && x.texto === i.texto)) || s.novos.includes(i.texto)).map((i) => i.id);
  go('demandas', { id: d.id, fresh: lit });
}

function picture(count) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const c = canvas.getContext('2d');
  c.fillStyle = '#ff4d3d';
  c.beginPath();
  c.arc(16, 16, 16, 0, 7);
  c.fill();
  c.fillStyle = '#fff';
  c.font = `700 ${count > 9 ? 17 : 23}px Figtree`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(count > 9 ? '9+' : count, 16, 17);
  return canvas.toDataURL();
}

function drawBell() {
  const count = unread().length;
  const badge = $('bell').querySelector('em');
  badge.textContent = count > 99 ? '99' : count || '';
  badge.hidden = !count;
  const label = count ? `Notificações, ${plural(count, 'nova', 'novas')}` : 'Notificações';
  $('bell').title = label;
  $('bell').setAttribute('aria-label', label);
  const now = String(Math.min(count, 10));
  if (now === marked) return;
  marked = now;
  app.notice.mark(count, count ? picture(count) : '');
}

const rings = (s) => {
  if (s.tipo === 'lost' || (s.tipo === 'check' && !s.marcados.length)) return false;
  if (s.tipo === 'new' && voiced.has(s.id)) return calledMe(s);
  return s.tipo !== 'edit' || calledMe(s) || (forMe(s) && s.novos.length > 0);
};

const watching = (s) => document.hasFocus() && onScreen() === s.demanda.id;

function titleOf(s) {
  const { who, deed, tail, whole } = tellStory(s);
  if (s.tipo === 'edit' && calledMe(s)) return `${who} passou uma demanda pra você`;
  return `${who} ${deed}${whole ? ' uma demanda' : ''}${tail}`;
}

function noticeOf(s) {
  const score = s.tipo === 'check' && !finished(s) ? `${s.feitos} de ${s.total}` : '';
  const where = [s.demanda.nome, s.demanda.addon, score].filter(Boolean).join(', ');
  const many = s.marcados.length > 1 || s.novos.length > 1;
  return { title: titleOf(s), body: many ? `${detailsOf(s)}\n${where}` : where };
}

function summary(list) {
  const people = [...new Set(list.map(whoDid))];
  if (people.length === 1) return `${people[0]} mexeu nas demandas`;
  const [last, rest] = people.length > 3 ? ['outros', people.slice(0, 3)] : [people.at(-1), people.slice(0, -1)];
  return `${rest.join(', ')} e ${last} mexeram nas demandas`;
}

function announce(list) {
  const sound = choice().som;
  if (document.hasFocus()) {
    if (panel || toastOn()) return;
    const [s] = list;
    return toast(list.length > 1 ? `${summary(list)}.` : `${plainStory(s)}.`, { ms: 7000, actions: [{ label: 'Ver', run: () => (list.length > 1 ? openBell() : openStory(findStory(s.id))) }] });
  }
  if (list.length > MANY) return app.notice.show({ id: SUMMARY, title: summary(list), body: `${list.slice(0, 2).map(plainStory).join('\n')}\ne mais ${list.length - 2}`, sound });
  for (const s of list) app.notice.show({ id: s.id, ...noticeOf(s), sound });
}

function ring() {
  clearTimeout(timer);
  if (told === null) told = lastStory();
  const now = clock();
  const { nivel } = choice();
  const wanted = stories().filter((s) => isUnread(s) && s.ate > (voiced.get(s.id)?.ate ?? told) && rings(s) && !watching(s) && nivel !== 'nada' && (nivel === 'tudo' || forMe(s)));
  const wait = (s) => (s.tipo === 'check' && !finished(s) ? Math.min(QUIET - (now - s.em), PATIENCE - (now - Math.max(s.desde, voiced.get(s.id)?.at ?? 0))) : 0);
  const ready = wanted.filter((s) => wait(s) <= 0);
  const later = wanted.filter((s) => wait(s) > 0);
  for (const s of ready) voiced.set(s.id, { ate: s.ate, at: now });
  if (later.length) timer = setTimeout(ring, Math.max(1, Math.min(...later.map(wait))) * 1000);
  else {
    told = lastStory();
    store.set('avisado', told);
  }
  if (ready.length) announce(ready);
}

async function sync() {
  if (!(await refreshActivity())) return false;
  await loadDemands({ force: true });
  ring();
  return true;
}

async function beat() {
  if (!bot.linked) return;
  beats++;
  const every = !bot.online ? OFFLINE : document.hidden ? SLOW : 1;
  if (beats % every) return;
  if (await sync()) return;
  ring();
  if (beats % SAFETY === 0 && !document.hidden) loadDemands({ force: true });
}

export const testNotice = () => app.notice.show({ id: TEST, title: 'O aviso chega assim', body: 'Quem fez, o que marcou e em qual demanda.', sound: choice().som });

export function startBell() {
  $('bell').insertAdjacentHTML('afterbegin', icon('bell', 15));
  $('bell').addEventListener('click', openBell);
  activityChanged.on(() => {
    if (lookAtPanel()) return;
    drawBell();
    draw();
  });
  addEventListener('focus', lookAtPanel);
  let ready = false;
  botState.on(() => {
    drawBell();
    draw();
    if (ready || !bot.linked || !bot.person) return;
    ready = true;
    refreshActivity().then(ring);
  });
  team.on(draw);
  app.onPulse(beat);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  app.notice.onOpen((id) => {
    if (id !== SUMMARY && id !== TEST) return openStory(findStory(id));
    if (!panel) setTimeout(openBell, AFTER_SHOW);
  });
  drawBell();
}
