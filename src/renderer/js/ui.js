import { $, esc } from './base.js';
import { mascot, rays } from './brand.js';
import { icon } from './icons.js';

export const el = (html) => {
  const box = document.createElement('template');
  box.innerHTML = html.trim();
  return box.content.firstElementChild;
};

const drawn = new WeakMap();

export function put(node, html) {
  if (drawn.get(node) === html) return;
  drawn.set(node, html);
  node.innerHTML = html;
}

export function patch(list, items) {
  const old = new Map([...list.children].map((node) => [node.dataset.key ?? '', node]));
  items.forEach(({ key, html }, i) => {
    const had = old.get(String(key));
    let node = had;
    if (!had || drawn.get(had) !== html) {
      node = el(html);
      node.dataset.key = key;
      drawn.set(node, html);
      had?.replaceWith(node);
    }
    old.delete(String(key));
    if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null);
  });
  old.forEach((node) => node.remove());
}

let toastTimer = 0;
export function hideToast() {
  clearTimeout(toastTimer);
  $('toast').classList.remove('on');
}

export function toast(text, { kind = '', actions = [], ms = 5000 } = {}) {
  const box = $('toast');
  box.className = `toast ${kind}`;
  box.innerHTML = `<span>${esc(text)}</span>${actions.map((a, i) => `<button type="button" data-i="${i}">${esc(a.label)}</button>`).join('')}`;
  box.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    hideToast();
    actions[button.dataset.i].run();
  };
  box.classList.add('on');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(hideToast, ms);
}

export const toastOn = () => $('toast').classList.contains('on');
export const fail = (text, extra) => toast(text, { kind: 'bad', ms: 9000, ...extra });

