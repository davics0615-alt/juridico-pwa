/* Painel Jurídico — app principal */
const { fmt, parse, addDays, diffDays, br, brow, money, KIND, CRIT, kv } = Core;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let S; // estado

const DEFAULTS = { items: [], cases: [], sent: {}, settings: { offsets: [7, 3, 1, 0], notifyTime: '08:00', holidays: [], ms: { clientId: '', tenant: 'common' }, tramita: { proxyUrl: '', appKey: '' } }, lastBackup: null, pubs: [] };

async function load() {
  S = await kv.get('state');
  if (!S) {
    S = structuredClone(DEFAULTS);
  }
  S.settings = { ...DEFAULTS.settings, ...S.settings, ms: { ...DEFAULTS.settings.ms, ...(S.settings || {}).ms }, tramita: { ...DEFAULTS.settings.tramita, ...(S.settings || {}).tramita } }; S.pubs = S.pubs || [];
  delete S.fees; /* módulo de honorários removido */
  if (navigator.storage?.persist) navigator.storage.persist();
}
const save = () => kv.set('state', S);
function toast(t) { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 3500); }

/* ---------- importação / merge (Tramitação Inteligente e backup) ---------- */
function mergeImport(d, quiet) {
  let a = 0, u = 0;
  const up = (list, arr, key) => {
    for (const x of arr || []) {
      const cur = x.extId && list.find(y => y.extId === x.extId);
      if (cur) { // preserva decisões locais (concluído/pago) já tomadas aqui
        const keep = { done: cur.done, paid: cur.paid, paidOn: cur.paidOn, outlookId: cur.outlookId, id: cur.id };
        Object.assign(cur, x, keep); u++;
      } else { list.push({ id: uid(), ...x }); a++; }
    }
  };
  up(S.items, d.items); up(S.cases, d.cases);
  if (!quiet) toast(`Importado: ${a} novos, ${u} atualizados`);
  return { a, u };
}

/* ---------- roteamento ---------- */
const routes = { '/': vHome, '/agenda': vAgenda, '/prazo': vPrazo, '/cases': vCases, '/pub': vPub, '/config': vConfig };
function render() {
  const r = location.hash.replace('#', '') || '/';
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + r));
  $('#view').innerHTML = (routes[r] || vHome)();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

/* ---------- helpers de UI ---------- */
function when(dateStr) {
  const d = diffDays(parse(dateStr), new Date());
  if (d < 0) return `<span class="red">venceu há ${-d}d</span>`;
  if (d === 0) return '<span class="red"><b>HOJE</b></span>';
  if (d === 1) return '<span class="amb"><b>amanhã</b></span>';
  return d <= 7 ? `<span class="amb">em ${d}d</span>` : `<span class="mut">em ${d}d</span>`;
}
function itemCard(it) {
  return `<div class="card"><div class="row"><div>
    <span class="tag">${KIND[it.kind] || it.kind}</span><b>${esc(it.title)}</b>
    <div class="mut">${it.date ? brow(parse(it.date)) : 'sem data'}${it.time ? ' às ' + esc(it.time) : ''} · ${it.date ? when(it.date) : ''}</div>
    <div class="mut">${esc(it.client || '')}${it.process ? ' · ' + esc(it.process) : ''}${it.outlookId ? ' · 📅 Outlook' : ''}${it.url ? ` · <a href="${esc(it.url)}" target="_blank" rel="noopener">Tramitação</a>` : ''}</div>
    ${it.notes ? `<div class="mut">${esc(it.notes)}</div>` : ''}
  </div><div class="bar" style="flex-direction:column">
    <button class="sm" data-a="done" data-id="${it.id}">${it.done ? 'Reabrir' : '✓ Concluir'}</button>
    <button class="sm ghost" data-a="edit" data-id="${it.id}">Editar</button></div></div></div>`;
}

