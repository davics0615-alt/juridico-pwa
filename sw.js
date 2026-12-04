/* Sincronização local de prazos + recebimento de Web Push remoto. */
importScripts('core.js');
const V = 'juridico-v6', FILES = ['./', 'index.html', 'style.css', 'app.js', 'push.js', 'core.js', 'tramita.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'logo.png', 'logo-mark.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
async function check() {
  const state = await Core.kv.get('state'); if (!state) return;
  const due = Core.computeDue(state, new Date());
  for (const n of due) { await self.registration.showNotification(n.title, { body: n.body, tag: n.tag, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: './index.html' } }); state.sent = state.sent || {}; state.sent[n.key] = Date.now(); }
  if (due.length) await Core.kv.set('state', state);
}
self.addEventListener('periodicsync', e => { if (e.tag === 'check-deadlines') e.waitUntil(check()); });
self.addEventListener('message', e => { if (e.data === 'check') e.waitUntil(check()); });
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data?.text() || 'Há uma novidade no Tramitação.' }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Juridico PWA', { body: data.body || 'Há uma novidade no Tramitação.', icon: 'icon-192.png', badge: 'icon-192.png', data: { url: data.url || './index.html' }, tag: data.tag || 'tramita-novidade' }));
});
self.addEventListener('notificationclick', e => { e.notification.close(); const target = e.notification.data?.url || './index.html'; e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const client = l[0]; return client ? client.focus().then(() => client.navigate(target)) : clients.openWindow(target); })); });
