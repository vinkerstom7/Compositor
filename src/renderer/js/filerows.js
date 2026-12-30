import { ago, app, copy, esc, plain, plural, whenOf } from './base.js';
import { ask, why } from './bot.js';
import { sizeLabel } from './files.js';
import { icon } from './icons.js';
import { addonNames, expired, goesIn, hideFiles, kindBy, kindLabel, loadLibrary, markUsed, renewLinks, setAddon } from './librarystore.js';
import { go } from './nav.js';
import { fail, menu, picker, toast } from './ui.js';

const THUMB = 120;
const LOADERS = 5;
const HITS = 4;
const opened = new Set();
const pictures = new Map();
const queue = [];
let busy = 0;

export const whereOf = ({ channel, topic }) => [channel && `#${channel}`, topic && `em ${topic}`].filter(Boolean).join(', ');
const spotOf = (e, { addon, spot = true }) => [addon ? e.addon : '', spot ? e.place.topic || (e.place.channel && `#${e.place.channel}`) : ''].filter(Boolean).join(', ');
const aboutOf = (e, options) => [['span', spotOf(e, options)], ['q', e.note]].map(([tag, text]) => (text ? `<${tag}>${marked(text, options.words)}</${tag}>` : '')).join('');

export function marked(text, words = []) {
  const flat = plain(text);
  if (!words.length || flat.length !== text.length) return esc(text);
  const lit = new Uint8Array(text.length);
  for (const w of words) for (let at = flat.indexOf(w); at >= 0; at = flat.indexOf(w, at + w.length)) lit.fill(1, at, at + w.length);
  let out = '';
  for (let i = 0; i < text.length; ) {
    let end = i;
    while (end < text.length && lit[end] === lit[i]) end++;
    const piece = esc(text.slice(i, end));
    out += lit[i] ? `<mark>${piece}</mark>` : piece;
    i = end;
  }
  return out;
}

const listed = (names, words) => `<ul class="insides">${names.map((n) => `<li>${marked(n, words)}</li>`).join('')}</ul>`;

function insideOf(e, words) {
  if (!e.inside?.names.length) return '';
  const { names, total } = e.inside;
  if (opened.has(`${e.id}|inside`)) return listed(names, words) + (total > names.length ? `<p class="restof">e mais ${total - names.length}</p>` : '');
  const hits = words.length ? names.filter((n) => words.some((w) => plain(n).includes(w))) : [];
  return hits.length ? listed(hits.slice(0, HITS), words) + (hits.length > HITS ? `<p class="restof">e mais ${hits.length - HITS} com esse nome</p>` : '') : '';
}

const olderRow = (e) =>
  `<button type="button" class="olderrow" data-link="${esc(e.link)}" title="Abrir no Discord"><b>${esc(e.name)}</b><small>${esc([e.who.name, whenOf(e.at)].join(', '))}</small><small>${sizeLabel(e.size)}</small></button>`;

const pill = (e, what, label) => `<button type="button" class="tagpill" data-more="${what}" aria-expanded="${opened.has(`${e.id}|${what}`)}">${label}</button>`;