/* ---------- views ---------- */
function vHome() {
  const t = new Date(), open = S.items.filter(i => !i.done && i.date);
  const crit = open.filter(i => CRIT.includes(i.kind)).sort((a, b) => a.date.localeCompare(b.date));
  const late = crit.filter(i => diffDays(parse(i.date), t) < 0), next = crit.filter(i => { const d = diffDays(parse(i.date), t); return d >= 0 && d <= 14; });
  const lateTasks = open.filter(i => i.kind === 'tarefa' && diffDays(parse(i.date), t) < 0);
  const notif = ('Notification' in window) ? Notification.permission : 'unsupported';
  const bk = S.lastBackup ? diffDays(t, new Date(S.lastBackup)) : null;
  return `
  ${notif !== 'granted' ? `<div class="card warn"><b>Alertas desligados.</b> <span class="mut">Ative para receber avisos de prazos e audiências.</span> <button class="sm" data-a="notif">Ativar alertas</button></div>` : ''}
  ${(bk === null || bk > 7) ? `<div class="card warn"><b>Backup ${bk === null ? 'nunca feito' : 'há ' + bk + ' dias'}.</b> Os dados ficam só neste aparelho. <button class="sm" data-a="export">Baixar backup</button></div>` : ''}
  <div class="grid">
   <div class="card kpi"><b class="${late.length ? 'red' : 'grn'}">${late.length}</b><span>prazos/atos atrasados</span></div>
   <div class="card kpi"><b>${next.length}</b><span>nos próximos 14 dias</span></div>
   <div class="card kpi"><b>${S.cases.length}</b><span>processos ativos</span></div>
   <div class="card kpi"><b>${lateTasks.length}</b><span>tarefas atrasadas</span></div></div>
  <div class="bar"><button data-a="new" data-kind="prazo">+ Prazo</button><button data-a="new" data-kind="audiencia">+ Audiência</button><button data-a="new" data-kind="peticao">+ Petição</button><button class="ghost" data-a="new" data-kind="tarefa">+ Tarefa</button></div>
  <h2>Atrasados</h2>${late.map(itemCard).join('') || '<div class="card mut">Nada atrasado. ✔</div>'}
  <h2>Próximos 14 dias</h2>${next.map(itemCard).join('') || '<div class="card mut">Nenhum prazo, audiência ou petição nos próximos 14 dias.</div>'}`;
}

let agendaFilter = 'abertos';
function vAgenda() {
  const f = agendaFilter;
  let list = S.items.slice();
  if (f === 'abertos') list = list.filter(i => !i.done); else if (f === 'concluidos') list = list.filter(i => i.done); else if (f !== 'todos') list = list.filter(i => i.kind === f && !i.done);
  list.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '').localeCompare(b.time || ''));
  const opt = [['abertos', 'Abertos'], ['prazo', 'Prazos'], ['audiencia', 'Audiências'], ['peticao', 'Petições'], ['pericia', 'Perícias'], ['tarefa', 'Tarefas'], ['concluidos', 'Concluídos'], ['todos', 'Todos']];
  return `<div class="bar"><select id="fAg" style="width:auto">${opt.map(([v, l]) => `<option value="${v}" ${v === f ? 'selected' : ''}>${l}</option>`).join('')}</select><button data-a="new" data-kind="prazo">+ Novo</button></div>${list.map(itemCard).join('') || '<div class="card mut">Nada por aqui.</div>'}`;
}

