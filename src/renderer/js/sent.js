import { $, ago, app, clockOf, copy, dayFull, dayOf, esc, plain, plural, sleep, store, whenOf } from './base.js';
import { ask, bot, botState, why } from './bot.js';
import { openDraft, sentSomething } from './compose.js';
import { allDemands, findDemand, topicOf } from './demandstore.js';
import { channelLink, coreName, deleteMessage, editMessage, isForum, saveSent, sent } from './discord.js';
import { arrive, lookAt } from './focus.js';
import { icon } from './icons.js';
import { addonNames, addonsIn, placeAddon } from './librarystore.js';
import { currentView, go, register } from './nav.js';
import { message } from './preview.js';
import { getServer } from './team.js';
import { templateOf } from './templates.js';
import { MAX_LENGTH, firstLine, toHtml } from './text.js';
import { confirmBox, empty, fail, grow, menu, put, segment, toast } from './ui.js';

let tab = 'enviadas';
let search = '';
let openKey = '';
let first = '';
let editing = false;
let wanted = null;
let remote = [];
let more = false;
let loading = null;
let loadedAt = 0;

const channelName = (id) => getServer()?.canais.find((c) => c.id === id)?.nome ?? '';

const fromBot = (r) => ({
  key: `b${r.id}`,
  via: 'bot',
  channel: channelName(r.pai) || channelName(r.canal) || r.onde,
  topic: channelName(r.canal) ? '' : r.canal,
  title: channelName(r.canal) ? '' : r.onde,
  opened: r.canal === r.id,
  template: r.modelo,
  who: r.por,
  at: r.criada,
  edited: r.editada,
  parts: [{ id: r.id, text: r.texto }],
  files: r.arquivos ?? [],
  link: r.link
});

const fromHook = (r) => ({ ...r, key: `w${r.id}` });
const list = () => [...sent.map(fromHook), ...(bot.linked ? remote : [])].sort((a, b) => b.at - a.at);
const drafts = () => store.get('rascunhos', []);
const find = (key) => list().find((r) => r.key === key);

async function fetchPage(append) {
  const last = append ? remote[remote.length - 1]?.at : 0;
  const res = await ask('GET', `enviadas${last ? `?antes=${last}` : ''}`);
  if (!res.ok) return;
  loadedAt = Date.now();
  const page = res.data.enviadas.map(fromBot);
  remote = append ? [...remote, ...page.filter((p) => !remote.some((r) => r.key === p.key))] : page;
  more = page.length === 50;
  if (currentView() !== 'enviadas') return;
  drawList();
  if (!openKey) drawDetail();
}

async function load(append = false) {
  if (!bot.linked) return;
  loading ??= fetchPage(append).finally(() => { loading = null; });
  await loading;
}

export async function recentSent(limit = 2500) {
  if (bot.linked && bot.online && Date.now() - loadedAt > 30000) await Promise.race([load(), sleep(limit)]);
  return list().filter((r) => !r.demand);
}

const heading = (r) => (r.opened ? r.title : '') || firstLine(r.parts[0]?.text || '', 70) || (r.files?.length ? r.files.join(', ') : 'Sem texto');
const dayName = (at) => {
  const day = dayOf(new Date(at * 1000));
  const now = dayOf(new Date());
  const before = dayOf(new Date(Date.now() - 864e5));
  return day === now ? 'Hoje' : day === before ? 'Ontem' : dayFull(day);
};

function addonOf(r, names = addonNames()) {
  const demand = r.demand ? findDemand(r.demand) : r.topic && allDemands().find((d) => topicOf(d) === r.topic);
  const told = r.fields?.addon || demand?.addon || placeAddon(r.topic);
  if (told) return names.get(coreName(told)) ?? told;
  const [inTitle] = addonsIn(r.title || '', names);
  const inText = addonsIn(r.parts.map((p) => p.text).join(' '), names);
  const alone = inText.filter((x) => !inText.some((y) => y !== x && y.includes(x)));
  return names.get(inTitle ?? (alone.length === 1 ? alone[0] : '')) ?? '';
}

function byAddon(list) {
  const names = addonNames();
  const groups = Map.groupBy(list, (r) => addonOf(r, names));
  const place = (name) => (!name ? 2 : coreName(name) === first ? 0 : 1);
  return [...groups].sort(([a], [b]) => place(a) - place(b));
}

