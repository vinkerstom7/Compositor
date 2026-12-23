import { emitter, isId, plain, slug, store } from './base.js';

const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,23}$/u;
export const MAX_PEOPLE = 12;
export const ROLE_KEYS = ['Arte', 'Build', 'Dev', 'QA', 'Ideias', 'Changelog', 'Avisos'];
const AREA_ROLE = { arte: 'Arte', build: 'Build', dev: 'Dev' };

export const team = emitter();
export const validName = (name) => NAME.test(name);

export function cleanNames(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = String(item || '').trim().replace(/\s+/g, ' ');
    if (validName(name) && out.length < MAX_PEOPLE && !out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out;
}

function cleanIds(source) {
  const out = {};
  for (const [name, id] of Object.entries(source && typeof source === 'object' ? source : {})) {
    const key = name.trim().toLowerCase();
    if (key && key.length <= 24 && isId(id)) out[key] = String(id);
  }
  return out;
}

const cleanRoles = (source) => Object.fromEntries(ROLE_KEYS.filter((k) => isId(source?.[k])).map((k) => [k, String(source[k])]));

function firstPeople() {
  const saved = store.get('people', null);
  if (Array.isArray(saved)) return saved;
  const found = [];
  for (const draft of Object.values(store.get('drafts', {})))
    for (const key of Object.keys(draft && typeof draft === 'object' ? draft : {})) {
      const m = /^(?:fr|it)_(.+)$/.exec(key);
      if (m) found.push(m[1]);
    }
  return [...found, store.get('who', '')];
}

export const people = cleanNames(firstPeople());
let ids = cleanIds(store.get('uids', {}));
let roles = cleanRoles(store.get('roles', {}));
let server = null;

export const getIds = () => ids;
export const getRoles = () => roles;
export const getServer = () => server;

export function setServer(next) {
  server = next;
  team.emit();
}

export function savePeople(rows) {
  const names = cleanNames(rows.map((r) => r.name));
  people.splice(0, people.length, ...names);
  store.set('people', people);
  for (const row of rows) {
    const key = row.name.trim().toLowerCase();
    if (isId(row.id)) ids[key] = row.id;
    else delete ids[key];
  }
  store.set('uids', ids);
  team.emit();
}

export function mergeTeam({ names, uids, roleIds }) {
  const moreIds = cleanIds(uids);
  const moreRoles = cleanRoles(roleIds);
  if (Object.keys(moreIds).length) {
    ids = { ...ids, ...moreIds };
    store.set('uids', ids);
  }
  if (Object.keys(moreRoles).length) {
    roles = { ...roles, ...moreRoles };
    store.set('roles', roles);
  }
  if (!people.length && Array.isArray(names)) {
    people.push(...cleanNames(names));
    store.set('people', people);
  }
  team.emit();
  return { ids: Object.keys(moreIds).length, roles: Object.keys(moreRoles).length };
}

export const idOf = (name) => {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return '';
  return ids[key] || server?.pessoas.find((p) => p.nome.toLowerCase() === key)?.id || '';
};

export function nameOf(key) {
  if (!isId(key)) return String(key || '');
  const mine = people.find((p) => idOf(p) === key);
  if (mine) return mine;
  const other = Object.keys(ids).find((k) => ids[k] === key);
  return server?.pessoas.find((p) => p.id === key)?.nome || (other ? other[0].toUpperCase() + other.slice(1) : 'pessoa');
}

export const keyOf = (name) => idOf(name) || name;

export function mention(key) {
  if (!key) return '';
  if (isId(key)) return `<@${key}>`;
  return idOf(key) ? `<@${idOf(key)}>` : `@${key}`;
}

export function allPeople() {
  const out = people.map((name) => ({ key: keyOf(name), name }));
  for (const p of server?.pessoas ?? []) if (!out.some((x) => x.key === p.id)) out.push({ key: p.id, name: p.nome });
  return out;
}

export function allRoles() {
  const fromServer = (server?.cargos ?? []).map((r) => ({ id: r.id, name: r.nome }));
  const known = ROLE_KEYS.filter((k) => roles[k] && !fromServer.some((r) => r.id === roles[k])).map((k) => ({ id: roles[k], name: k }));
  return [...known, ...fromServer];
}

export const roleId = (name) => roles[name] || server?.cargos.find((r) => slug(r.nome) === slug(name))?.id || '';
export const roleName = (id) => ROLE_KEYS.find((k) => roles[k] === id) || server?.cargos.find((r) => r.id === id)?.nome || 'cargo';
export const areaRole = (area) => AREA_ROLE[plain(area)] || '';

const BANNED = /discord|clyde|everyone|\bhere\b/i;
export const signature = () => String(store.get('who', '') || '').slice(0, 32);
export function sign(raw) {
  const name = String(raw || '').replace(/[@#:`\n\r]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
  if (BANNED.test(name)) return false;
  store.set('who', name);
  team.emit();
  return true;
}
