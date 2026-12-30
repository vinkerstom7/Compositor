import { $, dayOf, esc, plural, store } from './base.js';
import { bot, botState, why } from './bot.js';
import { sentSomething } from './compose.js';
import { coreName } from './discord.js';
import { demandsChanged } from './demandstore.js';
import { onFileClick, onFileMenu, pickAddon, rowOf, thumbs, whereOf } from './filerows.js';
import { arrive, lookAt } from './focus.js';
import { icon } from './icons.js';
import { KINDS, isOn, kindLabel, library, libraryChanged, loadLibrary, loadTalk, markUsed, matches, searchNow, setAddon, setPlaceAddon, shelfState, startVisit, talkFiles, turnLibrary, wordsOf } from './librarystore.js';
import { currentView, go, register } from './nav.js';
import { team } from './team.js';
import { empty, fail, foldButton, menu, patch, picker, put, toast } from './ui.js';

const ALL = 'tudo';
const WAITING = 'falta';
const LOOSE = 'sem';
const TALK = 'conversa';
const ORDERS = { addon: 'Por addon', data: 'Por data', tipo: 'Por tipo', lugar: 'Por tópico', pessoa: 'Por pessoa' };
const NOT_IN = 'Falta colocar no addon';
const NO_ADDON = 'Sem addon';
const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'long' });
const AFTER_SEND = 1500;

let folder = store.get('arqpasta', '');
let kind = ALL;
const orders = { [WAITING]: 'addon', [ALL]: 'data', um: 'data', ...store.get('arqordens', {}) };
let showUsed = null;
let search = '';
let isFresh = () => false;
let shown = [];
let paintThumbs = null;
let looking = false;

const upper = (text) => text[0].toUpperCase() + text.slice(1);
const dayAgo = (n) => dayOf(new Date(Date.now() - n * 864e5));

function periodOf({ day }) {
  if (day >= dayAgo(0)) return 'Hoje';
  if (day === dayAgo(1)) return 'Ontem';
  if (day > dayAgo(7)) return 'Últimos 7 dias';
  const date = new Date(`${day}T12:00:00`);
  const year = date.getFullYear();
  return `${upper(MONTH.format(date))}${year === new Date().getFullYear() ? '' : ` de ${year}`}`;
}

const groupers = {
  addon: (e) => e.addon || NO_ADDON,
  data: periodOf,
  tipo: (e) => kindLabel(e.kind),
  lugar: (e) => whereOf(e.place) || 'Outro lugar',
  pessoa: (e) => e.who.name || 'Alguém'
};

function foldersOf(files) {
  const addons = new Map();
  for (const e of files) {
    const id = e.addon ? coreName(e.addon) : LOOSE;
    const f = addons.get(id) ?? { id, label: e.addon || NO_ADDON, icon: e.addon ? 'folder' : 'folderx', count: 0, waiting: 0, at: 0 };
    f.count++;
    f.waiting += e.waiting ? 1 : 0;
    f.at = Math.max(f.at, e.at);
    addons.set(id, f);
  }
  const waiting = files.filter((e) => e.waiting).length;
  return [
    { id: WAITING, label: 'Falta colocar', icon: 'inbox', count: waiting, loud: waiting > 0 },
    { id: ALL, label: 'Tudo', icon: 'layers', count: files.length },
    ...[...addons.values()].sort((a, b) => (a.id === LOOSE) - (b.id === LOOSE) || b.at - a.at)
  ];
}

const folderOf = (e) => (e.addon ? coreName(e.addon) : LOOSE);
const inFolder = (e) => folder === ALL || (folder === WAITING ? e.waiting : folderOf(e) === folder);
const scope = () => ([ALL, WAITING].includes(folder) ? folder : 'um');

