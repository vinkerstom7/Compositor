import { $, app, copy, dayShort, debounce, emitter, esc, plain, plural, store, today } from './base.js';
import { bot, botState } from './bot.js';
import { applyEdit, demandName, quoted } from './demandai.js';
import { MAX_ITEMS, channelOf, createDemand, demandsChanged, doneOn, inThread, knownAddons, openDemandsOf, topicOf } from './demandstore.js';
import { channelGroups, deleteMessage, destination, findTopic, isForum, knownTopics, loadTopics, publish, sameName, saveSent, sent } from './discord.js';
import { addFiles, fileList, files, filesChanged, payload, removeFiles, takeFiles } from './files.js';
import { icon } from './icons.js';
import { currentView, go, register } from './nav.js';
import { canPaste, openChannel, pasteMessage, pastePost } from './paste.js';
import { demandBox, message } from './preview.js';
import { allPeople, allRoles, areaRole, keyOf, mention, nameOf, people, roleId, signature, team } from './team.js';
import { demandFrom, templateOf, templates } from './templates.js';
import { MAX_LENGTH, firstLine, fixText, linesOf, split, toHtml } from './text.js';
import { closePop, confirmBox, fail, grow, menu, picker, put, spark, toast } from './ui.js';

const DEMAND = 'dem';
const posts = templates.filter((t) => t.id !== DEMAND);
const homeOf = (id) => (id === DEMAND ? 'demandas' : 'escrever');

const drafts = store.get('drafts', {});
const edited = new Map();
const unfolded = new Set();
const folds = store.get('mais', {});
let post = posts.some((t) => t.id === store.get('tpl', '')) ? store.get('tpl', '') : 'daily';
let current = post;
let parked = [];
let editing = false;
let busy = false;
let detected = '';
let touched = new Set();
let undoClear = null;
let drawnDay = '';
let sending = null;

export const sentSomething = emitter();
export const postDone = emitter();
export const settled = () => sending ?? Promise.resolve();
const save = debounce(() => store.set('drafts', drafts), 250);
export const flushDrafts = () => store.set('drafts', drafts);

function upgrade() {
  if (drafts.livre?.titulo) drafts.livre._titulo = drafts.livre.titulo;
  delete drafts.livre?.titulo;
  if (drafts.dem?.resp) drafts.dem.responsaveis = [keyOf(drafts.dem.resp)];
  delete drafts.dem?.resp;
  for (const id of ['log', 'qareg']) {
    if (!drafts[id]) continue;
    if (drafts[id].post) drafts[id].topico = drafts[id].post;
    delete drafts[id].post;
    delete drafts[id].modo;
  }
}
upgrade();

const template = () => templateOf(current);
const rawOf = (id = current) => edited.get(id) ?? null;
const setRaw = (text, id = current) => (text === null ? edited.delete(id) : edited.set(id, text));

function values(id = current) {
  const v = (drafts[id] ??= {});
  const old = v._dia;
  const stale = old !== today() && (blank(id) || (id === DEMAND && old !== undefined));
  for (const f of templateOf(id).fields) {
    if (f.initial && (v[f.key] === undefined || (stale && (old === undefined || v[f.key] === old)))) v[f.key] = f.initial();
    if (v[f.key] === undefined && f.type === 'select') v[f.key] = f.options[0];
  }
  if (stale || old === undefined) v._dia = today();
  return v;
}

const blank = (id) => {
  const v = drafts[id];
  if (!v) return true;
  const { fields } = templateOf(id);
  return !Object.entries(v).some(([key, x]) => {
    if (x === false || ['_canal', '_calado', '_addon', '_dia'].includes(key) || (key === 'addon' && x === v._addon)) return false;
    const f = fields.find((y) => y.key === key);
    if (f && (f.type === 'select' || f.initial)) return false;
    return Array.isArray(x) ? x.length : String(x ?? '').trim();
  });
};

const channelNow = (t, v) => v._canal || t.channel || detected || store.get('livre', '') || 'avisos';

function mentions(t, v, ctx) {
  const auto = (t.roles?.(v, ctx) ?? []).map((name) => ({ key: `r${roleId(name)}`, id: roleId(name), name: `@${name}`, auto: true })).filter((r) => r.id);
  const off = !!v._calado || !!store.get('nomention', {})[t.id];
  const added = (v._mais ?? []).map((key) => ({ key, id: key.slice(1), name: key === 'everyone' ? '@everyone' : `@${key[0] === 'r' ? (allRoles().find((r) => r.id === key.slice(1))?.name ?? 'cargo') : nameOf(key.slice(1))}` }));
  const on = [...(off ? [] : auto), ...added.filter((a) => off || !auto.some((r) => r.key === a.key))];
  return { auto, on };
}

const pingText = (m) => (m.key === 'everyone' ? '@everyone' : m.key[0] === 'r' ? `<@&${m.id}>` : mention(m.id));