function fileRow(e, options) {
  const { words, fresh } = options;
  const tick = goesIn(e)
    ? `<button type="button" class="tick" role="checkbox" data-do="use" aria-checked="${!!e.used}" aria-label="${esc(e.name)} já está no addon" title="${e.used ? `No addon, marcado por ${esc(e.used.nome)} ${ago(e.used.em)}` : 'Marcar que já está no addon'}">${icon('check', 11)}</button>`
    : '<span class="notick"></span>';
  const pills = [
    e.renewed ? '<em class="tagpill new">Versão nova</em>' : '',
    e.older.length ? pill(e, 'older', plural(e.older.length + 1, 'versão', 'versões')) : '',
    e.inside?.total ? pill(e, 'inside', `${e.inside.total} dentro`) : ''
  ].join('');
  const under = [opened.has(`${e.id}|older`) ? e.older.map(olderRow).join('') : '', insideOf(e, words)].join('');
  return `<div class="fitem${e.used ? ' used' : ''}" data-file="${esc(e.id)}"><div class="frow">${tick}<button type="button" class="fmain" data-link="${esc(e.link)}" title="Abrir no Discord"><span class="kind" title="${kindLabel(e.kind)}">${icon(kindBy.get(e.kind).icon, 16)}</span><span class="rowtext"><b>${fresh ? '<i class="fresh" title="Novo"></i>' : ''}${marked(e.base, words)}<i class="ext">${marked(e.ext, words)}</i></b><small title="${esc(whereOf(e.place))}">${aboutOf(e, options)}</small></span></button>${pills ? `<span class="fpills">${pills}</span>` : ''}<span class="rowend"><small>${marked(e.who.name, words)}, ${whenOf(e.at)}</small><small>${e.url ? '' : sizeLabel(e.size)}</small></span><span class="ftools"><button type="button" class="round" data-link="${esc(e.link)}" title="Abrir no Discord" aria-label="Abrir no Discord">${icon('open', 14)}</button><button type="button" class="round" data-do="get" title="${e.url ? 'Abrir o link' : 'Baixar'}" aria-label="${e.url ? 'Abrir o link' : 'Baixar'}">${icon(e.url ? 'link' : 'download', 14)}</button><button type="button" class="round" data-do="more" title="Mais" aria-label="Mais opções" aria-haspopup="menu">${icon('more', 14)}</button></span></div>${under ? `<div class="funder">${under}</div>` : ''}</div>`;
}

const titleOf = (e) => (e.shots ? plural(e.shots.length, ...(e.kind === 'video' ? ['vídeo', 'vídeos'] : ['imagem', 'imagens'])) : e.name);

function shotsRow(e, options) {
  const { words, fresh } = options;
  const cells = e.shots.map((s) => `<button type="button" class="shot" data-link="${esc(s.link)}" data-shot="${esc(s.id)}" style="--r:${Math.min(2.2, Math.max(0.6, s.ratio)).toFixed(3)}" title="${esc(s.name)}" aria-label="Abrir ${esc(s.name)} no Discord">${s.film ? icon('film', 16) : ''}</button>`).join('');
  return `<div class="fitem shots" data-file="${esc(e.id)}"><div class="shotshead"><b>${fresh ? '<i class="fresh" title="Novo"></i>' : ''}${titleOf(e)}</b><small title="${esc(whereOf(e.place))}">${aboutOf(e, options)}</small><span class="rowend"><small>${marked(e.who.name, words)}, ${whenOf(e.at)}</small></span></div><div class="shotlist">${cells}</div></div>`;
}

export const rowOf = (e, options = {}) => (e.shots ? shotsRow : fileRow)(e, { words: [], ...options });

function pump() {
  while (busy < LOADERS && queue.length) {
    const { cell, shot } = queue.shift();
    if (!cell.isConnected) continue;
    busy++;
    app.files
      .thumb(shot.src, Math.round(THUMB * shot.ratio), THUMB)
      .then((got) => {
        if (!got) return;
        pictures.set(shot.id, URL.createObjectURL(new Blob([got.data], { type: got.type })));
        paint(cell, shot.id);
      })
      .catch(() => {})
      .finally(() => { busy--; pump(); });
  }
}

function paint(cell, id) {
  const img = new Image();
  img.alt = '';
  img.src = pictures.get(id);
  cell.prepend(img);
}

export function thumbs(root) {
  const sources = new Map();
  const watch = new IntersectionObserver((seen) => {
    for (const { isIntersecting, target } of seen) {
      if (!isIntersecting) continue;
      watch.unobserve(target);
      const shot = sources.get(target.dataset.shot);
      if (shot) queue.push({ cell: target, shot });
    }
    pump();
  }, { root, rootMargin: '240px' });
  return (entries) => {
    sources.clear();
    for (const s of entries.flatMap((e) => e.shots ?? [])) sources.set(s.id, s);
    for (const cell of root.querySelectorAll('.shot:not([data-asked])')) {
      const id = cell.dataset.shot;
      const ready = pictures.has(id);
      if (!ready && expired(sources.get(id)?.src)) {
        renewLinks();
        continue;
      }
      cell.dataset.asked = '';
      if (ready) paint(cell, id);
      else watch.observe(cell);
    }
  };
}

