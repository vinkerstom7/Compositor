const { spawn, exec } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs/promises');

const ROLE = 'Voce e o assistente do Gambiarra, um app que monta posts de Discord. Responda somente com texto, seguindo as regras da mensagem. Nao use ferramentas.';
const TIMEOUT = 120000;
const PICTURE = /^image\/(png|jpeg)$/;
const EDITORS = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'];
const WIN = process.platform === 'win32';
const EXE = WIN ? '.exe' : '';

let found = null;
let probing = null;
let running = null;
let manual = null;

const versionOf = (name) => (name.match(/-(\d+(?:\.\d+)+)/) || [0, '0'])[1].split('.').map(Number);
const newerFirst = (a, b) => {
  const x = versionOf(a);
  const y = versionOf(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) - (x[i] || 0);
  return 0;
};

async function extensions(pattern) {
  const home = os.homedir();
  const dirs = [];
  for (const editor of EDITORS) {
    const dir = path.join(home, editor, 'extensions');
    let names = [];
    try { names = await fs.readdir(dir); } catch { continue; }
    names.filter((n) => pattern.test(n)).sort(newerFirst).forEach((n) => dirs.push(path.join(dir, n)));
  }
  return dirs;
}

async function claudeCandidates() {
  const home = os.homedir();
  const list = ['claude'];
  if (WIN) {
    list.push(path.join(home, '.local', 'bin', 'claude.exe'), path.join(home, '.claude', 'local', 'claude.exe'));
    if (process.env.APPDATA) list.push(path.join(process.env.APPDATA, 'npm', 'claude.cmd'));
    if (process.env.LOCALAPPDATA) list.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'claude.exe'));
  } else {
    list.push(path.join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude');
  }
  for (const dir of await extensions(/^anthropic\.claude-code-/i)) list.push(path.join(dir, 'resources', 'native-binary', `claude${EXE}`));
  if (WIN && process.env.APPDATA) {
    const dir = path.join(process.env.APPDATA, 'Claude', 'claude-code');
    let names = [];
    try { names = await fs.readdir(dir); } catch {}
    names.sort().reverse().forEach((n) => list.push(path.join(dir, n, 'claude.exe')));
  }
  return list;
}

async function codexCandidates() {
  const home = os.homedir();
  const list = ['codex'];
  if (WIN) {
    if (process.env.APPDATA) list.push(path.join(process.env.APPDATA, 'npm', 'codex.cmd'));
    list.push(path.join(home, '.local', 'bin', 'codex.exe'));
  } else {
    list.push(path.join(home, '.local', 'bin', 'codex'), '/usr/local/bin/codex', '/opt/homebrew/bin/codex');
  }
  for (const dir of await extensions(/^openai\.chatgpt-/i)) {
    const bin = path.join(dir, 'bin');
    list.push(path.join(bin, `codex${EXE}`));
    let names = [];
    try { names = await fs.readdir(bin); } catch {}
    names.forEach((n) => list.push(path.join(bin, n, `codex${EXE}`)));
  }
  return list;
}

const PROVIDERS = [
  { id: 'claude', candidates: claudeCandidates },
  { id: 'codex', candidates: codexCandidates }
];

const providerOf = (file) => {
  const base = path.basename(String(file || '')).toLowerCase().replace(/\.(exe|cmd)$/, '');
  return base === 'claude' || base === 'codex' ? base : null;
};

const SIGNATURE = { claude: /claude code/i, codex: /codex/i };

const works = (cmd, provider) => new Promise((resolve) => {
  exec(`"${cmd}" --version`, { timeout: 10000, windowsHide: true }, (err, stdout) => {
    resolve(!err && SIGNATURE[provider].test(String(stdout || '')));
  });
});

async function isDesktopApp(file) {
  if (/[\\/](AnthropicClaude|WindowsApps)[\\/]/i.test(file)) return true;
  try {
    await fs.access(path.join(path.dirname(file), 'resources', 'app.asar'));
    return true;
  } catch {
    return false;
  }
}

const configFile = (dataDir) => path.join(dataDir, 'claude.json');

async function loadManual(dataDir) {
  if (manual !== null) return manual;
  try { manual = String(JSON.parse(await fs.readFile(configFile(dataDir), 'utf8')).path || ''); } catch { manual = ''; }
  return manual;
}

async function find() {
  if (found) return found;
  if (!probing) {
    probing = (async () => {
      if (manual && providerOf(manual) && await works(manual, providerOf(manual))) return { provider: providerOf(manual), cmd: manual };
      for (const provider of PROVIDERS) {
        for (const cmd of await provider.candidates()) if (await works(cmd, provider.id)) return { provider: provider.id, cmd };
      }
      return null;
    })();
  }
  found = await probing;
  probing = null;
  return found;
}

const describe = (hit, extra) => ({ found: !!hit, provider: hit ? hit.provider : null, ...extra });

async function status(dataDir) {
  await loadManual(dataDir);
  return describe(await find());
}

async function recheck(dataDir) {
  found = null;
  return status(dataDir);
}

async function setManual(dataDir, file) {
  const full = path.resolve(String(file || ''));
  const provider = providerOf(full);
  if (!provider) return describe(found, { rejected: true });
  if (await isDesktopApp(full)) return describe(found, { rejected: true, reason: 'desktop' });
  if (!(await works(full, provider))) return describe(found, { rejected: true });
  manual = full;
  found = { provider, cmd: full };
  try {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(configFile(dataDir), JSON.stringify({ path: full }), 'utf8');
  } catch {}
  return describe(found);
}

