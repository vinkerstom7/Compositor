import { $, app, copy, esc, isId, isWindows, plural, prettyShortcut, store } from './base.js';
import { LEVELS, choice, choose, testNotice } from './bell.js';
import { ask, bot, botState, cancelPair, claim, connect, health, leave, pair, why } from './bot.js';
import { ai, showStatus } from './ai.js';
import { detect, redraw } from './compose.js';
import { TEAM_CHANNELS, addHook, dropHook, hooks, mergeHooks, mergeThreads, threadList } from './discord.js';
import { showGuide, showNews } from './guide.js';
import { icon } from './icons.js';
import { libraryChanged, shelfState, turnLibrary } from './librarystore.js';
import { currentView, register } from './nav.js';
import { MAX_PEOPLE, allRoles, getIds, getRoles, getServer, idOf, mergeTeam, people, savePeople, sign, signature, validName } from './team.js';
import { isFixing, setFixing } from './text.js';
import { THEMES, currentTheme, setTheme } from './theme.js';
import { fail, foldMark, segment, toast } from './ui.js';

const encode = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const decode = (text) => new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

const MOVED = { bot: 'equipe', canais: 'equipe', janela: 'cor', escrita: 'ia' };
const homeOf = (id) => MOVED[id] ?? id;

let section = homeOf(store.get('ajuste', 'equipe'));
let hooksOpen = null;
let rows = [];
let pairing = null;
let auto = { available: false, on: false };
let pinned = true;
let version = '';
let mural = null;

const toggle = (id, label, on, hint = '') => `<label class="switch"><span><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span><input type="checkbox" role="switch" data-toggle="${id}"${on ? ' checked' : ''}><i></i></label>`;

const connected = () => Object.keys(hooks).length;
const channelList = () => [...TEAM_CHANNELS, ...Object.keys(hooks).filter((n) => !TEAM_CHANNELS.includes(n))];

const botView = () => {
  if (bot.linked)
    return `<p class="lead">${bot.online ? `Conectado${bot.person ? ` como <b>${esc(bot.person.nome)}</b>` : ''}${getServer() ? ` no servidor ${esc(getServer().nome)}` : ''}.` : 'Conectado, mas o bot não está respondendo agora. O app manda pelos webhooks até ele voltar.'}</p>
      ${toggle('library', 'Achar os arquivos do Discord', shelfState().ligado, 'O bot lê as mensagens do servidor e anota onde está cada arquivo, pra aba Arquivos. Vale pra equipe toda.')}
      <button type="button" class="link" data-act="leave">Desconectar este PC</button>`;
  if (pairing?.code)
    return `<p class="lead">No servidor da equipe, em qualquer canal, digita <b>/conectar</b> e cola este código:</p>
      <div class="code"><output>${esc(pairing.code)}</output><button type="button" class="btn" data-act="copycode">Copiar</button></div>
      <p class="quiet" id="pairleft"></p>
      <button type="button" class="link" data-act="stoppair">Cancelar</button>`;
  const waiting = pairing && !pairing.error;
  return `<p class="lead">O bot deixa a lista de demandas igual pra equipe toda e coloca botão de marcar check na mensagem do Discord. Ele também acaba com o código de configuração: o app lê canais, cargos e tags do servidor.</p>
    <button type="button" class="btn main" data-act="pair"${waiting ? ' disabled' : ''}>${waiting ? 'Gerando o código...' : pairing ? 'Tentar de novo' : 'Conectar ao bot'}</button>
    ${pairing?.error ? `<p class="problem">${esc(pairing.error)}</p>` : ''}`;
};