function folderRow(f) {
  const count = f.loud || f.id === LOOSE || search ? f.count : 0;
  const waits = f.id === LOOSE ? 0 : f.waiting;
  return `<button type="button" class="row folder" role="option" aria-selected="${f.id === folder}" data-folder="${esc(f.id)}"><span class="kind">${icon(f.icon, 15)}</span><span class="rowtext"><b>${esc(f.label)}</b></span><span class="rowend">${waits ? `<em class="waits" title="${plural(waits, 'falta', 'faltam')} colocar no addon">${waits}</em>` : ''}${count ? `<small${f.loud ? ' class="loud"' : ''}>${count}</small>` : ''}</span></button>`;
}

function drawFolders(files) {
  const all = foldersOf(files);
  if (!folder && !files.length) return all[1];
  if (!folder || (!search && !all.some((f) => f.id === folder))) folder = all[0].count ? WAITING : ALL;
  patch($('ffolders'), all.flatMap((f, i) => [...(i === 2 ? [{ key: ':addons', html: '<div class="group">Addons</div>' }] : []), { key: f.id, html: folderRow(f) }]));
  return all.find((f) => f.id === folder);
}

function drawNote() {
  const { erro, completo, ligado } = shelfState();
  const note = !isOn() || !ligado ? '' : erro ? `<div class="note"><p>${esc(erro)}</p><button type="button" class="btn small" data-act="on">Ligar de novo</button></div>` : completo ? '' : '<div class="note digging"><p><span class="spin"></span>Trazendo os arquivos antigos</p></div>';
  put($('fnote'), note);
}

function kindsOf(files) {
  const counts = Map.groupBy(files, (e) => e.kind);
  const talk = folder === ALL && !search ? shelfState().conversa : 0;
  return [
    { id: ALL, label: 'Todos os tipos', icon: 'layers', hint: files.length },
    ...KINDS.filter((k) => counts.has(k.id) || k.id === kind).map((k) => ({ id: k.id, label: k.label, icon: k.icon, hint: counts.get(k.id)?.length ?? 0 })),
    ...(talk || kind === TALK ? [{ id: TALK, label: 'Do chat', icon: 'chat', hint: talk }] : [])
  ];
}

const orderNow = () => (folder === LOOSE ? 'lugar' : kind === TALK ? 'data' : orders[scope()]);
const markable = (name) => folder === WAITING || name === NOT_IN;

function groupHead(name, entries) {
  const { place } = entries[0];
  const act = folder === LOOSE ? `data-place="${esc(place.id)}">De qual addon é?` : markable(name) && entries.length > 1 ? `data-all="${esc(name)}">Marcar todos` : '';
  return `<div class="group">${esc(name)}${act ? `<button type="button" class="link" ${act}</button>` : ''}</div>`;
}

function groupsOf(files) {
  const by = orderNow();
  const smart = scope() === 'um' && by === 'data';
  const groups = Map.groupBy(files, smart ? (e) => (e.waiting ? NOT_IN : kindLabel(e.kind)) : groupers[by]);
  const names = smart || by === 'tipo' ? [NOT_IN, ...KINDS.map((k) => k.label)].filter((name) => groups.has(name)) : [...groups.keys()].sort((a, b) => (a === NO_ADDON) - (b === NO_ADDON));
  return names.map((name) => ({ name, entries: groups.get(name) }));
}

function rowsOf(files, words) {
  const by = orderNow();
  const row = (e) => ({ key: e.id, html: rowOf(e, { words, fresh: isFresh(e), addon: scope() !== 'um' && by !== 'addon', spot: by !== 'lugar' }) });
  const used = files.filter((e) => e.used);
  const left = files.filter((e) => !e.used);
  const open = showUsed ?? (!!search || !left.length);
  return [
    ...groupsOf(left).flatMap(({ name, entries }) => [{ key: `:${name}`, html: groupHead(name, entries) }, ...entries.map(row)]),
    ...(used.length ? [{ key: ':used', html: foldButton('used', open, 'Já no addon', used.length) }, ...(open ? used.map(row) : [])] : [])
  ];
}

