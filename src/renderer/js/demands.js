import { byMe, isUnread, latestOf, readDemand, shortStory } from './activity.js';
import { $, ago, app, copy, dayFull, dayShort, daysUntil, dueLabel, esc, isId, plain, plural, store, today, whenOf } from './base.js';
import { bot, botState } from './bot.js';
import { hasDraft, isEditingText, openDraft, selectTemplate, suggestAddon } from './compose.js';
import { quoted } from './demandai.js';
import { MAX_ITEMS, allDemands, callQa, changeDemand, changeItems, channelOf, closeVisit, continueDemand, createDemand, demandsChanged, findDemand, forgetDemand, historyOf, importOld, inThread, isLocal, isMine, isNew, loadDemands, localCount, markSeen, moveToBot, oldTopics, opensTopic, progress, removeDemand, restore, retrySync, setStatus, siblingsOf, toggleItem, topicOf } from './demandstore.js';
import { coreName } from './discord.js';
import { onFileClick, onFileMenu, rowOf, thumbs } from './filerows.js';
import { arrive, lastAddon, lookAt } from './focus.js';
import { icon } from './icons.js';
import { filesAt, isOn, libraryChanged } from './librarystore.js';
import { currentView, go, register } from './nav.js';
import { COLOR } from './preview.js';
import { allPeople, areaRole, nameOf, roleId, team } from './team.js';
import { AREA_LABEL, STATUSES, STATUS_LABEL } from './templates.js';
import { linesOf } from './text.js';
import { confirmBox, empty, fail, foldButton, foldMark, grow, menu, patch, put, segment, spark, toast } from './ui.js';

const FIELDS = ['tarefa', 'addon', 'oque', 'area', 'prazo', 'pronto', 'arquivos', 'responsaveis'];
const LINGER = 1100;
const WIDE = '(min-width: 860px)';

let tab = store.get('demtab', '') === 'minhas' ? 'minhas' : 'todas';
let search = '';
let showDone = false;
let openId = '';
let making = false;
let edit = null;
let base = null;
let renaming = 0;
let paintThumbs = null;
const started = new Map();
const resting = new Set();

const order = { fazendo: 0, 'em revisão': 1, 'a fazer': 2, pronta: 3 };
const byUrgency = (a, b) => (a.prazo || '9999').localeCompare(b.prazo || '9999') || order[a.status] - order[b.status] || b.criada - a.criada;
const isDone = (d) => d.status === 'pronta';
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : (names[0] ?? ''));

function lists() {
  const all = allDemands();
  const open = all.filter((d) => !isDone(d)).sort(byUrgency);
  return { todas: open, minhas: open.filter(isMine), prontas: all.filter(isDone).sort((a, b) => b.mudou - a.mudou) };
}

function byAddon(list) {
  const groups = Map.groupBy(list, (d) => coreName(d.addon));
  return [...groups].sort(([a], [b]) => (a === '') - (b === '')).map(([core, items]) => ({ core, label: items[0].addon || 'Sem addon', items }));
}

export function badge() {
  const { minhas, todas } = lists();
  const mine = minhas.length || todas.length;
  const late = (minhas.length ? minhas : todas).some((d) => d.prazo && daysUntil(d.prazo) < 0);
  return { count: mine, late };
}

const owners = (d) => d.responsaveis.map(nameOf).join(', ');
const nameFor = (d) => d.tarefa || d.titulo || 'Sem título';

function leftOf(d) {
  const { done, total } = progress(d);
  const left = total - done;
  return !total || isDone(d) ? '' : left ? `${left === 1 ? 'falta' : 'faltam'} ${left}` : 'tudo feito';
}

function ring(d) {
  const { done, total } = progress(d);
  if (isDone(d)) return `<span class="ring full" style="--c:${COLOR.pronta}">${icon('check', 10)}</span>`;
  const share = total ? Math.max(4, Math.round((done / total) * 100)) : d.status === 'a fazer' ? 0 : 100;
  return `<span class="ring" style="--c:${COLOR[d.status]};--p:${share}" title="${STATUS_LABEL[d.status]}"></span>`;
}

function dueOf(d) {
  const text = isDone(d) ? '' : dueLabel(d.prazo);
  const days = daysUntil(d.prazo);
  return text && { text, kind: days < 0 ? 'late' : days <= 1 ? 'soon' : '' };
}

function rowFor(d, { addon = false } = {}) {
  const due = dueOf(d);
  const left = leftOf(d);
  const story = isNew(d) && latestOf(d.id);
  const said = story && !byMe(story) ? shortStory(story) : '';
  const about = said || [addon ? d.addon : '', owners(d)].filter(Boolean).join(', ') || 'Sem responsável';
  return `<button type="button" class="row" role="option" aria-selected="${!making && d.id === openId}" data-id="${esc(d.id)}">${ring(d)}<span class="rowtext"><b>${isNew(d) ? '<i class="fresh" title="Mudou desde a última vez"></i>' : ''}${esc(nameFor(d))}</b><small${said ? ' class="said-by"' : ''}>${esc(about)}</small></span><span class="rowend">${due ? `<small class="${due.kind}">${esc(due.text)}</small>` : ''}${left ? `<em>${left}</em>` : ''}${d.atrasada ? `<small class="late">${icon('warn', 12)}</small>` : ''}</span></button>`;
}

function nothing(anyDone) {
  if (search) return anyDone ? '' : '<p class="none">Nada com esse texto.</p>';
  if (tab === 'minhas' && allDemands().length) return `<p class="none">${bot.person || store.get('who', '') ? 'Nenhuma demanda aberta com você.' : 'Coloca seu nome em Ajustes pra eu saber quais são suas.'}</p>`;
  return empty({ title: 'Nada aberto', text: 'Cria uma demanda e ela aparece aqui, com checklist pra marcar.', action: { id: 'new', label: 'Nova demanda' } });
}