const teamView = () => `
  <div class="setpart" id="botpart">${botView()}</div>
  <h3>Você</h3>
  <div class="field"><label for="who">Assinar como</label><input id="who" type="text" maxlength="32" autocomplete="off" value="${esc(signature())}" placeholder="Seu nome"><small>Aparece junto do nome Gambiarra e nos checks que você marca.</small></div>
  <h3>Pessoas da equipe</h3>
  <p class="quiet">O ID do Discord faz a menção funcionar de verdade. Pra pegar: Configurações do Discord, Avançado, liga o Modo desenvolvedor. Depois clica na pessoa com o botão direito e em Copiar ID do usuário.</p>
  <div class="people">${rows.map((r, i) => `<div class="personrow"><input data-row="${i}" data-col="name" value="${esc(r.name)}" placeholder="Nome" maxlength="24" aria-label="Nome"><input data-row="${i}" data-col="id" value="${esc(r.id)}" placeholder="ID do Discord" inputmode="numeric" maxlength="25" aria-label="ID do Discord de ${esc(r.name || 'pessoa nova')}"><button type="button" class="round" data-act="droprow" data-i="${i}" aria-label="Tirar ${esc(r.name || 'linha')}">${icon('trash', 14)}</button></div>`).join('')}</div>
  ${rows.length < MAX_PEOPLE ? `<button type="button" class="link" data-act="addrow">${icon('plus', 13)}Adicionar pessoa</button>` : ''}
  <p class="problem" id="teamnote"></p>
  <p class="quiet">Cargos: ${allRoles().length ? esc(allRoles().map((r) => `@${r.name}`).join(', ')) : 'nenhum ainda. Eles chegam pelo bot ou pelo código de configuração.'}</p>
  <details class="folded ruled" id="hooksbox"${(hooksOpen ?? !bot.linked) ? ' open' : ''}><summary class="fold">${foldMark('Canais e webhooks', bot.linked ? 'reserva, pra quando o bot estiver fora do ar' : connected() ? plural(connected(), 'conectado', 'conectados') : 'nenhum conectado')}</summary><div class="setpart">${channelsView()}</div></details>`;

