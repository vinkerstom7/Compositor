import { app, copy, isWindows, sleep, store } from './base.js';

const SPLIT = '=====CMPSPLIT=====';
const quoted = (s) => String(s).replace(/'/g, "''");
const powershell = (script, timeout) => app.exec(`powershell -NoProfile -NonInteractive -STA -Command "${script}"`, { timeout });
const KEYS = 'Add-Type -AssemblyName System.Windows.Forms; $w=[System.Windows.Forms.SendKeys]; ';

export const canPaste = isWindows;

export async function clearTemp() {
  const old = store.get('tmp', []);
  if (!old.length) return;
  store.set('tmp', []);
  for (const file of old) await app.temp.remove(file).catch(() => {});
}

async function stage(files) {
  await clearTemp();
  const dir = String(await app.temp.dir()).replace(/[\\/]+$/, '');
  const stampId = Date.now();
  const paths = [];
  for (const [i, file] of files.entries()) {
    const path = `${dir}\\compositor-${stampId}-${i}-${file.name}`;
    await app.temp.write(path, file.data);
    paths.push(path);
    store.set('tmp', paths);
  }
  return paths;
}

const dropFiles = (paths) =>
  paths.length
    ? `$fl=New-Object System.Collections.Specialized.StringCollection; ${paths.map((p) => `[void]$fl.Add('${quoted(p)}'); `).join('')}[System.Windows.Forms.Clipboard]::SetFileDropList($fl); Start-Sleep -Milliseconds 150; $w::SendWait('^v'); Start-Sleep -Milliseconds 900; `
    : '';

async function run(script) {
  await app.window.minimize();
  await sleep(150);
  const res = await powershell(script, 20000);
  if (res.code !== 0) throw new Error(res.stderr || 'falhou');
  return res.stdout;
}

export async function pasteMessage(text, files) {
  if (text && !(await copy(text))) return 'copy';
  if (!canPaste) return 'copied';
  try {
    const paths = files.length ? await stage(files) : [];
    const body = text ? "$t=Get-Clipboard -Raw; " : '';
    const tail = text ? "Set-Clipboard -Value $t; Start-Sleep -Milliseconds 80; $w::SendWait('^v'); " : '';
    const out = await run(`${KEYS}${paths.length ? body : ''}Start-Sleep -Milliseconds 120; ${dropFiles(paths)}${paths.length ? tail : "$w::SendWait('^v'); "}'DONE'`);
    if (!/DONE/.test(out)) throw new Error('falhou');
    return 'pasted';
  } catch {
    if (text) await copy(text);
    await app.window.show().catch(() => {});
    return 'copied';
  }
}

export async function pastePost(title, text, files, channel) {
  if (!(await copy(`${title}\n${SPLIT}\n${text}`))) return 'copy';
  try {
    const drop = dropFiles(files.length ? await stage(files) : []);
    const script = `${KEYS}$p=(Get-Clipboard -Raw) -split '${SPLIT}',2; if($p.Count -lt 2){exit 3}; $t=(Get-Process Discord -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowTitle} | Select-Object -First 1 -ExpandProperty MainWindowTitle); Start-Sleep -Milliseconds 120; if($t -match '#' -and $t -notmatch '${quoted(channel)}'){${drop}Set-Clipboard -Value $p[1].Trim(); Start-Sleep -Milliseconds 80; $w::SendWait('^v'); 'ONLYBODY'} else {Set-Clipboard -Value $p[0].Trim(); Start-Sleep -Milliseconds 80; $w::SendWait('^v'); Start-Sleep -Milliseconds 250; $w::SendWait('{ENTER}'); Start-Sleep -Milliseconds 300; ${drop}Set-Clipboard -Value $p[1].Trim(); Start-Sleep -Milliseconds 80; $w::SendWait('^v'); 'BOTH'}`;
    return /ONLYBODY/.test(await run(script)) ? 'body' : 'pasted';
  } catch {
    await copy(text);
    await app.window.show().catch(() => {});
    return 'copied';
  }
}

export async function openChannel() {
  if (!canPaste) return { name: '', title: '' };
  try {
    const res = await app.exec(
      'powershell -NoProfile -NonInteractive -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process Discord -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowTitle} | Select-Object -ExpandProperty MainWindowTitle"',
      { timeout: 6000 }
    );
    const titles = res.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    for (const title of titles) {
      const name = /#\s*([^|\n]+?)\s*(?:\||$)/.exec(title)?.[1].normalize('NFC').replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
      if (name) return { name, title };
    }
    return { name: '', title: titles[0] || '' };
  } catch {
    return { name: '', title: '' };
  }
}
