import { esc, store } from './base.js';
import { getServer, nameOf, roleName } from './team.js';

const WORDS = Object.fromEntries(
  [
    'lanca:lança lancas:lanças nao:não entao:então sao:são estao:estão vao:vão tao:tão mao:mão maos:mãos chao:chão voce:você voces:vocês ja:já ate:até',
    'tambem:também alem:além porem:porém apos:após atras:atrás amanha:amanhã mes:mês tres:três proximo:próximo proxima:próxima proximos:próximos',
    'rapido:rápido rapida:rápida facil:fácil dificil:difícil possivel:possível impossivel:impossível nivel:nível niveis:níveis codigo:código',
    'codigos:códigos logica:lógica titulo:título titulos:títulos area:área areas:áreas pagina:página paginas:páginas inicio:início ultimo:último',
    'ultima:última otimo:ótimo otima:ótima unico:único unica:única musica:música video:vídeo videos:vídeos audio:áudio audios:áudios camera:câmera',
    'icone:ícone icones:ícones mecanica:mecânica mecanicas:mecânicas magica:mágica magico:mágico magicas:mágicas arvore:árvore arvores:árvores agua:água',
    'ceu:céu sabado:sábado terca:terça necessario:necessário necessaria:necessária varios:vários varias:várias serio:sério historia:história',
    'familia:família memoria:memória periodo:período publico:público grafico:gráfico graficos:gráficos tecnico:técnico pratico:prático basico:básico',
    'automatico:automático especifico:específico numero:número numeros:números minimo:mínimo maximo:máximo ruido:ruído ja:já la:lá so:só ai:aí sera:será',
    'estava:estava tera:terá ficara:ficará fara:fará podera:poderá dara:dará ira:irá daily:daily ingles:inglês portugues:português simbolo:símbolo',
    'simbolos:símbolos espirito:espírito critico:crítico util:útil uteis:úteis facilmente:facilmente boss:boss hp:hp ok:ok ta:tá tava:tava voce:você ce:cê',
    'pe:pé fe:fé'
  ]
    .join(' ')
    .split(' ')
    .map((pair) => pair.split(':'))
);

const ENDINGS = [
  [/([a-z]+)coes$/, '$1ções'],
  [/([a-z]+)cao$/, '$1ção'],
  [/([a-z]{2,})ao$/, '$1ão'],
  [/([a-z]{2,}[^c])oes$/, '$1ões'],
  [/([a-z]{3,})encia(s?)$/, '$1ência$2'],
  [/([a-z]{3,})ancia(s?)$/, '$1ância$2'],
  [/([a-z]{3,})ivel$/, '$1ível'],
  [/([a-z]{3,})aveis$/, '$1áveis'],
  [/([a-z]{3,})iveis$/, '$1íveis'],
  [/([a-z]{3,})avel$/, '$1ável']
];

let fixing = store.get('fix', true);
export const isFixing = () => fixing;
export function setFixing(on) {
  fixing = !!on;
  store.set('fix', fixing);
}

function fixWord(word) {
  const low = word.toLowerCase();
  if (/[^a-z]/.test(low)) return word;
  let right = WORDS[low];
  if (!right) for (const [rule, to] of ENDINGS) if (rule.test(low)) { right = low.replace(rule, to); break; }
  if (!right || right === low) return word;
  if (word === word.toUpperCase() && word.length > 1) return right.toUpperCase();
  return word[0] === word[0].toUpperCase() ? right[0].toUpperCase() + right.slice(1) : right;
}

