/* Sincronização com a API do Tramitação Inteligente via proxy (worker/). Depende de core.js. */
(function (g) {
  const KIND_MAP = { Deadline: 'prazo', Hearing: 'audiencia', MedicalExam: 'pericia', Task: 'tarefa', Event: 'tarefa', Meeting: 'tarefa', Dispatch: 'tarefa' };
  // ISO → {date,time} no fuso de Brasília (a API pode devolver Z ou -03:00)
  function brt(iso) {
    if (!iso) return { date: '', time: '' };
    const s = new Date(iso).toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }); // "YYYY-MM-DD HH:MM:SS"
    return { date: s.slice(0, 10), time: s.slice(11, 16) };
  }
  function mapActivity(a) {
    const st = brt(a.start), client = (a.customer && a.customer.name) || (a.lawsuit && a.lawsuit.customer && a.lawsuit.customer.name) || '';
    if (a.type === 'Income') return { skipped: 'honorário' };
    if (a.type === 'Expense') return { skipped: 'despesa' };
    const kind = KIND_MAP[a.type] || 'tarefa';
    return { item: { extId: 'ti-act-' + a.id, kind, title: a.title, client, process: (a.lawsuit && a.lawsuit.number) || '', date: (kind === 'prazo' && a.deadline_on) || st.date, time: a.all_day ? '' : st.time, notes: a.description || '', done: !!a.completed, url: a.link || '' } };
  }
  function mapLawsuit(l) {
    const c = (l.customers || [])[0];
    return { extId: 'ti-law-' + l.id, number: l.number || '', title: l.title || l.number || '', court: [l.court && l.court.toUpperCase(), l.juizo, l.comarca].filter(Boolean).join(' · '), client: c ? (c.name || (c.customer && c.customer.name) || '') : '', notes: [l.status, l.resultado, l.mais_detalhes].filter(Boolean).join(' · ') };
  }
  function mapPublication(p) {
    return { id: p.id, numero: p.numero_processo_com_mascara || p.numero_processo || '', orgao: p.nomeOrgao || '', tribunal: p.siglaTribunal || '', disponibilizacao: p.disponibilizacao_date || '', inicioPrazo: p.inicio_do_prazo_date || '', texto: (p.texto || '').slice(0, 700), link: p.link_tramitacao || p.link || '', status: p.status };
  }

  function client(cfg) {
    const base = cfg.proxyUrl.replace(/\/+$/, '');
    async function req(method, path, params, body) {
      const q = new URLSearchParams(); for (const [k, v] of Object.entries(params || {})) (Array.isArray(v) ? v : [v]).forEach(x => q.append(Array.isArray(v) ? k + '[]' : k, x));
      const r = await fetch(base + path + (q.toString() ? '?' + q : ''), { method, headers: { 'X-App-Key': cfg.appKey, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
      if (!r.ok) throw new Error(`Tramitação ${r.status}: ${j.error || j.message || j.reason || t.slice(0, 120)}`);
      return j;
    }
    async function all(path, key, params) {
      let page = 1, out = [];
      while (page <= 20) { const j = await req('GET', path, { ...params, per_page: 100, page }); out = out.concat(j[key] || []); const pg = j.pagination || {}; if (!pg.pages || page >= pg.pages) break; page++; }
      return out;
    }
    return { req, all };
  }

  /* Remoto manda nas tarefas/prazos/vindos do Tramitação (extId ti-*). Dados locais (notas, Outlook) são preservados. */
  async function sync(S, cfg, today) {
    const api = client(cfg), r = { items: 0, cases: 0, pubs: 0, newPubs: 0, skipped: 0, missing: 0 };
    const since = Core.fmt(Core.addDays(Core.parse(today), -90));
    const open = await api.all('/v1/atividades', 'activities', { completed: false });
    const done = await api.all('/v1/atividades', 'activities', { completed: true, completed_from: since });
    const seen = new Set();
    for (const a of open.concat(done)) {
      const m = mapActivity(a); if (m.skipped) { r.skipped++; continue; }
      const list = S.items, x = m.item, cur = list.find(y => y.extId === x.extId);
      seen.add(x.extId);
      if (cur) { const keep = { id: cur.id, outlookId: cur.outlookId, syncHash: cur.syncHash, notes: cur.notes && !x.notes ? cur.notes : x.notes }; Object.assign(cur, x, keep); }
      else list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...x });
      r.items++;
    }
    r.missing = S.items.filter(x => x.extId && x.extId.startsWith('ti-') && !x.done && !seen.has(x.extId)).length;
    const laws = await api.all('/v1/processos', 'lawsuits', { status: ['ativo'] });
    for (const l of laws) { const x = mapLawsuit(l), cur = S.cases.find(y => y.extId === x.extId); if (cur) Object.assign(cur, x, { id: cur.id }); else S.cases.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...x }); r.cases++; }
    const pubs = (await api.all('/v1/publicacoes', 'publications', { status: 'nao_lida', disponibilizacao_de: Core.fmt(Core.addDays(Core.parse(today), -30)) })).map(mapPublication), old = new Set((S.pubs || []).map(p => p.id));
    r.newPubs = pubs.filter(p => !old.has(p.id)).length; S.pubs = pubs; r.pubs = pubs.length;
    S.lastTramitaSync = Date.now();
    return r;
  }
  async function pushDone(cfg, extId, completed, date) {
    const m = /^ti-act-(\d+)$/.exec(extId || ''); if (!m) return false;
    await client(cfg).req('PATCH', '/v1/atividades/' + m[1], null, { activity: { completed, ...(completed ? { completed_on: date } : {}) } });
    return true;
  }
  g.Tramita = { mapActivity, mapLawsuit, mapPublication, brt, sync, pushDone };
})(typeof self !== 'undefined' ? self : globalThis);
