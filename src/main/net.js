const HOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d{5,25}\/[\w-]{20,}(?:\/messages\/\d{5,25})?(?:\?[\w=&]*)?$/;
const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'];
const MAX_FILES = 10;

async function send(method, url, body, files, allow = HOOK) {
  if (!METHODS.includes(method) || typeof url !== 'string' || !allow.test(url)) return { ok: false, code: 0 };
  const list = Array.isArray(files) ? files.slice(0, MAX_FILES) : [];
  const init = { method, signal: AbortSignal.timeout(list.length ? 120000 : 20000) };
  if (list.length) {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(body || {}));
    list.forEach((f, i) => {
      const blob = new Blob([Buffer.from(String(f.data || ''), 'base64')], { type: String(f.type || 'application/octet-stream') });
      form.append(`files[${i}]`, blob, String(f.name || `imagem-${i + 1}`));
    });
    init.body = form;
  } else if (body) {
    init.headers = { 'Content-Type': 'application/json; charset=utf-8' };
    init.body = JSON.stringify(body);
  }
  try {
    const res = await fetch(url, init);
    if (!res.ok) return { ok: false, code: res.status };
    let data = {};
    try { data = await res.json(); } catch {}
    return { ok: true, id: String((data && data.id) || ''), cid: String((data && data.channel_id) || '') };
  } catch {
    return { ok: false, code: 0 };
  }
}

module.exports = { send, HOOK };