const channelsView = () => `
  <p class="quiet">${bot.linked ? 'O bot já envia em todos os canais. Isso só entra em ação quando ele estiver fora do ar.' : 'Nos canais conectados o Gambiarra envia sozinho. Nos outros ele copia e cola.'}</p>
  <div class="hooks">${channelList()
    .map((name) =>
      hooks[name]
        ? `<div class="hook"><b>#${esc(name)}</b><span class="good">${icon('check', 13)}Conectado</span><button type="button" class="link" data-act="drophook" data-name="${esc(name)}">Tirar</button></div>`
        : `<div class="hook"><b>#${esc(name)}</b><input type="password" autocomplete="off" spellcheck="false" data-hook="${esc(name)}" placeholder="Cola o link do webhook" aria-label="Link do webhook de ${esc(name)}"><small></small></div>`
    )
    .join('')}</div>
  <form class="inline" id="newchannel"><input type="text" placeholder="Outro canal, ex.: referencias-3d" maxlength="60" aria-label="Nome de outro canal"><button class="btn">Adicionar</button></form>
  <p class="quiet">O link fica no Discord em Configurações do servidor, Integrações, Webhooks: abre o webhook do canal e clica em Copiar URL.</p>
  <h3>Passar pra equipe</h3>
  <p class="quiet">Um código leva os canais, os cargos e os nomes pro app de outra pessoa. Quem tem o código consegue postar nesses canais, então manda só pra equipe.</p>
  <div class="inline"><button type="button" class="btn" data-act="export">Copiar código</button><input id="incode" type="password" autocomplete="off" spellcheck="false" placeholder="Recebeu um código? Cola aqui" aria-label="Código de configuração recebido"></div>`;

const LEVEL_HINT = {
  tudo: 'Quando alguém cria uma demanda, marca um item ou muda o status, chega um aviso, mesmo com o app escondido.',
  meu: 'Só das demandas que você criou ou em que é responsável.',
  nada: 'Nenhum aviso. O sininho continua contando.'
};

function muralView() {
  if (!bot.linked) return '<p class="quiet">O bot também pode escrever num canal quem criou e quem marcou cada demanda.</p><button type="button" class="btn" data-act="tobot">Conectar ao bot</button>';
  const groups = Map.groupBy((getServer()?.canais ?? []).filter((c) => !c.forum), (c) => c.grupo);
  const known = [...groups.values()].flat().some((c) => c.id === mural?.canal);
  const option = (id, name) => `<option value="${esc(id)}"${id === (mural?.canal ?? '') ? ' selected' : ''}>${esc(name)}</option>`;
  const channels = [...groups].map(([name, list]) => (name ? `<optgroup label="${esc(name)}">` : '') + list.map((c) => option(c.id, `#${c.nome}`)).join('') + (name ? '</optgroup>' : '')).join('');
  return `<p class="quiet">O bot também pode escrever num canal quem criou, marcou ou mudou cada demanda, sem tocar pra ninguém. Vale pra equipe toda, e ele manda um oi no canal quando você escolhe.</p>
    <div class="field"><label for="mural">Escrever em</label><select id="mural"${mural ? '' : ' disabled'}>${option('', mural ? 'Nenhum canal' : 'Carregando...')}${mural?.canal && !known ? option(mural.canal, `#${mural.nome}`) : ''}${channels}</select>${mural?.por && mural.canal ? `<small>${esc(mural.por)} escolheu esse canal.</small>` : ''}</div>
    ${mural?.erro ? `<p class="problem">O bot parou de escrever lá. ${esc(mural.erro)}</p><button type="button" class="btn" data-act="remural">Tentar de novo</button>` : ''}`;
}

const noticesView = () => {
  const { nivel, som } = choice();
  return `
  <div class="field"><label id="levels">Avisar no Windows</label><div class="pills" role="radiogroup" aria-labelledby="levels">${segment('avisos', LEVELS, nivel)}</div><small>${LEVEL_HINT[nivel]}</small></div>
  ${nivel === 'nada' ? '' : toggle('som', 'Tocar som', som)}
  ${nivel !== 'nada' && auto.available ? toggle('autostart', 'Abrir junto com o Windows', auto.on, 'O aviso só chega com o app aberto, nem que seja escondido na bandeja.') : ''}
  <div class="inline"><button type="button" class="btn" data-act="testnotice">Testar o aviso</button>${isWindows ? '<button type="button" class="link" data-act="system">Configurações do Windows</button>' : ''}</div>
  <h3>Canal no Discord</h3>
  ${muralView()}`;
};

const lookView = () => {
  const now = currentTheme();
  return `<div class="themes" role="radiogroup" aria-label="Cor do app">${THEMES.map((t) => `<button type="button" role="radio" aria-checked="${now.id === t.id}" data-theme="${t.id}" style="--c:${t.color}"><i></i>${t.label}</button>`).join('')}<label class="own" aria-checked="${now.id === 'cor'}" style="--c:${esc(now.color || '#7aa2ff')}"><i></i>Outra cor<input type="color" id="owncolor" value="${esc(now.color || '#7aa2ff')}"></label></div>`;
};

const windowView = () => `
  ${toggle('pin', 'Ficar na frente das outras janelas', pinned, 'O alfinete na barra de cima faz a mesma coisa.')}
  ${auto.available ? toggle('autostart', 'Abrir junto com o Windows', auto.on, 'Abre escondido, na bandeja.') : ''}
  <div class="field"><label for="keys">Atalho pra abrir</label><input id="keys" type="text" readonly value="${esc(prettyShortcut(store.get('atalho', 'Control+Shift+Space')))}"><small id="keysnote">Clica e aperta a combinação nova.</small></div>`;

const writingView = () => `
  ${toggle('fix', 'Corrigir acentos e maiúsculas', isFixing(), 'Você escreve sem acento e a mensagem sai certa.')}
  ${isWindows ? toggle('combo', 'Colar título e mensagem de uma vez', store.get('combo', true), 'Só vale nos canais sem envio direto.') : ''}
  ${isWindows ? '<button type="button" class="btn" data-act="detect">Reconhecer o canal aberto no Discord</button>' : ''}`;

const aiView = () => `
  <p class="lead">${ai.found ? `O <b>${esc(ai.nick)}</b> usa o ${ai.nick === ai.name ? 'programa' : esc(ai.name)} deste PC e gasta do seu plano só quando você pede algo. O campo dele fica no topo de qualquer tela.` : 'Não achei o Claude Code nem o Codex neste PC, por isso o campo de pedido não aparece.'}</p>
  ${ai.found ? '' : `<p class="quiet">O app do Claude de conversar não serve: o Claude Code é outro programa e precisa de um plano pago. Pra instalar, abre o PowerShell, cola o comando e aperta Enter. Depois digita <b>claude</b>, entra na sua conta e volta aqui.</p><button type="button" class="btn" data-act="install">Copiar comando de instalação</button>`}
  <div class="inline"><button type="button" class="btn" data-act="airecheck">Procurar de novo</button><button type="button" class="btn" data-act="aipick">Escolher o programa</button></div>`;

const aboutView = () => `
  <span class="biglogo" role="img" aria-label="Gambiarra &amp; Co."></span>
  <p class="lead">Versão ${esc(version || 'de teste')}</p>
  <div class="inline"><button type="button" class="btn" data-act="update">Procurar atualização</button><button type="button" class="btn" data-act="news">O que mudou</button><button type="button" class="btn" data-act="guide">Como usar</button></div>`;

const SECTIONS = [
  { id: 'equipe', label: () => 'Bot e equipe', icon: 'people', view: teamView, state: () => (bot.linked ? (bot.online ? 'Conectado' : 'Fora do ar') : 'Não conectado') },
  { id: 'avisos', label: () => 'Notificações', icon: 'bell', view: noticesView, state: () => ({ tudo: 'Avisa tudo', meu: 'Só o que é meu', nada: 'Sem aviso' })[choice().nivel] },
  { id: 'cor', label: () => 'Cor e janela', icon: 'look', view: () => `${lookView()}<h3>Janela</h3>${windowView()}`, state: () => THEMES.find((t) => t.id === currentTheme().id)?.label ?? 'Sua cor' },
  { id: 'ia', label: () => ai.nick, icon: 'chat', view: () => `${aiView()}<h3>Escrita</h3>${writingView()}`, state: () => (ai.found ? 'Ligado' : 'Não encontrado') },
  { id: 'sobre', label: () => 'Sobre', icon: 'about', view: aboutView, state: () => (version ? `Versão ${version}` : '') }
];

const readRows = () => people.map((name) => ({ name, id: idOf(name) }));

function drawMenu() {
  $('sections').innerHTML = SECTIONS.map((s) => `<button type="button" class="row" role="option" aria-selected="${s.id === section}" data-section="${s.id}"><span class="kind">${icon(s.icon, 15)}</span><span class="rowtext"><b>${esc(s.label())}</b><small>${esc(s.state())}</small></span></button>`).join('');
}

function draw() {
  drawMenu();
  const s = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];
  $('setting').innerHTML = `<header class="dtop"><button type="button" class="round back" data-act="back" aria-label="Voltar">${icon('back')}</button><h2>${esc(s.label())}</h2></header>${s.view()}`;
}

function drawBot() {
  drawMenu();
  if ($('botpart')) $('botpart').innerHTML = botView();
}

const visible = (id) => currentView() === 'ajustes' && section === homeOf(id);

async function loadMural() {
  if (!bot.linked) return;
  const res = await ask('GET', 'mural');
  if (!res.ok) return;
  mural = res.data;
  if (visible('avisos')) draw();
}

async function changeMural(canal) {
  $('mural').disabled = true;
  const res = await ask('POST', 'mural', { canal });
  if (res.ok) mural = res.data;
  if (visible('avisos')) draw();
  if (!res.ok) return fail(why(res));
  toast(canal ? `O bot vai escrever em #${getServer()?.canais.find((c) => c.id === canal)?.nome ?? mural.nome}.` : 'O bot não escreve mais em canal nenhum.');
}

