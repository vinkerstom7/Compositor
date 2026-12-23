import { $, app, esc, store, today } from './base.js';
import { fillFrom, snapshot } from './compose.js';
import { allDemands, setStatus, toggleItem } from './demandstore.js';
import { MAX, addFiles, fileList, filesLabel, intake, pasted, picture, release, removeFiles } from './files.js';
import { icon } from './icons.js';
import { go } from './nav.js';
import { allPeople, nameOf, people, signature } from './team.js';
import { STATUSES, templates } from './templates.js';
import { channelGroups, knownTopics, warmTopics } from './discord.js';

export const ai = { found: false, name: 'Claude', nick: 'Claudinho' };
const LINE = 20;
const TALL = 140;
const SHOWN = 4;
const TOPICS = ['changelog', 'qa-registros', 'demandas', 'ideias', 'game-design'];
const attached = [];
let turns = [];
let busy = false;
let stopped = false;
let session = 0;

const describeField = (f) => {
  const kind = f.type === 'select' ? `um de: ${f.options.filter(Boolean).join(' | ')}` : f.type === 'people' ? `lista com nomes entre: ${allPeople().map((p) => p.name).join(', ') || 'ninguém cadastrado'}` : f.type === 'date' ? 'data AAAA-MM-DD' : f.type === 'list' ? 'itens, um por linha' : 'texto';
  return `${f.key} (${f.label}${f.required ? ', importante' : ''}; ${kind}${f.ai ? `; ${f.ai}` : ''})`;
};

const describeTemplate = (t) => {
  const fields = t.fields.map(describeField);
  if (t.perPerson) for (const p of people) fields.push(`fr_${p} (área do dia de ${p}, uma ou duas palavras)`, `it_${p} (o que ${p} fez, um item por linha, começando com verbo)`);
  return `- ${t.id}: ${t.label}${t.channel ? ` no canal #${t.channel}` : ' em qualquer canal'}. Campos: ${fields.join('; ')}`;
};

const ABOUT_DEMANDS = /demanda|tarefa|check|marca|desmarca|pront|revis|falta|andamento/i;

function openDemands() {
  const list = allDemands().filter((d) => d.status !== 'pronta').slice(0, 25);
  if (!list.length) return 'Nenhuma demanda aberta.';
  return list.map((d) => `- id ${d.id}: ${[d.addon, d.tarefa].filter(Boolean).join(' — ')} [${d.status}]${d.responsaveis.length ? `, com ${d.responsaveis.map(nameOf).join(', ')}` : ''}. Itens: ${d.itens.map((i) => `${i.id}=${i.texto}${i.feito ? ' (feito)' : ''}`).join('; ') || 'nenhum'}`).join('\n');
}

function rules(text) {
  const { template, values, files } = snapshot();
  const visible = Object.fromEntries(Object.entries(values).filter(([k, v]) => !k.startsWith('_') && String(v ?? '').length));
  const wantsDemands = ABOUT_DEMANDS.test(text);
  return `Você é o ${ai.nick}, o assistente do Gambiarra, um app que monta posts de Discord para uma equipe de addons de Minecraft Bedrock (${people.join(', ') || 'sem nomes cadastrados'}). Quem fala com você é ${signature() || 'alguém da equipe'}. Hoje é ${today()}.

Seu trabalho: transformar o que a pessoa conta em um post no padrão da equipe, preenchendo os campos de UM dos modelos abaixo. O app formata e envia; você só escolhe o modelo e escreve os valores.

Modelos:
${templates.map(describeTemplate).join('\n')}

Regras:
- Responda em português do Brasil, curto, sem emoji.
- Escreva os valores com acentos e ortografia corretos, frases curtas e diretas.
- Use só informação que a pessoa deu. Não invente versão, addon, teste, valor nem link. Se faltar um campo importante, preencha o resto e pergunte em uma frase.
- Campos de lista: um item por linha, sem hífen na frente.
- Quando for preencher, escreva uma frase dizendo o que fez e termine a resposta com um bloco assim, e nada depois dele:
\`\`\`post
{"tpl":"id do modelo","fields":{"campo":"valor"}}
\`\`\`
- Para ajustar um post já preenchido, mande o bloco de novo com todos os campos.
- Se a pessoa só fizer uma pergunta, responda sem o bloco.
- Demanda: o campo itens vira um checklist que dá pra marcar depois. Quebre a tarefa em passos quando a pessoa contar os passos.
- Changelog e QA: o app sozinho responde no post do addon, se ele já existir, ou cria um novo. Escreva o nome do addon igual ao da lista de tópicos.
- Em qualquer modelo de fórum, se a pessoa pedir pra mandar num tópico que já existe, ponha o nome dele em "topico" dentro de fields. Se ela pedir um título diferente, ponha em "titulo_post".
- Menções de cargo: o app coloca sozinho. Você não escreve menção.
- Imagens: você vê as que a pessoa anexa aqui no chat. Use o que aparece nelas pra escrever, sem inventar o que não dá pra ver. Se vier só a imagem, diga em uma frase o que viu e pergunte em qual post ela entra.
- Quando você preenche um post, o app anexa nele sozinho as imagens e os arquivos do chat. Não escreva o nome deles nos campos. Se a pessoa disser que a imagem é só pra você ver, ponha "anexar": false no bloco, fora de fields.
- Pra mandar recado, imagem ou arquivo num canal ou tópico que já existe, inclusive o de uma demanda, use o modelo livre com "canal" e "topico" dentro de fields.

Canais: ${channelGroups().flatMap((g) => g.names).join(', ')}.
Tópicos que o app conhece: ${['ideias', 'game-design', 'demandas', 'qa-registros', 'changelog', 'vendas', 'entregas'].map((c) => `${c}: ${knownTopics(c).slice(0, 25).map((t) => t.name).join(', ') || 'nenhum'}`).join('; ')}.
${wantsDemands ? `\nDemandas abertas agora:\n${openDemands()}\nSe a pessoa pedir pra marcar, desmarcar ou mudar o status de uma demanda que já existe, não use o bloco post. Diga em uma frase o que vai mudar e termine com:\n\`\`\`demanda\n{"id":"id da demanda","marcar":[1],"desmarcar":[],"status":""}\n\`\`\`\nstatus é vazio ou um de: ${STATUSES.join(' | ')}.\n` : ''}
Arquivos que já estão no post: ${files}.
Modelo aberto agora: ${template.id}. Campos já preenchidos: ${JSON.stringify(visible).slice(0, 3000)}`;
}

function parse(text) {
  const m = /```(post|demanda|json)?\s*(\{[\s\S]*\})\s*(?:```|$)/.exec(text);
  const cut = text.indexOf('```');
  let data = null;
  try { data = m ? JSON.parse(m[2]) : null; } catch {}
  return { say: (cut < 0 ? text : text.slice(0, cut)).trim(), kind: m?.[1] === 'demanda' || data?.marcar ? 'demanda' : 'post', data, broken: !!m && !data };
}