function kill(child) {
  if (!child || child.exitCode !== null) return;
  if (WIN && child.pid) exec(`taskkill /pid ${child.pid} /T /F`, { windowsHide: true }, () => {});
  else child.kill('SIGTERM');
}

function prompt(turns, withRole) {
  const list = Array.isArray(turns) ? turns : [];
  const rules = String((list[0] && list[0].content) || '');
  const talk = list.slice(1).map((t) => `${t.role === 'assistant' ? 'Assistente' : 'Usuário'}: ${String(t.content || '')}`).join('\n\n');
  return `${withRole ? `${ROLE}\n\n` : ''}${rules}\n\n--- Conversa ---\n${talk}\n\nResponda agora à última mensagem do usuário, no formato pedido nas regras.`;
}

const isAnswer = (data) => data && typeof data === 'object' && typeof data.result === 'string';

function parseJson(stdout) {
  const text = String(stdout || '').trim();
  for (const chunk of [text, ...text.split(/\r?\n/).reverse()]) {
    try {
      const data = JSON.parse(chunk);
      const hit = (Array.isArray(data) ? data : [data]).findLast(isAnswer);
      if (hit) return hit;
    } catch {}
  }
  return null;
}

const usable = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((p) => p && PICTURE.test(p.type) && p.data && p.data.byteLength)
    .slice(0, 6)
    .map((p) => ({ type: p.type, data: Buffer.from(p.data) }));

function withPictures(text, pictures) {
  const content = [{ type: 'text', text }];
  pictures.forEach((p, i) => content.push({ type: 'text', text: `Imagem ${i + 1}:` }, { type: 'image', source: { type: 'base64', media_type: p.type, data: p.data.toString('base64') } }));
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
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

function failure(res, text) {
  if (res.cancelled) return { ok: false, code: 'cancelled' };
  if (res.timedOut) return { ok: false, code: 'timeout' };
  const all = `${text}\n${res.err}`;
  if (/unknown option|unknown argument|unrecognized option|unexpected argument/i.test(res.err)) return { ok: false, code: 'flags' };
  if (/log ?in|not authenticated|authentication|invalid api key|credential|oauth|unauthorized|401/i.test(all)) return { ok: false, code: 'login' };
  if (/rate limit|usage limit|limit reached|overloaded|quota/i.test(all)) return { ok: false, code: 'rate_limited' };
  return { ok: false, code: 'failed' };
}

async function askClaude(cmd, turns, pictures, cwd) {
  const roleFile = path.join(cwd, 'papel.txt');
  await fs.writeFile(roleFile, ROLE, 'utf8');
  const base = pictures.length ? '-p --input-format stream-json --output-format stream-json --verbose' : '-p --output-format json';
  const full = `${base} --model haiku --system-prompt-file "${roleFile}" --disallowedTools "*" --no-session-persistence --max-turns 1`;
  const read = (res) => {
    const data = parseJson(res.out);
    const text = data && typeof data.result === 'string' ? data.result : '';
    if (!res.cancelled && !res.timedOut && res.code === 0 && data && !data.is_error && text.trim()) return { ok: true, text };
    return failure(res, text);
  };
  const text = prompt(turns, false);
  const input = pictures.length ? withPictures(text, pictures) : text;
  let result = read(await run(cmd, full, input, cwd));
  if (result.code === 'flags') result = read(await run(cmd, base, input, cwd));
  return result;
}

async function askCodex(cmd, turns, pictures, cwd) {
  const outFile = path.join(cwd, 'resposta.txt');
  await fs.rm(outFile, { force: true });
  const shots = pictures.map((p, i) => ({ file: path.join(cwd, `imagem-${i + 1}.${p.type === 'image/png' ? 'png' : 'jpg'}`), data: p.data }));
  await Promise.all(shots.map((s) => fs.writeFile(s.file, s.data)));
  const res = await run(cmd, `exec ${shots.map((s) => `-i "${s.file}" `).join('')}--skip-git-repo-check -o "${outFile}" -`, prompt(turns, true), cwd);
  await Promise.all(shots.map((s) => fs.rm(s.file, { force: true }).catch(() => {})));
  let text = '';
  try { text = await fs.readFile(outFile, 'utf8'); } catch {}
  if (!text.trim()) text = String(res.out || '');
  if (!res.cancelled && !res.timedOut && res.code === 0 && text.trim()) return { ok: true, text: text.trim() };
  return failure(res, text);
}

async function ask(turns, images, dataDir) {
  await loadManual(dataDir);
  const hit = await find();
  if (!hit) return { ok: false, code: 'missing' };
  if (running) return { ok: false, code: 'failed' };
  const cwd = path.join(dataDir, 'ia');
  try { await fs.mkdir(cwd, { recursive: true }); } catch { return { ok: false, code: 'failed' }; }
  const pictures = usable(images);
  let result;
  try {
    result = hit.provider === 'codex' ? await askCodex(hit.cmd, turns, pictures, cwd) : await askClaude(hit.cmd, turns, pictures, cwd);
  } catch {
    result = { ok: false, code: 'failed' };
  }
  return result.code === 'flags' ? { ok: false, code: pictures.length ? 'old' : 'failed' } : result;
}

function cancel() {
  if (running) running.stop('cancelled');
}

module.exports = { status, recheck, setManual, ask, cancel };