async function download({ id, name, url }) {
  if (url) return window.open(url);
  toast(`Baixando ${name}...`, { ms: 0 });
  const res = await ask('GET', `arquivos/${id}`);
  if (!res.ok) return fail(why(res));
  if (!res.data.existe) {
    loadLibrary();
    return fail('Esse arquivo foi apagado do Discord. Tirei da lista.');
  }
  const got = await app.files.save(res.data.url, name).catch(() => null);
  if (!got?.ok) return fail('Não consegui baixar. Abre no Discord e baixa por lá.');
  toast(`${got.name} está em Downloads.`, { ms: 9000, actions: [{ label: 'Mostrar na pasta', run: () => app.files.reveal(got.path) }] });
}

export async function useFile(e, on = !e.used) {
  const res = await markUsed(e.ids, on);
  if (!res.ok) return fail(res.error);
  if (on) toast(`${e.name} marcado como no addon.`, { actions: [{ label: 'Desfazer', run: () => useFile(e, false) }] });
}

export function pickAddon(anchor, current, onPick) {
  picker(anchor, {
    placeholder: 'Nome do addon',
    width: 270,
    items: [...[...addonNames().values()].map((label) => ({ label, icon: 'folder', on: label === current })), { label: 'Sem addon', icon: 'folderx', none: true, on: !current }],
    onPick: (item) => onPick(item.none ? '' : item.label),
    onText: (text) => onPick(text.trim().slice(0, 60))
  });
}

async function moveTo(e, addon) {
  const res = await setAddon(e.ids, addon);
  if (!res.ok) fail(res.error);
  else toast(addon ? `${titleOf(e)} agora em ${addon}.` : `Tirei o addon de ${titleOf(e)}.`, { ms: 3000 });
}

async function hide(e) {
  const res = await hideFiles(e.ids, true);
  if (!res.ok) return fail(res.error);
  toast(`Tirei ${titleOf(e)} da lista. No Discord continua lá.`, { ms: 8000, actions: [{ label: 'Desfazer', run: async () => { const back = await hideFiles(e.ids, false); if (!back.ok) fail(back.error); } }] });
}

const linkCopied = async (link) => toast((await copy(link)) ? 'Link copiado.' : 'Não deu pra copiar.', { ms: 2500 });

function fileMenu(anchor, e) {
  menu(anchor, [
    { label: 'Abrir no Discord', icon: 'open', run: () => app.openDiscord(e.link) },
    { label: e.url ? 'Abrir o link' : 'Baixar', icon: e.url ? 'link' : 'download', run: () => download(e) },
    { label: 'Copiar o link da mensagem', icon: 'copy', run: () => linkCopied(e.link) },
    ...(e.demand ? [{ label: 'Ver a demanda', icon: 'tasks', run: () => go('demandas', { id: e.demand }) }] : []),
    { label: 'Mudar o addon', icon: 'folder', run: () => pickAddon(anchor, e.addon, (addon) => moveTo(e, addon)) },
    {},
    { label: 'Tirar da lista', icon: 'trash', danger: true, run: () => hide(e) }
  ]);
}

export function onFileClick(event, find, redraw) {
  const node = event.target.closest('[data-file]');
  const e = node && find(node.dataset.file);
  if (!e) return false;
  const more = event.target.closest('[data-more]');
  if (more) {
    const key = `${e.id}|${more.dataset.more}`;
    if (!opened.delete(key)) opened.add(key);
    redraw();
    document.querySelector(`[data-file="${CSS.escape(e.id)}"] [data-more="${more.dataset.more}"]`)?.focus();
    return true;
  }
  const act = event.target.closest('[data-do]');
  if (act) {
    ({ use: () => useFile(e), get: () => download(e), more: () => fileMenu(act, e) })[act.dataset.do]();
    return true;
  }
  const link = event.target.closest('[data-link]');
  if (link) app.openDiscord(link.dataset.link);
  return !!link;
}

export function onFileMenu(event, find) {
  const node = event.target.closest('[data-file]');
  const e = node && find(node.dataset.file);
  if (!e) return;
  const cell = event.target.closest('[data-shot]');
  if (e.shots && !cell) return;
  event.preventDefault();
  if (!cell) return fileMenu(node.querySelector('[data-do=more]'), e);
  const shot = e.shots.find((s) => s.id === cell.dataset.shot);
  fileMenu(cell, { ...e, ...shot, ids: [shot.id], shots: null });
}
