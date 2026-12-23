import { $, app, copy, debounce, emitter, esc, plural, store } from './base.js';
import { bot, botState } from './bot.js';
import { MAX_ITEMS, createDemand, demandsChanged, knownAddons, topicOf } from './demandstore.js';
import { channelGroups, deleteMessage, destination, findTopic, isForum, knownTopics, loadTopics, publish, sameName, saveSent, sent } from './discord.js';
import { addFiles, fileList, files, filesChanged, filesLabel, payload, removeFiles, takeFiles } from './files.js';
import { icon } from './icons.js';
import { go } from './nav.js';
import { canPaste, openChannel, pasteMessage, pastePost } from './paste.js';
import { demandBox, message } from './preview.js';
import { allPeople, allRoles, areaRole, keyOf, mention, nameOf, people, roleId, signature, team } from './team.js';
import { demandFrom, templateOf, templates } from './templates.js';
import { MAX_LENGTH, firstLine, fixText, linesOf, split, toHtml } from './text.js';
import { closePop, confirmBox, fail, grow, picker, put, spark, toast } from './ui.js';

const drafts = store.get('drafts', {});
let current = templateOf(store.get('tpl', 'daily')) ? store.get('tpl', 'daily') : 'daily';
let raw = null;
let editing = false;
let busy = false;
let detected = '';
let touched = new Set();
let undoClear = null;

export const sentSomething = emitter();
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

function values() {
  const t = template();
  const v = (drafts[t.id] ??= {});
  for (const f of t.fields) {
    if (v[f.key] === undefined && f.initial) v[f.key] = f.initial();
    if (v[f.key] === undefined && f.type === 'select') v[f.key] = f.options[0];
  }
  return v;
}

const blank = (id) => {
  const t = templateOf(id);
  const v = drafts[id];
  if (!v) return true;
  return !Object.entries(v).some(([key, x]) => {
    if (key === '_canal') return false;
    const f = t.fields.find((y) => y.key === key);
    if (f && (f.type === 'select' || f.initial)) return false;
    return Array.isArray(x) ? x.length : String(x ?? '').trim();
  });
};

const channelNow = (t, v) => v._canal || t.channel || detected || store.get('livre', '') || 'avisos';