async function startPair() {
  pairing = {};
  drawBot();
  const res = await pair();
  if (!res.ok) {
    const state = res.offline ? await health() : { live: true };
    pairing = { error: !state.live ? 'O bot não está no ar agora. Tenta de novo daqui a pouco.' : why(res) };
    if (visible('bot')) drawBot();
    return;
  }
  const mine = { code: res.code, expires: res.expires };
  pairing = mine;
  if (visible('bot')) drawBot();
  while (pairing === mine) {
    const left = Math.max(0, mine.expires - Math.floor(Date.now() / 1000));
    if ($('pairleft')) $('pairleft').textContent = left ? `Esperando você no Discord. Vale por mais ${left >= 60 ? plural(Math.ceil(left / 60), 'minuto', 'minutos') : `${left} s`}.` : '';
    await new Promise((r) => setTimeout(r, 2000));
    if (pairing !== mine) return;
    const now = await claim();
    if (now.state === 'conectado') {
      pairing = null;
      await connect();
      redraw();
      toast(`App conectado${now.person?.nome ? `, ${now.person.nome}` : ''}. As demandas agora são as mesmas pra equipe.`, { ms: 7000 });
      if (visible('bot')) draw();
      return;
    }
    if (now.state === 'expirou') {
      pairing = { error: 'O código venceu. Gera outro.' };
      if (visible('bot')) drawBot();
      return;
    }
  }
}