function drawList() {
  const all = lists();
  const late = all.todas.filter((d) => d.prazo && daysUntil(d.prazo) < 0).length;
  $('dsub').textContent = late ? plural(late, 'atrasada', 'atrasadas') : '';
  $('dsub').classList.toggle('late', late > 0);
  put($('dseg'), segment('demandas', [
    { id: 'todas', label: 'Todas', count: all.todas.length },
    { id: 'minhas', label: 'Minhas', count: all.minhas.length }
  ], tab));
  const text = plain(search);
  const fits = (d) => !text || plain([nameFor(d), d.addon, owners(d), d.oque, ...d.itens.map((i) => i.texto)].join(' ')).includes(text);
  const open = all[tab].filter(fits);
  const done = all.prontas.filter((d) => fits(d) && (tab === 'todas' || isMine(d)));
  const none = open.length ? '' : nothing(done.length);
  patch($('drows'), [
    ...byAddon(open).flatMap((g) => [{ key: `addon:${g.core}`, html: `<div class="group">${esc(g.label)}</div>` }, ...g.items.map((d) => ({ key: d.id, html: rowFor(d) }))]),
    ...(none ? [{ key: ':none', html: none }] : []),
    ...(done.length ? [{ key: ':done', html: foldButton('done', showDone || !!text, 'Prontas', done.length) }] : []),
    ...(showDone || text ? done.map((d) => ({ key: d.id, html: rowFor(d, { addon: true }) })) : [])
  ]);
  $('dnewdot').hidden = making || !hasDraft('dem');
  drawNote();
}

function drawNote() {
  const old = oldTopics().length;
  const box = $('dnote');
  const notes = [];
  if (old) notes.push(`<p>${plural(old, 'demanda antiga saiu', 'demandas antigas saíram')} pelo app e ainda não ${old === 1 ? 'está' : 'estão'} aqui.</p><button type="button" class="btn small" data-act="import">Trazer pra lista</button>`);
  if (bot.linked && localCount()) notes.push(`<p>${plural(localCount(), 'demanda só existe', 'demandas só existem')} neste PC.</p><button type="button" class="btn small" data-act="move">Passar pro bot</button>`);
  else if (!bot.linked) notes.push('<p>A lista é só deste PC. Com o bot ela fica igual pra equipe e os checks viram botão no Discord.</p><button type="button" class="btn small" data-act="bot">Conectar ao bot</button>');
  else if (!bot.online) notes.push('<p>O bot está fora do ar. Mostrando a última lista que chegou.</p>');
  put(box, notes.map((n) => `<div class="note">${n}</div>`).join(''));
}

function drawPane() {
  $('dnova').hidden = !making;
  $('ddetail').hidden = making;
  $('view-demandas').classList.toggle('open', making || !!findDemand(openId));
}

function openNew() {
  making = true;
  suggestAddon(findDemand(openId)?.addon ?? lastAddon());
  drawPane();
  selectTemplate('dem');
  drawList();
}

const closeNew = () => go('demandas', { nova: false });
const firstField = () => [...$('form').querySelectorAll('input[type=text],textarea')].find((x) => !x.value)?.focus();

const pick = (d) => Object.fromEntries(FIELDS.map((k) => [k, k === 'prazo' ? d.prazo || '' : k === 'responsaveis' ? [...d.responsaveis] : d[k] || '']));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dirtyKeys = () => (edit ? FIELDS.filter((k) => !same(edit[k], base[k])) : []);

function begin(d) {
  base = pick(d);
  edit = pick(d);
}

function showField(key) {
  if (key === 'responsaveis') return drawOwners();
  const input = $('ddetail').querySelector(`[data-f="${key}"]`);
  if (!input || input.value === edit[key]) return;
  input.value = edit[key];
  if (input.tagName === 'TEXTAREA') grow(input);
}

function follow(d, saved = []) {
  const next = pick(d);
  for (const key of FIELDS) {
    const mine = !same(edit[key], base[key]) && !saved.includes(key);
    base[key] = next[key];
    if (mine) continue;
    edit[key] = next[key];
    showField(key);
  }
}

const itemRow = (i) =>
  `<li data-item="${i.id}" class="${i.feito ? 'done' : ''}"${renaming === i.id || i.feito ? '' : ' draggable="true"'}>${
    renaming === i.id
      ? `<span class="tick"></span><input class="rename" value="${esc(i.texto)}" maxlength="120" aria-label="Texto do item">`
      : `<button type="button" class="tick" role="checkbox" aria-checked="${i.feito}" aria-label="${esc(i.texto)}">${icon('check', 11)}</button><span class="what"><span>${esc(i.texto)}</span></span>${i.feito ? `<small>${esc([i.por, i.em ? whenOf(i.em) : ''].filter(Boolean).join(', '))}</small>` : ''}<span class="itemtools"><button type="button" data-do="rename" aria-label="Mudar o texto" title="Mudar o texto">${icon('write', 13)}</button><button type="button" data-do="drop" aria-label="Tirar item" title="Tirar">${icon('close', 13)}</button>${i.feito ? '' : `<i title="Arrastar">${icon('grip', 13)}</i>`}</span>`
  }</li>`;

function drawItems(d) {
  const { done, total } = progress(d);
  const left = total - done;
  const below = d.itens.filter((i) => i.feito && !resting.has(i.id)).sort((a, b) => (b.em || 0) - (a.em || 0));
  const rows = (list) => list.map((i) => ({ key: i.id, html: itemRow(i) }));
  patch($('ditems'), rows(d.itens.filter((i) => !below.includes(i))));
  patch($('ddones'), rows(below));
  $('dleft').textContent = !total ? 'Checklist' : left ? `${left === 1 ? 'Falta' : 'Faltam'} ${left}` : 'Tudo feito';
  $('dcount').textContent = !total ? '' : left ? `de ${total}` : plural(total, 'item', 'itens');
  $('dbar').style.width = total ? `${(done / total) * 100}%` : '0%';
  $('dbar').parentElement.hidden = !total;
  $('dreview').hidden = !total || left > 0 || !['a fazer', 'fazendo'].includes(d.status);
  $('ddone').hidden = !below.length;
  const [last] = below;
  if (last) put($('ddone').firstElementChild, foldMark(plural(below.length, 'feito', 'feitos'), last.em ? `último: ${[last.texto.replace(/[\s.,;]+$/, ''), last.por, whenOf(last.em)].filter(Boolean).join(', ')}` : ''));
  $('dadd').querySelector('input').placeholder = total >= MAX_ITEMS ? 'Adicionar item (já são 25, vai pra uma parte 2)' : 'Adicionar item';
  $('ddetail').querySelector('.rename')?.focus();
}