function mentions(t, v, ctx) {
  const auto = (t.roles?.(v, ctx) ?? []).map((name) => ({ key: `r${roleId(name)}`, id: roleId(name), name: `@${name}`, auto: true })).filter((r) => r.id);
  const off = !!store.get('nomention', {})[t.id];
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
  const demand = t.id === 'dem' && channel === t.channel && raw === null;
  const box = demand && to.via === 'bot';
  const own = raw ?? fixText(String(t.body(v, ctx) || '').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n').trim());
  const pings = mentions(t, v, ctx);
  const tail = raw === null && own && !box ? pings.on.map(pingText).join(' ') : '';
  const body = tail ? `${own}\n${tail}` : own;
  const opening = to.forum && !ctx.reply;
  const auto = fixText(String(t.title(v, ctx) || '').trim());
  const guess = auto || firstLine(own, 80);
  const title = opening ? (v._titulo || '').trim() || guess : '';
  const missing = t.fields.filter((f) => f.required && !String(v[f.key] || '').trim() && (!f.when || f.when(v))).map((f) => f.label);
  const parts = split(body);
  return { t, v, channel, to, topic, lost, asked, opening, demand, box, own, body, parts, pings, title, guess, missing, tags: opening ? (t.tags?.(v) ?? []) : [] };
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
  $('tplname').textContent = current === 'livre' ? 'Mensagem livre' : template().label;
  $('tplabout').textContent = template().about;
  put($('tabs'), templates.map((t) => `<button type="button" role="tab" aria-selected="${t.id === current}" data-tpl="${t.id}" title="${esc(t.about)}">${esc(t.label)}${t.id !== current && !blank(t.id) ? '<i class="dot" title="Tem rascunho"></i>' : ''}</button>`).join(''));
  $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function drawForm() {
  const t = template();
  const v = values();
  const more = store.get('more', false);
  const visible = t.fields.filter((f) => (!f.extra || more) && (!f.when || f.when(v)));
  const hidden = t.fields.filter((f) => f.extra);
  const persons = t.perPerson ? (people.length ? people.map((p, i) => personBlock(p, i, v)).join('') : '<button type="button" class="link wide" data-act="team">Colocar os nomes da equipe</button>') : '';
  const filled = hidden.filter((f) => !f.initial && String(v[f.key] || '').trim()).length;
  $('form').innerHTML =
    visible.map((f) => field(f, v)).join('') +
    persons +
    (hidden.length ? `<button type="button" class="link wide" data-act="more">${more ? 'Menos campos' : `Mais campos (${hidden.length})${filled ? `, ${plural(filled, 'preenchido', 'preenchidos')}` : ''}`}</button>` : '') +
    `<details class="tips wide"${store.get('guide', false) ? ' open' : ''}><summary>Dicas e exemplo</summary><ul>${t.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><button type="button" class="link" data-act="example">Preencher com um exemplo</button></details>`;
  $('addons').innerHTML = knownAddons().map((n) => `<option value="${esc(n)}">`).join('');
  $('form').querySelectorAll('textarea').forEach((x) => grow(x));
}

function sendLabel(c) {
  if (c.to.via === 'paste') return canPaste ? 'Colar no Discord' : 'Copiar mensagem';
  if (c.topic || c.lost) return `Responder em ${c.topic?.name ? `"${c.topic.name.length > 26 ? `${c.topic.name.slice(0, 26)}…` : c.topic.name}"` : `#${c.channel}`}`;
  if (c.opening) return `Publicar em #${c.channel}`;
  return c.parts.length > 1 ? `Enviar ${c.parts.length} mensagens em #${c.channel}` : `Enviar em #${c.channel}`;
}

const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0]);
const tagList = (tags) => `${tags.length > 1 ? 'as tags' : 'a tag'} ${listed(tags.map((x) => `"${x}"`))}`;

function hintFor(c) {
  if (!c.body && !files.length) return c.missing.length ? `Começa por ${c.missing[0]}.` : 'Preenche os campos pra ver a mensagem.';
  if (c.lost) return `Não achei o tópico "${c.asked}". Escolhe na lista ou cola o link dele.`;
  if (c.title.length > 100) return 'O título passou de 100 letras: o Discord corta o resto.';
  if (c.t.id === 'dem' && raw !== null) return 'Com o texto editado na mão, ela sai como mensagem comum, sem check.';
  if (c.missing.length) return `Faltou ${listed(c.missing)}. Dá pra mandar assim mesmo.`;
  if (c.to.via === 'paste') return canPaste ? 'Esse canal não tem envio direto: eu copio e colo no Discord pra você.' : 'Esse canal não tem envio direto: copia e cola no Discord.';
  const tags = c.to.via === 'hook' && c.opening && c.tags.length && !c.to.tags.length ? ` Depois marca ${tagList(c.tags)} no post.` : '';
  return `${c.to.via === 'bot' ? 'Sai pelo bot.' : `Sai como Gambiarra${signature() ? ` · ${signature()}` : ''}.`}${tags}`;
}