function read() {
  const t = template();
  const v = values();
  const channel = channelNow(t, v);
  const to = destination(channel);
  const asked = (v.topico || '').trim();
  let topic = null;
  if (to.forum && !v._novo) topic = findTopic(channel, asked || (t.follow ? v.addon : ''));
  const lost = to.forum && !!asked && !topic;
  const ctx = { channel, reply: !!topic || lost };
  const raw = rawOf();
  const demand = t.id === DEMAND && raw === null;
  const box = demand && to.via === 'bot';
  const lines = demand ? linesOf(v.itens) : [];
  const shown = lines.length > MAX_ITEMS ? { ...v, itens: lines.slice(0, MAX_ITEMS).join('\n') } : v;
  const own = raw ?? fixText(String(t.body(shown, ctx) || '').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n').trim());
  const pings = mentions(t, v, ctx);
  const tail = raw === null && own && !box ? pings.on.map(pingText).join(' ') : '';
  const body = tail ? `${own}\n${tail}` : own;
  const opening = to.forum && !ctx.reply;
  const auto = fixText(String(t.title(v, ctx) || '').trim());
  const guess = auto || firstLine(own, 80);
  const title = opening ? (v._titulo || '').trim() || guess : '';
  const missing = t.fields.filter((f) => f.required && !String(v[f.key] || '').trim() && (!f.when || f.when(v))).map((f) => f.label);
  const parts = split(body);
  return { t, v, raw, shown, items: lines.length, channel, to, topic, lost, asked, opening, demand, box, own, body, parts, pings, title, guess, missing, tags: opening ? (t.tags?.(v) ?? []) : [] };
}

const fieldValue = (v, key) => esc(v[key] ?? '');

function control(f, v) {
  const id = `f_${f.key}`;
  const hint = f.hint ? ` placeholder="${esc(f.hint)}"` : '';
  if (f.type === 'select') return `<select id="${id}" data-key="${f.key}">${f.options.map((o) => `<option value="${esc(o)}"${o === v[f.key] ? ' selected' : ''}>${esc(o ? o[0].toUpperCase() + o.slice(1) : 'Escolher')}</option>`).join('')}</select>`;
  if (f.type === 'date') return `<input id="${id}" data-key="${f.key}" type="date" value="${fieldValue(v, f.key)}">`;
  if (f.type === 'text' || f.type === 'list') return `<textarea id="${id}" data-key="${f.key}" rows="${f.big ? 8 : 3}"${hint}>${fieldValue(v, f.key)}</textarea>`;
  if (f.type === 'people') {
    const chosen = v[f.key] ?? [];
    const list = allPeople();
    if (!list.length) return '<button type="button" class="link" data-act="team">Colocar os nomes da equipe</button>';
    return `<div class="chips" role="group" aria-label="${esc(f.label)}">${list.map((p) => `<button type="button" class="chip" aria-pressed="${chosen.includes(p.key)}" data-person="${esc(p.key)}">${esc(p.name)}</button>`).join('')}</div>`;
  }
  const known = f.known === 'addon' ? ` list="addons"` : '';
  return `<input id="${id}" data-key="${f.key}" type="text" autocomplete="off"${known} value="${fieldValue(v, f.key)}"${hint}>`;
}

const field = (f, v) => `<div class="field${f.wide ? ' wide' : ''}" data-field="${f.key}"><label for="f_${f.key}">${esc(f.label)}${f.required ? '<i title="Importante">*</i>' : ''}</label>${control(f, v)}</div>`;

const personBlock = (name, i, v) =>
  `<fieldset class="person"><legend>${esc(name)}</legend><input id="fr_${i}" data-key="fr_${esc(name)}" value="${fieldValue(v, `fr_${name}`)}" placeholder="Área do dia" aria-label="Área do dia de ${esc(name)}"><textarea id="it_${i}" data-key="it_${esc(name)}" rows="2" placeholder="O que fez, um por linha" aria-label="O que ${esc(name)} fez">${fieldValue(v, `it_${name}`)}</textarea></fieldset>`;

function drawTabs() {
  put($('tabs'), posts.map((t) => `<button type="button" role="tab" aria-selected="${t.id === post}" data-tpl="${t.id}" title="${esc(t.about)}">${esc(t.label)}${t.id !== post && !blank(t.id) ? '<i class="dot" title="Tem rascunho"></i>' : ''}</button>`).join(''));
  $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const unfold = (id) => { if (templateOf(id).fields.some((f) => f.extra && !f.initial && String(drafts[id]?.[f.key] ?? '').trim())) unfolded.add(id); };

function drawForm() {
  drawnDay = today();
  const t = template();
  const v = values();
  const more = !!folds[t.id] || unfolded.has(t.id);
  const visible = t.fields.filter((f) => (!f.extra || more) && (!f.when || f.when(v)));
  const hidden = t.fields.filter((f) => f.extra);
  const persons = t.perPerson ? (people.length ? people.map((p, i) => personBlock(p, i, v)).join('') : '<button type="button" class="link wide" data-act="team">Colocar os nomes da equipe</button>') : '';
  const filled = hidden.filter((f) => !f.initial && String(v[f.key] || '').trim()).length;
  $('form').innerHTML =
    visible.map((f) => field(f, v)).join('') +
    persons +
    (hidden.length ? `<button type="button" class="link wide" data-act="more" aria-expanded="${more}">${more ? 'Menos opções' : `Mais opções${filled ? `, ${plural(filled, 'preenchida', 'preenchidas')}` : ''}`}</button>` : '');
  $('addons').innerHTML = knownAddons().map((n) => `<option value="${esc(n)}">`).join('');
  $('form').querySelectorAll('textarea').forEach((x) => grow(x));
}

const placeName = (c) => (c.topic?.name ? `"${c.topic.name.length > 26 ? `${c.topic.name.slice(0, 26)}…` : c.topic.name}"` : `#${c.channel}`);

function sendLabel(c) {
  if (c.to.via === 'paste') return canPaste ? 'Colar no Discord' : 'Copiar mensagem';
  if (c.topic || c.lost) return `${c.demand ? 'Colocar' : 'Responder'} em ${placeName(c)}`;
  if (c.opening || c.demand) return `Publicar em #${c.channel}`;
  return c.parts.length > 1 ? `Enviar ${c.parts.length} mensagens em #${c.channel}` : `Enviar em #${c.channel}`;
}

const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0]);
const tagList = (tags) => `${tags.length > 1 ? 'as tags' : 'a tag'} ${listed(tags.map((x) => `"${x}"`))}`;

