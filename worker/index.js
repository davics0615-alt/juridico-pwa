/* Cloudflare Worker: Tramitação proxy + polling de publicações e Web Push. */
const API = 'https://planilha.tramitacaointeligente.com.br';
const encoder = new TextEncoder();
const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const unb64u = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));

function cors(env) {
  return { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,X-App-Key', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
function json(data, status, env) { return new Response(JSON.stringify(data), { status: status || 200, headers: { ...cors(env), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }); }
function authorized(req, env) { return !!env.APP_KEY && req.headers.get('X-App-Key') === env.APP_KEY; }
function allowedPath(path) {
  return /^\/v1\/(atividades|processos|publicacoes|clientes)(\/\d+)?$/.test(path);
}

async function apiRequest(path, env, method = 'GET', body = null) {
  const url = new URL(API + path);
  const response = await fetch(url, { method, headers: { Authorization: `Bearer ${env.TRAMITA_TOKEN}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await response.text();
  return new Response(text, { status: response.status, headers: { 'Content-Type': response.headers.get('Content-Type') || 'application/json' } });
}

async function vapidToken(endpoint, env) {
  const audience = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64u(encoder.encode(JSON.stringify({ aud: audience, exp: now + 12 * 60 * 60, sub: env.VAPID_SUBJECT || 'mailto:admin@example.com' })));
  const input = `${header}.${payload}`;
  const key = await crypto.subtle.importKey('pkcs8', unb64u(env.VAPID_PRIVATE_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(input));
  return `${input}.${b64u(signature)}`;
}

async function encryptPayload(subscription, payload) {
  const clientPublic = unb64u(subscription.keys.p256dh);
  const auth = unb64u(subscription.keys.auth);
  const receiverKey = await crypto.subtle.importKey('raw', clientPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, ephemeral.privateKey, 256);
  const authKey = await crypto.subtle.importKey('raw', auth, 'HKDF', false, ['deriveBits']);
  const authInfo = new Uint8Array([...encoder.encode('WebPush: info\0'), ...clientPublic, ...serverPublic]);
  const ikm = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: authKey, info: authInfo }, await crypto.subtle.importKey('raw', new Uint8Array(shared), 'HKDF', false, ['deriveBits']), 256).catch(async () => {
    // HKDF extract/expand: Web Push uses auth as salt and ECDH output as IKM.
    const sharedKey = await crypto.subtle.importKey('raw', new Uint8Array(shared), 'HKDF', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: auth, info: authInfo }, sharedKey, 256);
  });
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ikmKey = await crypto.subtle.importKey('raw', new Uint8Array(ikm), 'HKDF', false, ['deriveBits']);
  const cekBytes = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: aes128gcm\0') }, ikmKey, 128));
  const nonce = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: nonce\0') }, ikmKey, 96));
  const plain = new Uint8Array([...encoder.encode(JSON.stringify(payload)), 2]);
  const aes = await crypto.subtle.importKey('raw', cekBytes, 'AES-GCM', false, ['encrypt']);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aes, plain));
  const recordSize = new Uint8Array([0, 0, 16, 0]); // 4096 bytes, network byte order
  const header = new Uint8Array([...salt, ...recordSize, serverPublic.length, ...serverPublic]);
  return new Uint8Array([...header, ...encrypted]);
}

async function sendPush(sub, payload, env) {
  const body = await encryptPayload(sub, payload);
  const token = await vapidToken(sub.endpoint, env);
  return fetch(sub.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${token}, k=${env.VAPID_PUBLIC_KEY}`, 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Content-Length': String(body.byteLength), TTL: '86400', Urgency: 'high' }, body });
}

async function handlePush(request, url, env) {
  if (!env.PUSH_STORE) return json({ error: 'KV PUSH_STORE não configurado.' }, 503, env);
  if (url.pathname === '/push/config' && request.method === 'GET') return json({ publicKey: env.VAPID_PUBLIC_KEY || '' }, 200, env);
  if (!authorized(request, env)) return json({ error: 'Chave do app inválida.' }, 401, env);
  if (url.pathname === '/push/subscribe' && request.method === 'POST') {
    const sub = await request.json();
    if (!sub || !sub.endpoint || !sub.endpoint.startsWith('https://') || !sub.keys?.p256dh || !sub.keys?.auth) return json({ error: 'Inscrição push inválida.' }, 400, env);
    const id = b64u(await crypto.subtle.digest('SHA-256', encoder.encode(sub.endpoint)));
    await env.PUSH_STORE.put(`sub:${id}`, JSON.stringify(sub));
    return json({ ok: true }, 201, env);
  }
  if (url.pathname === '/push/unsubscribe' && request.method === 'POST') {
    const { endpoint } = await request.json();
    if (!endpoint) return json({ error: 'Endpoint ausente.' }, 400, env);
    const id = b64u(await crypto.subtle.digest('SHA-256', encoder.encode(endpoint)));
    await env.PUSH_STORE.delete(`sub:${id}`);
    return json({ ok: true }, 200, env);
  }
  if (url.pathname === '/push/test' && request.method === 'POST') {
    const sub = await request.json();
    const response = await sendPush(sub, { title: 'Juridico PWA — teste', body: 'Notificações push configuradas corretamente.', url: '/' }, env);
    return json({ ok: response.ok, status: response.status }, response.ok ? 200 : 502, env);
  }
  return json({ error: 'Rota push não encontrada.' }, 404, env);
}

async function pollAndNotify(env) {
  if (!env.PUSH_STORE || !env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) throw new Error('Configure PUSH_STORE e as chaves VAPID.');
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const url = new URL(API + '/v1/publicacoes');
  url.search = new URLSearchParams({ status: 'nao_lida', disponibilizacao_de: since, per_page: '100', page: '1' });
  const response = await fetch(url, { headers: { Authorization: `Bearer ${env.TRAMITA_TOKEN}`, Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Tramitação respondeu ${response.status}`);
  const data = await response.json();
  const publications = data.publications || [];
  const ready = await env.PUSH_STORE.get('poll:initialized');
  const fresh = [];
  for (const p of publications) {
    const id = String(p.id);
    const key = `pub:${id}`;
    if (!await env.PUSH_STORE.get(key)) {
      await env.PUSH_STORE.put(key, '1', { expirationTtl: 60 * 86400 });
      if (ready) fresh.push(p);
    }
  }
  await env.PUSH_STORE.put('poll:initialized', '1');
  if (!fresh.length) return;
  const listed = await env.PUSH_STORE.list({ prefix: 'sub:' });
  for (const p of fresh) {
    const title = 'Nova publicação no Tramitação';
    const body = [p.numero_processo_com_mascara || p.numero_processo, p.siglaTribunal, p.nomeOrgao].filter(Boolean).join(' · ') || 'Abra o app para consultar os detalhes.';
    const message = { title, body, url: '/' };
    await Promise.all(listed.keys.map(async key => {
      const sub = await env.PUSH_STORE.get(key.name, 'json');
      if (!sub) return;
      try {
        const result = await sendPush(sub, message, env);
        if (result.status === 404 || result.status === 410) await env.PUSH_STORE.delete(key.name);
      } catch (error) { console.error('Falha ao enviar push:', error); }
    }));
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (url.pathname.startsWith('/push/')) return handlePush(request, url, env);
    if (!authorized(request, env)) return json({ error: 'Chave do app inválida.' }, 401, env);
    const path = url.pathname;
    if (!allowedPath(path)) return json({ error: 'Rota não permitida.' }, 404, env);
    if (request.method !== 'GET' && !(request.method === 'PATCH' && /^\/v1\/atividades\/\d+$/.test(path))) return json({ error: 'Método não permitido.' }, 405, env);
    let body = null;
    if (request.method === 'PATCH') {
      body = await request.json();
      if (!body?.activity || Object.keys(body).some(k => k !== 'activity') || Object.keys(body.activity).some(k => !['completed', 'completed_on'].includes(k))) return json({ error: 'PATCH limitado a concluir/reabrir atividades.' }, 400, env);
    }
    const target = new URL(API + path);
    target.search = url.search;
    const upstream = await fetch(target, { method: request.method, headers: { Authorization: `Bearer ${env.TRAMITA_TOKEN}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return new Response(upstream.body, { status: upstream.status, headers: { ...cors(env), 'Content-Type': upstream.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' } });
  },
  async scheduled(_event, env, ctx) { ctx.waitUntil(pollAndNotify(env)); }
};