function drawPreview() {
  const c = read();
  put($('chan'), `${icon(c.to.forum ? 'forum' : 'hash', 17)}<b>${esc(c.channel)}</b>${icon('down', 15)}`);
  $('topic').hidden = !c.to.forum;
  put($('topic'), `<span>${esc(c.topic?.name || (c.topic ? 'No tópico do link' : c.lost ? c.asked : 'Post novo'))}</span>${icon('down', 14)}`);
  $('topic').classList.toggle('bad', c.lost);
  $('title').hidden = !c.opening;
  if (document.activeElement !== $('title')) $('title').value = (c.v._titulo || '').trim();
  $('title').placeholder = c.guess || 'Título do post';
  fitTitle();
  put($('dtags'), c.tags.map((x) => `<span>${esc(x)}</span>`).join(''));
  const name = c.to.via === 'bot' ? 'Gambiarra' : `Gambiarra${signature() ? ` · ${signature()}` : ''}`;
  const pics = files.length && c.to.via !== 'paste' ? `<div class="pics">${files.map((f) => (f.image ? `<img src="${f.url}" alt="">` : `<span class="att">${icon('file', 16)}${esc(f.name)}</span>`)).join('')}</div>` : '';
  if (!editing) {
    if (c.box) put($('messages'), message(name, demandBox(demandFrom(c.v), bot.person?.nome)) + (pics ? message(name, pics) : ''));
    else if (c.body || pics) put($('messages'), (c.parts.length ? c.parts : ['']).map((p, i) => message(name, toHtml(p) + (i ? '' : pics))).join(''));
    else put($('messages'), '<p class="ghost">A mensagem aparece aqui do jeito que vai ficar no Discord.</p>');
  }
  $('rawbtn').hidden = c.box;
  $('rawbtn').textContent = editing ? 'Pronto' : raw === null ? 'Editar texto' : 'Editar texto (mudado)';
  $('rawundo').hidden = raw === null;
  drawPings(c);
  put($('files'), fileList());
  $('files').hidden = !files.length;
  const ready = (c.body || files.length) && (!c.opening || c.title);
  $('send').disabled = busy || !ready;
  $('sendlabel').textContent = busy ? 'Enviando...' : sendLabel(c);
  $('copy').disabled = !c.body;
  $('clear').disabled = blank(current) && raw === null && !files.length;
  $('keep').disabled = $('clear').disabled;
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
  $('pings').hidden = editing || raw !== null || c.box;
  put($('pings'), `${chips.map((m) => `<span class="pingchip${m.key === 'everyone' ? ' loud' : ''}">${esc(m.name)}<button type="button" data-unping="${esc(m.key)}" aria-label="Não mencionar ${esc(m.name)}">${icon('close', 11)}</button></span>`).join('')}<button type="button" class="link" id="addping">${chips.length ? 'Mencionar mais' : 'Mencionar alguém'}</button>`);
}

export function redraw() {
  drawTabs();
  drawForm();
  drawPreview();
}

function resetRaw() {
  raw = null;
  if (editing) setEditing(false);
}