function nothing(files) {
  if (looking) return '<p class="none">Procurando...</p>';
  if (search && files.length) return `<p class="none">Nada com esse texto aqui.</p><button type="button" class="btn small" data-act="everywhere">Ver ${plural(files.length, 'resultado', 'resultados')} em Tudo</button>`;
  if (search) return '<p class="none">Nada com esse texto. A busca olha nome, pessoa, addon, tópico, data e o que tem dentro dos zips.</p>';
  if (folder === WAITING) return empty({ title: 'Tudo no lugar', text: 'Arquivo novo que alguém mandar aparece aqui até você marcar que já está no addon.' });
  return empty({ title: 'Nenhum arquivo ainda', text: 'Quando alguém mandar um arquivo no Discord, ele aparece aqui em até um minuto.' });
}

function drawHead(f, kinds) {
  $('ftitle').textContent = f?.label ?? $('ftitle').textContent;
  put($('fkind'), `${esc(kinds.find((k) => k.id === kind).label)}${icon('down', 12)}`);
  $('fkind').classList.toggle('on', kind !== ALL);
  put($('fgroup'), `${ORDERS[orderNow()]}${icon('down', 12)}`);
  $('fgroup').hidden = folder === LOOSE || kind === TALK;
}

function gate() {
  if (!bot.linked) return empty({ title: 'Ache qualquer arquivo da equipe', text: 'O bot olha o Discord e anota onde está cada arquivo. Pra isso o app precisa estar ligado nele.', action: { id: 'bot', label: 'Conectar ao bot' } });
  if (!shelfState().ligado) return empty({ title: 'Ache qualquer arquivo da equipe', text: 'O bot anota nome, tipo, quem mandou e em que mensagem está cada arquivo. O arquivo continua no Discord. Pra isso ele precisa poder ler as mensagens do servidor, e vale pra equipe toda.', action: { id: 'on', label: 'Ligar' } });
  return '';
}

function draw() {
  const closed = gate();
  $('fgate').hidden = !closed;
  put($('fgate'), closed);
  for (const id of ['fsplit', 'ffindbox']) $(id).hidden = !!closed;
  if (closed) return;
  const words = wordsOf(search);
  const files = library().filter((e) => matches(e, words));
  const f = drawFolders(files);
  const here = files.filter(inFolder);
  const kinds = kindsOf(here);
  if (!kinds.some((k) => k.id === kind)) kind = ALL;
  drawNote();
  shown = kind === TALK ? talkFiles() : here.filter((e) => kind === ALL || e.kind === kind);
  drawHead(f, kinds);
  patch($('frows'), rowsOf(shown, words));
  $('frows').hidden = !shown.length;
  $('fnone').hidden = !!shown.length;
  if (!shown.length) put($('fnone'), nothing(files));
  paintThumbs(shown);
}

const redraw = () => { if (currentView() === 'arquivos') draw(); };
const find = (id) => shown.find((e) => e.id === id);

function pickFolder(id) {
  folder = id;
  kind = ALL;
  showUsed = null;
  store.set('arqpasta', folder);
  const hit = library().find((e) => e.addon && folderOf(e) === id);
  if (hit) lookAt(hit.addon, 'arquivos');
  $('view-arquivos').classList.add('open');
  draw();
  $('frows').scrollTop = 0;
}

async function pickKind(id) {
  kind = id;
  looking = id === TALK;
  draw();
  $('frows').scrollTop = 0;
  if (!looking) return;
  const res = await loadTalk();
  looking = false;
  if (!res.ok) fail(why(res));
  redraw();
}

async function turnOn(button) {
  button.disabled = true;
  button.textContent = 'Ligando...';
  const res = await turnLibrary(true);
  if (!res.ok) fail(why(res));
  draw();
}

async function markAll(name) {
  const waiting = groupsOf(shown.filter((e) => !e.used)).find((g) => g.name === name)?.entries.filter((e) => e.waiting) ?? [];
  const ids = waiting.flatMap((e) => e.ids);
  const res = await markUsed(ids, true);
  if (!res.ok) return fail(res.error);
  toast(`${plural(waiting.length, 'arquivo marcado', 'arquivos marcados')} como no addon.`, { ms: 8000, actions: [{ label: 'Desfazer', run: async () => { const back = await markUsed(ids, false); if (!back.ok) fail(back.error); } }] });
}