function rowFor(r) {
  const where = `#${r.channel}${r.topic && !r.opened && r.title ? `, em ${r.title}` : ''}`;
  return `<button type="button" class="row" role="option" aria-selected="${r.key === openKey}" data-key="${esc(r.key)}"><span class="kind">${icon(isForum(r.channel) ? 'forum' : 'hash', 15)}</span><span class="rowtext"><b>${esc(heading(r))}</b><small>${esc([where, r.who].filter(Boolean).join(', '))}</small></span><span class="rowend"><small>${whenOf(r.at)}</small>${r.edited ? '<small>editada</small>' : ''}</span></button>`;
}

const draftRow = (d) =>
  `<div class="row draft" data-draft="${d.id}"><button type="button" class="rowmain" data-use="${d.id}"><span class="rowtext"><b>${esc(d.title)}</b><small>${esc(templateOf(d.tpl)?.label ?? '')}, ${ago(d.at)}</small></span></button><button type="button" class="round" data-dropdraft="${d.id}" title="Apagar rascunho" aria-label="Apagar rascunho">${icon('trash', 14)}</button></div>`;

function drawList() {
  const all = list();
  const kept = drafts();
  put($('sseg'), segment('enviadas', [{ id: 'enviadas', label: 'Enviadas', count: all.length }, { id: 'rascunhos', label: 'Rascunhos', count: kept.length }], tab));
  const text = plain(search);
  const box = $('srows');
  if (tab === 'rascunhos') {
    const shown = kept.filter((d) => !text || plain(d.title).includes(text));
    box.innerHTML = shown.map(draftRow).join('') || `<p class="none">${text ? 'Nada com esse texto.' : 'Guarda um rascunho no Escrever e ele fica aqui.'}</p>`;
    return;
  }
  const shown = all.filter((r) => !text || plain([r.channel, r.title, r.who, ...r.parts.map((p) => p.text)].join(' ')).includes(text));
  box.innerHTML =
    byAddon(shown)
      .map(([name, messages]) => `<div class="group">${esc(name || 'Sem addon')}</div>${messages.map(rowFor).join('')}`)
      .join('') + (more && !text ? '<button type="button" class="link" data-act="more">Carregar mais antigas</button>' : '');
  if (!shown.length)
    box.innerHTML = text
      ? '<p class="none">Nada com esse texto.</p>'
      : empty({ title: 'Nada por aqui ainda', text: 'O que você mandar pelo app fica guardado aqui, pra editar ou apagar quando quiser.', action: { id: 'write', label: 'Escrever' } });
}

const nameOnDiscord = (r) => (r.via === 'bot' ? 'Gambiarra' : `Gambiarra${r.who ? ` · ${r.who}` : ''}`);

function drawDetail() {
  const box = $('sdetail');
  const r = tab === 'enviadas' ? find(openKey) : null;
  $('view-enviadas').classList.toggle('open', !!r);
  if (!r) {
    box.innerHTML = tab === 'enviadas' && list().length ? '<div class="empty quiet"><p>Escolhe uma mensagem na lista.</p></div>' : '';
    return;
  }
  const demand = r.demand && findDemand(r.demand);
  const when = `${dayName(r.at)} às ${clockOf(r.at)}`;
  const text = (p, i) =>
    editing
      ? `<label class="editpart"><textarea data-part="${i}" maxlength="${MAX_LENGTH}" aria-label="Texto da mensagem">${esc(wanted?.[i] ?? p.text)}</textarea><small></small></label>`
      : message(nameOnDiscord(r), p.text ? toHtml(p.text) : '<p class="ghost">Só arquivo, sem texto.</p>', when);
  box.innerHTML = `
    <section class="discord solo">
      <header class="dhead"><button type="button" class="round back" data-act="back" aria-label="Voltar pra lista">${icon('back')}</button><span class="chan">${icon(isForum(r.channel) ? 'forum' : 'hash', 17)}<b>${esc(r.channel)}</b></span><span class="space"></span>${r.link ? `<button type="button" class="round" data-act="open" title="Abrir no Discord" aria-label="Abrir no Discord">${icon('open', 17)}</button>` : ''}<button type="button" class="round" data-act="menu" title="Mais" aria-label="Mais opções" aria-haspopup="menu">${icon('more', 15)}</button></header>
      <div class="dbody">${r.title ? `<h2 class="dtitle">${esc(r.title)}</h2>` : ''}${r.parts.map(text).join('')}${r.files?.length ? `<p class="ghost apart">${plural(r.files.length, 'arquivo foi', 'arquivos foram')} junto: ${esc(r.files.join(', '))}</p>` : ''}</div>
    </section>
    <div class="sendrow">${
      editing
        ? '<button type="button" class="btn main" data-act="save">Salvar no Discord</button><button type="button" class="btn" data-act="cancel">Cancelar</button>'
        : demand
          ? '<button type="button" class="btn main" data-act="demand">Abrir em Demandas</button>'
          : `<button type="button" class="btn main" data-act="edit">${icon('write', 15)}Editar</button><button type="button" class="btn" data-act="reuse">${icon('again', 15)}Usar de novo</button><button type="button" class="btn" data-act="drop">${icon('trash', 14)}Apagar</button>`
    }</div>`;
  box.querySelectorAll('textarea').forEach((x) => { grow(x, 2000); count(x); });
  if (editing) box.querySelector('textarea')?.focus();
}

