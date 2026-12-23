import { store } from './base.js';

const views = new Map();
let here = '';

export const register = (id, view) => views.set(id, view);
export const currentView = () => here;

export function go(id, params = {}) {
  const view = views.get(id) ?? views.get('escrever');
  const same = here === id;
  if (!same) {
    views.get(here)?.leave?.();
    here = id;
    for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== `view-${id}`;
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-current', button.dataset.view === id ? 'page' : 'false');
    store.set('tela', id);
  }
  view.enter?.(params, same);
}