const PRESETS = [
  ['CPC — Contestação (art. 335) — 15 úteis', 15, 'uteis'], ['CPC — Apelação / agravo / contrarrazões (arts. 1.003 §5º, 1.009, 1.015) — 15 úteis', 15, 'uteis'],
  ['CPC — Embargos de declaração (art. 1.023) — 5 úteis', 5, 'uteis'], ['CPC — Impugnação ao cumprimento de sentença (art. 525) — 15 úteis', 15, 'uteis'],
  ['CPC — Réplica (art. 351) — 15 úteis', 15, 'uteis'], ['Juizado Especial — Recurso inominado (Lei 9.099, art. 42) — 10 úteis', 10, 'uteis'],
  ['Juizado Especial — Embargos de declaração (Lei 9.099, art. 49) — 5 úteis', 5, 'uteis'], ['Trabalhista — Recurso ordinário (CLT 895; Lei 5.584/70) — 8 úteis', 8, 'uteis'],
  ['Trabalhista — Embargos de declaração (CLT 897-A) — 5 úteis', 5, 'uteis'], ['Previdenciário adm. — Recurso ao CRPS (Dec. 3.048/99, art. 305) — 30 corridos', 30, 'corridos']
];
function vPrazo() {
  return `<div class="card"><b>Calculadora de prazos</b><div class="mut">Confira sempre com o regimento/feriados locais antes de confiar na data.</div>
  <label>Modelo</label><select id="pr"><option value="">— escolher (preenche dias e contagem) —</option>${PRESETS.map((p, i) => `<option value="${i}">${esc(p[0])}</option>`).join('')}</select>
  <label>Regra de início</label><select id="pm"><option value="dje">Disponibilização no DJe (publicação = 1º dia útil seguinte)</option><option value="direta">Ciência / intimação direta / juntada</option><option value="inicio">A data informada já é o dia 1</option></select>
  <label>Data</label><input type="date" id="pd" value="${fmt(new Date())}">
  <div class="grid"><div><label>Dias</label><input type="number" id="pn" value="15" min="1"></div><div><label>Contagem</label><select id="pt"><option value="uteis">Dias úteis</option><option value="corridos">Dias corridos</option></select></div></div>
  <label><input type="checkbox" id="prec" checked style="width:auto"> Suspender no recesso 20/12–20/01 (CPC art. 220)</label>
  <label><input type="checkbox" id="pdb" style="width:auto"> Prazo em dobro (Fazenda/INSS — art. 183; MP — 180; Defensoria — 186 do CPC)</label>
  <div class="bar"><button data-a="calc">Calcular</button></div><div id="pres"></div></div>`;
}

let caseQ = '';
function vCases() {
  const q = caseQ.toLowerCase(), all = S.cases.filter(c => !q || [c.title, c.number, c.client, c.court].join(' ').toLowerCase().includes(q)), shown = all.slice(0, 40);
  return `<div class="bar"><input id="caseQ" placeholder="Buscar por nome, nº ou cliente (${S.cases.length} processos)" value="${esc(caseQ)}"><button data-a="newcase">+ Processo</button></div>${all.length > shown.length ? `<div class="mut">Mostrando ${shown.length} de ${all.length} — refine a busca.</div>` : ''}${shown.map(c => `<div class="card"><div class="row"><div><b>${esc(c.title || c.number)}</b><div class="mut">${esc(c.number || '')} ${c.court ? '· ' + esc(c.court) : ''}</div><div class="mut">${esc(c.client || '')}</div>${c.notes ? `<div class="mut">${esc(c.notes)}</div>` : ''}</div><button class="sm ghost" data-a="editcase" data-id="${c.id}">Editar</button></div></div>`).join('') || '<div class="card mut">Nenhum processo cadastrado. O snapshot atual do Tramitação não incluiu processos; cadastre aqui ou peça ao Claude uma nova importação.</div>'}`;
}