function hintFor(c) {
  if (c.t.id === DEMAND && untouched()) return 'Começa pela tarefa.';
  if (!c.body && !files.length) return c.missing.length ? `Começa por ${c.missing[0]}.` : 'Preenche os campos pra ver a mensagem.';
  if (c.lost) return `Não achei o tópico "${c.asked}". Escolhe na lista ou cola o link dele.`;
  if (c.title.length > 100) return 'O título passou de 100 letras: o Discord corta o resto.';
  if (c.t.id === DEMAND && c.raw !== null) return 'Com o texto editado na mão, ela sai como mensagem comum, sem check.';
  if (c.missing.length) return `Faltou ${listed(c.missing)}. Dá pra mandar assim mesmo.`;
  if (c.items > MAX_ITEMS && c.to.via !== 'paste') return `São ${c.items} itens: sai em ${Math.ceil(c.items / MAX_ITEMS)} checklists no mesmo ${c.to.forum ? 'tópico' : 'canal'}.`;
  if (c.to.via === 'paste') return canPaste ? 'Esse canal não tem envio direto: eu copio e colo no Discord pra você.' : 'Esse canal não tem envio direto: copia e cola no Discord.';
  const tags = c.to.via === 'hook' && c.opening && c.tags.length && !c.to.tags.length ? ` Depois marca ${tagList(c.tags)} no post.` : '';
  return `${c.to.via === 'bot' ? 'Sai pelo bot.' : `Sai como Gambiarra${signature() ? ` · ${signature()}` : ''}.`}${tags}`;
}

const untouched = () => blank(current) && rawOf() === null && !files.length;

function drawPreview() {
  const c = read();
  put($('chan'), `${icon(c.to.forum ? 'forum' : 'hash', 15)}<b>${esc(c.channel)}</b>${icon('down', 13)}`);
  $('topic').hidden = !c.to.forum;
  put($('topic'), `<span>${esc(c.topic?.name || (c.topic ? 'No tópico do link' : c.lost ? c.asked : 'Post novo'))}</span>${icon('down', 12)}`);
  $('topic').classList.toggle('bad', c.lost);
  $('title').hidden = !c.opening;
  if (document.activeElement !== $('title')) $('title').value = (c.v._titulo || '').trim();
  $('title').placeholder = c.guess || 'Título do post';
  fitTitle();
  put($('dtags'), c.tags.map((x) => `<span>${esc(x)}</span>`).join(''));
  const name = c.to.via === 'bot' ? 'Gambiarra' : `Gambiarra${signature() ? ` · ${signature()}` : ''}`;
  const pics = files.length && c.to.via !== 'paste' ? `<div class="pics">${files.map((f) => (f.image ? `<img src="${f.url}" alt="">` : `<span class="att">${icon('file', 14)}${esc(f.name)}</span>`)).join('')}</div>` : '';
  if (!editing) {
    if (c.box) put($('messages'), message(name, demandBox(demandFrom(c.shown), bot.person?.nome)) + (pics ? message(name, pics) : ''));
    else if (c.body || pics) put($('messages'), (c.parts.length ? c.parts : ['']).map((p, i) => message(name, toHtml(p) + (i ? '' : pics))).join(''));
    else put($('messages'), '<p class="ghost">A mensagem aparece aqui do jeito que vai ficar no Discord.</p>');
  }
  $('rawbtn').hidden = c.box;
  $('rawbtn').textContent = editing ? 'Pronto' : c.raw === null ? 'Editar texto' : 'Editar texto (mudado)';
  $('rawundo').hidden = c.raw === null;
  drawPings(c);
  drawOffer(c);
  put($('files'), fileList());
  $('files').hidden = !files.length;
  const ready = (c.body || files.length) && (!c.opening || c.title) && !(c.t.id === DEMAND && untouched());
  $('send').disabled = busy || !ready;
  $('sendlabel').textContent = busy ? 'Enviando...' : sendLabel(c);
  $('keep').disabled = untouched();
  $('morepost').disabled = !c.body && untouched();
  $('hint').textContent = hintFor(c);
  $('hint').classList.toggle('warn', c.lost);
  $('count').textContent = c.box || !c.body ? '' : c.parts.length > 1 ? `${c.parts.length} mensagens` : `${c.body.length}/${MAX_LENGTH}`;
  document.querySelectorAll('#form .field').forEach((x) => x.classList.toggle('missing', touched.has(x.dataset.field) && c.missing.includes(x.querySelector('label').firstChild.textContent)));
}

function fitTitle() {
  const box = $('title');
  if (box.hidden) return;
  const typed = box.value;
  if (!typed) box.value = box.placeholder;
  grow(box, 120);
  if (!typed) box.value = '';
}

function drawPings(c) {
  const chips = c.box ? [] : c.pings.on;
  $('pings').hidden = editing || c.raw !== null || c.box;
  put($('pings'), `${chips.map((m) => `<span class="pingchip${m.key === 'everyone' ? ' loud' : ''}">${esc(m.name)}<button type="button" data-unping="${esc(m.key)}" aria-label="Não mencionar ${esc(m.name)}">${icon('close', 11)}</button></span>`).join('')}<button type="button" class="link" id="addping">${chips.length ? 'Mencionar mais' : 'Mencionar alguém'}</button>`);
}

const offered = (c) => (c.demand && !c.topic && !c.lost && !blank(DEMAND) ? openDemandsOf(c.v.addon) : []);
const perPlace = (list, c) => [...new Map(list.filter((d) => inThread(d) || channelOf(d) !== c.channel).map((d) => [topicOf(d), d])).values()];

function choose(anchor, list, run) {
  if (list.length === 1) return run(list[0]);
  menu(anchor, list.slice(0, 9).map((d) => ({ label: demandName(d), icon: 'tasks', run: () => run(d) })));
}

function dayDone(c) {
  if (c.t.id !== 'daily' || c.raw !== null) return null;
  const done = doneOn(c.v.data);
  const addons = [...new Set(done.map((x) => x.demand.addon).filter(Boolean))];
  const change = {};
  const absent = new Set();
  let count = 0;
  for (const { demand, who, items } of done) {
    const name = people.find((p) => plain(p) === plain(who));
    if (!name) {
      absent.add(who);
      continue;
    }
    const key = `it_${name}`;
    const head = `${addons.length > 1 && demand.addon ? `${demand.addon}, ` : ''}${demandName(demand)}: `;
    const lines = String(change[key] ?? c.v[key] ?? '').split('\n').filter((x) => x.trim());
    const at = lines.findIndex((x) => x.startsWith(head));
    const had = at < 0 ? '' : lines[at].slice(head.length);
    const more = items.filter((x) => !had.includes(x));
    if (!more.length || (had && !had.split(', ').every((x) => items.join(', ').includes(x)))) continue;
    lines[at < 0 ? lines.length : at] = head + items.join(', ');
    change[key] = lines.join('\n');
    count += more.length;
  }
  if (!count) return null;
  if (!String(c.v.assunto || '').trim() && addons.length && addons.length < 3) change.assunto = addons.join(' e ');
  return { change, count, absent: [...absent] };
}