function saveRows() {
  const used = rows.filter((r) => r.name.trim() || r.id.trim());
  const note = $('teamnote');
  const bad = used.find((r) => !validName(r.name.trim()));
  const badId = used.find((r) => r.id.trim() && !isId(r.id.trim()));
  if (note) note.textContent = bad ? 'Nome só com letras, números, espaço, ponto, hífen ou _, até 24.' : badId ? `O ID de ${badId.name} tem de 17 a 20 números.` : '';
  if (bad || badId) return;
  savePeople(used.map((r) => ({ name: r.name.trim().replace(/\s+/g, ' '), id: r.id.trim() })));
  drawMenu();
}

async function tryHook(input) {
  const { hook } = input.dataset;
  if (!input.value.trim() || input.disabled) return;
  const note = input.nextElementSibling;
  input.disabled = true;
  note.className = '';
  note.textContent = 'Conferindo...';
  const res = await addHook(hook, input.value);
  if (!res.ok) {
    input.disabled = false;
    note.className = 'bad';
    note.textContent = res.error;
    return;
  }
  redraw();
  if (visible('canais')) draw();
  toast(`#${hook} conectado.`, { ms: 3000 });
}

async function exportCode() {
  if (!connected() && !Object.keys(getRoles()).length && !Object.keys(getIds()).length) return fail('Conecta pelo menos um canal antes.');
  const code = `CMP1:${encode(JSON.stringify({ hooks, threads: threadList(), people, roles: getRoles(), uids: getIds() }))}`;
  toast((await copy(code)) ? 'Código copiado. Manda no privado, só pra equipe.' : 'Não deu pra copiar.');
}

function importCode(text) {
  const m = /CMP1:([A-Za-z0-9+/=]+)/.exec(text);
  if (!m) return fail('Isso não é um código de configuração do Gambiarra.');
  let data;
  try { data = JSON.parse(decode(m[1])); } catch { return fail('Esse código está quebrado. Pede de novo.'); }
  const channels = mergeHooks(data.hooks);
  mergeThreads(data.threads);
  const got = mergeTeam({ names: data.people, uids: data.uids, roleIds: data.roles });
  rows = readRows();
  redraw();
  draw();
  const parts = [channels ? plural(channels, 'canal', 'canais') : '', got.roles ? plural(got.roles, 'cargo', 'cargos') : '', got.ids ? plural(got.ids, 'pessoa', 'pessoas') : ''].filter(Boolean);
  if (parts.length) toast(`Recebi ${parts.join(', ')}.`);
  else fail('O código veio vazio.');
}

const KEYS = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', '+': 'Plus' };
async function catchKeys(e) {
  if (e.key === 'Tab') return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') return e.target.blur();
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
    e.target.value = `${prettyShortcut(mods.join('+'))} + ...`;
    return;
  }
  const code = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? KEYS[e.key] ?? (/^F\d{1,2}$/.test(e.key) ? e.key : '');
  const note = $('keysnote');
  if (!code || (!mods.length && !/^F/.test(code)) || (mods.length === 1 && mods[0] === 'Shift' && !/^F/.test(code))) {
    note.textContent = 'Usa Ctrl ou Alt junto com uma letra, número ou Espaço.';
    return;
  }
  const next = [...mods, code].join('+');
  const ok = await app.shortcut.set(next);
  if (!ok) {
    note.textContent = `${prettyShortcut(next)} já é de outro programa. Tenta outro.`;
    e.target.value = prettyShortcut(store.get('atalho', 'Control+Shift+Space'));
    return;
  }
  store.set('atalho', next);
  e.target.value = prettyShortcut(next);
  note.textContent = 'Pronto. O atalho novo já vale.';
  drawMenu();
}