export function selectTemplate(id, { auto = false } = {}) {
  if (!templateOf(id)) return;
  resetRaw();
  touched = new Set();
  current = id;
  store.set('tpl', id);
  $('found').hidden = !auto;
  redraw();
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

function wipe() {
  const old = { id: current, draft: drafts[current], raw, files: takeFiles() };
  const channel = drafts[current]?._canal;
  drafts[current] = channel ? { _canal: channel } : {};
  resetRaw();
  touched = new Set();
  flushDrafts();
  redraw();
  return old;
}

function restore(old) {
  drafts[old.id] = old.draft;
  takeFiles(old.files);
  flushDrafts();
  selectTemplate(old.id);
  raw = old.raw;
  drawPreview();
}

function clear() {
  undoClear = wipe();
  toast('Campos limpos.', { ms: 9000, actions: [{ label: 'Desfazer', run: () => restore(undoClear) }] });
  $('form').querySelector('input:not([type=date]),textarea')?.focus();
}

function keep() {
  const saved = store.get('rascunhos', []);
  const c = read();
  saved.unshift({ id: Date.now(), tpl: current, draft: drafts[current], raw, title: c.title || firstLine(c.own) || c.t.label, at: Math.floor(Date.now() / 1000) });
  store.set('rascunhos', saved.slice(0, 60));
  wipe();
  toast('Rascunho guardado em Enviadas.', { actions: [{ label: 'Ver', run: () => go('enviadas', { tab: 'rascunhos' }) }] });
}

export function openDraft(tpl, draft, text = null) {
  keepQuietly(tpl);
  drafts[tpl] = structuredClone(draft);
  flushDrafts();
  selectTemplate(tpl);
  raw = text;
  drawPreview();
  go('escrever');
}

function keepQuietly(tpl) {
  if (blank(tpl)) return;
  const t = templateOf(tpl);
  const mine = tpl === current;
  const text = mine ? read().own : String(t.body(drafts[tpl], { channel: drafts[tpl]._canal || t.channel, reply: false }) || '');
  const saved = store.get('rascunhos', []);
  saved.unshift({ id: Date.now(), tpl, draft: drafts[tpl], raw: mine ? raw : null, title: firstLine(text) || t.label, at: Math.floor(Date.now() / 1000) });
  store.set('rascunhos', saved.slice(0, 60));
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
  const extra = rest.length ? ` Faltam ${plural(rest.length, 'parte', 'partes')}: usa Copiar pra cada uma.` : '';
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
  if (c.demand && !c.lost) {
    const custom = (c.v._titulo || '').trim();
    return createDemand(demandFrom(c.v), { title: custom, topic: c.topic?.id || '', files: attached, pings: c.pings.on.map(pingText).join(' '), fields: drafts.dem, everyone });
  }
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

function afterSend(c, res) {
  spark($('send'));
  const old = wipe();
  const open = res.record?.link ? [{ label: 'Abrir', run: () => app.openDiscord(res.record.link) }] : [];
  const where = c.topic?.name ? `"${c.topic.name}"` : `#${c.channel}`;
  if (res.demand) {
    const actions = [...open, { label: 'Ver', run: () => go('demandas', { id: res.demand.id }) }];
    const rest = res.extra > 0 ? linesOf(old.draft.itens).slice(-res.extra) : [];
    if (rest.length) openDraft('dem', { ...old.draft, _titulo: '', tarefa: `${(old.draft.tarefa || 'Tarefa').slice(0, 80)} (parte 2)`, itens: rest.join('\n') });
    if (res.warning) {
      openDraft('livre', { texto: '', _canal: c.channel, topico: topicOf(res.demand) });
      takeFiles(old.files);
      return fail(`${res.warning} Deixei eles aqui, prontos pra mandar no tópico dela.`, { ms: 14000 });
    }
    toast(`Demanda publicada em ${where}.${rest.length ? ` Cabem ${MAX_ITEMS} itens em cada uma, então deixei ${rest.length === 1 ? 'o que faltou' : `os ${rest.length} que faltaram`} aqui pra uma parte 2.` : ''}`, { ms: rest.length ? 14000 : 9000, actions });
    return;
  }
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
}

export async function submit() {
  const c = read();
  if (busy || $('send').disabled) return;
  if (c.to.via === 'paste') return paste(c);
  if (c.lost) {
    fail(`Não achei o tópico "${c.asked}" em #${c.channel}.`);
    return chooseTopic();
  }
  const answer = await allowEveryone(c.body);
  if (!answer.go) return;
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
    return fail(res.record ? `Parei na mensagem ${res.record.parts.length + 1} de ${c.parts.length}: ${res.error}` : res.error);
  }
  sentSomething.emit(res.record);
  afterSend(c, res);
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
  if (hit !== current && raw === null) selectTemplate(hit, { auto: true });
  else {
    $('found').hidden = hit !== current;
    drawPreview();
  }
  if (manual) toast(`Canal aberto: #${name}`);
}

export function fillFrom(id, fields) {
  const t = templateOf(id);
  if (!t || !fields || typeof fields !== 'object') return null;
  const next = {};
  for (const f of t.fields) {
    let x = fields[f.key];
    if (x == null) continue;
    if (f.type === 'people') {
      const names = (Array.isArray(x) ? x : String(x).split(/[,\n]/)).map((y) => String(y).trim().toLowerCase());
      const keys = allPeople().filter((p) => names.includes(p.name.toLowerCase())).map((p) => p.key);
      if (keys.length) next[f.key] = keys;
      continue;
    }
    x = (Array.isArray(x) ? x.join('\n') : String(x)).slice(0, 6000);
    if (f.type === 'select' && !f.options.includes(x)) continue;
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(x)) continue;
    next[f.key] = f.type === 'list' ? linesOf(x).join('\n') : x;
  }
  if (t.perPerson)
    for (const p of people)
      for (const key of [`fr_${p}`, `it_${p}`]) {
        const x = fields[key];
        if (x != null) next[key] = linesOf(Array.isArray(x) ? x.join('\n') : String(x)).join('\n').slice(0, 3000);
      }
  if (typeof fields.topico === 'string' && fields.topico.trim()) next.topico = fields.topico.trim().slice(0, 200);
  if (!t.channel && typeof fields.canal === 'string') {
    const channel = channelGroups().flatMap((g) => g.names).find((name) => sameName(name, fields.canal));
    if (channel) next._canal = channel;
  }
  if (typeof fields.titulo_post === 'string' && fields.titulo_post.trim()) next._titulo = fields.titulo_post.trim().slice(0, 100);
  if (!Object.keys(next).length) return null;
  const old = { id, draft: drafts[id], before: current };
  drafts[id] = { ...Object.fromEntries(Object.entries(drafts[id] ?? {}).filter(([k]) => ['_canal', '_mais'].includes(k))), ...next };
  if (t.fields.some((f) => f.extra && next[f.key])) store.set('more', true);
  flushDrafts();
  selectTemplate(id);
  return { template: t, undo: () => { drafts[id] = old.draft ?? {}; flushDrafts(); selectTemplate(old.before); } };
}