function pullDay() {
  const day = dayDone(read());
  if (!day) return;
  const before = structuredClone(values());
  Object.assign(values(), day.change);
  flushDrafts();
  redraw();
  const undo = () => {
    drafts.daily = before;
    flushDrafts();
    if (current === 'daily') redraw();
  };
  toast(`${plural(day.count, 'item entrou', 'itens entraram')} na daily.${day.absent.length ? ` Ficou de fora: ${listed(day.absent)}. Coloca na lista da equipe, em Ajustes.` : ''}`, { ms: 9000, actions: [{ label: 'Desfazer', run: undo }] });
}

function drawOffer(c) {
  const list = offered(c);
  const day = dayDone(c);
  $('offer').hidden = !list.length && !day;
  if (day) {
    const when = c.v.data === today() ? 'hoje' : `em ${dayShort(c.v.data)}`;
    return put($('offer'), `<p><b>${plural(day.count, 'item', 'itens')}</b> ${day.count === 1 ? `marcado ${when} ainda não está` : `marcados ${when} ainda não estão`} aqui.</p><div><button type="button" class="btn small" data-offer="pull">Puxar pra daily</button></div>`);
  }
  if (!list.length) return;
  const [d] = list;
  const one = list.length === 1;
  put(
    $('offer'),
    `<p>${esc(d.addon)} já tem ${one ? `<b>${esc(quoted(d))}</b> aberta` : `<b>${list.length} demandas</b> abertas`}.</p><div>${c.items ? `<button type="button" class="btn small" data-offer="join">Somar ${plural(c.items, 'item', 'itens')} ${one ? 'nela' : 'em uma delas'}</button>` : ''}${perPlace(list, c).length ? `<button type="button" class="btn small" data-offer="beside">${one ? `Outro checklist no mesmo ${inThread(d) ? 'tópico' : 'canal'}` : 'Outro checklist junto de uma'}</button>` : ''}</div>`
  );
}

function goBeside(d) {
  const channel = channelOf(d);
  Object.assign(values(), { _canal: channel === template().channel ? '' : channel, topico: inThread(d) ? topicOf(d) : '', _novo: false });
  save();
  drawPreview();
  nameTopic();
}

const joinText = (old, more, sep) => (!more || plain(old).includes(plain(more)) ? null : [old, more].filter(Boolean).join(sep));

async function joinOpen(d) {
  const c = read();
  if (busy) return null;
  const mine = demandFrom(c.v);
  busy = true;
  drawPreview();
  const out = await applyEdit({ id: d.id, adicionar: mine.itens.map((i) => i.texto), mudar: { oque: joinText(d.oque, mine.oque, '\n'), arquivos: joinText(d.arquivos, mine.arquivos, ' ') } }).catch(() => ({ ok: false, notes: ['Algo deu errado aqui no app. Tenta de novo.'] }));
  busy = false;
  drawPreview();
  if (!out.ok) {
    fail(out.notes.join(' '));
    return null;
  }
  const seen = { id: d.id, fresh: out.added.map((i) => i.id) };
  const here = composing();
  const old = wipe(c.t.id);
  if (old.files.length) {
    openDraft('livre', { texto: '', _canal: channelOf(d), topico: inThread(d) ? topicOf(d) : '' });
    takeFiles(old.files);
  } else if (here) go('demandas', seen);
  const undo = async () => {
    const problems = await out.undo();
    restore(old);
    return problems;
  };
  const back = async () => {
    const problems = await undo();
    if (problems.length) fail(problems.join(' '));
  };
  toast([out.text, ...out.notes, old.files.length ? 'Os arquivos ficaram aqui, prontos pra mandar no tópico dela.' : ''].filter(Boolean).join(' '), {
    ms: 12000,
    actions: [...(here && !old.files.length ? [] : [{ label: 'Ver', run: () => go('demandas', seen) }]), { label: 'Desfazer', run: back }]
  });
  return { ...out, undo };
}

export function redraw() {
  drawTabs();
  drawForm();
  drawPreview();
}

function resetRaw() {
  setRaw(null);
  if (editing) setEditing(false);
}

function setPost(id) {
  post = id;
  store.set('tpl', id);
}

export function selectTemplate(id = post, { auto = false } = {}) {
  if (!templateOf(id)) return;
  if (editing) setEditing(false);
  const moves = homeOf(id) !== homeOf(current);
  if (id !== current) touched = new Set();
  current = id;
  if (id !== DEMAND) setPost(id);
  if (moves) parked = takeFiles(parked);
  const home = $(`home-${homeOf(id)}`);
  if ($('composer').parentElement !== home) home.append($('composer'));
  $('found').hidden = !auto;
  redraw();
}

export const composing = () => $('composer').offsetParent !== null;
const show = (id) => go(homeOf(id), id === DEMAND ? { nova: true } : { template: id });
const leaveDemand = () => { if (current === DEMAND && currentView() === 'demandas') go('demandas', { nova: false }); };
export const hasDraft = (id) => !blank(id);

export function suggestAddon(addon) {
  if (blank(DEMAND)) drafts[DEMAND] = { ...drafts[DEMAND], addon, _addon: addon };
}

function setEditing(on) {
  editing = on;
  $('raw').hidden = !on;
  $('messages').hidden = on;
  if (on) {
    $('raw').value = read().body;
    grow($('raw'), 2000);
    $('raw').focus();
  }
  drawPreview();
}