const KEEP = /(`[^`]*`|https?:\/\/\S+|<[^>]+>|\S+@\S+|@\S+|#\S+)/;
const capital = (s) => s.replace(/([.!?] +)([a-zà-ÿ])/g, (_m, gap, c) => gap + c.toUpperCase());

function fixLine(line) {
  if (/^\*\*[^*]+\*\*$/.test(line.trim())) return line;
  const [, lead, rest] = /^(\s*(?:#{1,3} |-# |- |\d+\. )?)(.*)$/.exec(line);
  const pieces = rest.split(KEEP);
  let body = pieces
    .map((p, i) => (i % 2 ? p : capital(p.replace(/(?<![\w@.])[A-Za-z]+(?![\w@])/g, fixWord).replace(/ {2,}/g, ' ').replace(/ ([,.;:!?])/g, '$1'))))
    .join('');
  if (pieces[0]) body = body.replace(/^((?:\*\*)?)([a-zà-ÿ])/, (_m, mark, c) => mark + c.toUpperCase());
  return lead + body;
}

export const fixText = (text) => (fixing && text ? text.split('\n').map(fixLine).join('\n') : text);

export const linesOf = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((x) => x.trim().replace(/^(?:[-*•]|\d{1,2}[.)])\s+/, '').replace(/^\[[ xX]?\]\s*/, '').trim())
    .filter(Boolean);

export const MAX_LENGTH = 2000;
const ROOM = 1900;

export function split(body) {
  if (!body) return [];
  if (body.length <= MAX_LENGTH) return [body];
  const out = [];
  const push = (x) => { if (x.trim()) out.push(x.trim()); };
  let current = '';
  for (const block of body.split('\n\n')) {
    if (block.length > ROOM) {
      push(current);
      let part = '';
      for (let line of block.split('\n')) {
        while (line.length > ROOM) {
          push(part);
          part = '';
          push(line.slice(0, ROOM));
          line = line.slice(ROOM);
        }
        if (part.length + 1 + line.length > ROOM) {
          push(part);
          part = line;
        } else part = part ? `${part}\n${line}` : line;
      }
      current = part;
      continue;
    }
    if (current && current.length + 2 + block.length > ROOM) {
      push(current);
      current = block;
    } else current = current ? `${current}\n\n${block}` : block;
  }
  push(current);
  return out;
}

const INLINE = new RegExp(
  [
    '`([^`\\n]+)`',
    '\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)',
    '<(https?:\\/\\/[^\\s>]+)>',
    '(https?:\\/\\/[^\\s<]+[^\\s<.,;:!?)\\]"\'])',
    '<@&(\\d+)>',
    '<@!?(\\d+)>',
    '<#(\\d+)>',
    '<t:(-?\\d+)(?::([tTdDfFR]))?>',
    '\\*\\*([\\s\\S]+?)\\*\\*(?!\\*)',
    '__([\\s\\S]+?)__',
    '~~([\\s\\S]+?)~~',
    '\\|\\|([\\s\\S]+?)\\|\\|',
    '\\*([^\\s*](?:[^*\\n]*[^\\s*])?)\\*',
    '(?<![\\w_])_([^\\s_](?:[^_\\n]*[^\\s_])?)_(?![\\w_])',
    '(@everyone|@here)\\b',
    '@([\\p{L}\\p{N}][\\p{L}\\p{N}._-]*)'
  ].join('|'),
  'gu'
);

const DATE_STYLE = {
  t: { hour: '2-digit', minute: '2-digit' },
  T: { hour: '2-digit', minute: '2-digit', second: '2-digit' },
  d: { day: '2-digit', month: '2-digit', year: 'numeric' },
  D: { day: 'numeric', month: 'long', year: 'numeric' },
  f: { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' },
  F: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }
};

function relative(seconds) {
  const gap = seconds - Date.now() / 1000;
  const format = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  for (const [unit, size] of [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]])
    if (Math.abs(gap) >= size) return format.format(Math.round(gap / size), unit);
  return 'agora';
}

function stamp(seconds, style = 'f') {
  if (style === 'R') return relative(seconds);
  return new Intl.DateTimeFormat('pt-BR', DATE_STYLE[style]).format(new Date(seconds * 1000));
}