function vPub() {
  const L = S.pubs || [];
  return `<div class="bar"><button data-a="tiSync">Sincronizar agora</button></div><div class="mut">${L.length} publicação(ões) não lida(s) no Tramitação${S.lastTramitaSync ? ' · última sync ' + new Date(S.lastTramitaSync).toLocaleString('pt-BR') : ''}</div>` +
    (L.map(p => `<div class="card"><b>${esc(p.numero)}</b> <span class="tag">${esc(p.tribunal)}</span><div class="mut">${esc(p.orgao)}</div>
    <div class="mut">Disponibilizada ${p.disponibilizacao ? br(parse(p.disponibilizacao)) : '—'} · início do prazo ${p.inicioPrazo ? br(parse(p.inicioPrazo)) : '—'}</div>
    <details><summary class="mut">Texto</summary><div class="mut">${esc(p.texto)}</div></details>
    <div class="bar"><button class="sm" data-a="pubcalc" data-d="${esc(p.inicioPrazo)}" data-n="${esc(p.numero)}">Calcular prazo</button>${p.link ? `<a class="btn sm" href="${esc(p.link)}" target="_blank" rel="noopener">Abrir</a>` : ''}</div></div>`).join('') || '<div class="card mut">Sem publicações não lidas (ou ainda não sincronizado).</div>');
}

function vConfig() {
  const s = S.settings, ms = s.ms, redirect = location.origin + location.pathname;
  const connected = !!localStorage.getItem('ms_token');
  return `
  <div class="card"><b>🔔 Alertas</b>
   <label>Avisar com antecedência de (dias, separados por vírgula)</label><input id="cOff" value="${s.offsets.join(',')}">
   <label>Horário dos avisos diários</label><input type="time" id="cTime" value="${esc(s.notifyTime)}">
   <label>Feriados locais/municipais/estaduais (AAAA-MM-DD ou MM-DD, um por linha)</label><textarea id="cHol" rows="3">${esc(s.holidays.join('\n'))}</textarea>
   <div class="bar"><button data-a="saveCfg">Salvar</button><button class="ghost" data-a="notif">Ativar / testar alertas</button></div>
   <div class="mut">Alertas funcionam com o app aberto ou, no Chrome/Edge/Android com o app instalado, via verificação periódica do sistema (não é garantida por horário exato). Para alarme garantido, sincronize com o Outlook abaixo.</div></div>
  <div class="card"><b>📅 Microsoft 365 (Outlook)</b>
   <div class="mut">Envia prazos, audiências e petições para o seu calendário do Outlook com lembretes (chegam no celular pelo app Outlook). Requer registrar um app no Microsoft Entra ID — veja o README.</div>
   <label>Application (client) ID</label><input id="msId" value="${esc(ms.clientId)}" placeholder="00000000-0000-0000-0000-000000000000">
   <label>Tenant (common, organizations ou o ID do seu diretório)</label><input id="msTen" value="${esc(ms.tenant)}">
   <div class="mut">Redirect URI (tipo SPA) a cadastrar: <code>${esc(redirect)}</code></div>
   <div class="bar"><button data-a="msSave">Salvar</button><button data-a="msLogin" class="ghost">${connected ? 'Reconectar' : 'Conectar'}</button><button data-a="msSync" class="ghost" ${connected ? '' : 'disabled'}>Enviar agenda ao Outlook</button><button data-a="msPull" class="ghost" ${connected ? '' : 'disabled'}>Importar eventos (60 dias)</button></div></div>
  <div class="card"><b>🧾 Tramitação Inteligente — sincronização direta (API)</b>
   <div class="mut">A API não aceita chamadas diretas do navegador (sem CORS). Use o proxy em <code>worker/</code> (Cloudflare Worker): o token da API fica guardado lá, não aqui. Aqui entram só a URL do proxy e a chave do app.</div>
   <label>URL do proxy</label><input id="tiUrl" value="${esc(S.settings.tramita.proxyUrl)}" placeholder="https://tramita-proxy.SEU.workers.dev">
   <label>Chave do app (APP_KEY)</label><input id="tiKey" type="password" value="${esc(S.settings.tramita.appKey)}">
   <div class="bar"><button data-a="tiSave">Salvar</button><button class="ghost" data-a="tiSync">Sincronizar agora</button></div>
   <div class="mut">Última sincronização: ${S.lastTramitaSync ? new Date(S.lastTramitaSync).toLocaleString('pt-BR') : 'nunca'}. Ao concluir/receber algo aqui, o app tenta refletir no Tramitação.</div></div>
  <div class="card"><b>🧾 Tramitação — importação por arquivo (alternativa)</b>
   <div class="mut">Importa um arquivo JSON (prazos, tarefas, processos) no formato de <code>seed.json</code>; itens são mesclados pelo <code>extId</code>, sem apagar o que você já marcou como concluído/recebido aqui. Para atualizar, peça ao Claude: “atualize o snapshot do Tramitação” e importe o novo arquivo.</div>
   <div class="bar"><input type="file" id="impFile" accept="application/json" style="width:auto"></div></div>
  <div class="card"><b>💾 Backup</b><div class="mut">Último backup: ${S.lastBackup ? br(new Date(S.lastBackup)) : 'nunca'}</div>
   <div class="bar"><button data-a="export">Baixar backup (.json)</button><input type="file" id="bkFile" accept="application/json" style="width:auto"></div></div>`;
}

