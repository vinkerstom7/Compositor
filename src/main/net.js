const HOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d{5,25}\/[\w-]{20,}(?:\/messages\/\d{5,25})?(?:\?[\w=&]*)?$/;
const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'];
const MAX_FILES = 10;
const MAX_WAIT = 12;
const TRIES = 4;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pack(body, files) {
  if (!files.length) {
    if (!body) return {};
    return { headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) };
  }
  const form = new FormData();
  form.append('payload_json', JSON.stringify(body || {}));
  files.forEach((file, i) => {
    const blob = new Blob([file.data], { type: String(file.type || 'application/octet-stream') });
    form.append(`files[${i}]`, blob, String(file.name || `arquivo-${i + 1}`));
  });
  return { body: form };
}

async function request(method, url, { body, files, headers } = {}) {
  const list = Array.isArray(files) ? files.slice(0, MAX_FILES) : [];
  const safe = method !== 'POST';
  for (let attempt = 1; ; attempt++) {
    const packed = pack(body, list);
    let res;
    try {
      res = await fetch(url, {
        method,
        body: packed.body,
        headers: { ...headers, ...packed.headers },
        signal: AbortSignal.timeout(list.length ? 180000 : 25000)
      });
    } catch (error) {
      const timeout = error && error.name === 'TimeoutError';
      if (safe && !timeout && attempt < 2) {
        await pause(700);
        continue;
      }
      return { ok: false, code: 0, timeout, data: null };
    }
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, code: res.status, data };
    const wait = Number((data && (data.retry_after || data.espera)) || res.headers.get('retry-after')) || 0;
    if (res.status === 429 && attempt < TRIES && wait <= MAX_WAIT) {
      await pause(Math.max(wait, 0.3) * 1000 + 80);
      continue;
    }
    if (safe && res.status >= 500 && attempt < 2) {
      await pause(700);
      continue;
    }
    return { ok: false, code: res.status, wait, data };
  }
}

async function send(method, url, body, files) {
  if (!METHODS.includes(method) || typeof url !== 'string' || !HOOK.test(url)) return { ok: false, code: 0 };
  const res = await request(method, url, { body, files });
  const data = res.data || {};
  if (!res.ok) return { ok: false, code: res.code, timeout: !!res.timeout, wait: res.wait || 0, reason: Number(data.code) || 0 };
  return {
    ok: true,
    code: res.code,
    id: String(data.id || ''),
    channel: String(data.channel_id || ''),
    guild: String(data.guild_id || ''),
    name: String(data.name || ''),
    content: typeof data.content === 'string' ? data.content : '',
    at: data.timestamp ? Math.floor(Date.parse(data.timestamp) / 1000) : 0
  };
}

module.exports = { send, request, HOOK };
