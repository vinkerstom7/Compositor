import { $, dayOf, esc, plural, store } from './base.js';
import { bot, botState, why } from './bot.js';
import { sentSomething } from './compose.js';
import { coreName } from './discord.js';
import { demandsChanged } from './demandstore.js';
import { onFileClick, onFileMenu, pickAddon, rowOf, thumbs, whereOf } from './filerows.js';
import { icon } from './icons.js';
import { KINDS, isOn, kindLabel, library, libraryChanged, loadLibrary, loadTalk, markUsed, matches, searchNow, setAddon, setPlaceAddon, shelfState, startVisit, talkFiles, turnLibrary, wordsOf } from './librarystore.js';
import { currentView, go, register } from './nav.js';
import { team } from './team.js';
import { empty, fail, menu, patch, put, segment, toast } from './ui.js';

const ALL = 'tudo';
const WAITING = 'falta';
const LOOSE = 'sem';
const TALK = 'conversa';
const GROUPS = { data: 'Por data', tipo: 'Por tipo', lugar: 'Por tópico', pessoa: 'Por pessoa' };
const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'long' });
const AFTER_SEND = 1500;

let folder = store.get('arqpasta', ALL);
let kind = ALL;
let grouping = store.get('arqordem', 'data');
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
  data: periodOf,
  tipo: (e) => kindLabel(e.kind),
  lugar: (e) => whereOf(e.place) || 'Outro lugar',
  pessoa: (e) => e.who.name || 'Alguém'
};

function foldersOf(files) {
  const addons = new Map();
  for (const e of files) {
    const id = e.addon ? coreName(e.addon) : LOOSE;
    const f = addons.get(id) ?? { id, label: e.addon || 'Sem addon', icon: e.addon ? 'folder' : 'folderx', count: 0, waiting: 0, at: 0 };
    f.count++;
    f.waiting += e.waiting ? 1 : 0;
    f.at = Math.max(f.at, e.at);
    addons.set(id, f);
  }
  const waiting = files.filter((e) => e.waiting).length;
  return [
    { id: ALL, label: 'Tudo', icon: 'layers', count: files.length },
    { id: WAITING, label: 'Falta colocar', icon: 'inbox', count: waiting, loud: waiting > 0 },
    ...[...addons.values()].sort((a, b) => (a.id === LOOSE) - (b.id === LOOSE) || b.at - a.at)
  ];
}

const inFolder = (e) => folder === ALL || (folder === WAITING ? e.waiting : (e.addon ? coreName(e.addon) : LOOSE) === folder);

const folderRow = (f) =>
  `<button type="button" class="row folder" role="option" aria-selected="${f.id === folder}" data-folder="${esc(f.id)}"><span class="kind">${icon(f.icon, 15)}</span><span class="rowtext"><b>${esc(f.label)}</b></span><span class="rowend">${f.waiting ? `<em class="waits" title="${plural(f.waiting, 'falta', 'faltam')} colocar no addon">${f.waiting}</em>` : ''}<small${f.loud ? ' class="loud"' : ''}>${f.count || ''}</small></span></button>`;

function drawFolders(files) {
  const all = foldersOf(files);
  if (!all.some((f) => f.id === folder)) folder = search ? folder : ALL;
  patch($('ffolders'), all.flatMap((f, i) => [...(i === 2 ? [{ key: 'addons', html: '<div class="group">Addons</div>' }] : []), { key: `f${f.id}`, html: folderRow(f) }]));
  return all.find((f) => f.id === folder);
}

function drawNote() {
  const { erro, completo, ligado } = shelfState();
  const note = !isOn() || !ligado ? '' : erro ? `<div class="note"><p>${esc(erro)}</p><button type="button" class="btn small" data-act="on">Ligar de novo</button></div>` : completo ? '' : '<div class="note digging"><p><span class="spin"></span>Trazendo os arquivos antigos</p></div>';
  put($('fnote'), note);
}

function drawPills(files) {
  const counts = Map.groupBy(files, (e) => e.kind);
  const talk = folder === ALL && !search ? shelfState().conversa : 0;
  const options = [
    { id: ALL, label: 'Tudo', count: files.length },
    ...KINDS.filter((k) => counts.has(k.id) || k.id === kind).map((k) => ({ id: k.id, label: k.label, count: counts.get(k.id)?.length })),
    ...(talk || kind === TALK ? [{ id: TALK, label: 'Do chat', count: talk }] : [])
  ];
  if (!options.some((o) => o.id === kind)) kind = ALL;
  put($('fseg'), segment('arquivos', options, kind));
}

function groupHead(name, entries, by) {
  const place = by === 'lugar' && folder === LOOSE ? entries[0].place : null;
  return `<div class="group">${esc(name)}${place ? `<button type="button" class="link" data-place="${esc(place.id)}">De qual addon é?</button>` : ''}</div>`;
}