const thumbs = (list, over) => `<div class="sentfiles${over ? ' over' : ''}">${list.map((f) => (f.image ? `<img src="${f.url}" alt="${esc(f.name)}" title="${esc(f.name)}">` : `<span>${icon('file', 14)}${esc(f.name)}</span>`)).join('')}</div>`;

function say(kind, text, list = []) {
  const row = document.createElement('div');
  row.className = `turn ${kind}`;
  row.textContent = text;
  if (list.length) row.insertAdjacentHTML('afterbegin', thumbs(list, !!text));
  $('talk').append(row);
  showTalk(true);
  $('talk').scrollTop = 1e6;
  return row;
}

function after(row, text, action) {
  const line = document.createElement('div');
  line.className = 'did';
  line.innerHTML = `${icon('check', 14)}<span>${esc(text)}</span>`;
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `link ${action.kind ?? ''}`.trim();
    button.textContent = action.label;
    button.addEventListener('click', () => { action.run(); button.remove(); });
    line.append(button);
  }
  row.after(line);
  $('talk').scrollTop = 1e6;
}

async function applyDemand(row, data) {
  const id = String(data.id ?? '');
  const d = allDemands().find((x) => x.id === id);
  if (!d) return say('bad', 'Não achei essa demanda na lista.');
  const jobs = [[data.marcar, true], [data.desmarcar, false]].flatMap(([list, on]) => (Array.isArray(list) ? list : []).map((item) => () => toggleItem(id, Number(item), on)));
  if (STATUSES.includes(data.status)) jobs.push(() => setStatus(id, data.status));
  let done = 0;
  const problems = new Set();
  for (const job of jobs) {
    const res = await job();
    if (res.ok) done++;
    if (res.error || res.warning) problems.add(res.error || `Mudou aqui, mas não no Discord. ${res.warning}`);
  }
  if (done) after(row, `Mudei "${d.tarefa || d.titulo}".`, { label: 'Ver', run: () => go('demandas', { id }) });
  for (const text of problems) say('bad', text);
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
  $('asksend').innerHTML = on ? '<i class="stop"></i>' : icon('up', 17);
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

async function fill(row, data) {
  const done = fillFrom(data.tpl, data.fields);
  if (!done) return say('bad', 'Não consegui encaixar a resposta nos campos. Pede de novo com mais detalhe.');
  go('escrever');
  const mine = data.anexar === false ? [] : turns.flatMap((t) => t.files).filter((f) => !f.used);
  const added = mine.length ? await addFiles(mine.map((f) => f.file)) : [];
  for (const f of mine) f.used = true;
  const undo = () => {
    done.undo();
    removeFiles(added);
    for (const f of mine) f.used = false;
  };
  $('talk').querySelectorAll('.undo').forEach((x) => x.remove());
  after(row, `Preenchi ${done.template.label}${added.length ? ` com ${filesLabel(added)}` : ''}. Confere e envia.`, { label: 'Desfazer', kind: 'undo', run: undo });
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
  await warmTopics(TOPICS);
  const { talk, pictures } = await history();
  const res = stopped ? { ok: false, code: 'cancelled' } : await app.ai.ask([{ role: 'user', content: rules(text) }, ...talk], pictures).catch(() => ({ ok: false }));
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
  turns.push({ role: 'assistant', content: res.text, files: [] });
  const { say: words, kind, data, broken } = parse(res.text);
  row.className = 'turn it';
  row.textContent = words || 'Pronto.';
  if (broken) return say('bad', 'A resposta veio quebrada. Pede de novo, uma coisa de cada vez.');
  if (!data) return;
  if (kind === 'demanda') return applyDemand(row, data);
  return fill(row, data);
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
    release(turns.flatMap((t) => t.files));
    turns = [];
    $('talk').textContent = '';
    showTalk(false);
    $('askin').focus();
  });
  setBusy(false);
  showStatus(store.get('ia', null));
  const status = await app.ai.status().catch(() => null);
  store.set('ia', status);
  showStatus(status);
}