const pill = (text) => `<span class="ping">${esc(text)}</span>`;
const url = (href, text = href) => `<a href="${esc(href)}" target="_blank" rel="noreferrer">${esc(text)}</a>`;

function inline(text) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out += esc(text.slice(last, m.index));
    last = m.index + m[0].length;
    const [, code, label, href, bare, open, role, user, channel, time, style, bold, under, strike, spoiler, star, dash, all, at] = m;
    if (code !== undefined) out += `<code>${esc(code)}</code>`;
    else if (label) out += url(href, label);
    else if (bare || open) out += url(bare || open);
    else if (role) out += pill(`@${roleName(role)}`);
    else if (user) out += pill(`@${nameOf(user)}`);
    else if (channel) out += pill(`#${getServer()?.canais.find((c) => c.id === channel)?.nome ?? 'canal'}`);
    else if (time) out += `<span class="when">${esc(stamp(Number(time), style))}</span>`;
    else if (bold) out += `<b>${inline(bold)}</b>`;
    else if (under) out += `<u>${inline(under)}</u>`;
    else if (strike) out += `<s>${inline(strike)}</s>`;
    else if (spoiler) out += `<span class="spoiler">${inline(spoiler)}</span>`;
    else if (star || dash) out += `<i>${inline(star || dash)}</i>`;
    else out += pill(all || `@${at}`);
  }
  return out + esc(text.slice(last));
}

export function toHtml(source) {
  const out = [];
  let list = null;
  let quote = null;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const endQuote = () => {
    if (quote) out.push(`<blockquote>${toHtml(quote.join('\n'))}</blockquote>`);
    quote = null;
  };
  const rows = String(source).split('\n');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const fence = /^```(\w*)\s*$/.exec(row);
    if (fence) {
      const end = rows.findIndex((r, j) => j > i && /```\s*$/.test(r));
      if (end > i) {
        close();
        endQuote();
        out.push(`<pre>${esc(rows.slice(i + 1, end + 1).join('\n').replace(/```\s*$/, '').trimEnd())}</pre>`);
        i = end;
        continue;
      }
    }
    if (/^>>> /.test(row)) {
      close();
      endQuote();
      out.push(`<blockquote>${toHtml([row.slice(4), ...rows.slice(i + 1)].join('\n'))}</blockquote>`);
      return out.join('');
    }
    if (/^> /.test(row)) {
      close();
      (quote ??= []).push(row.slice(2));
      continue;
    }
    endQuote();
    const item = /^(\s*)(?:([-*])|(\d+)\.) (.*)$/.exec(row);
    if (item) {
      const kind = item[2] ? 'ul' : 'ol';
      if (list !== kind) {
        close();
        out.push(kind === 'ol' ? `<ol start="${item[3]}">` : '<ul>');
        list = kind;
      }
      out.push(`<li${item[1].length > 1 ? ' class="deep"' : ''}>${inline(item[4])}</li>`);
      continue;
    }
    close();
    const head = /^(#{1,3}|-#) (.*)$/.exec(row);
    if (head) out.push(head[1] === '-#' ? `<p class="sub">${inline(head[2])}</p>` : `<h${head[1].length}>${inline(head[2])}</h${head[1].length}>`);
    else out.push(`<p>${inline(row)}</p>`);
  }
  close();
  endQuote();
  return out.join('');
}

export const bare = (text) =>
  String(text || '')
    .replace(/<@&(\d+)>/g, (_m, id) => `@${roleName(id)}`)
    .replace(/<@!?(\d+)>/g, (_m, id) => `@${nameOf(id)}`)
    .replace(/<(https?:\/\/[^>]+)>/g, '$1')
    .replace(/^(?:#{1,3}|-#|>|[-*]) /gm, '')
    .replace(/\*\*|__|~~|\|\||`/g, '');

export const firstLine = (text, max = 80) => {
  const line = bare(text).split('\n').map((x) => x.trim()).find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};
