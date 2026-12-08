const { spawn, exec } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs/promises');

const ROLE = 'Voce e o assistente do Compositor, um app que monta posts de Discord. Responda somente com texto, seguindo as regras da mensagem. Nao use ferramentas.';
const FLAGS = '-p --output-format json';
const FULL = (roleFile) => `${FLAGS} --model haiku --system-prompt-file "${roleFile}" --disallowedTools "*" --no-session-persistence --max-turns 1`;
const TIMEOUT = 90000;

let bin = null;
let probing = null;
let running = null;

const EDITORS = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'];
const versionOf = (name) => (name.match(/claude-code-(\d+(?:\.\d+)*)/) || [0, '0'])[1].split('.').map(Number);
const newerFirst = (a, b) => {
  const x = versionOf(a);
  const y = versionOf(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) - (x[i] || 0);
  return 0;
};

async function fromEditors() {
  const home = os.homedir();
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const found = [];
  for (const editor of EDITORS) {
    const dir = path.join(home, editor, 'extensions');
    let names = [];
    try { names = await fs.readdir(dir); } catch { continue; }
    names.filter((n) => /^anthropic\.claude-code-/i.test(n)).sort(newerFirst)
      .forEach((n) => found.push(path.join(dir, n, 'resources', 'native-binary', exe)));
  }
  return found;
}

async function fromDesktop() {
  if (process.platform !== 'win32' || !process.env.APPDATA) return [];
  const dir = path.join(process.env.APPDATA, 'Claude', 'claude-code');
  let names = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  return names.sort().reverse().map((n) => path.join(dir, n, 'claude.exe'));
}

let manual = null;
const configFile = (dataDir) => path.join(dataDir, 'claude.json');

async function loadManual(dataDir) {
  if (manual !== null) return manual;
  try { manual = String(JSON.parse(await fs.readFile(configFile(dataDir), 'utf8')).path || ''); } catch { manual = ''; }
  return manual;
}

async function candidates() {
  const home = os.homedir();
  const list = manual ? [manual, 'claude'] : ['claude'];
  if (process.platform === 'win32') {
    list.push(path.join(home, '.local', 'bin', 'claude.exe'), path.join(home, '.claude', 'local', 'claude.exe'));
    if (process.env.APPDATA) list.push(path.join(process.env.APPDATA, 'npm', 'claude.cmd'));
  } else {
    list.push(path.join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude');
  }
  return list.concat(await fromEditors(), await fromDesktop());
}

const works = (cmd) => new Promise((resolve) => {
  exec(`"${cmd}" --version`, { timeout: 10000, windowsHide: true }, (err) => resolve(!err));
});

async function find() {
  if (bin) return bin;
  if (!probing) {
    probing = (async () => {
      for (const cmd of await candidates()) if (await works(cmd)) return cmd;
      return null;
    })();
  }
  bin = await probing;
  probing = null;
  return bin;
}

async function status(dataDir) {
  await loadManual(dataDir);
  const cmd = await find();
  return { found: !!cmd };
}

async function recheck(dataDir) {
  bin = null;
  return status(dataDir);
}

async function setManual(dataDir, file) {
  const full = path.resolve(String(file || ''));
  if (!/^claude(\.exe|\.cmd)?$/i.test(path.basename(full)) || !(await works(full))) return { found: !!bin, rejected: true };
  manual = full;
  bin = full;
  try {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(configFile(dataDir), JSON.stringify({ path: full }), 'utf8');
  } catch {}
  return { found: true };
}

function kill(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) exec(`taskkill /pid ${child.pid} /T /F`, { windowsHide: true }, () => {});
  else child.kill('SIGTERM');
}

function prompt(turns) {
  const list = Array.isArray(turns) ? turns : [];
  const rules = String((list[0] && list[0].content) || '');
  const talk = list.slice(1).map((t) => `${t.role === 'assistant' ? 'Assistente' : 'Usuário'}: ${String(t.content || '')}`).join('\n\n');
  return `${rules}\n\n--- Conversa ---\n${talk}\n\nResponda agora à última mensagem do usuário, no formato pedido nas regras.`;
}

function parse(stdout) {
  const text = String(stdout || '').trim();
  try { return JSON.parse(text); } catch {}
  const lines = text.split(/\r?\n/).reverse();
  for (const line of lines) {
    try { return JSON.parse(line); } catch {}
  }
  return null;
}

function run(cmd, flags, input, cwd) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const child = spawn(`"${cmd}" ${flags}`, { shell: true, cwd, windowsHide: true });
    const state = { child, cancelled: false, timedOut: false };
    running = state;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (running === state) running = null;
      resolve({ code, out, err, cancelled: state.cancelled, timedOut: state.timedOut });
    };
    state.stop = (why) => { state[why] = true; kill(child); finish(1); };
    const timer = setTimeout(() => state.stop('timedOut'), TIMEOUT);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', () => finish(1));
    child.on('close', (code) => finish(code === null ? 1 : code));
    child.stdin.on('error', () => {});
    child.stdin.end(input, 'utf8');
  });
}

function read(res) {
  if (res.cancelled) return { ok: false, code: 'cancelled' };
  if (res.timedOut) return { ok: false, code: 'timeout' };
  const data = parse(res.out);
  const text = data && typeof data.result === 'string' ? data.result : '';
  const all = `${text}\n${res.err}`;
  if (res.code === 0 && data && !data.is_error && text.trim()) return { ok: true, text };
  if (/unknown option|unknown argument|unrecognized option/i.test(res.err)) return { ok: false, code: 'flags' };
  if (/log ?in|not authenticated|authentication|invalid api key|credential|oauth/i.test(all)) return { ok: false, code: 'login' };
  if (/rate limit|usage limit|limit reached|overloaded/i.test(all)) return { ok: false, code: 'rate_limited' };
  return { ok: false, code: 'failed' };
}

async function ask(turns, dataDir) {
  await loadManual(dataDir);
  const cmd = await find();
  if (!cmd) return { ok: false, code: 'missing' };
  if (running) return { ok: false, code: 'failed' };
  const cwd = path.join(dataDir, 'claude');
  const roleFile = path.join(cwd, 'papel.txt');
  try {
    await fs.mkdir(cwd, { recursive: true });
    await fs.writeFile(roleFile, ROLE, 'utf8');
  } catch {
    return { ok: false, code: 'failed' };
  }
  const input = prompt(turns);
  let result = read(await run(cmd, FULL(roleFile), input, cwd));
  if (result.code === 'flags') result = read(await run(cmd, FLAGS, input, cwd));
  return result.code === 'flags' ? { ok: false, code: 'failed' } : result;
}

function cancel() {
  if (running) running.stop('cancelled');
}

module.exports = { status, recheck, setManual, ask, cancel };