function rest(id) {
  resting.add(id);
  setTimeout(() => {
    const d = resting.delete(id) && !renaming && edit && findDemand(openId);
    if (d) drawItems(d);
  }, LINGER);
}

function drawStatus(d) {
  $('dstatus').style.setProperty('--c', COLOR[d.status]);
  put($('dstatus'), `<i></i>${STATUS_LABEL[d.status]}${icon('down', 12)}`);
  $('dwarn').hidden = !d.atrasada;
  if (d.atrasada) $('dwarn').innerHTML = `${icon('warn', 14)}<span>Mudou aqui, mas não no Discord. ${esc(d.atrasada)}</span>${d.sumiu ? '<button type="button" class="link" data-act="forget">Tirar da lista</button>' : '<button type="button" class="link" data-act="retry">Tentar de novo</button>'}`;
}

const dayNear = (day) => (day.startsWith(today().slice(0, 4)) ? dayShort(day) : dayFull(day));

function drawFacts(d) {
  const due = dueOf(d);
  const who = listed(d.responsaveis.map(nameOf)) || 'Sem responsável';
  put($('dabout'), [d.addon && `<span class="ad">${esc(d.addon)}</span>`, `<span>${esc(who)}</span>`, d.data && `<span>passada em ${dayNear(d.data)}</span>`, due && `<span class="${due.kind}">${esc(due.text)}</span>`].filter(Boolean).join(''));
  $('dbrief').hidden = !d.oque;
  put($('dbrief'), `<span>${esc(d.oque)}</span>`);
  const facts = [AREA_LABEL[d.area], d.prazo && `prazo ${dayNear(d.prazo)}`, d.pronto && 'pronto quando', d.arquivos && 'arquivos'].filter(Boolean);
  put($('dmore').firstElementChild, foldMark('Detalhes', facts.length ? facts.join(', ') : 'contexto, prazo, área e histórico'));
}

const spot = (d) => (inThread(d) ? 'tópico' : 'canal');

function kinRow(d) {
  return `<button type="button" class="kinrow" data-kin="${esc(d.id)}">${ring(d)}<span>${esc(nameFor(d))}</span><small>${esc(owners(d))}</small><em>${leftOf(d)}</em></button>`;
}

function drawKin(d) {
  const list = siblingsOf(d);
  $('dfamily').hidden = !list.length;
  $('dkinhead').textContent = `No mesmo ${spot(d)}`;
  patch($('dkin'), list.map((x) => ({ key: x.id, html: kinRow(x) })));
}

const filesOf = (d) => (isOn() && inThread(d) ? filesAt(topicOf(d)) : []);

function drawFiles(d) {
  const list = filesOf(d);
  $('dfiles').hidden = !list.length;
  if (!list.length) return;
  const used = list.filter((e) => e.used);
  const left = list.filter((e) => !e.used).sort((a, b) => b.waiting - a.waiting);
  const waiting = left.filter((e) => e.waiting).length;
  const rows = (entries) => entries.map((e) => ({ key: e.id, html: rowOf(e, { spot: false }) }));
  $('dfcount').textContent = waiting ? `${waiting} pra colocar no addon` : left.length ? plural(left.length, 'item', 'itens') : '';
  patch($('dfrows'), rows(left));
  patch($('dfold'), rows(used));
  $('dfused').hidden = !used.length;
  put($('dfused').firstElementChild, foldMark(`${used.length} já no addon`));
  paintThumbs(list);
}

function sendFile(d) {
  openDraft('livre', { texto: '', _canal: channelOf(d), topico: topicOf(d) });
  $('attach').click();
}

const newPeople = (chosen) => allPeople().map((p) => `<button type="button" class="chip" aria-pressed="${chosen.includes(p.key)}" data-newperson="${esc(p.key)}">${esc(p.name)}</button>`).join('');
const areaOptions = (area) => ['', ...Object.keys(AREA_LABEL)].map((a) => `<option value="${a}"${a === area ? ' selected' : ''}>${AREA_LABEL[a] || 'Sem área'}</option>`).join('');

function drawBeside(d) {
  const f = started.get(d.id);
  $('dbeside').innerHTML = f?.open
    ? `<form class="newlist" id="newlist" autocomplete="off">
        <div class="field wide"><label for="n_tarefa">Nome do checklist</label><input id="n_tarefa" data-new="tarefa" type="text" maxlength="90" value="${esc(f.tarefa)}" placeholder="Partículas"></div>
        <div class="field wide"><label for="n_itens">Itens</label><textarea id="n_itens" data-new="itens" rows="4" placeholder="Um por linha">${esc(f.itens)}</textarea></div>
        ${allPeople().length ? `<div class="field wide"><label>Quem vai fazer</label><div class="chips" id="n_people">${newPeople(f.responsaveis)}</div></div>` : ''}
        <div class="field"><label for="n_prazo">Prazo</label><input id="n_prazo" data-new="prazo" type="date" value="${esc(f.prazo)}"></div>
        <div class="field"><label for="n_area">Área</label><select id="n_area" data-new="area">${areaOptions(f.area)}</select></div>
        <div class="newrow"><button class="btn main">Criar neste ${spot(d)}</button><button type="button" class="btn" data-act="nolist">Cancelar</button></div>
      </form>`
    : `<div class="besides"><button type="button" class="beside" data-act="newlist">${icon('tasks', 14)}${f ? 'Continuar o outro checklist' : `Outro checklist neste ${spot(d)}`}</button>${inThread(d) ? `<button type="button" class="beside" data-act="sendfile">${icon('clip', 14)}Mandar arquivo neste tópico</button>` : ''}</div>`;
  const text = $('n_itens');
  if (text) grow(text);
}