export function confirmBox({ title, text, options, danger }) {
  const box = $('confirm');
  box.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="answers">${options.map((o, i) => `<button class="btn ${i ? '' : danger ? 'danger' : 'main'}" value="${esc(o.value)}"${i ? '' : ' autofocus'}>${esc(o.label)}</button>`).join('')}<button class="btn" value="">Cancelar</button></div></form>`;
  box.returnValue = '';
  box.showModal();
  return new Promise((resolve) => {
    box.onclose = () => resolve(box.returnValue || '');
    box.onclick = (e) => { if (e.target === box) box.close(''); };
  });
}

let openPop = null;
export function closePop() {
  if (!openPop) return;
  const { box, anchor, onClose } = openPop;
  openPop = null;
  box.remove();
  anchor.setAttribute('aria-expanded', 'false');
  onClose?.();
}

export const popOpen = () => !!openPop;

export function popover(anchor, box, { width, end = false, onClose } = {}) {
  const again = openPop?.anchor === anchor;
  closePop();
  if (again) return false;
  box.classList.add('pop');
  if (width) box.style.width = `${width}px`;
  document.body.append(box);
  const a = anchor.getBoundingClientRect();
  const h = box.offsetHeight;
  const w = box.offsetWidth;
  const below = innerHeight - a.bottom - 14;
  const top = below >= h || below >= a.top ? a.bottom + 6 : Math.max(8, a.top - h - 6);
  box.style.left = `${Math.max(8, Math.min(end ? a.right - w : a.left, innerWidth - w - 8))}px`;
  box.style.top = `${top}px`;
  box.style.maxHeight = `${Math.max(140, top > a.bottom ? innerHeight - top - 10 : a.top - 14)}px`;
  anchor.setAttribute('aria-expanded', 'true');
  openPop = { box, anchor, onClose };
  return true;
}

document.addEventListener('pointerdown', (e) => {
  if (openPop && !openPop.box.contains(e.target) && !openPop.anchor.contains(e.target)) closePop();
});
addEventListener('resize', closePop);

export function menu(anchor, items, { end = true } = {}) {
  const box = el(`<div class="menu" role="menu">${items.map((m, i) => (m.label ? `<button type="button" role="menuitem" class="${m.danger ? 'danger' : ''}" data-i="${i}">${m.icon ? icon(m.icon, 15) : m.dot ? `<i class="statedot" style="--c:${m.dot}"></i>` : ''}<span>${esc(m.label)}</span>${m.on ? icon('check', 14) : ''}</button>` : '<hr>')).join('')}</div>`);
  box.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    closePop();
    items[button.dataset.i].run();
  });
  if (popover(anchor, box, { end })) box.querySelector('button')?.focus();
}

export const foldMark = (label, more = '') => `${icon('down', 13)}${esc(label)}${more ? `<small>${esc(more)}</small>` : ''}`;
export const foldButton = (act, open, label, more) => `<button type="button" class="fold" data-act="${act}" aria-expanded="${open}">${foldMark(label, more)}</button>`;

export function spark(target) {
  if (!target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = target.getBoundingClientRect();
  const burst = el(`<div class="spark" style="left:${Math.min(r.right - 14, innerWidth - 60)}px;top:${r.top - 30}px">${rays()}</div>`);
  document.body.append(burst);
  setTimeout(() => burst.remove(), 700);
}

export const empty = ({ title, text, action }) =>
  `<div class="empty">${mascot('asleep')}<h2>${esc(title)}</h2><p>${esc(text)}</p>${action ? `<button type="button" class="btn main" data-act="${action.id}">${esc(action.label)}</button>` : ''}</div>`;

export function grow(area, max = 420) {
  area.style.height = 'auto';
  area.style.height = `${Math.min(max, area.scrollHeight + 2)}px`;
}

export function segment(name, options, value) {
  return options.map((o) => `<button type="button" role="radio" aria-checked="${o.id === value}" data-seg="${name}" data-id="${esc(o.id)}">${esc(o.label)}${o.count ? `<em>${o.count}</em>` : ''}</button>`).join('');
}

export function picker(anchor, { items, placeholder, width = 300, multi = false, onPick, onText }) {
  const box = el(`<div class="picker">${placeholder ? `<label class="find">${icon('search', 14)}<input type="text" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"></label>` : ''}<div class="options" role="listbox"${multi ? ' aria-multiselectable="true"' : ''} tabindex="-1"></div></div>`);
  const input = box.querySelector('input');
  const list = box.querySelector('.options');
  let shown = [];
  let active = 0;
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const draw = () => {
    const text = input?.value.trim() ?? '';
    const all = typeof items === 'function' ? items() : items;
    shown = all.filter((i) => !text || norm(`${i.label} ${i.search ?? ''}`).includes(norm(text)));
    if (text && onText && !shown.some((i) => norm(i.label) === norm(text))) shown.push({ text, label: `Usar "${text.length > 40 ? `${text.slice(0, 40)}…` : text}"`, icon: 'link' });
    active = Math.min(active, Math.max(0, shown.length - 1));
    let group = null;
    list.innerHTML =
      shown
        .map((item, i) => {
          const head = item.group && item.group !== group ? `<div class="group">${esc(item.group)}</div>` : '';
          group = item.group ?? group;
          return `${head}<button type="button" role="option" tabindex="-1" class="${i === active ? 'active' : ''}" aria-selected="${!!item.on}" data-i="${i}">${item.icon ? icon(item.icon, 16) : ''}<span>${esc(item.label)}</span>${item.hint ? `<small>${esc(item.hint)}</small>` : ''}${item.on ? icon('check', 14) : ''}</button>`;
        })
        .join('') || '<p class="none">Nada com esse nome.</p>';
    list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  };
  const choose = (item) => {
    if (!item) return;
    if (!multi) closePop();
    if (item.text) onText(item.text);
    else onPick(item);
    if (multi) draw();
  };
  list.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (button) choose(shown[button.dataset.i]);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length);
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      choose(shown[active]);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closePop();
      anchor.focus();
    }
  });
  input?.addEventListener('input', () => { active = 0; draw(); });
  draw();
  if (!popover(anchor, box, { width })) return null;
  (input ?? list).focus();
  return { redraw: draw };
}
