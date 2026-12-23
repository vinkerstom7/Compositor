const os = require('os');
const net = require('./net');
const vault = require('./vault');

const BASE = 'https://bot.gambiarrastudios.com';
const ROUTE = /^[a-z]+(?:\/[\w-]+)*(?:\?[\w=&]*)?$/;
const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'];

let secret = '';

const auth = (token) => ({ authorization: `Bearer ${token}` });

function result(res) {
  if (res.ok) return { ok: true, data: res.data };
  const data = res.data || {};
  const offline = res.code === 0 || res.code >= 520 || (res.code >= 500 && !data.erro) || (res.code === 404 && !data.erro);
  return { ok: false, code: res.code, timeout: !!res.timeout, offline, error: String(data.erro || ''), data: res.data };
}

async function health() {
  const res = await net.request('GET', `${BASE}/`);
  return { live: res.ok && !!res.data && res.data.bot === 'Gambiarra', ok: !!(res.ok && res.data && res.data.ok), reason: (res.data && res.data.erro) || '' };
}

const linked = async () => !!(await vault.get('bot'));

async function call(method, route, body, files, template) {
  if (!METHODS.includes(method) || !ROUTE.test(String(route))) return { ok: false, code: 400, offline: false, error: 'Pedido inválido.' };
  const token = await vault.get('bot');
  if (!token) return { ok: false, code: 401, offline: false, error: 'Conecta o app ao bot primeiro.' };
  const headers = template ? { ...auth(token), 'x-modelo': String(template).slice(0, 20) } : auth(token);
  const res = result(await net.request(method, `${BASE}/api/${route}`, { body, files, headers }));
  if (res.code === 401) await vault.set('bot', '');
  return res;
}

async function pair() {
  secret = '';
  const res = result(await net.request('POST', `${BASE}/api/parear`, { body: { pc: os.hostname() } }));
  if (!res.ok) return res;
  secret = res.data.segredo;
  return { ok: true, code: res.data.codigo, expires: res.data.expira };
}

async function claim() {
  if (!secret) return { state: 'expirou' };
  const res = result(await net.request('GET', `${BASE}/api/parear`, { headers: auth(secret) }));
  if (!res.ok) return { state: 'esperando', offline: res.offline };
  if (res.data.estado !== 'conectado') {
    if (res.data.estado === 'expirou') secret = '';
    return { state: res.data.estado };
  }
  secret = '';
  const saved = await vault.set('bot', res.data.token);
  return { state: 'conectado', person: res.data.pessoa, saved };
}

function cancel() {
  secret = '';
}

async function unlink() {
  await call('DELETE', 'sessao');
  await vault.set('bot', '');
}

module.exports = { health, linked, call, pair, claim, cancel, unlink };