async function lookForUpdate() {
  toast('Procurando atualização...', { ms: 0 });
  const res = await app.update.check().catch(() => ({ state: 'error' }));
  const text = { none: 'Você já está na versão mais nova.', unsupported: 'A atualização automática só funciona no app instalado.', error: 'Não consegui procurar. Confere a internet.' }[res.state];
  toast(text ?? 'Tem versão nova. O aviso está no topo.');
}

const actions = {
  back: () => $('view-ajustes').classList.remove('open'),
  pair: startPair,
  copycode: async () => toast((await copy(pairing.code)) ? 'Código copiado.' : 'Não deu pra copiar.', { ms: 2500 }),
  stoppair: () => { pairing = null; cancelPair(); drawBot(); },
  leave: async () => { await leave(); redraw(); draw(); toast('Este PC saiu do bot.'); },
  addrow: () => { rows.push({ name: '', id: '' }); draw(); $('setting').querySelector('.personrow:last-child input')?.focus(); },
  droprow: (b) => { rows.splice(Number(b.dataset.i), 1); saveRows(); draw(); },
  drophook: (b) => {
    const { name } = b.dataset;
    const old = hooks[name];
    dropHook(name);
    redraw();
    draw();
    toast(`#${name} saiu daqui. O webhook continua no Discord.`, { actions: [{ label: 'Desfazer', run: () => { mergeHooks({ [name]: old }); redraw(); draw(); } }] });
  },
  export: exportCode,
  detect: () => detect({ manual: true }),
  install: async () => toast((await copy('irm https://claude.ai/install.ps1 | iex')) ? 'Comando copiado. Cola no PowerShell.' : 'Não deu pra copiar.'),
  airecheck: async () => {
    toast('Procurando...', { ms: 0 });
    const found = showStatus(await app.ai.recheck().catch(() => null));
    draw();
    toast(found ? `Achei o ${ai.name}.` : 'Ainda não achei. Confere se ele está instalado e logado.');
  },
  aipick: async () => {
    const res = await app.ai.pick().catch(() => null);
    if (!res || res.cancelled) return;
    const found = showStatus(res);
    draw();
    if (res.reason === 'desktop') fail('Esse é o app do Claude de conversar. O chat precisa do Claude Code, que é outro programa.');
    else if (res.rejected || !found) fail('Esse arquivo não serve. Escolhe o claude.exe do Claude Code ou o codex.exe.');
    else toast(`Conectado pelo ${ai.name}.`);
  },
  tobot: () => { section = 'equipe'; draw(); },
  system: () => app.notice.system(),
  remural: () => changeMural(mural.canal),
  testnotice: async () => ((await testNotice().catch(() => false)) ? toast('Mandei um aviso. Se não apareceu, o Windows está segurando: confere em Configurações do Windows.', { ms: 9000 }) : fail('Este computador não deixa o app mostrar aviso.')),
  update: lookForUpdate,
  news: showNews,
  guide: showGuide
};

const toggles = {
  pin: async (on) => setPin((await app.window.pin(on)).pin),
  autostart: async (on) => { auto = await app.autostart(on); draw(); },
  fix: (on) => { setFixing(on); redraw(); drawMenu(); },
  combo: (on) => store.set('combo', on),
  library: async (on) => {
    const res = await turnLibrary(on);
    if (!res.ok) fail(why(res));
    else toast(on ? 'O bot está procurando os arquivos. Eles aparecem em Arquivos.' : 'O bot parou de ler as mensagens. A lista volta se alguém ligar de novo.');
    if (visible('bot')) drawBot();
  },
  som: (on) => choose({ som: on })
};

