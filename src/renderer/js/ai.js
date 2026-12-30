import { $, app, esc, plain, sleep, store } from './base.js';
import { TOPICS, readAnswer, rulesFor } from './askrules.js';
import { canSend, composing, fillFrom, keepDraft, openOffer, postDone, sendText, settled, submit } from './compose.js';
import { applyEdit, demandOf, lookAtDemands, quoted } from './demandai.js';
import { askRemove, hasUnsaved, onScreen } from './demands.js';
import { channelOf, inThread, loadDemands, topicOf } from './demandstore.js';
import { sameName, warmTopics } from './discord.js';
import { MAX, addFiles, fileList, filesLabel, intake, pasted, picture, release, removeFiles } from './files.js';
import { icon } from './icons.js';
import { currentView, go } from './nav.js';
import { askDrop, recentSent } from './sent.js';
import { lookAtSent, prepareSent, sentOf } from './sentai.js';
import { templateOf, templates } from './templates.js';
import { confirmBox, el, toast } from './ui.js';

export const ai = { found: false, name: 'Claude', nick: 'Claudinho' };
const LINE = 18;
const TALL = 140;
const SHOWN = 4;
const LISTED = 6;
const MARKS = { bad: 'warn', off: 'undo', no: 'close', next: 'history' };
const attached = [];
let turns = [];
let queue = [];
let filled = null;
let busy = false;
let stopped = false;
let session = 0;
let acting = Promise.resolve();

const thumbs = (list, over) => `<div class="sentfiles${over ? ' over' : ''}">${list.map((f) => (f.image ? `<img src="${f.url}" alt="${esc(f.name)}" title="${esc(f.name)}">` : `<span>${icon('file', 14)}${esc(f.name)}</span>`)).join('')}</div>`;

const toEnd = () => { $('talk').scrollTop = 1e6; };

function say(kind, text, list = []) {
  const row = document.createElement('div');
  row.className = `turn ${kind}`;
  row.textContent = text;
  if (list.length) row.insertAdjacentHTML('afterbegin', thumbs(list, !!text));
  $('talk').append(row);
  showTalk(true);
  toEnd();
  return row;
}

function addLine(text, kind = 'wait') {
  const line = el('<div class="did"></div>');
  $('talk').append(line);
  setLine(line, { text, kind });
  return line;
}

