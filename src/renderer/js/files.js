import { emitter, esc, plural } from './base.js';
import { icon } from './icons.js';
import { fail } from './ui.js';

export const MAX = 10;
const LIMIT = 10 * 1024 * 1024;
const SEEN = 1568;
const TINY = 320;
const IMAGE = /^image\/(png|jpeg|gif|webp|avif|bmp)$/;
const SHRINKS = /^image\/(png|jpeg|webp|bmp|avif)$/;

export const files = [];
export const filesChanged = emitter();
let counter = 0;

export const sizeLabel = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
export const filesLabel = (list) => (list.every((f) => f.image) ? plural(list.length, 'imagem', 'imagens') : plural(list.length, 'arquivo', 'arquivos'));

const toBlob = (canvas, type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));

function opaque(bitmap) {
  const canvas = new OffscreenCanvas(64, 64);
  const g = canvas.getContext('2d');
  g.drawImage(bitmap, 0, 0, 64, 64);
  const { data } = g.getImageData(0, 0, 64, 64);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return false;
  return true;
}

async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const type = opaque(bitmap) ? 'image/jpeg' : 'image/webp';
  for (let scale = 1; scale > 0.2; scale *= 0.8) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await toBlob(canvas, type);
    if (blob && blob.size <= LIMIT) return new File([blob], file.name.replace(/\.[^.]*$/, type === 'image/jpeg' ? '.jpg' : '.webp'), { type });
  }
  return null;
}

function safeName(file) {
  const raw = String(file.name || '');
  const dot = raw.lastIndexOf('.');
  const ext = (dot > 0 ? raw.slice(dot + 1) : (file.type.split('/')[1] || 'bin').replace('jpeg', 'jpg')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  const base = (dot > 0 ? raw.slice(0, dot) : raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60);
  return `${base && base !== 'image' ? base : `imagem-${++counter}`}.${ext || 'bin'}`;
}

export async function intake(list, room) {
  const incoming = [...(list || [])];
  const hollow = incoming.filter((f) => !f.size).map((f) => f.name);
  const ready = [];
  const big = [];
  let extra = 0;
  let shrunk = 0;
  for (let file of incoming.filter((f) => f.size)) {
    if (ready.length >= room) {
      extra++;
      continue;
    }
    if (file.size > LIMIT) {
      const smaller = SHRINKS.test(file.type) ? await shrink(file).catch(() => null) : null;
      if (!smaller) {
        big.push(file.name);
        continue;
      }
      file = smaller;
      shrunk++;
    }
    const image = IMAGE.test(file.type);
    ready.push({ file, name: safeName(file), type: file.type || 'application/octet-stream', size: file.size, image, url: image ? URL.createObjectURL(file) : '' });
  }
  const notes = [
    hollow.length ? `${hollow.join(', ')} está vazio ou é uma pasta. Pasta vai compactada em .zip.` : '',
    big.length ? `${big.join(', ')} passa de 10 MB, que é o limite do Discord. Manda por link do Drive ou do GitHub.` : '',
    extra ? `Cabem ${MAX} arquivos por mensagem. ${plural(extra, 'ficou', 'ficaram')} de fora.` : '',
    shrunk ? `${shrunk === 1 ? 'Reduzi a imagem' : 'Reduzi as imagens'} pra caber em 10 MB.` : ''
  ].filter(Boolean);
  if (notes.length) fail(notes.join(' '));
  return ready;
}

export function pasted(e) {
  const list = [...(e.clipboardData?.files ?? [])];
  const text = e.clipboardData?.getData('text/plain').trim() ?? '';
  return text && !list.some((f) => text.includes(f.name)) ? [] : list;
}

export async function addFiles(list) {
  const added = await intake(list, MAX - files.length);
  files.push(...added);
  filesChanged.emit();
  return added;
}

export const release = (list) => list.forEach((f) => { if (f.url) URL.revokeObjectURL(f.url); });

export function removeFiles(list) {
  const gone = files.filter((f) => list.includes(f));
  files.splice(0, files.length, ...files.filter((f) => !gone.includes(f)));
  release(gone);
  filesChanged.emit();
}

export function takeFiles(next = []) {
  const old = files.splice(0, files.length, ...next);
  filesChanged.emit();
  return old;
}

export const payload = (list) => Promise.all(list.map(async (f) => ({ name: f.name, type: f.type, data: await f.file.arrayBuffer() })));

export async function picture({ file, name }) {
  const bitmap = await createImageBitmap(file);
  const side = Math.max(bitmap.width, bitmap.height);
  const scale = side > SEEN ? SEEN / side : side < TINY ? Math.floor((TINY * 2) / side) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext('2d');
  g.fillStyle = '#7b7f83';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingEnabled = scale < 1;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await toBlob(canvas, scale > 1 ? 'image/png' : 'image/jpeg');
  return { name, type: blob.type, data: await blob.arrayBuffer() };
}

export const fileList = (list = files, key = 'drop') =>
  list
    .map(
      (f, i) =>
        `<div class="file${f.image ? ' pic' : ''}" title="${esc(f.name)}">${f.image ? `<img src="${f.url}" alt="${esc(f.name)}">` : `${icon('file', 16)}<span><b>${esc(f.name)}</b><small>${sizeLabel(f.size)}</small></span>`}<button type="button" data-${key}="${i}" aria-label="Tirar ${esc(f.name)}">${icon('close', 12)}</button></div>`
    )
    .join('');