function rowsOf(files, words) {
  const by = folder === LOOSE ? 'lugar' : kind === TALK ? 'data' : grouping;
  const groups = Map.groupBy(files, groupers[by]);
  const order = by === 'tipo' ? KINDS.map((k) => k.label).filter((l) => groups.has(l)) : [...groups.keys()];
  const addon = [ALL, WAITING].includes(folder);
  return order.flatMap((name) => [
    { key: `g${name}`, html: groupHead(name, groups.get(name), by) },
    ...groups.get(name).map((e) => ({ key: e.id, html: rowOf(e, { words, fresh: isFresh(e), addon, spot: by !== 'lugar' }) }))
  ]);
}

function nothing(files) {
  if (looking) return '<p class="none">Procurando...</p>';
  if (search && files.length) return `<p class="none">Nada com esse texto aqui.</p><button type="button" class="btn small" data-act="everywhere">Ver ${plural(files.length, 'resultado', 'resultados')} em Tudo</button>`;
  if (search) return '<p class="none">Nada com esse texto. A busca olha nome, pessoa, addon, tópico, data e o que tem dentro dos zips.</p>';
  if (folder === WAITING) return empty({ title: 'Tudo no lugar', text: 'Arquivo novo que alguém mandar aparece aqui até você marcar que já está no addon.' });
  return empty({ title: 'Nenhum arquivo ainda', text: 'Quando alguém mandar um arquivo no Discord, ele aparece aqui em até um minuto.' });
}

function drawHead(f, files) {
  const waiting = files.filter((e) => e.waiting);
  $('ftitle').textContent = kind === TALK ? 'Do chat' : (f?.label ?? 'Tudo');
  $('fcount').textContent = kind === TALK ? 'Imagens e vídeos mandados em conversa' : [plural(files.length, 'item', 'itens'), folder !== WAITING && waiting.length ? `${waiting.length} pra colocar` : ''].filter(Boolean).join(', ');
  $('fall').hidden = waiting.length < 2 || kind === TALK || folder === ALL;
  $('fall').textContent = `Marcar ${waiting.length === files.length ? 'todos' : `os ${waiting.length}`}`;
  $('fgroup').hidden = folder === LOOSE || kind === TALK;
  $('fgroup').querySelector('span').textContent = GROUPS[grouping];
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
  $('fsub').textContent = 'Tudo que a equipe mandou no Discord. Clica e vai direto pra mensagem.';
  if (closed) return;
  const words = wordsOf(search);
  const files = library().filter((e) => matches(e, words));
  const f = drawFolders(files);
  const here = files.filter(inFolder);
  drawPills(here);
  drawNote();
  shown = kind === TALK ? talkFiles() : here.filter((e) => kind === ALL || e.kind === kind);
  drawHead(f, shown);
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
  store.set('arqpasta', folder);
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

async function markAll() {
  const waiting = shown.filter((e) => e.waiting);
  const ids = waiting.flatMap((e) => e.ids);
  const res = await markUsed(ids, true);
  if (!res.ok) return fail(res.error);
  toast(`${plural(waiting.length, 'arquivo marcado', 'arquivos marcados')} como no addon.`, { ms: 8000, actions: [{ label: 'Desfazer', run: async () => { const back = await markUsed(ids, false); if (!back.ok) fail(back.error); } }] });
}

async function refresh(button) {
  button.disabled = true;
  const res = await searchNow();
  button.disabled = false;
  if (!res.ok) return fail(why(res));
  toast('Lista em dia com o Discord.', { ms: 2500 });
}

const actions = {
  bot: () => go('ajustes', { section: 'bot' }),
  on: turnOn,
  everywhere: () => pickFolder(ALL),
  back: () => $('view-arquivos').classList.remove('open'),
  all: markAll,
  refresh,
  group: (anchor) => menu(anchor, Object.entries(GROUPS).map(([id, label]) => ({ label, icon: id === grouping ? 'check' : 'sort', run: () => { grouping = id; store.set('arqordem', id); draw(); } })))
};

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
  $('fgroup').innerHTML = `${icon('sort', 14)}<span></span>`;
  $('frefresh').innerHTML = icon('refresh', 14);
  $('fback').innerHTML = icon('back');
  paintThumbs = thumbs($('frows'));
  view.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) return actions[act.dataset.act]?.(act);
    const pick = e.target.closest('[data-folder]');
    if (pick) return pickFolder(pick.dataset.folder);
    const seg = e.target.closest('[data-seg]');
    if (seg) return pickKind(seg.dataset.id);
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
      if (text !== undefined) {
        search = text;
        $('ffind').value = text;
        folder = ALL;
        kind = ALL;
      }
      if (!same) isFresh = startVisit();
      draw();
      loadLibrary();
    },
    leave: startVisit
  });
}