async function refresh() {
  toast('Procurando...', { ms: 0 });
  const res = await searchNow();
  if (!res.ok) return fail(why(res));
  toast('Lista em dia com o Discord.', { ms: 2500 });
}

const actions = {
  bot: () => go('ajustes', { section: 'bot' }),
  on: turnOn,
  everywhere: () => pickFolder(ALL),
  back: () => $('view-arquivos').classList.remove('open'),
  used: () => { showUsed = !(showUsed ?? (!!search || shown.every((e) => e.used))); draw(); $('frows').querySelector('.fold').focus(); },
  kind: (anchor) => picker(anchor, { items: kindsOf(library().filter((e) => matches(e, wordsOf(search)) && inFolder(e))).map((k) => ({ ...k, on: k.id === kind })), width: 210, onPick: (k) => pickKind(k.id) }),
  group: (anchor) =>
    menu(anchor, [
      ...Object.entries(ORDERS).filter(([id]) => id !== 'addon' || scope() !== 'um').map(([id, label]) => ({ label, icon: 'sort', on: id === orderNow(), run: () => setOrder(id) })),
      {},
      { label: 'Procurar arquivo novo agora', icon: 'refresh', run: refresh }
    ])
};

function setOrder(id) {
  orders[scope()] = id;
  store.set('arqordens', orders);
  draw();
}

function pickPlace(anchor) {
  const here = shown.filter((e) => e.place.id === anchor.dataset.place);
  const { place } = here[0];
  const ids = here.flatMap((e) => e.ids);
  const assign = (addon) => (place.topic ? setPlaceAddon(place.id, addon) : setAddon(ids, addon));
  pickAddon(anchor, '', async (addon) => {
    if (!addon) return;
    const res = await assign(addon);
    if (!res.ok) return fail(res.error);
    const said = place.topic ? `Tudo de ${place.topic} agora é do ${addon}, até o que chegar depois.` : `${plural(here.length, 'item foi', 'itens foram')} pra ${addon}.`;
    toast(said, { ms: 9000, actions: [{ label: 'Desfazer', run: () => assign(null) }] });
  });
}

export function startLibrary() {
  const view = $('view-arquivos');
  $('fback').innerHTML = icon('back');
  paintThumbs = thumbs($('frows'));
  view.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) return actions[act.dataset.act]?.(act);
    const pick = e.target.closest('[data-folder]');
    if (pick) return pickFolder(pick.dataset.folder);
    const all = e.target.closest('[data-all]');
    if (all) return markAll(all.dataset.all);
    const place = e.target.closest('[data-place]');
    if (place) return pickPlace(place);
    onFileClick(e, find, draw);
  });
  view.addEventListener('contextmenu', (e) => onFileMenu(e, find));
  view.addEventListener('input', (e) => {
    if (e.target.id !== 'ffind') return;
    search = e.target.value.trim();
    if (search && kind === TALK) kind = ALL;
    draw();
  });
  view.addEventListener('keydown', (e) => {
    const row = e.target.closest('.fmain,.folder');
    if (!row || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const all = [...view.querySelectorAll(row.matches('.folder') ? '.folder' : '.fmain')];
    all[all.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  });
  for (const source of [libraryChanged, demandsChanged, team, botState]) source.on(redraw);
  sentSomething.on(() => setTimeout(loadLibrary, AFTER_SEND));
  register('arquivos', {
    enter: ({ find: text } = {}, same) => {
      const addon = arrive('arquivos');
      if (text !== undefined) {
        search = text;
        $('ffind').value = text;
        folder = ALL;
        kind = ALL;
      } else if (addon && library().some((e) => folderOf(e) === coreName(addon))) {
        folder = coreName(addon);
        kind = ALL;
        showUsed = null;
      }
      if (!same) isFresh = startVisit();
      draw();
      loadLibrary();
    },
    leave: startVisit
  });
}