function setPing(key, on) {
  const c = read();
  const auto = c.pings.auto.some((r) => r.key === key);
  const off = store.get('nomention', {});
  if (auto) {
    delete c.v._calado;
    if (on) delete off[current];
    else {
      if (!off[current]) c.v._mais = [...new Set([...(c.v._mais ?? []), ...c.pings.auto.filter((r) => r.key !== key).map((r) => r.key)])];
      off[current] = 1;
    }
    store.set('nomention', off);
  }
  c.v._mais = (c.v._mais ?? []).filter((k) => k !== key);
  if (on && !auto) c.v._mais.push(key);
  save();
  drawPreview();
}

function choosePings() {
  const items = () => {
    const on = new Set(read().pings.on.map((m) => m.key));
    return [
      ...allPeople().map((p) => ({ group: 'Pessoas', id: `u${p.key}`, label: p.name, on: on.has(`u${p.key}`) })),
      ...allRoles().map((r) => ({ group: 'Cargos', id: `r${r.id}`, label: r.name, on: on.has(`r${r.id}`) })),
      { group: 'Todo mundo', id: 'everyone', label: '@everyone', hint: 'pede confirmação', on: on.has('everyone') }
    ];
  };
  picker($('addping'), { items, placeholder: 'Pessoa ou cargo', multi: true, width: 260, onPick: (item) => setPing(item.id, !read().pings.on.some((m) => m.key === item.id)) });
}

function chooseChannel() {
  const now = read();
  const items = channelGroups().flatMap((g) => g.names.map((name) => ({ group: g.label, id: name, label: name, icon: isForum(name) ? 'forum' : 'hash', on: name === now.channel, hint: name === now.t.channel ? 'padrão' : '' })));
  if (detected && !items.some((i) => i.id === detected)) items.unshift({ group: 'Aberto no Discord', id: detected, label: detected, icon: 'hash', on: detected === now.channel });
  picker($('chan'), {
    items,
    placeholder: 'Buscar canal',
    onPick: ({ id }) => {
      const v = values();
      v._canal = id === template().channel ? '' : id;
      v.topico = '';
      v._novo = false;
      if (current === 'livre') store.set('livre', id);
      save();
      drawPreview();
    }
  });
}

function chooseTopic() {
  const c = read();
  const set = (change) => {
    Object.assign(values(), { topico: '', _novo: false }, change);
    save();
    drawPreview();
  };
  const follow = c.t.follow ? findTopic(c.channel, c.v.addon) : null;
  const items = () => [
    ...(c.t.follow ? [{ id: 'auto', label: follow ? `No post de ${follow.name || c.v.addon}` : 'Automático pelo addon', hint: 'padrão', icon: 'reply', on: !c.v._novo && !c.asked }] : []),
    { id: 'new', label: 'Post novo', icon: 'plus', on: c.t.follow ? !!c.v._novo : !c.asked },
    ...knownTopics(c.channel).map((t) => ({ group: 'Responder em', id: t.id, label: t.name, search: t.id, hint: t.closed ? 'fechado' : '', on: !!c.asked && c.topic?.id === t.id }))
  ];
  const view = picker($('topic'), {
    items,
    placeholder: 'Buscar ou colar o link do tópico',
    width: 340,
    onPick: (item) => set(item.id === 'auto' ? {} : item.id === 'new' ? { _novo: c.t.follow } : { topico: item.id }),
    onText: (text) => set({ topico: text })
  });
  loadTopics(c.channel).then(() => view?.redraw());
}

function emptyTray(id) {
  if (homeOf(id) === homeOf(current)) return takeFiles();
  const old = parked;
  parked = [];
  return old;
}

function wipe(id = current) {
  const old = { id, draft: drafts[id], raw: rawOf(id), files: emptyTray(id) };
  const channel = id === DEMAND ? '' : drafts[id]?._canal;
  drafts[id] = channel ? { _canal: channel } : {};
  unfolded.delete(id);
  setRaw(null, id);
  if (id === current) {
    if (editing) setEditing(false);
    touched = new Set();
  }
  flushDrafts();
  redraw();
  return old;
}

function restore(old) {
  drafts[old.id] = old.draft;
  setRaw(old.raw, old.id);
  unfold(old.id);
  flushDrafts();
  show(old.id);
  takeFiles(old.files);
}

function clear() {
  undoClear = wipe();
  toast('Campos limpos.', { ms: 9000, actions: [{ label: 'Desfazer', run: () => restore(undoClear) }] });
  $('form').querySelector('input:not([type=date]),textarea')?.focus();
}

function keep({ quiet = false } = {}) {
  const saved = store.get('rascunhos', []);
  const c = read();
  saved.unshift({ id: Date.now(), tpl: current, draft: drafts[current], raw: c.raw, title: c.title || firstLine(c.own) || c.t.label, at: Math.floor(Date.now() / 1000) });
  store.set('rascunhos', saved.slice(0, 60));
  const { files: loose } = wipe();
  leaveDemand();
  if (!quiet || loose.length) toast(`Rascunho guardado em Enviadas.${loose.length ? ' Os arquivos não vão junto: anexa de novo quando for usar.' : ''}`, { actions: [{ label: 'Ver', run: () => go('enviadas', { tab: 'rascunhos' }) }] });
}

export function openDraft(tpl, draft, text = null) {
  keepQuietly(tpl);
  drafts[tpl] = structuredClone(draft);
  setRaw(text, tpl);
  unfold(tpl);
  flushDrafts();
  show(tpl);
  nameTopic();
}

function nameTopic() {
  const { topic, channel } = read();
  if (topic && !topic.name) loadTopics(channel).then(drawPreview);
}

