/* Núcleo compartilhado (app + service worker + testes): datas, feriados, contagem de prazos, alertas. */
(function (g) {
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12, 0, 0); };
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const diffDays = (a, b) => Math.round((parse(fmt(a)) - parse(fmt(b))) / 864e5);
  const br = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const brow = d => `${br(d)} (${WD[d.getDay()]})`;
  const money = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  function easter(y) { // algoritmo gregoriano anônimo
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), gg = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - gg + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mo - 1, da, 12);
  }
  // Feriados NACIONAIS (Lei 662/49, 10.607/02, 14.759/23) + Sexta-feira da Paixão. Locais entram em "custom".
  const FIXED = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
  function isHoliday(d, custom) {
    const md = fmt(d).slice(5);
    if (FIXED.includes(md)) return true;
    if (fmt(d) === fmt(addDays(easter(d.getFullYear()), -2))) return true;
    return (custom || []).some(c => c === fmt(d) || c === md);
  }
  const inRecess = d => (d.getMonth() === 11 && d.getDate() >= 20) || (d.getMonth() === 0 && d.getDate() <= 20);
  function isBusiness(d, o = {}) {
    const w = d.getDay();
    if (w === 0 || w === 6) return false;
    if (isHoliday(d, o.custom)) return false;
    if (o.recess && inRecess(d)) return false;
    return true;
  }
  function nextBusiness(d, o) { let x = new Date(d.getTime()); while (!isBusiness(x, o)) x = addDays(x, 1); return x; }

  /* Contagem de prazo.
     mode: 'dje'    -> data = disponibilização no DJe; publicação = 1º dia útil seguinte (CPC 224 §2); início = 1º dia útil após a publicação (§3)
           'direta' -> data = ciência/intimação/juntada; início = 1º dia útil seguinte (CPC 224 caput e §3)
           'inicio' -> a data informada já é o dia 1 da contagem
     tipo: 'uteis' (CPC 219; CLT 775; Lei 9.099 art. 12-A) | 'corridos' (ex.: prazos materiais, administrativos)
     recess: suspende 20/12–20/01 (CPC 220) | dobro: CPC 180/183/186 */
  function calc({ date, days, tipo = 'uteis', mode = 'dje', recess = true, dobro = false, custom = [] }) {
    const o = { recess, custom }, steps = [];
    let n = days; if (dobro) { n = days * 2; steps.push(`Prazo em dobro: ${days} → ${n} dias.`); }
    let ref = parse(date), day1;
    if (mode === 'dje') {
      const pub = nextBusiness(addDays(ref, 1), { custom });
      steps.push(`Disponibilização no DJe: ${brow(ref)}.`, `Publicação (1º dia útil seguinte): ${brow(pub)}.`);
      day1 = nextBusiness(addDays(pub, 1), o);
    } else if (mode === 'direta') {
      steps.push(`Ciência/intimação: ${brow(ref)}.`);
      day1 = tipo === 'uteis' ? nextBusiness(addDays(ref, 1), o) : addDays(ref, 1);
    } else day1 = ref;
    steps.push(`Dia 1 da contagem: ${brow(day1)} (dia do começo excluído, vencimento incluído).`);
    let end, cur = new Date(day1.getTime()), count = 0, skipped = 0;
    if (tipo === 'uteis') {
      while (true) { if (isBusiness(cur, o)) { count++; if (count === n) break; } else skipped++; cur = addDays(cur, 1); }
      end = cur;
    } else {
      while (true) { if (!(recess && inRecess(cur))) { count++; if (count === n) break; } else skipped++; cur = addDays(cur, 1); }
      end = cur;
      if (!isBusiness(end, o)) { const nb = nextBusiness(end, o); steps.push(`Vencimento em dia sem expediente (${brow(end)}) → prorroga para ${brow(nb)} (CPC 224 §1).`); end = nb; }
    }
    if (skipped) steps.push(`${skipped} dia(s) sem contagem (fim de semana/feriado nacional${recess ? '/recesso 20.12–20.01' : ''}).`);
    if (recess && (inRecess(day1) || inRecess(end) || skipped > 0)) steps.push('Recesso forense (CPC 220) considerado como suspensão do prazo.');
    steps.push(`<b>Vencimento (fatal): ${brow(end)}.</b>`);
    return { day1: fmt(day1), end: fmt(end), steps, days: n };
  }

  const KIND = { prazo: 'Prazo', audiencia: 'Audiência', peticao: 'Petição', pericia: 'Perícia', tarefa: 'Tarefa' };
  const CRIT = ['prazo', 'audiencia', 'peticao', 'pericia'];

  /* Alertas devidos agora. Usada pelo app (aberto) e pelo service worker (sincronização periódica). */
  function computeDue(state, now) {
    const S = state.settings || {}, offs = S.offsets || [7, 3, 1, 0], sent = state.sent || {};
    const [hh, mm] = (S.notifyTime || '08:00').split(':').map(Number);
    const afterTime = now.getHours() * 60 + now.getMinutes() >= hh * 60 + mm;
    const today = parse(fmt(now)), td = fmt(today), out = [];
    const push = n => { if (!sent[n.key]) out.push(n); };
    let lateTasks = 0;
    for (const it of state.items || []) {
      if (it.done || !it.date) continue;
      const dl = diffDays(parse(it.date), today), k = KIND[it.kind] || 'Item', who = it.client ? ` — ${it.client}` : '';
      if (dl < 0) {
        if (it.kind === 'tarefa') { lateTasks++; continue; }
        if (afterTime) push({ key: `od:${it.id}:${td}`, title: `⚠️ ${k} ATRASADO`, body: `${it.title}${who} (venceu ${br(parse(it.date))})`, tag: it.id });
      } else {
        if (offs.includes(dl) && afterTime) {
          const when = dl === 0 ? 'HOJE' : dl === 1 ? 'amanhã' : `em ${dl} dias`;
          push({ key: `${it.id}:${it.date}:${dl}`, title: `${k} ${when}`, body: `${it.title}${who}${it.time ? ' às ' + it.time : ''}`, tag: it.id });
        }
        if (dl === 0 && it.time) {
          const mins = (+it.time.slice(0, 2)) * 60 + (+it.time.slice(3, 5)) - (now.getHours() * 60 + now.getMinutes());
          if (mins > 0 && mins <= 120) push({ key: `${it.id}:${it.date}:h`, title: `${k} em ${mins} min`, body: `${it.title}${who} às ${it.time}`, tag: it.id });
        }
      }
    }
    if (lateTasks && afterTime) push({ key: `tasks:${td}`, title: `${lateTasks} tarefa(s) atrasada(s)`, body: 'Abra o app para revisar.', tag: 'tasks' });
    return out;
  }

  // Armazenamento IndexedDB mínimo (compartilhado com o service worker)
  const kv = {
    open: () => new Promise((res, rej) => { const r = indexedDB.open('juridico', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
    async get(k) { const db = await kv.open(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async set(k, v) { const db = await kv.open(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
  };

  g.Core = { pad, fmt, parse, addDays, diffDays, br, brow, money, easter, isHoliday, inRecess, isBusiness, nextBusiness, calc, computeDue, kv, KIND, CRIT };
})(typeof self !== 'undefined' ? self : globalThis);