/* ---------- diálogos de formulário ---------- */
function dlg(html) { const d = $('#dlg'); d.innerHTML = html; d.showModal(); return d; }
function itemForm(it) {
  const n = !it.id;
  const d = dlg(`<form method="dialog" id="f"><b>${n ? 'Novo' : 'Editar'} item</b>
  <label>Tipo</label><select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${it.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
  <label>Título</label><input name="title" required value="${esc(it.title || '')}">
  <div class="grid"><div><label>Data</label><input type="date" name="date" value="${esc(it.date || '')}"></div><div><label>Hora</label><input type="time" name="time" value="${esc(it.time || '')}"></div></div>
  <label>Cliente</label><input name="client" value="${esc(it.client || '')}"><label>Nº do processo</label><input name="process" value="${esc(it.process || '')}">
  <label>Observações</label><textarea name="notes" rows="2">${esc(it.notes || '')}</textarea>
  <div class="bar"><button>Salvar</button><button type="button" class="ghost" data-a="close">Cancelar</button>${n ? '' : '<button type="button" class="danger" data-a="del" data-id="' + it.id + '">Excluir</button>'}</div></form>`);
  $('#f').onsubmit = () => { const v = Object.fromEntries(new FormData($('#f'))); if (n) S.items.push({ id: uid(), done: false, ...v }); else Object.assign(it, v); save(); render(); };
}
function caseForm(c) {
  const n = !c.id;
  dlg(`<form method="dialog" id="f"><b>${n ? 'Novo' : 'Editar'} processo</b><label>Título</label><input name="title" value="${esc(c.title || '')}"><label>Número (CNJ)</label><input name="number" value="${esc(c.number || '')}">
  <label>Tribunal/Vara</label><input name="court" value="${esc(c.court || '')}"><label>Cliente</label><input name="client" value="${esc(c.client || '')}"><label>Observações</label><textarea name="notes" rows="2">${esc(c.notes || '')}</textarea>
  <div class="bar"><button>Salvar</button><button type="button" class="ghost" data-a="close">Cancelar</button>${n ? '' : '<button type="button" class="danger" data-a="delcase" data-id="' + c.id + '">Excluir</button>'}</div></form>`);
  $('#f').onsubmit = () => { const v = Object.fromEntries(new FormData($('#f'))); if (n) S.cases.push({ id: uid(), ...v }); else Object.assign(c, v); save(); render(); };
}

/* ---------- notificações ---------- */
async function enableNotif() {
  if (!('Notification' in window)) return toast('Este navegador não suporta notificações.');
  const p = await Notification.requestPermission();
  if (p !== 'granted') return toast('Permissão negada. Libere nas configurações do navegador.');
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification('Alertas ativados ✔', { body: 'Você receberá avisos de prazos e audiências.', icon: 'icon-192.png' }); if ('periodicSync' in reg) await reg.periodicSync.register('check-deadlines', { minInterval: 6 * 3600e3 }); } catch (e) { toast('Notificação de teste falhou: ' + e.message); }
  render();
}
async function checkAlerts() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.ready, due = Core.computeDue(S, new Date());
  for (const n of due) { await reg.showNotification(n.title, { body: n.body, tag: n.tag, icon: 'icon-192.png', badge: 'icon-192.png' }); S.sent[n.key] = Date.now(); }
  if (due.length) save();
}

