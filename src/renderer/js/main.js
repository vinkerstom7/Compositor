import { $, app, store } from './base.js';
import { attach, startAi } from './ai.js';
import { startBell } from './bell.js';
import { botState, connect } from './bot.js';
import { mascot } from './brand.js';
import { detect, flushDrafts, isEditingText, selectTemplate, startCompose, stopEditing, submit } from './compose.js';
import { badge, startDemands } from './demands.js';
import { demandsChanged } from './demandstore.js';
import { freshenHooks } from './discord.js';
import { addFiles, pasted } from './files.js';
import { greet } from './guide.js';
import { icon } from './icons.js';
import { startLibrary } from './library.js';
import { freshCount, libraryChanged, loadLibrary } from './librarystore.js';
import { currentView, go, register } from './nav.js';
import { clearTemp } from './paste.js';
import { startSent } from './sent.js';
import { setPin, startSettings } from './settings.js';
import { team } from './team.js';
import { applyTheme } from './theme.js';
import { closePop, popOpen, toast } from './ui.js';

const ICONS = { 'nav-escrever': 'write', 'nav-demandas': 'tasks', 'nav-arquivos': 'folder', 'nav-enviadas': 'sent', 'nav-ajustes': 'gear', pin: 'pin', min: 'min', close: 'close', askfile: 'clip', attach: 'clip', copy: 'copy', keep: 'keep', clear: 'trash' };

function drawIcons() {
  for (const [id, name] of Object.entries(ICONS)) $(id).insertAdjacentHTML('afterbegin', icon(name, id.startsWith('nav') ? 20 : 17));
  for (const label of document.querySelectorAll('label.find')) label.insertAdjacentHTML('afterbegin', icon('search', 15));
  $('askface').innerHTML = mascot('face');
  drawMax(false);
}

function drawMax(max) {
  $('max').innerHTML = icon(max ? 'restore' : 'max', max ? 14 : 13);
  $('max').title = max ? 'Restaurar' : 'Maximizar';
  $('max').setAttribute('aria-label', $('max').title);
}

function drawBadge(id, { count, late = false }) {
  const mark = $(id).querySelector('em') ?? $(id).appendChild(document.createElement('em'));
  mark.textContent = count > 99 ? '99' : count || '';
  mark.hidden = !count;
  mark.className = late ? 'late' : '';
}

const drawBadges = () => {
  drawBadge('nav-demandas', badge());
  drawBadge('nav-arquivos', { count: currentView() === 'arquivos' ? 0 : freshCount() });
};

function showUpdate(update) {
  if (!update) return;
  const box = $('notice');
  const { state, version = '', percent = 0 } = update;
  const views = {
    available: [`A versão ${version} saiu.`, 'Atualizar', () => app.update.download()],
    downloading: [`Baixando a versão ${version}: ${percent}%`],
    ready: [`A versão ${version} está pronta. O app fecha e abre de novo, e seus rascunhos continuam aqui.`, 'Reiniciar agora', () => { flushDrafts(); app.update.install(); }],
    error: ['Não consegui baixar a atualização. Confere a internet.', 'Tentar de novo', () => app.update.download()]
  };
  const view = views[state];
  if (!view) {
    if (state === 'none') box.hidden = true;
    return;
  }
  box.hidden = false;
  box.querySelector('span').textContent = view[0];
  const button = box.querySelector('button');
  button.hidden = !view[1];
  button.textContent = view[1] ?? '';
  button.onclick = view[2] ?? null;
}

function startWindow() {
  $('min').addEventListener('click', () => app.window.minimize());
  $('close').addEventListener('click', () => app.window.close());
  $('max').addEventListener('click', () => app.window.toggleMax().then((s) => drawMax(s.max)));
  $('bar').addEventListener('dblclick', (e) => { if (!e.target.closest('button,input,.ask')) app.window.toggleMax().then((s) => drawMax(s.max)); });
  $('pin').addEventListener('click', async () => {
    const { pin } = await app.window.pin($('pin').getAttribute('aria-pressed') !== 'true');
    setPin(pin);
    toast(pin ? 'O app fica na frente das outras janelas.' : 'O app não fica mais na frente.', { ms: 2500 });
  });
  app.window.onState((s) => drawMax(s.max));
}

function startFiles() {
  let depth = 0;
  const carries = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const stop = () => { depth = 0; document.body.classList.remove('drop'); };
  document.addEventListener('dragenter', (e) => {
    if (!carries(e)) return;
    e.preventDefault();
    depth++;
    document.body.classList.add('drop');
  });
  document.addEventListener('dragover', (e) => {
    if (!carries(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('dragleave', (e) => { if (carries(e) && --depth <= 0) stop(); });
  document.addEventListener('drop', (e) => {
    if (!carries(e)) return;
    e.preventDefault();
    stop();
    if ($('ask').contains(e.target)) return attach(e.dataTransfer.files);
    go('escrever');
    addFiles(e.dataTransfer.files);
  });
  document.addEventListener('paste', (e) => {
    const list = pasted(e);
    if (!list.length || currentView() !== 'escrever') return;
    e.preventDefault();
    addFiles(list);
  });
}

function startKeys() {
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && currentView() === 'escrever') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      if (popOpen()) closePop();
      else if (isEditingText()) stopEditing();
      else app.window.minimize();
    }
  });
  app.shortcut.on(async () => {
    detect();
    await app.window.show();
    setTimeout(() => {
      if (!$('askslot').hidden) $('askin').focus();
      else if (currentView() === 'escrever') $('form').querySelector('input:not([type=date]),textarea')?.focus();
    }, 80);
  });
}

async function setShortcut() {
  const wanted = store.get('atalho', 'Control+Shift+Space');
  if (await app.shortcut.set(wanted)) return;
  toast('O atalho pra abrir o app está em uso por outro programa. Dá pra trocar em Ajustes.', { ms: 9000 });
}

async function start() {
  applyTheme();
  drawIcons();
  const [version, state, autostart] = await Promise.all([app.version().catch(() => ''), app.window.state(), app.autostart().catch(() => ({ available: false, on: false }))]);
  drawMax(state.max);
  register('escrever', { enter: ({ template }) => { if (template) selectTemplate(template); } });
  startCompose();
  startDemands();
  startLibrary();
  startSent();
  startSettings({ version, autostart });
  startBell();
  setPin(state.pin);
  for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => { go(button.dataset.view); drawBadges(); });
  $('logo').addEventListener('click', () => go('ajustes', { section: 'sobre' }));
  for (const source of [demandsChanged, libraryChanged, botState, team]) source.on(drawBadges);
  drawBadges();
  startWindow();
  startFiles();
  startKeys();
  go(store.get('tela', 'escrever'));
  document.documentElement.classList.add('ready');
  greet(version);
  app.update.on(showUpdate);
  app.update.state().then(showUpdate);
  setShortcut();
  startAi();
  clearTemp();
  detect();
  await connect().catch(() => {});
  loadLibrary();
  freshenHooks().catch(() => {});
}

start();
