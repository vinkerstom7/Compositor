const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const MEDIA = /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/\d{5,25}\/\d{5,25}\/[^?#\s]+\?[\w=&%.-]+$/;
const MAX_THUMB = 4 * 1024 * 1024;
const MAX_SIDE = 640;
const FROM_WEB = '[ZoneTransfer]\r\nZoneId=3\r\n';

const saved = new Set();

async function thumb(link, width, height) {
  if (!MEDIA.test(String(link))) return null;
  const url = new URL(link);
  url.host = 'media.discordapp.net';
  url.searchParams.set('format', 'webp');
  for (const [key, side] of [['width', width], ['height', height]]) url.searchParams.set(key, String(Math.min(MAX_SIDE, Math.max(16, Math.round(Number(side)) || 16))));
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.startsWith('image/')) return null;
  const data = await res.arrayBuffer();
  return data.byteLength > MAX_THUMB ? null : { type, data };
}

function freePath(name) {
  const clean = path.win32.basename(String(name || '')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'arquivo';
  const { name: base, ext } = path.parse(clean);
  for (let n = 0; ; n++) {
    const full = path.join(app.getPath('downloads'), n ? `${base} (${n})${ext}` : clean);
    if (!fs.existsSync(full)) return full;
  }
}

async function save(link, name) {
  if (!MEDIA.test(String(link))) return { ok: false };
  const res = await fetch(link, { signal: AbortSignal.timeout(600000) });
  if (!res.ok || !res.body) return { ok: false };
  const target = freePath(name);
  try {
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(target, { flags: 'wx' }));
  } catch {
    await fs.promises.rm(target, { force: true });
    return { ok: false };
  }
  if (process.platform === 'win32') await fs.promises.writeFile(`${target}:Zone.Identifier`, FROM_WEB).catch(() => {});
  saved.add(target);
  return { ok: true, path: target, name: path.basename(target) };
}

const reveal = (file) => { if (saved.has(file)) shell.showItemInFolder(file); };

module.exports = { thumb, save, reveal };