const count = (x) => { x.parentElement.querySelector('small').textContent = `${x.value.length}/${MAX_LENGTH}`; };

function show(key, texts = null) {
  openKey = key;
  editing = !!texts;
  wanted = texts;
  drawList();
  drawDetail();
}

const typed = () => [...$('sdetail').querySelectorAll('[data-part]')].map((x) => x.value.trim());

async function leaveText() {
  const r = editing && find(openKey);
  if (!r || typed().every((text, i) => text === r.parts[i].text.trim())) return true;
  const answer = await confirmBox({ title: 'Salvar as mudanças?', text: 'Você mudou essa mensagem e ainda não salvou no Discord.', options: [{ value: 'save', label: 'Salvar' }, { value: 'drop', label: 'Descartar' }] });
  return answer === 'drop' || (answer === 'save' && save($('sdetail').querySelector('[data-act=save]')));
}

async function save(button) {
  const r = find(openKey);
  const next = typed();
  if (next.some((t, i) => !t && r.parts[i].text)) {
    fail('A mensagem não pode ficar vazia. Pra tirar do Discord, usa Apagar.');
    return false;
  }
  button.disabled = true;
  button.textContent = 'Salvando...';
  const source = r.via === 'hook' ? sent.find((x) => x.id === r.id) : r;
  for (const [i, text] of next.entries()) {
    const part = source.parts[i];
    if (part.text === text) continue;
    const res = r.via === 'hook' ? await editMessage(r.channel, part.id, r.topic, text) : await ask('PATCH', `enviadas/${part.id}`, { texto: text });
    if (!res.ok) {
      button.disabled = false;
      button.textContent = 'Salvar no Discord';
      fail(res.error || why(res));
      return false;
    }
    part.text = text;
    source.edited = true;
  }
  if (r.via === 'hook') saveSent();
  show(openKey);
  toast('Mensagem mudada no Discord.', { ms: 3000 });
  return true;
}

function lossOf(r) {
  if (!(r.opened && isForum(r.channel))) return r.parts.length > 1 ? `As ${r.parts.length} mensagens saem do Discord.` : 'Ela sai do Discord pra todo mundo.';
  if (allDemands().some((d) => topicOf(d) === r.topic)) return 'A mensagem sai do Discord. O tópico fica, porque tem checklist nele.';
  return r.via === 'bot' ? 'O tópico inteiro sai do Discord, com a conversa dentro.' : 'A mensagem sai do Discord, mas o tópico fica lá vazio: webhook não apaga tópico.';
}

export async function askDrop(key) {
  const r = find(key);
  if (!r) return false;
  const text = lossOf(r);
  if (!(await confirmBox({ title: 'Apagar essa mensagem?', text, options: [{ value: 'yes', label: 'Apagar' }], danger: true }))) return false;
  if (r.via === 'bot') {
    const res = await ask('DELETE', `enviadas/${r.parts[0].id}`);
    if (!res.ok && res.code !== 404) {
      fail(why(res));
      return false;
    }
    remote = remote.filter((x) => x.key !== key);
  } else {
    for (const p of [...r.parts]) {
      const res = await deleteMessage(r.channel, p.id, r.topic);
      if (!res.ok) {
        fail(res.error);
        return false;
      }
    }
    sent.splice(sent.findIndex((x) => x.id === r.id), 1);
    saveSent();
  }
  if (openKey === key) show('');
  else drawList();
  toast('Apagada do Discord.', /vazio/.test(text) && r.link ? { ms: 9000, actions: [{ label: 'Abrir o tópico', run: () => app.openDiscord(r.link) }] } : { ms: 3000 });
  return true;
}

