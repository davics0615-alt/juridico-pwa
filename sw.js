importScripts('core.js');
const V = 'juridico-v5', FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'tramita.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'logo.png', 'logo-mark.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Graph/login nunca passam pelo cache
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
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({ type: 'window' }).then(l => l.length ? l[0].focus() : clients.openWindow('./index.html'))); });