function keepQuietly(tpl) {
  if (blank(tpl)) return 0;
  const t = templateOf(tpl);
  const mine = tpl === current;
  const text = mine ? read().own : String(t.body(drafts[tpl], { channel: drafts[tpl]._canal || t.channel, reply: false }) || '');
  const saved = store.get('rascunhos', []);
  const id = Date.now();
  saved.unshift({ id, tpl, draft: drafts[tpl], raw: rawOf(tpl), title: firstLine(text) || t.label, at: Math.floor(id / 1000) });
  store.set('rascunhos', saved.slice(0, 60));
  return id;
}

async function paste(c) {
  const what = files.length ? await payload(files) : [];
  const title = c.opening ? c.title : '';
  if (title && canPaste && store.get('combo', true)) {
    const how = await pastePost(title, c.body, what, c.channel);
    if (how === 'pasted') toast(`Título e mensagem colados.${c.tags.length ? ` Marca ${tagList(c.tags)}.` : ''} Confere e publica.`, { ms: 9000 });
    else if (how === 'body') toast(`O Discord não está em #${c.channel}: colei só a mensagem.`, { ms: 9000 });
    else fail('Não colei sozinho. A mensagem está copiada: aperta Ctrl+V no Discord.');
    return;
  }
  const [first, ...rest] = c.parts;
  const how = await pasteMessage(first ?? '', what);
  if (how === 'copy') return fail('Não deu pra copiar. Abre Editar texto e copia na mão.');
  const extra = rest.length ? ` Faltam ${plural(rest.length, 'parte', 'partes')}: copia cada uma no menu do lado do botão.` : '';
  toast(how === 'pasted' ? `Mensagem colada. Confere e envia no Discord.${extra}` : `Mensagem copiada. Cola no Discord com Ctrl+V.${files.length ? ' Os arquivos você anexa na mão.' : ''}${extra}`, { ms: 8000 });
}

async function allowEveryone(body) {
  if (!/@(everyone|here)\b/.test(body)) return { go: true, everyone: false };
  const answer = await confirmBox({
    title: 'Avisar todo mundo?',
    text: 'A mensagem tem @everyone ou @here. Isso manda notificação pra todos do servidor.',
    options: [{ value: 'loud', label: 'Mandar e avisar' }, { value: 'quiet', label: 'Mandar sem avisar' }],
    danger: true
  });
  return { go: !!answer, everyone: answer === 'loud' };
}

async function deliver(c, attached, everyone) {
  if (c.demand)
    return createDemand(demandFrom(c.v), { channel: c.channel, title: c.opening ? (c.v._titulo || '').trim() : '', topic: c.topic?.id || '', files: attached, pings: c.pings.on.map(pingText).join(' '), fields: drafts.dem, everyone });
  return publish(
    c.to,
    {
      parts: c.parts,
      files: attached,
      everyone,
      title: c.title,
      key: c.t.follow ? c.v.addon : c.title,
      topic: c.topic?.id || '',
      topicName: c.topic?.name || '',
      tags: c.tags,
      flags: c.t.noPreviews ? 4 : 0,
      template: c.t.id,
      fields: structuredClone(drafts[c.t.id])
    },
    (i, n) => { $('sendlabel').textContent = `Enviando ${i} de ${n}...`; }
  );
}

function afterDemand(c, res, old, open, where, here) {
  const topico = inThread(res.demand) ? topicOf(res.demand) : '';
  const _canal = c.channel === c.t.channel ? '' : c.channel;
  if (res.left) openDraft('dem', { ...old.draft, _titulo: '', _canal, topico, tarefa: res.left.tarefa, itens: res.left.itens.join('\n') });
  else if (res.lostFiles) openDraft('livre', { texto: '', _canal: c.channel, topico });
  if (res.lostFiles) takeFiles(old.files);
  if (res.warning) {
    fail(`${res.warning} ${res.left ? 'O que faltou ficou aqui, pronto pra tentar de novo.' : 'Deixei eles aqui, prontos pra mandar no tópico dela.'}`, { ms: 14000 });
    return false;
  }
  const parts = res.demands.length;
  const see = () => go('demandas', { id: res.demand.id });
  if (here) see();
  toast(`Demanda publicada em ${where}.${parts > 1 ? ` Saiu em ${parts} checklists, porque cabem ${MAX_ITEMS} itens em cada um.` : ''}`, { ms: 9000, actions: here ? open : [...open, { label: 'Ver', run: see }] });
  return true;
}

function afterSend(c, res) {
  const here = composing() && current === c.t.id;
  if (here) spark($('send'));
  const old = wipe(c.t.id);
  const open = res.record?.link ? [{ label: 'Abrir', run: () => app.openDiscord(res.record.link) }] : [];
  const where = c.topic?.name ? `"${c.topic.name}"` : `#${c.channel}`;
  if (res.demand) return afterDemand(c, res, old, open, where, here);
  const tags = res.record?.opened && res.record.via === 'hook' && c.tags.length && !c.to.tags.length ? ` Marca ${tagList(c.tags)} no post.` : '';
  const drop = async () => {
    const r = res.record;
    if (r.via !== 'hook') return go('enviadas', { message: r.parts[0].id });
    let ok = true;
    for (const p of r.parts) ok = (await deleteMessage(r.channel, p.id, r.topic)).ok && ok;
    if (!ok) return fail('Não consegui apagar tudo. Confere em Enviadas.');
    sent.splice(sent.indexOf(r), 1);
    saveSent();
    restore(old);
    toast('Apagada do Discord. O texto voltou pros campos.');
  };
  toast(`${res.fellBack ? 'O bot está fora do ar, então mandei pelo webhook' : c.parts.length > 1 ? `${c.parts.length} mensagens enviadas` : 'Enviada'} em ${where}.${tags}`, {
    ms: 11000,
    actions: [...open, res.record.via === 'hook' ? { label: 'Apagar', run: drop } : { label: 'Editar', run: () => go('enviadas', { message: res.record.parts[0].id }) }]
  });
  return true;
}

