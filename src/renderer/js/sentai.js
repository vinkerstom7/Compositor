import { clockOf, dayOf, plain } from './base.js';
import { go } from './nav.js';
import { recentSent } from './sent.js';
import { templateOf } from './templates.js';
import { split } from './text.js';

const SHOWN = 12;
const ROOM = 6000;
const FULL = 1200;
const codes = new Map();
let known = [];

const words = (s) => plain(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3);

function codeOf(key) {
  if (!codes.has(key)) codes.set(key, `M${codes.size + 1}`);
  return codes.get(key);
}

const dayName = (at) => {
  const day = dayOf(new Date(at * 1000));
  return day === dayOf(new Date()) ? 'hoje' : day === dayOf(new Date(Date.now() - 864e5)) ? 'ontem' : day;
};

const kindOf = (r) => templateOf(r.template)?.label ?? '';

export async function lookAtSent(talk) {
  known = (await recentSent(0)).slice(0, SHOWN);
  const said = new Set(words(talk));
  let room = ROOM;
  const lines = known.map((r, i) => {
    const text = r.parts.map((p) => p.text).join('\n\n');
    const near = i < 2 || words(`${r.channel} ${r.title} ${kindOf(r)} ${r.fields?.addon ?? ''}`).some((w) => said.has(w));
    const max = near && room > 0 ? FULL : 90;
    const cut = text.length > max;
    room -= Math.min(text.length, max);
    const where = [`#${r.channel}`, r.title && `em "${r.title}"`, kindOf(r), `${dayName(r.at)} às ${clockOf(r.at)}`, r.who && `por ${r.who}`].filter(Boolean).join(', ');
    return `- ${codeOf(r.key)}: ${where}: ${JSON.stringify(cut ? `${text.slice(0, max)}…` : text)}`;
  });
  return lines.join('\n') || 'Nenhuma ainda.';
}

export const sentOf = (ref) => known.find((r) => codeOf(r.key).toLowerCase() === String(ref ?? '').trim().toLowerCase());

const pairsOf = (source) =>
  (Array.isArray(source) ? (source.length === 2 && source.every((x) => typeof x === 'string') ? [source] : source) : Object.entries(source && typeof source === 'object' ? source : {}))
    .map((x) => (Array.isArray(x) ? x : [x?.de ?? x?.antigo, x?.para ?? x?.novo]))
    .filter(([from, to]) => from && to != null)
    .map((pair) => pair.map(String));

const short = (s) => (s.length > 60 ? `${s.slice(0, 59).trimEnd()}…` : s).replace(/\s+/g, ' ');

export function prepareSent(data) {
  const r = sentOf(data.mensagem);
  if (!r) return { ok: false, notes: ['Não achei essa mensagem em Enviadas.'] };
  const before = r.parts.map((p) => p.text);
  const notes = [];
  const list = [];
  let texts = [...before];
  if (typeof data.texto === 'string' && data.texto.trim()) {
    const next = split(data.texto.trim());
    if (next.length !== before.length) return { ok: false, notes: [next.length > before.length ? 'O texto novo ficou grande demais pra caber no lugar do antigo.' : `Essa saiu em ${before.length} mensagens. Diz qual parte muda, que eu troco só ela.`] };
    texts = next;
  }
  for (const [from, to] of pairsOf(data.trocar)) {
    if (!texts.some((t) => t.includes(from))) {
      notes.push(`Não achei “${short(from)}” nela.`);
      continue;
    }
    texts = texts.map((t) => t.replaceAll(from, () => to));
    list.push(to.trim() ? `“${short(from)}” virou “${short(to)}”` : `Saiu “${short(from)}”`);
  }
  if (texts.some((t, i) => !t.trim() && before[i].trim())) return { ok: false, notes: ['Assim ela ficaria vazia. Pra tirar do Discord, pede pra apagar.'] };
  if (texts.every((t, i) => t === before[i])) return { ok: false, notes: notes.length ? notes : ['Não mudei nada: o texto já estava assim.'] };
  const open = () => go('enviadas', { message: r.parts[0].id, texts });
  return { ok: true, text: `Deixei a mudança pronta em ${r.title ? `"${r.title}"` : `#${r.channel}`}. Confere e salva.`, list, notes, open };
}