function setLine(line, { text, kind = '', list = [], actions = [] }) {
  const shown = list.length > LISTED + 1 ? list.slice(0, LISTED) : list;
  const more = list.length - shown.length;
  line.className = `did ${kind}`.trim();
  line.innerHTML = `${kind === 'wait' ? '<i class="spin"></i>' : icon(MARKS[kind] ?? 'check', 13)}<div><p>${esc(text)}</p>${shown.length ? `<ul>${shown.map((x) => `<li>${esc(x)}</li>`).join('')}${more ? `<li class="rest">e mais ${more}</li>` : ''}</ul>` : ''}${actions.length ? `<div class="deeds">${actions.map((a, i) => `<button type="button" class="${a.main ? 'btn small main' : 'btn small'} ${a.kind ?? ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>`;
  line.onclick = (e) => {
    const button = e.target.closest('button[data-i]');
    if (button && !button.disabled) actions[button.dataset.i].run(button);
  };
  toEnd();
}

function remember(turn, text) {
  turn.content += `\n[O app: ${text}]`;
}

const undoButton = (line, turn, undo) => ({
  label: 'Desfazer',
  kind: 'undo',
  run: async (button) => {
    button.disabled = true;
    button.textContent = 'Desfazendo...';
    const problems = (await undo()) ?? [];
    setLine(line, problems.length ? { text: `Não consegui desfazer tudo. ${[...new Set(problems)].join(' ')}`, kind: 'bad' } : { text: 'Desfeito.', kind: 'off' });
    remember(turn, 'a pessoa desfez isso.');
  }
});

const see = (open) => ({
  label: 'Ver',
  run: () => {
    open();
    leave();
  }
});
const seeDemand = ({ id, added }) => see(() => go('demandas', { id, fresh: added.map((i) => i.id) }));

function follow(id, fresh = []) {
  if (currentView() === 'demandas' && !composing() && !hasUnsaved()) go('demandas', { id, fresh });
}

async function runDemand(data, places, turn) {
  const d = demandOf(data.id);
  if (data.apagar === true && d) {
    const line = addLine(`Esperando você confirmar: apagar ${quoted(d)}.`);
    const gone = await askRemove(d.id);
    const text = gone ? `${quoted(d)} saiu do Discord.` : `Não apaguei ${quoted(d)}.`;
    setLine(line, { text, kind: gone ? '' : 'no' });
    return remember(turn, text);
  }
  const line = addLine(d ? `Mudando ${quoted(d)}...` : 'Procurando a demanda...');
  const edits = Object.keys(data).some((k) => !['id', 'abrir', 'apagar', 'desfazer'].includes(k));
  if (d && data.abrir === true && !edits) {
    go('demandas', { id: d.id });
    return setLine(line, { text: `Abri ${quoted(d)}.` });
  }
  const out = await applyEdit(data, places).catch(() => ({ ok: false, notes: ['Algo deu errado aqui no app. Tenta de novo.'] }));
  const notes = [...new Set(out.notes)].join(' ');
  remember(turn, [out.text, notes].filter(Boolean).join(' '));
  if (!out.ok) return setLine(line, { text: notes, kind: 'bad' });
  const fresh = out.added.map((i) => i.id);
  setLine(line, { text: out.text, list: out.added.map((i) => i.texto), actions: [seeDemand(out), undoButton(line, turn, out.undo)] });
  if (notes) setLine(addLine(''), { text: notes, kind: 'bad' });
  if (data.abrir === true) go('demandas', { id: out.id, fresh });
  else follow(out.id, fresh);
}

async function runSent(data, turn) {
  const line = addLine('Abrindo a mensagem...');
  const r = sentOf(data.mensagem);
  if (data.apagar === true && r) {
    const gone = await askDrop(r.key);
    const text = gone ? 'A mensagem saiu do Discord.' : 'Não apaguei a mensagem.';
    setLine(line, { text, kind: gone ? '' : 'no' });
    return remember(turn, text);
  }
  if (r && data.abrir === true && data.texto == null && data.trocar == null) {
    go('enviadas', { message: r.parts[0].id });
    return setLine(line, { text: 'Abri a mensagem.' });
  }
  const out = prepareSent(data);
  remember(turn, [out.text, ...out.notes].filter(Boolean).join(' '));
  if (!out.ok) return setLine(line, { text: out.notes.join(' '), kind: 'bad' });
  out.open();
  setLine(line, { text: out.text, list: out.list, actions: [see(out.open)] });
  if (out.notes.length) setLine(addLine(''), { text: out.notes.join(' '), kind: 'bad' });
}

const chatFiles = () => turns.flatMap((t) => t.files);
const bare = (name) => plain(name).replace(/\.[^.]*$/, '');

function filesFor(anexar) {
  if (anexar === false) return [];
  if (!Array.isArray(anexar) || !anexar.length) return chatFiles().filter((f) => !f.used);
  return chatFiles().filter((f) => anexar.some((name) => bare(name) === bare(f.name)));
}

const templateId = (raw) => (templateOf(raw) ? raw : (templates.find((t) => plain(t.label) === plain(raw))?.id ?? ''));

function placed(tpl, fields) {
  const ref = typeof fields?.topico === 'string' ? fields.topico.trim() : '';
  const d = ref && demandOf(ref);
  if (!d) return fields;
  const free = !templateOf(tpl)?.channel && (!fields.canal || sameName(fields.canal, channelOf(d)));
  return /^D\d+$/i.test(ref) || tpl === 'dem' || free ? { ...fields, canal: channelOf(d), topico: inThread(d) ? topicOf(d) : '' } : fields;
}

const labelOf = (id) => (id === 'livre' ? 'Mensagem livre' : (templateOf(id)?.label ?? 'Post'));

function describePost({ tpl, fields }) {
  const { tarefa, addon, nome, assunto, texto } = fields ?? {};
  const name = String(tarefa || addon || nome || assunto || texto || '').trim().split('\n')[0];
  return `${labelOf(templateId(tpl))}${name ? ` “${name.length > 60 ? `${name.slice(0, 59).trimEnd()}…` : name}”` : ''}`;
}

async function runPost(item) {
  const { data, line, turn } = item;
  setLine(line, { text: `Preenchendo ${describePost(data)}...`, kind: 'wait' });
  await settled();
  const tpl = templateId(data.tpl);
  const done = fillFrom(tpl, placed(tpl, data.fields), { spare: filled?.id !== tpl || filled.queued || !filled.done.untouched(), mine: filled?.id === tpl });
  if (!done) {
    remember(turn, 'não consegui encaixar o post nos campos.');
    return setLine(line, { text: 'Não consegui encaixar a resposta nos campos. Pede de novo com mais detalhe.', kind: 'bad' });
  }
  done.show();
  const mine = filesFor(data.anexar);
  const added = mine.length ? await addFiles(mine.map((f) => f.file)) : [];
  const old = new Map(mine.map((f) => [f, f.used]));
  for (const f of mine) f.used = true;
  const undo = () => {
    done.undo();
    removeFiles(added);
    for (const [f, used] of old) f.used = used;
    if (filled?.line === line) filled = null;
  };
  if (filled) setLine(filled.line, { text: filled.text });
  const { list: offers } = openOffer();
  const text = `Preenchi ${item.queued ? describePost(data) : labelOf(tpl)}${added.length ? ` com ${filesLabel(added)}` : ''}.`;
  filled = { line, done, undo, turn, text, id: done.template.id, queued: item.queued };
  const actions = [
    { label: sendText(), main: true, kind: 'post', run: sendFilled },
    ...(offers.length ? [{ label: offers.length === 1 ? `Somar em ${quoted(offers[0])}` : 'Somar em outra demanda', run: joinFilled }] : []),
    undoButton(line, turn, undo)
  ];
  setLine(line, { text: `${text}${done.kept ? ' O que estava lá foi pra Rascunhos.' : ''} Confere e envia.`, actions });
  if (data.rascunho === true) return stashFilled();
  if (data.enviar === true) return confirmSend();
}

function stashFilled() {
  const { line, turn, done } = filled;
  done.show();
  keepDraft({ quiet: true });
  filled = null;
  setLine(line, { text: 'Guardei em Rascunhos.', actions: [see(() => go('enviadas', { tab: 'rascunhos' }))] });
  remember(turn, 'guardei em Rascunhos.');
  return nextPost();
}

async function confirmSend() {
  const mine = filled?.done.waiting() ? filled : null;
  if (mine) mine.done.show();
  else if (!composing()) go('escrever');
  if (!canSend()) return say('bad', 'Não tem nada pronto pra enviar.');
  const where = sendText();
  if (await confirmBox({ title: `${where}?`, text: 'Vai do jeito que está na prévia.', options: [{ value: 'yes', label: 'Enviar' }] })) await submit();
}

async function sendFilled(button) {
  if (!filled?.done.waiting()) return setLine(button.closest('.did'), { text: 'Esse post já saiu ou foi limpo.', kind: 'no' });
  filled.done.show();
  if (button.textContent !== sendText()) {
    button.textContent = sendText();
    return toast('O destino mudou. Confere e clica de novo.');
  }
  button.disabled = true;
  if (!(await submit())) button.disabled = false;
}

async function joinFilled(button) {
  if (!filled?.done.waiting()) return setLine(button.closest('.did'), { text: 'Esse post já saiu ou foi limpo.', kind: 'no' });
  const { line, turn } = filled;
  filled.done.show();
  const out = await openOffer().join(button);
  if (!out) return;
  filled = null;
  setLine(line, { text: out.text, list: out.added.map((i) => i.texto), actions: [seeDemand(out), undoButton(line, turn, out.undo)] });
  remember(turn, out.text);
  nextPost();
}

function nextPost() {
  const item = queue.shift();
  return item ? runPost(item) : undefined;
}

function runPosts(posts, turn) {
  for (const item of queue) setLine(item.line, { text: `${describePost(item.data)} ficou de fora.`, kind: 'no' });
  queue = posts.map((data) => ({ data, turn, queued: posts.length > 1, line: addLine('') }));
  for (const item of queue.slice(1)) setLine(item.line, { text: `${describePost(item.data)} vem depois que o de cima sair.`, kind: 'next', actions: [{ label: 'Preencher agora', run: () => { queue = queue.filter((x) => x !== item); runPost(item); } }] });
  return nextPost();
}

async function run(blocks, places, turn) {
  if (blocks.some((b) => b.data.desfazer === true) && filled) {
    if (filled.done.untouched()) {
      const { line, undo } = filled;
      undo();
      setLine(line, { text: 'Limpei esse post: não era isso.', kind: 'off' });
    } else setLine(addLine(''), { text: 'O post aberto ficou como está, porque você já mexeu nele.', kind: 'no' });
  }
  const posts = [];
  for (const { kind, data } of blocks) {
    const { id, itens, adicionar, ...fields } = data;
    if (kind === 'demanda' && id == null) posts.push({ tpl: 'dem', fields: { ...fields, ...fields.mudar, itens: itens ?? adicionar } });
    else if (kind === 'demanda') await runDemand(data, places, turn);
    else if (kind === 'mensagem') await runSent(data, turn);
    else posts.push(data);
  }
  const fresh = posts.filter((p) => p.tpl !== undefined || p.fields);
  const alone = posts.find((p) => !fresh.includes(p));
  if (fresh.length && alone) Object.assign(fresh.at(-1), alone);
  if (fresh.length) await runPosts(fresh, turn);
  else if (posts.some((p) => p.rascunho === true) && filled?.done.waiting()) stashFilled();
  else if (posts.some((p) => p.enviar === true)) await confirmSend();
  else if (blocks.length) for (const f of chatFiles()) f.used = true;
}

const problem = (code) =>
  ({
    login: `O ${ai.nick} está sem conta neste PC. Abre o ${ai.name}, entra na sua conta e tenta de novo.`,
    timeout: `O ${ai.nick} demorou demais pra responder. Tenta de novo.`,
    old: `O ${ai.name} deste PC é antigo e ainda não recebe imagem por aqui. Atualiza ele, ou pede só com texto.`,
    missing: 'Não achei o Claude Code nem o Codex neste PC. Dá pra preencher na mão.',
    rate_limited: `O limite do seu plano do ${ai.name} acabou por agora. Dá pra preencher na mão.`,
    cancelled: 'Parado.'
  })[code] ?? `Não consegui falar com o ${ai.nick} agora. Tenta de novo.`;

function setBusy(on) {
  busy = on;
  $('ask').classList.toggle('busy', on);
  $('asksend').innerHTML = on ? '<i class="stop"></i>' : icon('up', 14);
  $('asksend').setAttribute('aria-label', on ? 'Parar' : 'Pedir');
}

function drawAttached() {
  $('askfiles').hidden = !attached.length;
  $('askfiles').innerHTML = fileList(attached, 'askdrop');
  $('askfile').dataset.count = attached.length || '';
}

export async function attach(list) {
  attached.push(...(await intake(list, MAX - attached.length)));
  drawAttached();
  $('askin').focus();
}

async function history() {
  const recent = turns.slice(-8);
  const shown = recent.flatMap((t) => t.files).filter((f) => f.image).slice(-SHOWN);
  const seen = (await Promise.all(shown.map(async (f) => ({ f, pic: await picture(f).catch(() => null) })))).filter((x) => x.pic);
  const label = (f) => {
    const at = seen.findIndex((x) => x.f === f);
    return at < 0 ? f.name : `imagem ${at + 1} (${f.name})`;
  };
  const talk = recent.map((t) => ({ role: t.role, content: [t.content, t.files.length ? `[Anexou ${t.files.map(label).join(', ')}]` : ''].filter(Boolean).join('\n') }));
  return { talk, pictures: seen.map((x) => x.pic) };
}

async function request(raw) {
  if (busy) {
    stopped = true;
    return app.ai.cancel();
  }
  const text = raw.trim();
  if (!text && !attached.length) return;
  const list = attached.splice(0);
  $('askin').value = '';
  drawAttached();
  size();
  say('me', text, list);
  turns.push({ role: 'user', content: text, files: list });
  const row = say('it wait', list.some((f) => f.image) ? 'Olhando a imagem...' : 'Pensando...');
  const mine = session;
  stopped = false;
  setBusy(true);
  await acting;
  await Promise.race([Promise.allSettled([warmTopics(TOPICS), loadDemands(), recentSent()]), sleep(2500)]);
  const { talk, pictures } = await history();
  const words = talk.map((t) => t.content).join('\n');
  const { places, text: demands } = lookAtDemands(words, onScreen());
  const rules = rulesFor({ nick: ai.nick, demands, sent: await lookAtSent(words) });
  const res = stopped ? { ok: false, code: 'cancelled' } : await app.ai.ask([{ role: 'user', content: rules }, ...talk], pictures).catch(() => ({ ok: false }));
  setBusy(false);
  if (mine !== session) return;
  if (!res.ok) {
    turns.pop();
    row.className = 'turn bad';
    row.textContent = problem(res.code);
    if (!$('askin').value) $('askin').value = text;
    attached.unshift(...list);
    drawAttached();
    size();
    return;
  }
  const turn = { role: 'assistant', content: res.text, files: [] };
  turns.push(turn);
  const { words: answer, blocks, broken } = readAnswer(res.text);
  row.className = 'turn it';
  row.textContent = answer || 'Pronto.';
  acting = run(blocks, places, turn).catch(() => say('bad', 'Algo deu errado aqui no app. Tenta de novo.'));
  await acting;
  if (broken) say('bad', blocks.length ? 'Uma parte da resposta veio quebrada. Pede de novo só o que faltou.' : 'A resposta veio quebrada. Pede de novo, uma coisa de cada vez.');
}

function size() {
  const box = $('askin');
  const active = $('ask').classList.contains('active');
  box.style.height = `${LINE}px`;
  const full = active ? box.scrollHeight : LINE;
  const limit = Math.max(LINE, Math.min(TALL, innerHeight * 0.35));
  box.style.height = `${Math.min(full, limit)}px`;
  $('ask').classList.toggle('tall', full > LINE);
  $('ask').classList.toggle('long', full > limit);
  if (!active) box.scrollTop = 0;
}

function showTalk(on) {
  $('talkbox').hidden = !on;
  $('ask').classList.toggle('open', on);
  if (on) $('talk').scrollTop = 1e6;
}

function enter() {
  $('ask').classList.add('active');
  showTalk($('talk').childElementCount > 0);
  size();
}

function leave() {
  $('ask').classList.remove('active');
  if (!busy) showTalk(false);
  size();
}

export function showStatus(status) {
  ai.found = !!status?.found;
  ai.name = status?.provider === 'codex' ? 'Codex' : 'Claude';
  ai.nick = ai.name === 'Codex' ? 'Codex' : 'Claudinho';
  $('askslot').hidden = !ai.found;
  $('askin').placeholder = `Conta o que você fez e o ${ai.nick} preenche`;
  $('askin').title = `Cada pedido usa um pouco do seu plano do ${ai.name}. Preencher na mão não gasta.`;
  return ai.found;
}

export async function startAi() {
  $('ask').addEventListener('submit', (e) => { e.preventDefault(); request($('askin').value); });
  $('askin').addEventListener('focus', enter);
  $('ask').addEventListener('focusout', (e) => { if (document.hasFocus() && !$('ask').contains(e.relatedTarget)) leave(); });
  $('ask').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,textarea,.talkbox')) return;
    e.preventDefault();
    $('askin').focus();
  });
  document.addEventListener('pointerdown', (e) => { if (!$('ask').contains(e.target)) leave(); });
  addEventListener('resize', size);
  $('askin').addEventListener('input', size);
  $('ask').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || (!$('askin').value && !attached.length && $('talkbox').hidden)) return;
    e.stopPropagation();
    document.activeElement.blur();
  });
  $('askin').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (!busy) request($('askin').value);
  });
  $('askfile').addEventListener('click', () => $('askpick').click());
  $('askpick').addEventListener('change', (e) => { attach(e.target.files); e.target.value = ''; });
  $('askfiles').addEventListener('click', (e) => {
    const drop = e.target.closest('[data-askdrop]');
    if (!drop) return;
    release(attached.splice(Number(drop.dataset.askdrop), 1));
    drawAttached();
    $('askin').focus();
  });
  $('ask').addEventListener('paste', (e) => {
    const list = pasted(e);
    if (!list.length) return;
    e.preventDefault();
    e.stopPropagation();
    attach(list);
  });
  $('asknew').addEventListener('click', () => {
    if (busy) app.ai.cancel();
    session++;
    release(chatFiles());
    turns = [];
    queue = [];
    filled = null;
    $('talk').textContent = '';
    showTalk(false);
    $('askin').focus();
  });
  postDone.on(({ id, clean }) => {
    if (filled?.id === id) {
      setLine(filled.line, { text: `${filled.text.replace(/\.$/, '')}, e já foi.` });
      remember(filled.turn, 'a pessoa enviou esse post.');
      filled = null;
    }
    if (clean) nextPost();
  });
  setBusy(false);
  showStatus(store.get('ia', null));
  const status = await app.ai.status().catch(() => null);
  store.set('ia', status);
  showStatus(status);
}