function openBeside() {
  const d = findDemand(openId);
  started.set(d.id, { tarefa: '', itens: '', prazo: '', area: d.area || '', responsaveis: [...d.responsaveis], ...started.get(d.id), open: true });
  drawBeside(d);
  $('n_tarefa').focus();
  $('newlist').scrollIntoView({ block: 'nearest' });
}

async function createBeside(form) {
  const d = findDemand(openId);
  const f = started.get(d.id);
  const button = form.querySelector('.main');
  if (button.disabled) return;
  const tarefa = f.tarefa.trim();
  const twin = [d, ...siblingsOf(d)].some((x) => plain(nameFor(x)) === plain(tarefa));
  if (!tarefa || twin) {
    fail(twin ? `Já tem “${tarefa}” neste ${spot(d)}. Dá outro nome.` : 'Dá um nome pro checklist.');
    return $('n_tarefa').focus();
  }
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Criando...';
  const role = roleId(areaRole(f.area));
  const res = await createDemand(
    { addon: d.addon, tarefa, area: f.area, responsaveis: [...f.responsaveis], prazo: f.prazo || null, data: today(), oque: '', pronto: '', arquivos: '', status: 'a fazer', itens: linesOf(f.itens).map((texto) => ({ texto: texto.slice(0, 120) })) },
    { channel: channelOf(d), topic: inThread(d) ? topicOf(d) : '', pings: role ? `<@&${role}>` : '' }
  );
  button.disabled = false;
  button.textContent = label;
  if (!res.ok) return fail(res.error);
  started.delete(d.id);
  if (res.left) started.set(res.demand.id, { ...f, tarefa: res.left.tarefa, itens: res.left.itens.join('\n'), open: true });
  if (openId === d.id && currentView() === 'demandas' && !making) show(res.demand.id);
  if (res.warning) return fail(`${res.warning} O que faltou ficou aqui embaixo, pra tentar de novo.`, { ms: 14000 });
  const nameless = isLocal(res.demand) ? [] : f.responsaveis.filter((k) => !isId(k));
  const more = res.demands.length > 1 ? ` Saiu em ${res.demands.length} partes, porque cabem ${MAX_ITEMS} itens em cada uma.` : nameless.length ? ` Falta o ID do Discord de ${nameless.map(nameOf).join(' e ')} em Ajustes pra entrar como responsável.` : '';
  toast(`${quoted(res.demand)} criado no mesmo ${spot(d)}.${more}`, { ms: 8000, actions: [{ label: 'Abrir', run: () => app.openDiscord(res.demand.link) }, { label: 'Voltar pro outro', run: () => go('demandas', { id: d.id }) }] });
}