/* ---------- Microsoft 365 (OAuth2 code + PKCE, sem backend) ---------- */
const GRAPH = 'https://graph.microsoft.com/v1.0', SCOPE = 'User.Read Calendars.ReadWrite offline_access';
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const redirectUri = () => location.origin + (location.pathname.endsWith('/') ? location.pathname + 'index.html' : location.pathname);
async function msLogin() {
  const { clientId, tenant } = S.settings.ms; if (!clientId) return toast('Informe o Client ID primeiro.');
  const ver = b64(crypto.getRandomValues(new Uint8Array(32))), ch = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver))), st = uid();
  sessionStorage.setItem('ms_pkce', JSON.stringify({ ver, st }));
  location.href = `https://login.microsoftonline.com/${encodeURIComponent(tenant || 'common')}/oauth2/v2.0/authorize?` + new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query', scope: SCOPE, code_challenge: ch, code_challenge_method: 'S256', state: st });
}
async function msToken(body) {
  const { clientId, tenant } = S.settings.ms;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant || 'common')}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, scope: SCOPE, redirect_uri: redirectUri(), ...body }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error);
  localStorage.setItem('ms_token', j.access_token); localStorage.setItem('ms_exp', Date.now() + (j.expires_in - 60) * 1000); if (j.refresh_token) localStorage.setItem('ms_refresh', j.refresh_token);
}
async function msHandleRedirect() {
  const p = new URLSearchParams(location.search); if (!p.get('code') && !p.get('error')) return;
  const pk = JSON.parse(sessionStorage.getItem('ms_pkce') || '{}');
  history.replaceState({}, '', location.pathname + '#/config');
  if (p.get('error')) return toast('Microsoft: ' + (p.get('error_description') || p.get('error')));
  if (p.get('state') !== pk.st) return toast('Falha de segurança (state).');
  try { await msToken({ grant_type: 'authorization_code', code: p.get('code'), code_verifier: pk.ver }); toast('Microsoft 365 conectado ✔'); } catch (e) { toast('Login falhou: ' + e.message); }
}
async function msAuth() {
  if (Date.now() < +localStorage.getItem('ms_exp')) return localStorage.getItem('ms_token');
  const rt = localStorage.getItem('ms_refresh'); if (!rt) throw new Error('Reconecte ao Microsoft 365.');
  await msToken({ grant_type: 'refresh_token', refresh_token: rt }); return localStorage.getItem('ms_token');
}
async function graph(path, opt = {}) {
  const r = await fetch(GRAPH + path, { ...opt, headers: { Authorization: 'Bearer ' + await msAuth(), 'Content-Type': 'application/json', Prefer: 'outlook.timezone="E. South America Standard Time"', ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`Graph ${r.status}: ${(await r.json().catch(() => ({}))).error?.message || ''}`);
  return r.status === 204 ? null : r.json();
}
function eventBody(it) {
  const tz = 'E. South America Standard Time', title = `[${KIND[it.kind]}] ${it.title}${it.client ? ' — ' + it.client : ''}`;
  const base = { subject: title, body: { contentType: 'text', content: [it.process && 'Processo: ' + it.process, it.notes].filter(Boolean).join('\n') }, isReminderOn: true, categories: ['Jurídico'] };
  if (it.time) { const [h, m] = it.time.split(':').map(Number), end = `${it.date}T${Core.pad(Math.min(h + 1, 23))}:${Core.pad(m)}:00`; return { ...base, start: { dateTime: `${it.date}T${it.time}:00`, timeZone: tz }, end: { dateTime: end, timeZone: tz }, reminderMinutesBeforeStart: it.kind === 'audiencia' ? 120 : 60 }; }
  return { ...base, isAllDay: true, start: { dateTime: it.date + 'T00:00:00', timeZone: tz }, end: { dateTime: fmt(addDays(parse(it.date), 1)) + 'T00:00:00', timeZone: tz }, reminderMinutesBeforeStart: 720 };
}
async function msSync() {
  let c = 0, u = 0;
  try {
    for (const it of S.items.filter(i => !i.done && i.date && i.kind !== 'tarefa' && diffDays(parse(i.date), new Date()) >= 0)) {
      const body = eventBody(it), h = JSON.stringify(body);
      if (it.outlookId) { if (it.syncHash !== h) { await graph('/me/events/' + it.outlookId, { method: 'PATCH', body: h }); it.syncHash = h; u++; } }
      else { const e = await graph('/me/events', { method: 'POST', body: h }); it.outlookId = e.id; it.syncHash = h; c++; }
    }
    await save(); toast(`Outlook: ${c} criados, ${u} atualizados`); render();
  } catch (e) { await save(); toast(e.message); }
}
async function msPull() {
  try {
    const s = fmt(new Date()), e = fmt(addDays(new Date(), 60));
    const j = await graph(`/me/calendarView?startDateTime=${s}T00:00:00&endDateTime=${e}T23:59:59&$top=100&$select=id,subject,start,isAllDay`);
    const known = new Set(S.items.map(i => i.outlookId)); let a = 0;
    for (const ev of j.value) { if (known.has(ev.id)) continue; const [d, t] = ev.start.dateTime.split('T'); S.items.push({ id: uid(), kind: 'tarefa', title: ev.subject, date: d, time: ev.isAllDay ? '' : t.slice(0, 5), outlookId: ev.id, done: false, notes: 'Importado do Outlook' }); a++; }
    await save(); toast(`${a} evento(s) importado(s) como tarefa`); render();
  } catch (er) { toast(er.message); }
}

/* ---------- Tramitação Inteligente (via proxy) ---------- */
const tiCfg = () => { const c = S.settings.tramita; return c.proxyUrl && c.appKey ? c : null; };
async function tiSync() {
  const c = tiCfg(); if (!c) return toast('Configure a URL do proxy e a chave em Config.');
  toast('Sincronizando…');
  try {
    const r = await Tramita.sync(S, c, fmt(new Date())); await save(); render();
    toast(`Tramitação: ${r.items} itens, ${r.cases} processos, ${r.pubs} publicações (${r.newPubs} novas, últimos 30 dias)${r.missing ? ` · ${r.missing} local(is) não vieram` : ''}`);
  } catch (e) { toast(e.message); }
}
async function tiPush(extId, completed, date) {
  const c = tiCfg(); if (!c || !/^ti-act-/.test(extId || '')) return;
  try { await Tramita.pushDone(c, extId, completed, date || fmt(new Date())); toast('Atualizado no Tramitação ✔'); } catch (e) { toast('Não refletiu no Tramitação: ' + e.message); }
}

/* ---------- eventos ---------- */
const find = (list, id) => list.find(x => x.id === id);
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, id = b.dataset.id;
  if (a === 'close') $('#dlg').close();
  else if (a === 'new') itemForm({ kind: b.dataset.kind });
  else if (a === 'edit') itemForm(find(S.items, id));
  else if (a === 'done') { const it = find(S.items, id); it.done = !it.done; await save(); render(); tiPush(it.extId, it.done); }
  else if (a === 'del') { if (confirm('Excluir este item?')) { S.items = S.items.filter(x => x.id !== id); $('#dlg').close(); await save(); render(); } }
  else if (a === 'newcase') caseForm({});
  else if (a === 'editcase') caseForm(find(S.cases, id));
  else if (a === 'delcase') { if (confirm('Excluir este processo?')) { S.cases = S.cases.filter(x => x.id !== id); $('#dlg').close(); await save(); render(); } }
  else if (a === 'notif' || a === 'btnBell') enableNotif();
  else if (a === 'calc') doCalc();
  else if (a === 'mkprazo') { itemForm({ kind: 'prazo', date: b.dataset.end, title: b.dataset.t }); }
  else if (a === 'tiSave') { S.settings.tramita = { proxyUrl: $('#tiUrl').value.trim(), appKey: $('#tiKey').value.trim() }; await save(); toast('Salvo'); }
  else if (a === 'tiSync') tiSync();
  else if (a === 'pubcalc') { location.hash = '#/prazo'; setTimeout(() => { $('#pm').value = 'inicio'; if (b.dataset.d) $('#pd').value = b.dataset.d; $('#pres').innerHTML = `<div class="card mut">Publicação ${esc(b.dataset.n)}: data de início do prazo preenchida pelo Tramitação. Escolha o modelo/dias e calcule.</div>`; }, 50); }
  else if (a === 'saveCfg') { const s = S.settings; s.offsets = $('#cOff').value.split(',').map(x => parseInt(x)).filter(x => x >= 0); s.notifyTime = $('#cTime').value || '08:00'; s.holidays = $('#cHol').value.split('\n').map(x => x.trim()).filter(Boolean); await save(); toast('Configurações salvas'); }
  else if (a === 'msSave') { S.settings.ms = { clientId: $('#msId').value.trim(), tenant: $('#msTen').value.trim() || 'common' }; await save(); toast('Salvo'); }
  else if (a === 'msLogin') { S.settings.ms = { clientId: $('#msId').value.trim(), tenant: $('#msTen').value.trim() || 'common' }; await save(); msLogin(); }
  else if (a === 'msSync') msSync();
  else if (a === 'msPull') msPull();
  else if (a === 'export') { const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }), l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = `juridico-backup-${fmt(new Date())}.json`; l.click(); S.lastBackup = Date.now(); await save(); render(); }
});
$('#btnBell').onclick = enableNotif;
document.addEventListener('change', async e => {
  if (e.target.id === 'caseQ') { caseQ = e.target.value; render(); document.querySelector('#caseQ')?.focus(); }
  else if (e.target.id === 'fAg') { agendaFilter = e.target.value; render(); }
  else if (e.target.id === 'pr' && e.target.value !== '') { const p = PRESETS[e.target.value]; $('#pn').value = p[1]; $('#pt').value = p[2]; }
  else if (e.target.id === 'impFile' || e.target.id === 'bkFile') {
    try { const d = JSON.parse(await e.target.files[0].text()); if (e.target.id === 'bkFile') { if (!confirm('Substituir TODOS os dados atuais pelo backup?')) return; S = { ...structuredClone(DEFAULTS), ...d }; await save(); toast('Backup restaurado'); } else { mergeImport(d); await save(); } render(); } catch (er) { toast('Arquivo inválido: ' + er.message); }
  }
});
function doCalc() {
  const r = Core.calc({ date: $('#pd').value, days: +$('#pn').value, tipo: $('#pt').value, mode: $('#pm').value, recess: $('#prec').checked, dobro: $('#pdb').checked, custom: S.settings.holidays });
  const t = `Prazo — ${$('#pn').value}${$('#pdb').checked ? 'x2' : ''} dias`;
  $('#pres').innerHTML = `<div class="card"><ol class="steps">${r.steps.map(s => `<li>${s}</li>`).join('')}</ol><button data-a="mkprazo" data-end="${r.end}" data-t="${esc(t)}">+ Criar prazo na agenda</button></div>`;
}

/* ---------- inicialização ---------- */
(async function init() {
  await load(); await msHandleRedirect(); render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  checkAlerts(); setInterval(checkAlerts, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAlerts(); });
})();
