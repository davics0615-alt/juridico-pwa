/* Registra avisos push remotos e exibe notificações enquanto o app está fechado. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function config() {
    const url = document.querySelector('#tiUrl')?.value.trim().replace(/\/+$/, '');
    const key = document.querySelector('#tiKey')?.value.trim();
    return url && key ? { url, key } : null;
  }
  function ensureCard() {
    const tiUrl = document.querySelector('#tiUrl');
    if (!tiUrl || document.querySelector('#pushCard')) return;
    const card = tiUrl.closest('.card');
    if (!card) return;
    const box = document.createElement('section');
    box.id = 'pushCard'; box.className = 'card';
    box.innerHTML = `<b>🔔 Avisos push com o app fechado</b><div class="mut">O Worker consulta publicações do Tramitação a cada 15 minutos e envia um aviso quando encontra novidade. Requer Worker, KV e chaves VAPID configurados.</div><div class="bar"><button type="button" id="pushEnable">Ativar notificações push</button><button type="button" class="ghost" id="pushDisable">Desativar neste aparelho</button></div><div class="mut" id="pushStatus" aria-live="polite"></div><div class="mut">No iPhone: iOS 16.4 ou superior e app instalado na Tela de Início. O agendamento é periódico, não garante entrega em minuto exato.</div>`;
    card.insertAdjacentElement('afterend', box);
    box.querySelector('#pushEnable').addEventListener('click', subscribe);
    box.querySelector('#pushDisable').addEventListener('click', unsubscribe);
    refreshStatus();
  }
  function status(text) { const el = document.querySelector('#pushStatus'); if (el) el.textContent = text; }
  function appKeyHeaders(c) { return { 'Content-Type': 'application/json', 'X-App-Key': c.key }; }
  function decodeKey(value) {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
    return Uint8Array.from(atob(padded), ch => ch.charCodeAt(0));
  }
  async function getRegistration() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Este navegador não oferece Web Push.');
    return navigator.serviceWorker.ready;
  }
  async function refreshStatus() {
    try {
      const reg = await getRegistration(), sub = await reg.pushManager.getSubscription();
      status(sub ? 'Push ativo neste aparelho.' : 'Push ainda não ativado neste aparelho.');
    } catch (e) { status(e.message); }
  }
  async function subscribe() {
    try {
      const c = config(); if (!c) throw new Error('Salve primeiro a URL do Worker e a APP_KEY em Config → Tramitação.');
      if (!('Notification' in window)) throw new Error('Este navegador não suporta notificações.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Permissão de notificações não concedida.');
      const reg = await getRegistration();
      const cfgRes = await fetch(c.url + '/push/config', { headers: { 'X-App-Key': c.key } });
      const cfg = await cfgRes.json();
      if (!cfgRes.ok || !cfg.publicKey) throw new Error(cfg.error || 'VAPID_PUBLIC_KEY não está configurada no Worker.');
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(cfg.publicKey) });
      const save = await fetch(c.url + '/push/subscribe', { method: 'POST', headers: appKeyHeaders(c), body: JSON.stringify(sub) });
      const result = await save.json();
      if (!save.ok) throw new Error(result.error || 'Não foi possível registrar a inscrição push.');
      status('Push ativado ✔ Este aparelho receberá avisos de novas publicações.');
      await reg.showNotification('Avisos push ativados ✔', { body: 'Você receberá avisos de novidades do Tramitação.', icon: 'icon-192.png', badge: 'icon-192.png' });
    } catch (e) { status(e.message); }
  }
  async function unsubscribe() {
    try {
      const c = config(); if (!c) throw new Error('Configure URL e APP_KEY do Worker primeiro.');
      const reg = await getRegistration(), sub = await reg.pushManager.getSubscription();
      if (!sub) return status('Não há inscrição push neste aparelho.');
      await fetch(c.url + '/push/unsubscribe', { method: 'POST', headers: appKeyHeaders(c), body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe(); status('Push desativado neste aparelho.');
    } catch (e) { status(e.message); }
  }
  const observer = new MutationObserver(ensureCard);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', ensureCard);
  setTimeout(ensureCard, 0);
})();