function drawSave() {
  const bar = $('dsave');
  const was = bar.hidden;
  bar.hidden = !dirtyKeys().length;
  if (was && !bar.hidden && $('ddetail').contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
}

function drawOwners() {
  const known = allPeople();
  const extra = edit.responsaveis.filter((k) => !known.some((p) => p.key === k)).map((key) => ({ key, name: nameOf(key) }));
  put($('downers'), [...known, ...extra].map((p) => `<button type="button" class="chip" aria-pressed="${edit.responsaveis.includes(p.key)}" data-person="${esc(p.key)}">${esc(p.name)}</button>`).join('') || '<button type="button" class="link" data-act="team">Colocar os nomes da equipe</button>');
}

function drawDetail() {
  const box = $('ddetail');
  const d = findDemand(openId);
  drawPane();
  resting.clear();
  if (!d) {
    edit = null;
    box.innerHTML = allDemands().length ? '<div class="empty quiet"><p>Escolhe uma demanda na lista.</p></div>' : '';
    return;
  }
  begin(d);
  renaming = 0;
  const { done, total } = progress(d);
  const kept = box.dataset.id === d.id && box.querySelector('details') ? [...box.querySelectorAll('details[open]')].map((x) => x.id) : total && done === total ? ['ddone'] : [];
  const open = (fold) => (kept.includes(fold) ? ' open' : '');
  box.dataset.id = d.id;
  box.innerHTML = `
    <header class="dtop">
      <button type="button" class="round back" data-act="back" aria-label="Voltar pra lista">${icon('back')}</button>
      <textarea class="bigtitle" data-f="tarefa" rows="1" maxlength="90" aria-label="Tarefa">${esc(edit.tarefa)}</textarea>
      <button type="button" class="round" data-act="open" title="Abrir no Discord" aria-label="Abrir no Discord">${icon('open', 15)}</button>
      <button type="button" class="round" data-act="more" title="Mais" aria-label="Mais opções" aria-haspopup="menu">${icon('more', 15)}</button>
    </header>
    <div class="facts"><button type="button" class="state" id="dstatus" data-act="status" title="Mudar o status" aria-haspopup="menu" aria-expanded="false"></button><button type="button" class="about" id="dabout" data-act="details" title="Mudar pessoas, prazo e área"></button></div>
    <div class="alert" id="dwarn" hidden></div>
    <button type="button" class="brief" id="dbrief" data-act="context" title="Mudar o texto"></button>
    <section class="checks">
      <header><h3 id="dleft"></h3><span id="dcount"></span><div class="progress"><i id="dbar"></i></div><button type="button" class="link" id="dreview" data-act="review">Mandar pra revisão</button></header>
      <ul id="ditems"></ul>
      <label class="add" id="dadd">${icon('plus', 14)}<input type="text" placeholder="Adicionar item" maxlength="2000" aria-label="Adicionar item"></label>
      <details class="folded" id="ddone"${open('ddone')}><summary class="fold"></summary><ul id="ddones"></ul></details>
    </section>
    <section class="family" id="dfamily"><h3 id="dkinhead"></h3><div class="kin" id="dkin"></div></section>
    <section class="delivered" id="dfiles">
      <header><h3>Arquivos do tópico</h3><span id="dfcount"></span></header>
      <div class="filebox" id="dfrows"></div>
      <details class="folded" id="dfused"${open('dfused')}><summary class="fold"></summary><div class="filebox" id="dfold"></div></details>
    </section>
    <div id="dbeside"></div>
    <details class="folded ruled" id="dmore"${open('dmore')}><summary class="fold"></summary>
      <div class="more">
        <div class="field wide"><label for="d_oque">O que fazer</label><textarea id="d_oque" data-f="oque" rows="3">${esc(edit.oque)}</textarea></div>
        <div class="field wide"><label>Quem vai fazer</label><div class="chips" id="downers"></div></div>
        <div class="field"><label for="d_prazo">Prazo</label><input id="d_prazo" data-f="prazo" type="date" value="${esc(edit.prazo)}"></div>
        <div class="field"><label for="d_area">Área</label><select id="d_area" data-f="area">${areaOptions(edit.area)}</select></div>
        <div class="field"><label for="d_addon">Addon</label><input id="d_addon" data-f="addon" list="addons" value="${esc(edit.addon)}"></div>
        <div class="field"><label for="d_arq">Arquivos</label><input id="d_arq" data-f="arquivos" value="${esc(edit.arquivos)}" placeholder="Link do GitHub ou Drive"></div>
        <div class="field wide"><label for="d_pronto">Pronto quando</label><input id="d_pronto" data-f="pronto" value="${esc(edit.pronto)}"></div>
      </div>
      <details class="folded" id="dpast"${open('dpast')}><summary class="fold">${foldMark('Histórico')}</summary><div id="dlog"></div></details>
    </details>
    <div class="savebar" id="dsave" hidden><span>Mudanças ainda não salvas</span><button type="button" class="btn" data-act="discard">Descartar</button><button type="button" class="btn main" data-act="save">Salvar</button></div>`;
  drawStatus(d);
  drawFacts(d);
  drawItems(d);
  drawKin(d);
  drawBeside(d);
  drawFiles(d);
  drawOwners();
  drawSave();
  grow(box.querySelector('.bigtitle'));
  box.scrollTop = 0;
}

function refreshDetail() {
  const d = findDemand(openId);
  if (!d || !edit) return drawDetail();
  if (!renaming) drawItems(d);
  drawStatus(d);
  drawKin(d);
  drawFiles(d);
  follow(d);
  drawFacts(d);
  drawSave();
}

function openDetails(id = '') {
  $('dmore').open = true;
  $('dmore').scrollIntoView({ block: 'nearest' });
  if (id) $(id).focus();
}

function show(id) {
  openId = id;
  making = false;
  const d = findDemand(id);
  if (d) {
    lookAt(d.addon, 'demandas');
    markSeen(d);
    readDemand(id);
  }
  drawList();
  drawDetail();
  $('drows').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
}

function flash(ids = [], { travel = true } = {}) {
  const box = $('ddone');
  if (!box || !ids.length) return;
  const rows = [...$('ddetail').querySelectorAll('[data-item]')].filter((li) => ids.includes(Number(li.dataset.item)));
  const inside = rows.filter((li) => box.contains(li));
  if (travel && inside.length) box.open = true;
  const lit = box.open || !inside.length ? rows : [...rows.filter((li) => !inside.includes(li)), box.firstElementChild];
  for (const node of lit) {
    node.classList.remove('lit');
    void node.offsetWidth;
    node.classList.add('lit');
  }
  if (travel) lit[0]?.scrollIntoView({ block: 'nearest' });
}

function watchLive() {
  const d = findDemand(openId);
  if (!d || making || !document.hasFocus()) return;
  const story = latestOf(d.id);
  if (story && isUnread(story)) flash([...story.marcados, ...story.desmarcados].map((i) => i.id), { travel: false });
  markSeen(d);
  readDemand(d.id);
}

async function leaveEdits() {
  const d = findDemand(openId);
  if (!d || !dirtyKeys().length) return true;
  const answer = await confirmBox({ title: 'Salvar as mudanças?', text: `Você mudou "${nameFor(d)}" e ainda não salvou.`, options: [{ value: 'save', label: 'Salvar' }, { value: 'drop', label: 'Descartar' }] });
  if (answer === 'drop') {
    begin(d);
    return true;
  }
  return answer === 'save' && saveEdits();
}

async function saveEdits() {
  const d = findDemand(openId);
  const keys = dirtyKeys();
  if (!keys.length) return true;
  const patch = Object.fromEntries(keys.map((k) => [k, k === 'prazo' ? edit.prazo || null : typeof edit[k] === 'string' ? edit[k].trim() : edit[k]]));
  if (patch.tarefa === '') {
    fail('A demanda precisa de um nome.');
    return false;
  }
  const nameless = !isLocal(d) && (patch.responsaveis ?? []).filter((k) => !isId(k));
  const before = structuredClone(edit);
  const button = $('dsave').querySelector('.main');
  button.disabled = true;
  button.textContent = 'Salvando...';
  const res = await changeDemand(d.id, patch);
  button.disabled = false;
  button.textContent = 'Salvar';
  if (!res.ok) {
    fail(res.error, { ms: res.clash ? 14000 : 9000 });
    return false;
  }
  if (openId === d.id) {
    follow(res.demand, keys.filter((k) => same(edit[k], before[k])));
    drawSave();
  }
  if (res.warning) fail(`Salvei aqui, mas não no Discord. ${res.warning}`);
  else toast(nameless?.length ? `Salva. Falta o ID do Discord de ${nameless.map(nameOf).join(' e ')} em Ajustes pra entrar como responsável.` : 'Salva no app e no Discord.', { ms: nameless?.length ? 8000 : 3000 });
  return true;
}

async function report(job) {
  const res = await job;
  if (!res.ok) fail(res.error);
  else if (res.warning) fail(`Mudou aqui, mas não no Discord. ${res.warning}`);
  return res;
}

async function tick(li) {
  const d = findDemand(openId);
  const item = d?.itens.find((i) => i.id === Number(li.dataset.item));
  if (!item) return;
  const on = !item.feito;
  li.classList.toggle('done', on);
  if (on) rest(item.id);
  const res = await report(toggleItem(d.id, item.id, on));
  if (!res.ok || !res.finished) return;
  spark($('dcount'));
  const role = roleId('QA');
  toast('Tudo marcado. Foi pra revisão.', { ms: 9000, actions: isLocal(res.demand) ? [{ label: 'Chamar o QA', run: async () => { const r = await callQa(res.demand, role); r.ok ? toast('QA chamado no tópico.') : fail(r.error); } }] : [] });
}

async function changeStatus(status) {
  const res = await report(setStatus(openId, status));
  if (res.ok && status === 'pronta') spark($('dstatus'));
}

async function reshape(change) {
  const id = openId;
  const d = findDemand(id);
  let temporary = -1;
  drawItems({ ...d, itens: change(d.itens).map((i) => (i.id ? i : { feito: false, ...i, id: temporary-- })) });
  const res = await report(changeItems(id, change));
  if (openId === id && !renaming && findDemand(id)) drawItems(findDemand(id));
  return res;
}

async function addItems(text) {
  const id = openId;
  const lines = linesOf(text).map((x) => ({ texto: x.slice(0, 120) }));
  if (!lines.length) return true;
  let later = [];
  const res = await reshape((items) => {
    const room = Math.max(0, MAX_ITEMS - items.length);
    later = lines.slice(room);
    return [...items, ...lines.slice(0, room)];
  });
  if (res.ok && later.length) carryOn(id, later);
  return res.ok;
}

async function carryOn(id, items) {
  const d = findDemand(id);
  const res = await continueDemand(d, items);
  if (!res.ok) return fail(`${plural(items.length, 'item não coube', 'itens não couberam')} e a parte 2 não saiu: ${res.error}`, { ms: 14000, actions: [{ label: 'Tentar de novo', run: () => carryOn(id, items) }] });
  if (res.left) return fail(res.warning, { ms: 14000, actions: [{ label: 'Tentar de novo', run: () => carryOn(id, res.left.itens.map((texto) => ({ texto }))) }] });
  toast(`Cabem ${MAX_ITEMS} itens em cada checklist, então ${plural(items.length, 'item foi', 'itens foram')} pra ${quoted(res.demand)}, no mesmo ${spot(d)}.`, { ms: 9000, actions: [{ label: 'Ver', run: () => go('demandas', { id: res.demand.id, fresh: res.added }) }] });
}

async function addTyped(input, value) {
  input.value = '';
  if (!(await addItems(value)) && !input.value) input.value = value;
}

function finishRename(input, keep) {
  const id = renaming;
  renaming = 0;
  const texto = input.value.trim().slice(0, 120);
  if (keep && texto) reshape((items) => items.map((i) => (i.id === id ? { ...i, texto } : i)));
  else drawItems(findDemand(openId));
}

async function dropItem(id) {
  const from = openId;
  const { itens } = findDemand(from);
  const at = itens.findIndex((i) => i.id === id);
  const { id: _, ...item } = itens[at];
  const res = await reshape((items) => items.filter((i) => i.id !== id));
  if (res.ok) toast('Item tirado.', { actions: [{ label: 'Desfazer', run: () => report(changeItems(from, (items) => items.toSpliced(at, 0, item))) }] });
}

const moveItem = (id, next) =>
  reshape((items) => {
    const item = items.find((i) => i.id === id);
    if (!item) return items;
    const others = items.filter((i) => i !== item);
    const at = next ? others.findIndex((i) => i.id === next) : others.findLastIndex((i) => !i.feito) + 1;
    return others.toSpliced(at < 0 ? others.length : at, 0, item);
  });

function lossOf(d) {
  const others = siblingsOf(d).length;
  if (others) return `Só esse checklist sai do Discord. ${others === 1 ? 'O outro continua' : `Os outros ${others} continuam`} no ${spot(d)}.`;
  if (!inThread(d) || !opensTopic(d)) return 'A mensagem dela sai do Discord. O resto da conversa continua lá.';
  return isLocal(d) ? 'A mensagem sai do Discord e da lista. O tópico continua lá, vazio: webhook não apaga tópico.' : 'O tópico inteiro sai do Discord, com a conversa dentro. Não dá pra desfazer.';
}

export async function askRemove(id) {
  const d = findDemand(id);
  if (!d) return false;
  if (!(await confirmBox({ title: `Apagar ${quoted(d)}?`, text: lossOf(d), options: [{ value: 'yes', label: 'Apagar' }], danger: true }))) return false;
  const next = siblingsOf(d)[0]?.id ?? '';
  const res = await removeDemand(id);
  if (!res.ok) {
    fail(res.error);
    return false;
  }
  started.delete(id);
  if (openId === id) {
    if (currentView() === 'demandas' && !making) show(next);
    else {
      openId = next;
      drawDetail();
    }
  }
  toast(`${quoted(d)} saiu do Discord.`, res.leftover && res.link ? { ms: 9000, actions: [{ label: 'Abrir o tópico', run: () => app.openDiscord(res.link) }] } : {});
  return true;
}

function moreMenu(anchor) {
  const d = findDemand(openId);
  menu(anchor, [
    { label: `Escrever no ${spot(d)}`, icon: 'reply', run: () => openDraft('livre', { texto: '', _canal: channelOf(d), topico: inThread(d) ? topicOf(d) : '' }) },
    { label: 'Outro checklist aqui', icon: 'tasks', run: openBeside },
    { label: 'Duplicar', icon: 'again', run: () => openDraft('dem', { addon: d.addon, tarefa: d.tarefa, area: d.area, oque: d.oque, pronto: d.pronto, arq: d.arquivos, responsaveis: [...d.responsaveis], itens: d.itens.map((i) => i.texto).join('\n') }) },
    { label: 'Copiar o link', icon: 'link', run: async () => toast((await copy(d.link)) ? 'Link copiado.' : 'Não deu pra copiar.', { ms: 2500 }) },
    {},
    { label: 'Apagar', icon: 'trash', danger: true, run: () => askRemove(d.id) }
  ]);
}

async function drawHistory() {
  const d = findDemand(openId);
  $('dlog').innerHTML = '<p class="none">Carregando...</p>';
  const log = await historyOf(d);
  $('dlog').innerHTML =
    log.map((h, i) => `<div class="logrow"><span><b>${esc(h.por)}</b> ${esc(h.oque)}</span><small>${ago(h.em)}</small>${h.antes ? `<button type="button" class="link" data-back="${i}">Voltar</button>` : ''}</div>`).join('') || '<p class="none">Nada mudou ainda.</p>';
  $('dlog').onclick = async (e) => {
    const back = e.target.closest('[data-back]');
    if (!back) return;
    const res = await report(restore(d.id, log[back.dataset.back].antes));
    if (!res.ok) return;
    drawDetail();
    toast('Voltou pra versão de antes.');
  };
}

async function runImport(button) {
  button.disabled = true;
  const { found, missed } = await importOld((i, n) => { button.textContent = `Trazendo ${i} de ${n}...`; });
  if (!found && missed) fail('Não consegui ler as antigas agora. Tenta de novo daqui a pouco.');
  else toast(found ? `${plural(found, 'demanda veio', 'demandas vieram')} pra lista.${missed ? ` ${missed} não ${missed === 1 ? 'abriu' : 'abriram'}: tenta de novo depois.` : ''}` : 'Nenhuma delas existe mais no Discord.', { ms: 7000 });
  drawList();
}

async function runMove(button) {
  const answer = await confirmBox({ title: 'Passar pro bot?', text: `O bot posta a versão com check no tópico de cada uma (${localCount()}), e a mensagem antiga avisa onde ela está.`, options: [{ value: 'yes', label: 'Passar pro bot' }] });
  if (!answer) return;
  button.disabled = true;
  const { moved, left, error } = await moveToBot((i, n) => { button.textContent = `Passando ${i} de ${n}...`; });
  if (error) fail(`${moved ? `${moved} já ${moved === 1 ? 'foi' : 'foram'}. ` : ''}Faltam ${left}: ${error}`);
  else toast(`${plural(moved, 'demanda passou', 'demandas passaram')} pro bot.`);
  drawList();
  drawDetail();
}

const actions = {
  new: () => { openNew(); firstField(); },
  closenew: () => { closeNew(); $('dnew').focus(); },
  done: () => { showDone = !showDone; drawList(); $('drows').querySelector('.fold').focus(); },
  status: (anchor) => menu(anchor, STATUSES.map((s) => ({ label: STATUS_LABEL[s], dot: COLOR[s], on: s === findDemand(openId).status, run: () => changeStatus(s) })), { end: false }),
  review: () => changeStatus('em revisão'),
  details: () => openDetails(),
  context: () => openDetails('d_oque'),
  bot: () => go('ajustes', { section: 'bot' }),
  team: () => go('ajustes', { section: 'equipe' }),
  import: runImport,
  move: runMove,
  back: async () => { if (await leaveEdits()) show(''); },
  open: () => app.openDiscord(findDemand(openId).link),
  more: moreMenu,
  save: saveEdits,
  discard: () => drawDetail(),
  sendfile: () => sendFile(findDemand(openId)),
  newlist: openBeside,
  nolist: () => { started.delete(openId); drawBeside(findDemand(openId)); },
  retry: () => report(retrySync(findDemand(openId))),
  forget: () => { forgetDemand(openId); show(''); }
};

const inComposer = (e) => e.composedPath().includes($('composer'));

export function startDemands() {
  const view = $('view-demandas');
  const findFile = (id) => filesOf(findDemand(openId)).find((e) => e.id === id);
  const redrawFiles = () => { if (currentView() === 'demandas' && edit && findDemand(openId)) drawFiles(findDemand(openId)); };
  paintThumbs = thumbs($('ddetail'));
  libraryChanged.on(redrawFiles);
  view.addEventListener('contextmenu', (e) => onFileMenu(e, findFile));
  view.addEventListener('click', async (e) => {
    if (inComposer(e)) return;
    const act = e.target.closest('[data-act]');
    if (act) return actions[act.dataset.act]?.(act);
    if (onFileClick(e, findFile, redrawFiles)) return;
    const row = e.target.closest('.row');
    if (row) {
      if (row.dataset.id === openId && making) return closeNew();
      if (row.dataset.id !== openId && (await leaveEdits())) show(row.dataset.id);
      return;
    }
    const kin = e.target.closest('[data-kin]');
    if (kin) {
      if (await leaveEdits()) show(kin.dataset.kin);
      return;
    }
    const someone = e.target.closest('[data-newperson]');
    if (someone) {
      const f = started.get(openId);
      const key = someone.dataset.newperson;
      f.responsaveis = f.responsaveis.includes(key) ? f.responsaveis.filter((k) => k !== key) : [...f.responsaveis, key].slice(0, 5);
      return put($('n_people'), newPeople(f.responsaveis));
    }
    const seg = e.target.closest('[data-seg]');
    if (seg) {
      tab = seg.dataset.id;
      store.set('demtab', tab);
      return drawList();
    }
    const person = e.target.closest('[data-person]');
    if (person) {
      const key = person.dataset.person;
      edit.responsaveis = edit.responsaveis.includes(key) ? edit.responsaveis.filter((k) => k !== key) : [...edit.responsaveis, key].slice(0, 5);
      drawOwners();
      return drawSave();
    }
    const li = e.target.closest('[data-item]');
    if (!li || renaming) return;
    const tool = e.target.closest('[data-do]')?.dataset.do;
    if (tool === 'rename') {
      renaming = Number(li.dataset.item);
      return drawItems(findDemand(openId));
    }
    if (tool === 'drop') return dropItem(Number(li.dataset.item));
    if (e.target.closest('.tick,.what')) tick(li);
  });
  view.addEventListener('input', (e) => {
    if (inComposer(e)) return;
    if (e.target.id === 'dfind') {
      search = e.target.value;
      return drawList();
    }
    if (e.target.dataset.new) {
      started.get(openId)[e.target.dataset.new] = e.target.value;
      if (e.target.tagName === 'TEXTAREA') grow(e.target);
      return;
    }
    const key = e.target.dataset.f;
    if (!key || !edit) return;
    edit[key] = key === 'tarefa' ? e.target.value.replace(/\n/g, ' ') : e.target.value;
    if (e.target.tagName === 'TEXTAREA') grow(e.target);
    drawSave();
  });
  view.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'newlist') createBeside(e.target);
  });
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && making && !isEditingText()) {
      e.stopPropagation();
      return actions.closenew();
    }
    if (inComposer(e)) return;
    const form = e.target.closest('#newlist');
    if (form && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      return createBeside(form);
    }
    if (form && e.key === 'Escape') {
      e.stopPropagation();
      const f = started.get(openId);
      if (f.tarefa.trim() || f.itens.trim()) f.open = false;
      else started.delete(openId);
      drawBeside(findDemand(openId));
      return $('dbeside').querySelector('button').focus();
    }
    if (e.target.matches('.bigtitle') && e.key === 'Enter') {
      e.preventDefault();
      return saveEdits();
    }
    if (e.target.matches('#dadd input') && e.key === 'Enter') {
      e.preventDefault();
      return addTyped(e.target, e.target.value);
    }
    if (e.target.matches('.rename')) {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishRename(e.target, e.key === 'Enter');
      }
      return;
    }
    if (e.target.matches('.row') && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const all = [...$('drows').querySelectorAll('.row')];
      all[all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    }
    const li = e.target.closest?.('#ditems li');
    if (li && e.altKey && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const [near, next] = e.key === 'ArrowDown' ? [li.nextElementSibling, li.nextElementSibling?.nextElementSibling] : [li.previousElementSibling, li.previousElementSibling];
      if (near) moveItem(Number(li.dataset.item), Number(next?.dataset.item ?? 0));
    }
  });
  view.addEventListener('paste', (e) => {
    if (!e.target.matches('#dadd input')) return;
    const text = e.clipboardData.getData('text');
    if (!/\n/.test(text.trim())) return;
    e.preventDefault();
    addItems(text);
  });
  view.addEventListener('focusout', (e) => { if (e.target.matches('.rename') && renaming) finishRename(e.target, true); });
  view.addEventListener('toggle', (e) => {
    if (!e.target.open) return;
    if (e.target.id === 'dpast') drawHistory();
    if (e.target.id === 'dmore') e.target.querySelectorAll('textarea').forEach((x) => grow(x));
  }, true);
  let dragging = null;
  let from = null;
  view.addEventListener('dragstart', (e) => {
    const li = e.target.closest?.('#ditems li');
    if (!li) return;
    dragging = li;
    from = li.nextElementSibling;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    requestAnimationFrame(() => li.classList.add('dragging'));
  });
  view.addEventListener('dragover', (e) => {
    const over = e.target.closest?.('#ditems li');
    if (!dragging || !over || over === dragging) return;
    e.preventDefault();
    const { top, height } = over.getBoundingClientRect();
    over.parentElement.insertBefore(dragging, e.clientY > top + height / 2 ? over.nextSibling : over);
  });
  view.addEventListener('dragend', () => {
    if (!dragging) return;
    const id = Number(dragging.dataset.item);
    const next = dragging.nextElementSibling;
    dragging.classList.remove('dragging');
    dragging = null;
    if (next !== from) moveItem(id, Number(next?.dataset.item ?? 0));
  });
  demandsChanged.on(() => {
    if (currentView() !== 'demandas') return;
    refreshDetail();
    watchLive();
    drawList();
  });
  team.on(() => {
    if (currentView() !== 'demandas') return;
    drawList();
    const d = edit && findDemand(openId);
    if (!d) return;
    drawOwners();
    drawFacts(d);
  });
  botState.on(() => { if (currentView() === 'demandas') drawList(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && currentView() === 'demandas') loadDemands(); });
  addEventListener('focus', () => {
    if (currentView() !== 'demandas') return;
    watchLive();
    drawList();
  });
  $('dnew').insertAdjacentHTML('afterbegin', icon('plus', 14));
  $('dnova').querySelector('.back').innerHTML = icon('back');
  $('dnova').querySelector('.shut').innerHTML = icon('close', 15);
  register('demandas', {
    enter: async ({ id, fresh, nova }) => {
      loadDemands({ force: true });
      const addon = arrive('demandas');
      if (nova || (making && !id && nova === undefined)) return openNew();
      making = false;
      if (hasUnsaved() && (!id || id === openId || !(await leaveEdits()))) {
        drawPane();
        drawList();
        return id === openId ? flash(fresh) : undefined;
      }
      if (id) {
        const d = findDemand(id);
        if (d && isDone(d)) showDone = true;
        if (d && !isMine(d)) tab = 'todas';
      }
      show(id || (matchMedia(WIDE).matches ? pickFor(addon) : findDemand(openId)?.id) || '');
      flash(fresh);
    },
    leave: closeVisit
  });
}

function pickFor(addon) {
  const open = findDemand(openId);
  const core = coreName(addon);
  if (open && (!core || coreName(open.addon) === core)) return openId;
  const groups = byAddon(lists()[tab]);
  return (groups.find((g) => core && g.core === core)?.items[0] ?? open ?? groups[0]?.items[0])?.id;
}

export const onScreen = () => (currentView() === 'demandas' && !making ? openId : '');

export const hasUnsaved = () => {
  const d = findDemand(openId);
  return !!d && dirtyKeys().length > 0;
};