async function sendNow() {
  const c = read();
  if (busy || $('send').disabled) return false;
  if (c.to.via === 'paste') {
    await paste(c);
    return false;
  }
  if (c.lost) {
    fail(`Não achei o tópico "${c.asked}" em #${c.channel}.`);
    chooseTopic();
    return false;
  }
  const answer = await allowEveryone(c.body);
  if (!answer.go) return false;
  busy = true;
  drawPreview();
  let res;
  try {
    res = await deliver(c, files.length ? await payload(files) : [], answer.everyone);
  } catch {
    res = { ok: false, error: 'Algo deu errado aqui no app. Tenta de novo.' };
  }
  busy = false;
  drawPreview();
  if (!res.ok) {
    if (res.record) sentSomething.emit(res.record);
    fail(res.record ? `Parei na mensagem ${res.record.parts.length + 1} de ${c.parts.length}: ${res.error}` : res.error);
    return false;
  }
  sentSomething.emit(res.record);
  const clean = afterSend(c, res);
  postDone.emit({ id: c.t.id, clean });
  return true;
}

export function submit() {
  sending ??= sendNow().finally(() => { sending = null; });
  return sending;
}

export async function detect({ manual = false } = {}) {
  const { name, title } = await openChannel();
  if (!name) {
    if (manual) fail(title ? `O título do Discord não mostra o canal ("${title}").` : 'Não achei o Discord aberto.');
    return;
  }
  detected = name;
  const hit = templates.find((t) => t.channel === name)?.id ?? 'livre';
  if (hit === 'livre' && drafts.livre) drafts.livre._canal = '';
  if (hit === DEMAND) {
    if (currentView() === 'escrever' && untouched()) go('demandas');
  } else if (current === DEMAND) setPost(hit);
  else if (hit !== current && rawOf() === null) selectTemplate(hit, { auto: true });
  else {
    $('found').hidden = hit !== current;
    drawPreview();
  }
  if (manual) toast(`Canal aberto: #${name}`);
}

const namesIn = (x) => (Array.isArray(x) ? x : String(x).split(/[,\n]/)).map((y) => String(y).replace(/^@/, '').trim()).filter(Boolean);

function readPings(x) {
  const names = namesIn(x === false ? 'ninguem' : x);
  if (names.some((n) => plain(n) === 'ninguem')) return { _calado: true, _mais: [] };
  const keys = names.flatMap((name) => {
    if (/^(everyone|todos|todo mundo)$/.test(plain(name))) return ['everyone'];
    const role = allRoles().find((r) => plain(r.name) === plain(name));
    const person = allPeople().find((p) => plain(p.name) === plain(name));
    return role ? [`r${role.id}`] : person ? [`u${person.key}`] : [];
  });
  return keys.length ? { _mais: [...new Set(keys)] } : {};
}

function readFill(t, fields) {
  const next = {};
  for (const f of t.fields) {
    let x = fields[f.key];
    if (x == null) continue;
    if (f.type === 'people') {
      const names = namesIn(x).map(plain);
      const keys = allPeople().filter((p) => names.includes(plain(p.name))).map((p) => p.key);
      if (keys.length) next[f.key] = keys.slice(0, 5);
      continue;
    }
    x = (Array.isArray(x) ? x.join('\n') : String(x)).slice(0, 6000);
    if (f.type === 'select') x = f.options.find((o) => plain(o) === plain(x));
    if (x === undefined || (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(x))) continue;
    next[f.key] = f.type === 'list' ? linesOf(x).join('\n') : x;
  }
  if (t.perPerson)
    for (const p of people)
      for (const key of [`fr_${p}`, `it_${p}`]) {
        const x = fields[key];
        if (x != null) next[key] = linesOf(Array.isArray(x) ? x.join('\n') : String(x)).join('\n').slice(0, 3000);
      }
  if (!Object.keys(next).length) return null;
  const channel = typeof fields.canal === 'string' && channelGroups().flatMap((g) => g.names).find((name) => sameName(name, fields.canal));
  if (channel) next._canal = channel === t.channel ? '' : channel;
  if (typeof fields.topico === 'string' && fields.topico.trim()) next.topico = fields.topico.trim().slice(0, 200);
  else if (fields.post_novo === true) next._novo = !!t.follow;
  if (typeof fields.titulo_post === 'string' && fields.titulo_post.trim()) next._titulo = fields.titulo_post.trim().slice(0, 100);
  return fields.mencionar == null ? next : { ...next, ...readPings(fields.mencionar) };
}

const IDENTITY = ['addon', 'tarefa', 'nome', 'equipe', 'assunto'];

function isAnother(t, old, next, mine) {
  const keys = IDENTITY.filter((k) => t.fields.some((f) => f.key === k));
  return keys.length ? keys.some((k) => plain(old[k]) && plain(old[k]) !== plain(next[k])) : !mine;
}

export function fillFrom(id, fields, { spare = true, mine = false } = {}) {
  const t = templateOf(id);
  const next = t && fields && typeof fields === 'object' ? readFill(t, fields) : null;
  if (!next) return null;
  const old = { draft: drafts[id], raw: rawOf(id), before: current, here: composing() };
  const kept = spare && !blank(id) && isAnother(t, old.draft, next, mine) ? keepQuietly(id) : 0;
  drafts[id] = { ...Object.fromEntries(Object.entries(drafts[id] ?? {}).filter(([k]) => ['_canal', '_mais', '_calado'].includes(k))), ...next };
  setRaw(null, id);
  unfold(id);
  const stamp = JSON.stringify(values(id));
  flushDrafts();
  return {
    template: t,
    kept,
    waiting: () => !blank(id),
    show: () => show(id),
    untouched: () => rawOf(id) === null && JSON.stringify(drafts[id]) === stamp,
    undo: () => {
      drafts[id] = old.draft ?? {};
      setRaw(old.raw, id);
      flushDrafts();
      if (old.here && composing() && current === id) show(old.before);
      else if (current === id && homeOf(old.before) === homeOf(id)) selectTemplate(old.before);
      else if (current === id) redraw();
      else drawTabs();
      if (id === DEMAND && blank(id) && !(old.here && old.before === id)) leaveDemand();
      if (kept) store.set('rascunhos', store.get('rascunhos', []).filter((d) => d.id !== kept));
    }
  };
}