const drop = () => askDrop(openKey);

function reuse() {
  const r = find(openKey);
  if (r.fields && templateOf(r.template)) return openDraft(r.template, r.fields);
  openDraft('livre', { texto: r.parts.map((p) => p.text).join('\n\n'), _canal: r.channel });
}

const actions = {
  more: () => load(true),
  write: () => go('escrever'),
  back: async () => { if (await leaveText()) show(''); },
  open: () => app.openDiscord(find(openKey).link),
  menu: (anchor) => {
    const r = find(openKey);
    menu(anchor, [
      { label: 'Usar de novo', icon: 'again', run: reuse },
      { label: 'Copiar o texto', icon: 'copy', run: async () => toast((await copy(r.parts.map((p) => p.text).join('\n\n'))) ? 'Texto copiado.' : 'Não deu pra copiar.', { ms: 2500 }) },
      ...(r.link ? [{ label: 'Copiar o link', icon: 'link', run: async () => toast((await copy(r.link)) ? 'Link copiado.' : 'Não deu pra copiar.', { ms: 2500 }) }] : []),
      {},
      { label: 'Apagar', icon: 'trash', danger: true, run: drop }
    ]);
  },
  edit: () => { editing = true; drawDetail(); },
  cancel: () => show(openKey),
  demand: () => go('demandas', { id: find(openKey).demand }),
  save,
  reuse,
  drop
};

export function startSent() {
  const view = $('view-enviadas');
  view.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]');
    if (act) return actions[act.dataset.act]?.(act);
    const seg = e.target.closest('[data-seg]');
    if (seg) {
      if (!(await leaveText())) return;
      tab = seg.dataset.id;
      return show('');
    }
    const use = e.target.closest('[data-use]');
    if (use) {
      const all = drafts();
      const d = all.find((x) => String(x.id) === use.dataset.use);
      store.set('rascunhos', all.filter((x) => x !== d));
      return openDraft(d.tpl, d.draft, d.raw ?? null);
    }
    const gone = e.target.closest('[data-dropdraft]');
    if (gone) {
      const all = drafts();
      store.set('rascunhos', all.filter((x) => String(x.id) !== gone.dataset.dropdraft));
      drawList();
      return toast('Rascunho apagado.', { actions: [{ label: 'Desfazer', run: () => { store.set('rascunhos', all); drawList(); } }] });
    }
    const row = e.target.closest('.row[data-key]');
    if (!row || row.dataset.key === openKey || !(await leaveText())) return;
    show(row.dataset.key);
    lookAt(addonOf(find(openKey)), 'enviadas');
  });
  view.addEventListener('input', (e) => {
    if (e.target.id === 'sfind') {
      search = e.target.value;
      return drawList();
    }
    if (e.target.dataset.part) {
      grow(e.target, 2000);
      count(e.target);
    }
  });
  view.addEventListener('keydown', (e) => {
    if (e.target.matches('.row') && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      let next = e.target;
      do next = e.key === 'ArrowDown' ? next.nextElementSibling : next.previousElementSibling;
      while (next && !next.matches('.row'));
      next?.focus();
    }
    if (editing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      save(view.querySelector('[data-act=save]'));
    }
  });
  sentSomething.on(() => load());
  botState.on(() => { if (currentView() === 'enviadas') { drawList(); if (bot.online && !remote.length) load(); } });
  register('enviadas', {
    enter: async ({ tab: want, message: id, texts }) => {
      first = coreName(arrive('enviadas')) || first;
      const byId = () => (id ? list().find((r) => r.parts.some((p) => p.id === id)) : null);
      if (!want && !id && editing) return drawList();
      if (!(await leaveText())) return;
      if (want) tab = want;
      if (id) tab = 'enviadas';
      const hit = byId();
      show(hit ? hit.key : openKey, hit && texts);
      await load();
      const late = hit ? null : byId();
      if (late) show(late.key, texts);
    }
  });
}
export { channelLink };