export const snapshot = () => ({ template: template(), values: values(), files: files.length });
export { areaRole };

const onInput = (e) => {
  const x = e.target;
  const key = x.dataset.key;
  if (!key) return;
  const v = values();
  v[key] = x.value;
  if (x.tagName === 'TEXTAREA') grow(x);
  if (raw !== null) resetRaw();
  save();
  if (x.tagName === 'SELECT' && template().fields.some((f) => f.when)) {
    drawForm();
    $(x.id)?.focus();
  }
  drawPreview();
};

export function startCompose() {
  $('tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tpl]');
    if (tab) selectTemplate(tab.dataset.tpl);
  });
  $('tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = templates.findIndex((t) => t.id === current) + (e.key === 'ArrowRight' ? 1 : -1);
    selectTemplate(templates[(i + templates.length) % templates.length].id);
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
    if (act === 'more') {
      store.set('more', !store.get('more', false));
      drawForm();
    } else if (act === 'team') go('ajustes', { section: 'equipe' });
    else if (act === 'example') {
      keepQuietly(current);
      drafts[current] = { ...drafts[current], ...template().example() };
      flushDrafts();
      redraw();
    }
  });
  $('form').addEventListener('toggle', (e) => { if (e.target.matches('.tips')) store.set('guide', e.target.open); }, true);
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
  $('raw').addEventListener('input', () => { raw = $('raw').value; grow($('raw'), 2000); drawPreview(); });
  $('send').addEventListener('click', submit);
  $('clear').addEventListener('click', clear);
  $('keep').addEventListener('click', keep);
  $('attach').addEventListener('click', () => $('pickfile').click());
  $('pickfile').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  $('files').addEventListener('click', (e) => {
    const drop = e.target.closest('[data-drop]');
    if (drop) removeFiles([files[Number(drop.dataset.drop)]]);
  });
  let part = 0;
  $('copy').addEventListener('click', async () => {
    const { parts } = read();
    if (part >= parts.length) part = 0;
    if (!(await copy(parts[part]))) return fail('Não deu pra copiar.');
    toast(parts.length > 1 ? `Parte ${part + 1} de ${parts.length} copiada.` : 'Mensagem copiada.', { ms: 2500 });
    part++;
  });
  filesChanged.on(drawPreview);
  team.on(redraw);
  botState.on(drawPreview);
  demandsChanged.on(() => { $('addons').innerHTML = knownAddons().map((n) => `<option value="${esc(n)}">`).join(''); });
  let width = 0;
  new ResizeObserver(([entry]) => {
    if (Math.abs(entry.contentRect.width - width) < 2) return;
    width = entry.contentRect.width;
    fitTitle();
    $('form').querySelectorAll('textarea').forEach((x) => grow(x));
  }).observe($('view-escrever').querySelector('.out'));
  addEventListener('beforeunload', flushDrafts);
  redraw();
}

export const isEditingText = () => editing;
export const stopEditing = () => setEditing(false);
export { closePop };
