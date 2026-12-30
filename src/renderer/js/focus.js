import { coreName } from './discord.js';

let focus = { addon: '', turn: 0 };
const seen = new Map();

export function lookAt(addon, screen) {
  if (addon && coreName(addon) !== coreName(focus.addon)) focus = { addon, turn: focus.turn + 1 };
  seen.set(screen, focus.turn);
}

export function arrive(screen) {
  const moved = seen.get(screen) !== focus.turn;
  seen.set(screen, focus.turn);
  return moved ? focus.addon : '';
}

export const lastAddon = () => focus.addon;