export const snapshot = () => {
  const c = read();
  return { template: c.t, values: c.v, files: files.length, channel: c.channel, topic: c.topic?.name || (c.topic ? 'o do link' : ''), edited: c.raw !== null };
};
export const sendText = () => $('sendlabel').textContent;
export const canSend = () => !$('send').disabled;
export const openOffer = () => {
  const c = read();
  const list = c.items ? offered(c) : [];
  return { list, join: (anchor) => new Promise((done) => choose(anchor, list, (d) => done(joinOpen(d)))) };
};
export { keep as keepDraft };
export { areaRole };

const onInput = (e) => {
  const x = e.target;
  const key = x.dataset.key;
  if (!key) return;
  const v = values();
  v[key] = x.value;
  if (x.tagName === 'TEXTAREA') grow(x);
  if (rawOf() !== null) resetRaw();
  save();
  if (x.tagName === 'SELECT' && template().fields.some((f) => f.when)) {
    drawForm();
    $(x.id)?.focus();
  }
  drawPreview();
};

const copyPart = async (text) => ((await copy(text)) ? toast('Mensagem copiada.', { ms: 2500 }) : fail('Não deu pra copiar.'));

export function startCompose() {
  register('escrever', { enter: ({ template: id }) => { if (id || current !== post) selectTemplate(id || post); } });
  $('tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tpl]');
    if (tab) selectTemplate(tab.dataset.tpl);
  });
  $('tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = posts.findIndex((t) => t.id === post) + (e.key === 'ArrowRight' ? 1 : -1);
    selectTemplate(posts[(i + posts.length) % posts.length].id);
    $('tabs').querySelector('[aria-selected=true]').focus();
  });
  $('form').addEventListener('input', onInput);
  $('form').addEventListener('change', (e) => { if (e.target.matches('select,input[type=date]')) onInput(e); });
  $('form').addEventListener('submit', (e) => e.preventDefault());
  $('form').addEventListener('focusout', (e) => {
    const box = e.target.closest('.field');
    if (!box) return;
    touched.add(box.dataset.field);
    drawPreview();
  });
  $('form').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.ctrlKey) return;
    e.preventDefault();
    const all = [...$('form').querySelectorAll('input,textarea,select')];
    all[all.indexOf(e.target) + 1]?.focus();
  });
  $('form').addEventListener('click', (e) => {
    const person = e.target.closest('[data-person]');
    if (person) {
      const v = values();
      const key = person.dataset.person;
      const list = v.responsaveis ?? [];
      v.responsaveis = list.includes(key) ? list.filter((k) => k !== key) : [...list, key].slice(0, 5);
      person.setAttribute('aria-pressed', String(v.responsaveis.includes(key)));
      save();
      return drawPreview();
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'team') return go('ajustes', { section: 'equipe' });
    if (act !== 'more') return;
    folds[current] = !(folds[current] || unfolded.has(current));
    unfolded.delete(current);
    store.set('mais', folds);
    drawForm();
    $('form').querySelector('[data-act=more]').focus();
  });
  $('title').addEventListener('input', () => { values()._titulo = $('title').value.replace(/\n/g, ' '); save(); drawPreview(); });
  $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); $('title').blur(); } });
  $('chan').addEventListener('click', chooseChannel);
  $('topic').addEventListener('click', chooseTopic);
  $('pings').addEventListener('click', (e) => {
    const off = e.target.closest('[data-unping]');
    if (off) setPing(off.dataset.unping, false);
    else if (e.target.closest('#addping')) choosePings();
  });
  $('rawbtn').addEventListener('click', () => setEditing(!editing));
  $('rawundo').addEventListener('click', () => { resetRaw(); drawPreview(); });
  $('raw').addEventListener('input', () => { setRaw($('raw').value); grow($('raw'), 2000); drawPreview(); });
  $('send').addEventListener('click', submit);
  $('offer').addEventListener('click', (e) => {
    const button = e.target.closest('[data-offer]');
    if (!button) return;
    if (button.dataset.offer === 'pull') return pullDay();
    const c = read();
    const list = offered(c);
    if (button.dataset.offer === 'join') choose(button, list, joinOpen);
    else choose(button, perPlace(list, c), goBeside);
  });
  $('keep').addEventListener('click', () => keep());
  $('attach').addEventListener('click', () => $('pickfile').click());
  $('pickfile').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  $('files').addEventListener('click', (e) => {
    const drop = e.target.closest('[data-drop]');
    if (drop) removeFiles([files[Number(drop.dataset.drop)]]);
  });
  $('morepost').addEventListener('click', () => {
    const { parts } = read();
    menu($('morepost'), [
      ...parts.map((text, i) => ({ label: parts.length > 1 ? `Copiar a parte ${i + 1}` : 'Copiar a mensagem', icon: 'copy', run: () => copyPart(text) })),
      ...(untouched() ? [] : [{ label: 'Limpar os campos', icon: 'trash', run: clear }])
    ]);
  });
  filesChanged.on(drawPreview);
  team.on(redraw);
  botState.on(drawPreview);
  demandsChanged.on(() => {
    $('addons').innerHTML = knownAddons().map((n) => `<option value="${esc(n)}">`).join('');
    if (current === DEMAND || current === 'daily') drawPreview();
  });
  let width = 0;
  new ResizeObserver(([entry]) => {
    if (Math.abs(entry.contentRect.width - width) < 2) return;
    width = entry.contentRect.width;
    fitTitle();
    $('form').querySelectorAll('textarea').forEach((x) => grow(x));
  }).observe($('composer').querySelector('.out'));
  addEventListener('focus', () => { if (drawnDay !== today()) redraw(); });
  addEventListener('beforeunload', flushDrafts);
  redraw();
}

export const isEditingText = () => editing;
export const stopEditing = () => setEditing(false);
export { closePop };
