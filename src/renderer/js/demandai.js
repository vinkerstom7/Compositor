import { dayOf, now, plain, plural, toDay, today } from './base.js';
import { MAX_ITEMS, allDemands, changeItems, continueDemand, doer, editDemand, findDemand, inThread, isLocal, naming, openDemandsOf, removeDemand, setStatus, siblingsOf, toggleItem } from './demandstore.js';
import { allPeople, idOf, nameOf } from './team.js';
import { AREA_LABEL, STATUSES, STATUS_LABEL } from './templates.js';
import { linesOf } from './text.js';

const ITEM = 120;
const ROOM = 9000;
const FIELDS = ['tarefa', 'addon', 'area', 'prazo', 'responsaveis', 'oque', 'pronto', 'arquivos'];
const COMMON = new Set(['addon', 'addons', 'demanda', 'demandas', 'item', 'itens', 'checklist', 'coloca', 'adiciona', 'para', 'esse', 'essa', 'isso']);
const codes = new Map();

const flat = (s) => plain(s).replace(/[^a-z0-9]+/g, ' ').trim();
const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const listOf = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]);
const upper = (s) => s[0].toUpperCase() + s.slice(1);
const joined = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`);
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : text);
const open = (d) => d.status !== 'pronta';
const items = (n) => plural(n, 'item', 'itens');

export const demandName = (d) => d.tarefa || d.titulo || 'Sem título';
export const quoted = (d) => `“${fit(demandName(d), 60)}”`;

export function codeOf(d) {
  if (!codes.has(d.id)) codes.set(d.id, `D${codes.size + 1}`);
  return codes.get(d.id);
}

function tickNote(i) {
  if (!i.feito) return '';
  const day = i.em ? dayOf(new Date(i.em * 1000)) : '';
  const when = day === today() ? ' hoje' : day === dayOf(new Date(Date.now() - 864e5)) ? ' ontem' : '';
  return ` (feito${i.por ? ` por ${i.por}` : ''}${when})`;
}

function describe(d, full) {
  const who = d.responsaveis.map(nameOf).join(', ');
  const [first] = siblingsOf(d);
  const facts = [who && `com ${who}`, d.area && `área ${d.area}`, d.prazo && `prazo ${d.prazo}`, first && first.criada < d.criada && `no mesmo tópico de ${codeOf(first)}`].filter(Boolean);
  const done = d.itens.filter((i) => i.feito).length;
  const list = !d.itens.length ? 'nenhum' : full ? d.itens.map((i, n) => `${n + 1}. ${i.texto}${tickNote(i)}`).join('; ') : `${d.itens.length}, com ${done} feitos`;
  const about = full && d.oque ? `. O que fazer: ${d.oque.replace(/\s+/g, ' ').slice(0, 400)}` : '';
  return `- ${codeOf(d)}: ${[d.addon, demandName(d)].filter(Boolean).join(' — ')} [${d.status}]${facts.length ? `, ${facts.join(', ')}` : ''}. Itens: ${list}${about}`;
}

export function lookAtDemands(talk, shown) {
  const list = allDemands();
  const said = new Set(flat(talk).split(' ').filter((w) => w.length > 3 && !COMMON.has(w)));
  const near = new Set(list.filter((d) => d.id === shown || flat(`${d.addon} ${demandName(d)}`).split(' ').some((w) => said.has(w))).map((d) => d.id));
  const byUse = (a, b) => near.has(b.id) - near.has(a.id) || b.mudou - a.mudou;
  let room = ROOM;
  const line = (d) => {
    const full = describe(d, true);
    const fits = full.length <= room + (near.has(d.id) ? ROOM : 0);
    if (fits) room -= full.length;
    return fits ? full : describe(d, false);
  };
  const lines = list.filter(open).sort(byUse).slice(0, 40).map(line);
  const closed = list.filter((d) => !open(d)).sort(byUse).slice(0, 8).map((d) => (near.has(d.id) ? line(d) : describe(d, false)));
  const here = shown && findDemand(shown);
  return {
    places: new Map(list.map((d) => [d.id, d.itens.map((i) => i.id)])),
    text: `${[...lines, ...closed].join('\n') || 'Nenhuma ainda.'}${here ? `\nAberta na tela: ${codeOf(here)}. Quando a pessoa diz "aqui", "essa" ou "nessa demanda", é ela.` : ''}`
  };
}

export function demandOf(ref) {
  const key = String(ref ?? '').trim();
  const known = [...codes].find(([, code]) => code.toLowerCase() === key.toLowerCase())?.[0] ?? key;
  const hit = findDemand(known);
  if (hit || !flat(key)) return hit;
  const named = allDemands().filter((d) => [demandName(d), d.titulo, `${d.addon} ${demandName(d)}`].some((s) => flat(s) === flat(key)));
  const byAddon = named.length ? named : openDemandsOf(key);
  return byAddon.length === 1 ? byAddon[0] : undefined;
}

function finder(d, order) {
  return (ref) => {
    const n = typeof ref === 'number' || /^\s*\d+\s*$/.test(String(ref)) ? Number(ref) : 0;
    if (n) return d.itens.find((i) => i.id === order[n - 1]);
    const want = flat(ref?.texto ?? ref);
    if (!want) return undefined;
    const exact = d.itens.find((i) => flat(i.texto) === want);
    const near = d.itens.filter((i) => flat(i.texto).includes(want));
    return exact ?? (near.length === 1 ? near[0] : undefined);
  };
}

function readFields(source, d, notes) {
  const out = {};
  const text = (v, max) => fit((Array.isArray(v) ? v.join('\n') : String(v)).trim(), max);
  const read = {
    tarefa: (v) => text(v, 90).replace(/\s+/g, ' ') || undefined,
    addon: (v) => text(v, 60).replace(/\s+/g, ' '),
    area: (v) => (v === '' ? '' : Object.keys(AREA_LABEL).find((k) => k === plain(v))),
    prazo: (v) => (v === '' ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : toDay(v) || undefined),
    oque: (v) => text(v, 1500),
    pronto: (v) => text(v, 300),
    arquivos: (v) => text(v, 400),
    responsaveis: (v) =>
      (Array.isArray(v) ? v : String(v).split(/[,\n]/))
        .map((name) => String(name).replace(/^@/, '').trim())
        .filter(Boolean)
        .flatMap((name) => {
          const person = allPeople().find((p) => plain(p.name) === plain(name));
          if (!person) notes.push(`Não achei ${name} na equipe.`);
          else if (!isLocal(d) && !idOf(person.name)) notes.push(`Falta o ID do Discord de ${person.name} em Ajustes pra entrar como responsável.`);
          else return [person.key];
          return [];
        })
        .slice(0, 5)
  };
  for (const key of FIELDS) {
    if (source[key] == null) continue;
    const value = read[key](source[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function readNew(source, taken) {
  return listOf(source).flatMap((x) => {
    const done = x?.feito === true;
    return linesOf(typeof x === 'object' ? x.texto : x).flatMap((line) => {
      const texto = fit(line, ITEM);
      if (taken.has(flat(texto))) return [];
      taken.add(flat(texto));
      return [done ? { texto, feito: true, por: doer(), em: now() } : { texto }];
    });
  });
}

const renamesOf = (source) =>
  Array.isArray(source) ? source.map((x) => (Array.isArray(x) ? x : [x?.item ?? x?.de, x?.texto ?? x?.para])) : Object.entries(source && typeof source === 'object' ? source : {});

const inOrder = (list, order) => (order.length ? [...order.flatMap((id) => list.filter((i) => i.id === id)), ...list.filter((i) => !order.includes(i.id))] : list);
const sequence = (list, among) => list.filter((i) => among.has(i.id)).map((i) => i.id);

async function takeBack({ added = [], demand, demands = [] }) {
  const out = [];
  if (added.length) out.push(await changeItems(demand.id, (list) => list.filter((i) => !added.includes(i.id))));
  for (const d of demands) out.push(await removeDemand(d.id));
  return out;
}

export async function applyEdit(data, places) {
  const d = demandOf(data.id);
  if (!d) return { ok: false, notes: ['Não achei essa demanda na lista.'] };
  const { id } = d;
  const before = structuredClone(d);
  const find = finder(before, places?.get(id) ?? before.itens.map((i) => i.id));
  const notes = [];
  const pick = (refs) =>
    (listOf(refs).some((r) => plain(r) === 'todos') ? before.itens : listOf(refs).map((ref) => find(ref) ?? void notes.push(`Não achei o item ${typeof ref === 'object' ? JSON.stringify(ref) : ref}.`)))
      .filter(Boolean);

  const gone = new Map(pick(data.tirar).map((i) => [i.id, i]));
  const words = new Map(renamesOf(data.trocar).flatMap(([ref, text]) => {
    const [item] = pick([ref]);
    const texto = fit(linesOf(text)[0] ?? '', ITEM);
    return item && texto ? [[item.id, texto]] : [];
  }));
  const order = [...new Set(pick(data.ordem).map((i) => i.id))];
  const fields = readFields({ ...data, ...data.mudar }, d, notes);
  const fresh = readNew([...listOf(data.adicionar), ...listOf(data.itens)], new Set(before.itens.filter((i) => !gone.has(i.id)).map((i) => flat(words.get(i.id) ?? i.texto))));
  const later = fresh.splice(Math.max(0, MAX_ITEMS - before.itens.length + gone.size));

  const warn = (res) => {
    if (res.error) notes.push(res.error);
    else if (res.warning) notes.push(`Mudou aqui, mas não no Discord. ${res.warning}`);
    return res.ok;
  };
  const reshape = (list) => [...inOrder(list.filter((i) => !gone.has(i.id)), order).map((i) => (words.has(i.id) ? { ...i, texto: words.get(i.id) } : i)), ...fresh];
  if (gone.size || words.size || order.length || fresh.length || Object.keys(fields).length) warn(await editDemand(id, { fields, items: reshape }));

  const ticks = [...pick(data.marcar).map((i) => [i.id, true]), ...pick(data.desmarcar).map((i) => [i.id, false])];
  for (const [item, on] of ticks) {
    const live = findDemand(id)?.itens.find((i) => i.id === item);
    if (live && live.feito !== on) warn(await toggleItem(id, item, on));
  }
  const status = STATUSES.find((s) => plain(s) === plain(data.status ?? data.mudar?.status));
  if (status && status !== findDemand(id)?.status) warn(await setStatus(id, status));
  const next = later.length && findDemand(id) ? await continueDemand(findDemand(id), later) : null;
  const moved = next && warn(next) ? next : null;

  const after = structuredClone(findDemand(id) ?? before);
  const had = new Map(before.itens.map((i) => [i.id, i]));
  const has = new Map(after.itens.map((i) => [i.id, i]));
  const added = after.itens.filter((i) => !had.has(i.id) && fresh.some((f) => f.texto === i.texto));
  const removed = before.itens.flatMap((item, at) => (gone.has(item.id) && !has.has(item.id) ? [{ at, item }] : []));
  const renamed = [...words.keys()].filter((k) => has.has(k) && has.get(k).texto !== had.get(k)?.texto);
  const sorted = order.length > 0 && !same(sequence(before.itens, has), sequence(after.itens, had));
  const flipped = ticks.map(([k]) => had.get(k)).filter((i) => i && has.has(i.id) && has.get(i.id).feito !== i.feito);
  const keys = Object.keys(fields).filter((k) => !same(before[k], after[k]));
  const marked = flipped.filter((i) => !i.feito).length;
  const did = [
    added.length && `coloquei ${items(added.length)}`,
    removed.length && `tirei ${items(removed.length)}`,
    renamed.length && `reescrevi ${items(renamed.length)}`,
    marked && `marquei ${items(marked)}`,
    flipped.length - marked && `desmarquei ${items(flipped.length - marked)}`,
    sorted && 'mudei a ordem',
    keys.length && `mudei ${naming(keys)}`,
    after.status !== before.status && `passei pra ${STATUS_LABEL[after.status]}`
  ].filter(Boolean);
  const spill = moved && `${later.length === 1 ? `O que passou de ${MAX_ITEMS} foi` : `Os ${later.length} que passaram de ${MAX_ITEMS} foram`} pra ${quoted(moved.demand)}, no mesmo ${inThread(after) ? 'tópico' : 'canal'}.`;
  if (!did.length && !moved) return { ok: false, notes: notes.length ? notes : ['Não mudei nada: já estava assim.'] };

  const undo = async () => {
    const fresher = new Set(added.map((i) => i.id));
    const cleared = new Set(flipped.filter((i) => i.feito).map((i) => i.id));
    const problems = [];
    const step = (res) => { if (!res.ok || res.warning) problems.push(res.error || res.warning); };
    const live = (key) => findDemand(id)?.itens.find((i) => i.id === key);
    const asBefore = (i) => {
      const texto = renamed.includes(i.id) ? had.get(i.id).texto : i.texto;
      return cleared.has(i.id) && !i.feito ? { ...had.get(i.id), texto, id: 0 } : { ...i, texto };
    };
    if (moved) (await takeBack(moved)).forEach(step);
    for (const i of flipped) if (!i.feito && live(i.id)?.feito) step(await toggleItem(id, i.id, false));
    if (added.length || removed.length || renamed.length || cleared.size || sorted || keys.length)
      step(
        await editDemand(id, {
          fields: Object.fromEntries(keys.map((k) => [k, before[k]])),
          items: (list) => {
            const kept = list.filter((i) => !fresher.has(i.id));
            const back = (sorted ? inOrder(kept, before.itens.map((i) => i.id)) : kept).map(asBefore);
            for (const { at, item } of removed) back.splice(at, 0, { ...item, id: 0 });
            return back;
          }
        })
      );
    if (findDemand(id) && findDemand(id).status !== before.status) step(await setStatus(id, before.status));
    return problems;
  };
  return { ok: true, id, text: [did.length && `${upper(joined(did))} em ${quoted(after)}.`, spill].filter(Boolean).join(' '), added, notes, undo };
}