export function setPin(on) {
  pinned = on;
  $('pin').setAttribute('aria-pressed', String(on));
  $('pin').title = on ? 'Fica na frente das outras janelas' : 'Fixar na frente das outras janelas';
  const box = $('setting').querySelector('[data-toggle=pin]');
  if (box) box.checked = on;
}

export function startSettings(info) {
  version = info.version;
  auto = info.autostart;
  rows = readRows();
  const view = $('view-ajustes');
  view.addEventListener('click', (e) => {
    if (e.target.closest('#hooksbox>summary')) hooksOpen = !$('hooksbox').open;
    const act = e.target.closest('[data-act]');
    if (act) return actions[act.dataset.act]?.(act);
    const pick = e.target.closest('[data-section]');
    if (pick) {
      section = pick.dataset.section;
      store.set('ajuste', section);
      if (section === 'equipe') rows = readRows();
      if (section === 'avisos') loadMural();
      draw();
      return view.classList.add('open');
    }
    const level = e.target.closest('[data-seg=avisos]');
    if (level) {
      choose({ nivel: level.dataset.id });
      draw();
      return $('setting').querySelector('[data-seg=avisos][aria-checked=true]').focus();
    }
    const theme = e.target.closest('[data-theme]');
    if (theme) {
      setTheme({ id: theme.dataset.theme });
      draw();
    }
  });
  view.addEventListener('input', (e) => {
    const x = e.target;
    if (x.id === 'owncolor') return setTheme({ id: 'cor', color: x.value });
    if (x.dataset.col) rows[x.dataset.row][x.dataset.col] = x.value;
  });
  view.addEventListener('change', (e) => {
    const x = e.target;
    if (x.dataset.toggle) return toggles[x.dataset.toggle](x.checked);
    if (x.id === 'owncolor') return draw();
    if (x.id === 'mural') return changeMural(x.value || null);
    if (x.dataset.col) return saveRows();
    if (x.dataset.hook) return tryHook(x);
    if (x.id === 'incode' && x.value) {
      const { value } = x;
      x.value = '';
      return importCode(value);
    }
    if (x.id === 'who') {
      if (!sign(x.value)) fail('O Discord não aceita esse nome em webhook. Escolhe outro.');
      x.value = signature();
      drawMenu();
    }
  });
  view.addEventListener('paste', (e) => {
    const x = e.target;
    if (x.dataset.hook) setTimeout(() => tryHook(x));
    if (x.id === 'incode') setTimeout(() => { const { value } = x; x.value = ''; if (value) importCode(value); });
  });
  view.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id !== 'newchannel') return;
    const name = e.target.querySelector('input').value.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    if (!name) return;
    if (!channelList().includes(name)) $('setting').querySelector('.hooks').insertAdjacentHTML('beforeend', `<div class="hook"><b>#${esc(name)}</b><input type="password" autocomplete="off" spellcheck="false" data-hook="${esc(name)}" placeholder="Cola o link do webhook" aria-label="Link do webhook de ${esc(name)}"><small></small></div>`);
    e.target.reset();
    $('setting').querySelector(`[data-hook="${CSS.escape(name)}"]`)?.focus();
  });
  view.addEventListener('keydown', (e) => { if (e.target.id === 'keys') catchKeys(e); });
  botState.on(() => { if (currentView() === 'ajustes') (section === 'equipe' ? drawBot : drawMenu)(); });
  libraryChanged.on(() => {
    const box = visible('bot') && $('setting').querySelector('[data-toggle=library]');
    if (box) box.checked = shelfState().ligado;
  });
  register('ajustes', {
    enter: ({ section: want }) => {
      if (want) section = homeOf(want);
      if (want === 'canais') hooksOpen = true;
      rows = readRows();
      if (want === 'equipe' && !rows.length) rows.push({ name: '', id: '' });
      if (section === 'avisos') loadMural();
      draw();
      view.classList.toggle('open', !!want);
      $('setting').scrollTop = 0;
      const spot = { equipe: '.people', canais: '#hooksbox', janela: '#keys' }[want];
      if (spot) $('setting').querySelector(spot).scrollIntoView({ block: 'nearest' });
    }
  });
}
