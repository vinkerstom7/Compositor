import { app, emitter, store } from './base.js';
import { setServer } from './team.js';

export const bot = { linked: false, online: false, person: null };
export const botState = emitter();

const RECHECK = 60000;
let timer = 0;

function set(next) {
  const before = JSON.stringify(bot);
  Object.assign(bot, next);
  if (JSON.stringify(bot) !== before) botState.emit(bot);
}

export const cleanName = (name) => name.normalize('NFC').replace(/^[^\p{L}\p{N}]+/u, '').trim() || name;

function rememberServer(data) {
  const server = { ...data, canais: data.canais.map((c) => ({ ...c, nome: cleanName(c.nome) })) };
  store.set('servidor', server);
  setServer(server);
}

function lost() {
  set({ linked: false, online: false, person: null });
  setServer(null);
}

export async function ask(method, route, body, files, template) {
  const res = await app.bot.call(method, route, body, files, template).catch(() => ({ ok: false, code: 0, offline: true, error: '' }));
  if (res.ok) set({ online: true });
  else if (res.code === 401) lost();
  else if (res.offline) set({ online: false });
  return res;
}

export const why = (res) => res.error || (res.timeout ? 'O bot demorou demais pra responder.' : res.offline ? 'O bot está fora do ar.' : 'O bot não conseguiu fazer isso. Tenta de novo.');

async function refresh() {
  clearTimeout(timer);
  const [me, server] = await Promise.all([ask('GET', 'eu'), ask('GET', 'servidor')]);
  if (me.ok) set({ person: me.data.pessoa });
  if (server.ok) rememberServer(server.data);
  if (bot.linked) timer = setTimeout(refresh, bot.online ? RECHECK * 10 : RECHECK);
}

export async function connect() {
  const linked = await app.bot.linked().catch(() => false);
  if (!linked) return set({ linked: false, online: false });
  set({ linked: true });
  const saved = store.get('servidor', null);
  if (saved) setServer(saved);
  return refresh();
}

export async function leave() {
  clearTimeout(timer);
  await app.bot.unlink().catch(() => {});
  lost();
}

export const pair = () => app.bot.pair().catch(() => ({ ok: false, offline: true }));
export const claim = () => app.bot.claim().catch(() => ({ state: 'esperando' }));
export const cancelPair = () => app.bot.cancel().catch(() => {});
export const health = () => app.bot.health().catch(() => ({ live: false, ok: false }));
