/* =====================================================================
 * ADMIN: ANALYSIS & PRINTABLE REPORTS
 * 1. Load data once (adminAnalysis: rows without PIN or NIN/PVC)
 * 2. Filters -> KPIs, bar charts, Ward/PU ratio table
 * 3. Sharing plan: quantity split by the Ward PU ratio (largest remainder,
 *    so the wards always add up to exactly the quantity)
 * 4. Reports: built into a preview window with the letterhead,
 *    then "Print / Save as PDF" (A4).
 * Everything is drawn with textContent (el helper), never innerHTML.
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const el = window.Portal.el;
  const S = { cfg: null, rows: [], wards: {}, wardNames: [], totalPu: 0, generated: '', loaded: false, lgaWards: null,
    N: 'Women', dimA: null, dimM: null };   // words and groups come from the server (cfg.dims)

  /* ---------- 1. Load ---------- */
  async function load() {
    alertBox('');
    try {
      const d = await window.Portal.adminApi('adminAnalysis');
      S.cfg = d.cfg; S.rows = d.rows; S.generated = d.generated;
      S.wards = d.cfg.wardsPu || {};
      S.wardNames = Object.keys(S.wards).sort();
      S.totalPu = S.wardNames.reduce(function (t, w) { return t + S.wards[w].length; }, 0);
      S.lgaWards = (d.cfg.lgaWards && $('aLga')) ? d.cfg.lgaWards : null;   // statewide portals
      const L = d.cfg.lists || {}, D = d.cfg.dims || {};
      S.N = D.noun || 'Women';
      S.dimA = D.a || { label: 'Empowerment area', values: L.EmpowermentArea || [] };
      S.dimM = D.ms || { label: 'Marital status', values: L.MaritalStatus || [] };
      if (!S.loaded) buildFilters();
      S.loaded = true;
      render();
    } catch (err) {
      if (err.message !== 'Session expired') alertBox(err.message);
    }
  }

  function alertBox(msg) {
    const b = $('anaAlert');
    if (!msg) { b.classList.add('hidden'); return; }
    b.className = 'alert error'; b.textContent = msg;
  }

  function fill(sel, values, allLabel) {
    const cur = sel.value;
    sel.innerHTML = '';
    if (allLabel) sel.appendChild(el('option', { value: '', text: allLabel }));
    values.forEach(function (v) { sel.appendChild(el('option', { value: v, text: v })); });
    if (values.indexOf(cur) > -1) sel.value = cur;
  }

  function buildFilters() {
    const L = S.cfg.lists || {};
    fill($('aWard'), S.wardNames, 'All wards');
    if (S.lgaWards) {
      $('aLgaBox').classList.remove('hidden');
      fill($('aLga'), Object.keys(S.lgaWards).sort(), 'All LGAs');
      // Choosing an LGA limits the ward lists to that LGA
      $('aLga').addEventListener('change', function () {
        const w = this.value ? S.lgaWards[this.value] : S.wardNames;
        fill($('aWard'), w, 'All wards');
        fill($('pWard'), w);
        render();
      });
    }
    fill($('aArea'), S.dimA.values || [], 'All');
    fill($('aMarital'), S.dimM.values || [], 'All');
    fill($('aStatus'), L.Status || [], 'All statuses');
    fill($('pWard'), S.wardNames);
    ['aWard', 'aArea', 'aMarital', 'aStatus', 'aFrom', 'aTo', 'sQty', 'sBasis', 'sItem', 'pWard'].forEach(function (id) {
      $(id).addEventListener(id === 'sQty' || id === 'sItem' ? 'input' : 'change', render);
    });
    $('aReset').addEventListener('click', function () {
      ['aWard', 'aArea', 'aMarital', 'aStatus', 'aFrom', 'aTo'].forEach(function (id) { $(id).value = ''; });
      if (S.lgaWards) { $('aLga').value = ''; fill($('aWard'), S.wardNames, 'All wards'); fill($('pWard'), S.wardNames); }
      render();
    });
    $('anaReload').addEventListener('click', load);
    document.querySelectorAll('[data-report]').forEach(function (b) {
      b.addEventListener('click', function () { openReport(b.getAttribute('data-report')); });
    });
  }

  /* ---------- 2. Filtering and counting ---------- */
  function filters() {
    return { lg: S.lgaWards ? $('aLga').value : '', w: $('aWard').value, a: $('aArea').value, ms: $('aMarital').value, st: $('aStatus').value, from: $('aFrom').value, to: $('aTo').value };
  }
  function filtered() {
    const f = filters();
    return S.rows.filter(function (r) {
      return (!f.lg || r.lg === f.lg) && (!f.w || r.w === f.w) && (!f.a || r.a === f.a) && (!f.ms || r.ms === f.ms) && (!f.st || r.st === f.st) &&
        (!f.from || r.d >= f.from) && (!f.to || r.d <= f.to);
    });
  }
  function filterText() {
    const f = filters(), p = [];
    if (f.lg) p.push('LGA: ' + f.lg);
    if (f.w) p.push('Ward: ' + f.w);
    if (f.a) p.push(S.dimA.label + ': ' + f.a);
    if (f.ms) p.push(S.dimM.label + ': ' + f.ms);
    if (f.st) p.push('Status: ' + f.st);
    if (f.from || f.to) p.push('Dates: ' + (f.from || 'start') + ' to ' + (f.to || 'today'));
    return p.length ? 'Filters: ' + p.join(' | ') : 'All registrations (no filter)';
  }
  function countBy(rows, key) {
    const o = {};
    rows.forEach(function (r) { const k = r[key] || 'Blank'; o[k] = (o[k] || 0) + 1; });
    return o;
  }
  function ageGroup(a) {
    if (a == null) return 'Unknown';
    if (a < 25) return '18-24'; if (a < 35) return '25-34'; if (a < 45) return '35-44'; if (a < 55) return '45-54';
    return '55 and above';
  }
  const pct = function (n, d) { return d ? (n * 100 / d) : 0; };
  const p1 = function (x) { return x.toFixed(1) + '%'; };

  /**
   * The level the ratio, charts and sharing plan work at:
   *  - one-LGA portal: the wards
   *  - statewide portal, "All LGAs": the LGAs (each LGA's PUs = its wards' PUs)
   *  - statewide portal, one LGA chosen: the wards of that LGA
   */
  function U() {
    const lg = S.lgaWards ? $('aLga').value : '';
    const pus = {};
    let names, label, key;
    if (S.lgaWards && !lg) {
      names = Object.keys(S.lgaWards).sort(); label = 'LGA'; key = 'lg';
      names.forEach(function (l) { pus[l] = S.lgaWards[l].reduce(function (t, w) { return t + (S.wards[w] || []).length; }, 0); });
    } else {
      names = lg ? S.lgaWards[lg].slice() : S.wardNames; label = 'Ward'; key = 'w';
      names.forEach(function (w) { pus[w] = (S.wards[w] || []).length; });
    }
    const total = names.reduce(function (t, n) { return t + pus[n]; }, 0);
    return { names: names, pus: pus, label: label, key: key, total: total, lga: lg };
  }

  /** One row per unit (LGA or ward): PUs, PU share, registered, share, PUs reached, coverage, gap. */
  function ratioRows(rows) {
    const total = rows.length, u = U();
    return u.names.map(function (w) {
      const pus = u.pus[w];
      const mine = rows.filter(function (r) { return r[u.key] === w; });
      const reached = {};
      mine.forEach(function (r) { reached[r.pc] = 1; });
      const nReached = Object.keys(reached).length;
      const puShare = pct(pus, u.total), regShare = pct(mine.length, total);
      return { w: w, pus: pus, puShare: puShare, reg: mine.length, regShare: regShare, reached: nReached,
        coverage: pct(nReached, pus), gap: regShare - puShare };
    });
  }

  /**
   * Largest-remainder split: every ward gets the whole part of
   * qty x weight / total weight; the units left over go to the wards with
   * the biggest fractions. The parts always add up to qty exactly.
   */
  function splitByWeight(qty, weights) {
    const tot = weights.reduce(function (t, x) { return t + x; }, 0);
    if (!tot || !qty) return weights.map(function () { return 0; });
    const raw = weights.map(function (x) { return qty * x / tot; });
    const base = raw.map(Math.floor);
    let left = qty - base.reduce(function (t, x) { return t + x; }, 0);
    raw.map(function (x, i) { return { i: i, f: x - Math.floor(x) }; })
      .sort(function (a, b) { return b.f - a.f || a.i - b.i; })
      .forEach(function (o) { if (left > 0) { base[o.i]++; left--; } });
    return base;
  }

  function sharePlan() {
    const qty = Math.max(0, Math.min(1000000, Math.floor(Number($('sQty').value) || 0)));
    const basis = $('sBasis').value;
    const ratio = ratioRows(filtered());
    const weights = ratio.map(function (r) { return basis === 'reg' ? r.reg : r.pus; });
    const alloc = splitByWeight(qty, weights);
    const totW = weights.reduce(function (t, x) { return t + x; }, 0);
    return {
      item: $('sItem').value.trim() || 'Items', qty: qty, basis: basis,
      rows: ratio.map(function (r, i) {
        const per = r.pus ? Math.floor(alloc[i] / r.pus) : 0;
        const extra = r.pus ? alloc[i] - per * r.pus : 0;
        return { w: r.w, pus: r.pus, reg: r.reg, share: pct(weights[i], totW), alloc: alloc[i],
          perPu: r.pus ? (per + (extra ? ' each, first ' + extra + ' PU(s) +1' : ' each')) : '-' };
      })
    };
  }

  /* ---------- 3. Drawing ---------- */
  function stat(n, label, cls) {
    return el('div', { class: 'stat ' + (cls || '') }, [el('div', { class: 'n', text: String(n) }), el('div', { class: 'l', text: label })]);
  }
  function table(t, headers, rows, foot) {
    t.innerHTML = '';
    t.appendChild(el('tr', {}, headers.map(function (h) { return el('th', { text: h }); })));
    if (!rows.length) { t.appendChild(el('tr', {}, [el('td', { colspan: String(headers.length), text: 'No records' })])); return t; }
    rows.forEach(function (r) {
      const tr = el('tr', {}, r.cells.map(function (c) { return el('td', { text: c == null ? '' : String(c) }); }));
      if (r.cls) tr.className = r.cls;
      t.appendChild(tr);
    });
    if (foot) t.appendChild(el('tr', { class: 'total' }, foot.map(function (c) { return el('td', { text: String(c) }); })));
    return t;
  }
  /** Horizontal bars: items [{label, value, pct, pct2}] */
  function bars(box, items, opts) {
    box.innerHTML = '';
    if (!items.length) { box.appendChild(el('p', { class: 'hint', text: 'No data for these filters.' })); return box; }
    const max = Math.max.apply(null, items.map(function (i) { return Math.max(i.pct, i.pct2 || 0); })) || 1;
    items.forEach(function (i) {
      const row = el('div', { class: 'bar-row' }, [
        el('div', { class: 'bar-label', text: i.label }),
        el('div', { class: 'bar-track' }, [
          el('div', { class: 'bar-fill', style: 'width:' + (i.pct * 100 / max).toFixed(1) + '%' }),
          opts && opts.second ? el('div', { class: 'bar-fill second', style: 'width:' + ((i.pct2 || 0) * 100 / max).toFixed(1) + '%' }) : null
        ]),
        el('div', { class: 'bar-val', text: i.value + ' (' + p1(i.pct) + ')' + (opts && opts.second ? ' / ' + p1(i.pct2 || 0) : '') })
      ]);
      box.appendChild(row);
    });
    return box;
  }
  function groupItems(rows, key, order) {
    const c = countBy(rows, key);
    const keys = (order || []).filter(function (k) { return c[k]; }).concat(Object.keys(c).filter(function (k) { return (order || []).indexOf(k) === -1; }).sort());
    return keys.map(function (k) { return { label: k, value: c[k], pct: pct(c[k], rows.length) }; });
  }

  function render() {
    if (!S.loaded) return;
    const rows = filtered(), u = U();
    const L = S.cfg.lists || {};
    $('aFilterText').textContent = filterText() + '  ·  data loaded ' + S.generated;

    const ratio = ratioRows(rows);
    const wardsReached = ratio.filter(function (r) { return r.reg; }).length;
    const pusReached = ratio.reduce(function (t, r) { return t + r.reached; }, 0);
    const ages = rows.map(function (r) { return r.age; }).filter(function (a) { return a != null; });
    const k = $('aKpis'); k.innerHTML = '';
    [stat(rows.length, S.N + ' (filtered)'), stat(wardsReached + ' / ' + u.names.length, u.label + 's reached', 'gold'),
     stat(pusReached + ' / ' + u.total, 'PUs reached'), stat(p1(pct(pusReached, u.total)), 'PU coverage', 'gold'),
     stat(ages.length ? Math.round(ages.reduce(function (t, a) { return t + a; }, 0) / ages.length) : '-', 'Average age')]
      .forEach(function (x) { k.appendChild(x); });

    if ($('cWardTitle')) $('cWardTitle').textContent = S.N + ' by ' + u.label.toLowerCase() + ': ' + S.N.toLowerCase() + ' share vs PU share' + (u.lga ? ' (' + u.lga + ' LGA)' : '');
    bars($('cWard'), ratio.map(function (r) { return { label: r.w, value: r.reg, pct: r.regShare, pct2: r.puShare }; }), { second: true });
    bars($('cArea'), groupItems(rows, 'a', S.dimA.values));
    bars($('cMarital'), groupItems(rows, 'ms', S.dimM.values));
    bars($('cAge'), groupItems(rows.map(function (r) { return { g: ageGroup(r.age) }; }), 'g', ['18-24', '25-34', '35-44', '45-54', '55 and above', 'Unknown']));
    const days = countBy(rows, 'd');
    bars($('cDay'), Object.keys(days).sort().map(function (d) { return { label: d, value: days[d], pct: pct(days[d], rows.length) }; }));

    table($('tRatio'), [u.label, 'PUs', 'PU share %', S.N, S.N + ' share %', 'PUs reached', 'Coverage %', 'Gap'],
      ratio.map(function (r) {
        return { cells: [r.w, r.pus, p1(r.puShare), r.reg, p1(r.regShare), r.reached, p1(r.coverage), (r.gap >= 0 ? '+' : '') + r.gap.toFixed(1)],
          cls: r.gap < -2 ? 'behind' : '' };
      }),
      ['Total', u.total, '100.0%', rows.length, rows.length ? '100.0%' : '0.0%', pusReached, p1(pct(pusReached, u.total)), '']);

    const sp = sharePlan();
    table($('tShare'), [u.label, 'PUs', S.N, 'Share %', sp.item, 'Per PU'],
      sp.rows.map(function (r) { return { cells: [r.w, r.pus, r.reg, p1(r.share), r.alloc, r.perPu] }; }),
      ['Total', u.total, rows.length, '100.0%', sp.qty, '']);

    const pw = $('pWard').value;
    table($('tPu'), ['PU code', 'Polling Unit', S.N, 'Status'], puRows(pw, rows).map(function (r) {
      return { cells: [r.code, r.name, r.n, r.n ? 'Reached' : 'Not reached'], cls: r.n ? '' : 'behind' };
    }));
  }

  function puRows(ward, rows) {
    const c = {};
    rows.forEach(function (r) { if (r.w === ward) c[r.pc] = (c[r.pc] || 0) + 1; });
    return (S.wards[ward] || []).map(function (p) { return { code: p[0], name: p[1], n: c[p[0]] || 0 }; });
  }

  /* ---------- 4. Printable reports (letterhead, A4) ---------- */
  function letterhead() {
    const c = S.cfg;
    return el('div', { class: 'lh' }, [
      el('div', { class: 'lh-logo' }, [c.schoolLogoUrl ? el('img', { src: c.schoolLogoUrl, alt: '' }) : null]),
      el('div', { class: 'lh-mid' }, [
        el('div', { class: 'lh-name', text: c.letterheadName || c.schoolName || '' }),
        c.tagline ? el('div', { class: 'lh-tag', text: c.tagline }) : null,
        c.motto ? el('div', { class: 'lh-motto', text: c.motto }) : null
      ]),
      el('div', { class: 'lh-person' }, c.principalPhotoUrl ? [el('img', { src: c.principalPhotoUrl, alt: '' }),
        el('b', { text: c.principalName || '' }), el('span', { text: c.principalTitle || '' })] : [])
    ]);
  }
  function kpiBoxes(list) {
    return el('div', { class: 'kpis' }, list.map(function (k) { return el('div', { class: 'kpi' }, [el('b', { text: String(k[0]) }), el('span', { text: k[1] })]); }));
  }
  function rtable(headers, rows, foot) {
    const t = el('table', { class: 'rep-table' });
    return table(t, headers, rows.map(function (r) { return { cells: r }; }), foot);
  }

  function reportContent(kind) {
    const c = S.cfg, rows = filtered(), ratio = ratioRows(rows), u = U();
    const pusReached = ratio.reduce(function (t, r) { return t + r.reached; }, 0);
    const body = [];
    let title = '';
    if (kind === 'summary') {
      title = 'Registration Summary Report';
      body.push(kpiBoxes([[rows.length, S.N + ' registered'], [ratio.filter(function (r) { return r.reg; }).length + ' / ' + u.names.length, u.label + 's reached'],
        [pusReached + ' / ' + u.total, 'PUs reached'], [p1(pct(pusReached, u.total)), 'PU coverage']]));
      body.push(el('h4', { text: 'By ' + u.label.toLowerCase() }), rtable([u.label, 'PUs', S.N, S.N + ' share %', 'PU share %'],
        ratio.map(function (r) { return [r.w, r.pus, r.reg, p1(r.regShare), p1(r.puShare)]; }), ['Total', u.total, rows.length, '100.0%', '100.0%']));
      const two = el('div', { class: 'rep-two' });
      [['By ' + S.dimA.label.toLowerCase(), groupItems(rows, 'a', S.dimA.values)], ['By ' + S.dimM.label.toLowerCase(), groupItems(rows, 'ms', S.dimM.values)],
       ['By age group', groupItems(rows.map(function (r) { return { g: ageGroup(r.age) }; }), 'g', ['18-24', '25-34', '35-44', '45-54', '55 and above', 'Unknown'])],
       ['By status', groupItems(rows, 'st', c.lists.Status)]].forEach(function (g) {
        two.appendChild(el('div', {}, [el('h4', { text: g[0] }), rtable(['Group', S.N, '%'], g[1].map(function (i) { return [i.label, i.value, p1(i.pct)]; }))]));
      });
      body.push(two);
    } else if (kind === 'ratio') {
      title = u.label + ' / Polling Unit Ratio Report' + (u.lga ? ': ' + u.lga + ' LGA' : '');
      body.push(el('p', { class: 'rep-note', text: 'PU share % = ' + u.label.toLowerCase() + ' polling units ÷ ' + u.total + ' polling units. Coverage % = polling units with at least one registered person ÷ ' + u.label.toLowerCase() + ' polling units. Gap = ' + S.N.toLowerCase() + ' share % minus PU share % (negative means the ' + u.label.toLowerCase() + ' is below its fair share).' }));
      body.push(rtable([u.label, 'PUs', 'PU share %', S.N, S.N + ' share %', 'PUs reached', 'Coverage %', 'Gap'],
        ratio.map(function (r) { return [r.w, r.pus, p1(r.puShare), r.reg, p1(r.regShare), r.reached, p1(r.coverage), (r.gap >= 0 ? '+' : '') + r.gap.toFixed(1)]; }),
        ['Total', u.total, '100.0%', rows.length, rows.length ? '100.0%' : '0.0%', pusReached, p1(pct(pusReached, u.total)), '']));
    } else if (kind === 'share') {
      const sp = sharePlan();
      title = 'Sharing Plan: ' + sp.qty + ' ' + sp.item;
      body.push(el('p', { class: 'rep-note', text: (sp.basis === 'pu'
        ? 'Shared by the ' + u.label + ' PU ratio: each ' + u.label.toLowerCase() + ' receives (' + u.label.toLowerCase() + ' PUs ÷ ' + u.total + ') × ' + sp.qty + '.'
        : 'Shared by the ' + S.N.toLowerCase() + ' ratio: each ' + u.label.toLowerCase() + ' receives (' + u.label.toLowerCase() + ' ' + S.N.toLowerCase() + ' ÷ ' + rows.length + ') × ' + sp.qty + '.') +
        ' Whole numbers by the largest-remainder method, so the ' + u.label.toLowerCase() + 's add up to exactly ' + sp.qty + '.' }));
      body.push(rtable([u.label, 'PUs', S.N, 'Share %', sp.item, 'Per PU', 'Received by (sign)'],
        sp.rows.map(function (r) { return [r.w, r.pus, r.reg, p1(r.share), r.alloc, r.perPu, '']; }), ['Total', u.total, rows.length, '100.0%', sp.qty, '', '']));
      body.push(el('div', { class: 'rep-sign' }, [el('div', { text: 'Prepared by' }), el('div', { text: 'Approved by' })]));
    } else if (kind === 'pu') {
      const w = $('pWard').value;
      const list = puRows(w, rows);
      const n = list.filter(function (p) { return p.n; }).length;
      title = 'Polling Units Report: ' + w + ' Ward';
      body.push(kpiBoxes([[list.length, 'Polling Units'], [n, 'Reached'], [list.length - n, 'Not reached'], [p1(pct(n, list.length)), 'Coverage']]));
      body.push(rtable(['PU code', 'Polling Unit', S.N, 'Status'], list.map(function (p) { return [p.code, p.name, p.n, p.n ? 'Reached' : 'Not reached']; }),
        ['Total', '', list.reduce(function (t, p) { return t + p.n; }, 0), '']));
    } else if (kind === 'list') {
      title = 'Registered ' + S.N + ' List';
      const sorted = rows.slice().sort(function (a, b) { return (a.lg || '').localeCompare(b.lg || '') || a.w.localeCompare(b.w) || a.pc.localeCompare(b.pc) || a.n.localeCompare(b.n); });
      if (S.lgaWards) {
        body.push(rtable(['#', 'Reg No.', 'Full name', 'LGA', 'Ward', 'PU', S.dimA.label, S.dimM.label, 'Age', 'Phone', 'Status', 'Sign'],
          sorted.map(function (r, i) { return [i + 1, r.m, r.n, r.lg, r.w, r.pc, r.a, r.ms, r.age == null ? '' : r.age, r.ph, r.st, '']; })));
      } else {
        body.push(rtable(['#', 'Reg No.', 'Full name', 'Ward', 'PU', S.dimA.label, S.dimM.label, 'Age', 'Phone', 'Status', 'Sign'],
          sorted.map(function (r, i) { return [i + 1, r.m, r.n, r.w, r.pc, r.a, r.ms, r.age == null ? '' : r.age, r.ph, r.st, '']; })));
      }
    }
    return el('div', { class: 'report' + (kind === 'list' ? ' wide' : '') }, [
      letterhead(),
      el('div', { class: 'prog' }, [c.programmeLogoUrl ? el('img', { src: c.programmeLogoUrl, alt: '' }) : null,
        el('div', {}, [el('div', { class: 'prog-name', text: c.schoolName || '' }),
          el('div', { class: 'prog-sub', text: [(c.areaLine || ''), c.session].filter(Boolean).join('  |  ') })])]),
      el('h2', { class: 'slip-h', text: title }),
      el('div', { class: 'slip-sub', text: filterText() }),
      el('div', {}, body),
      el('div', { class: 'slip-foot', text: 'Generated ' + S.generated + '  |  ' + (c.letterheadName || '') + (c.tagline ? ' - ' + c.tagline : '') +
        '  |  Powered by AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)' })
    ]);
  }

  function openReport(kind) {
    if (!S.loaded) return;
    const old = document.getElementById('reportModal');
    if (old) old.remove();
    const close = function () { wrap.remove(); document.body.classList.remove('printing'); };
    const wrap = el('div', { id: 'reportModal', class: 'report-modal' }, [
      el('div', { class: 'report-bar' }, [
        el('button', { class: 'btn', type: 'button', text: 'Print / Save as PDF', onclick: function () { window.print(); } }),
        el('button', { class: 'btn secondary', type: 'button', text: 'Close', onclick: close })
      ]),
      reportContent(kind)
    ]);
    document.body.appendChild(wrap);
    document.body.classList.add('printing');
    wrap.scrollTop = 0;
  }

  /** Shared report pieces for other admin sections (Polling Units dashboard). */
  function makeReport(title, sub, body, wide) {
    const c = S.cfg || {};
    return el('div', { class: 'report' + (wide ? ' wide' : '') }, [
      letterhead(),
      el('div', { class: 'prog' }, [c.programmeLogoUrl ? el('img', { src: c.programmeLogoUrl, alt: '' }) : null,
        el('div', {}, [el('div', { class: 'prog-name', text: c.schoolName || '' }),
          el('div', { class: 'prog-sub', text: [c.areaLine || '', c.session].filter(Boolean).join('  |  ') })])]),
      el('h2', { class: 'slip-h', text: title }),
      el('div', { class: 'slip-sub', text: sub }),
      el('div', {}, body),
      el('div', { class: 'slip-foot', text: 'Generated ' + new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) +
        '  |  ' + (c.letterheadName || '') + (c.tagline ? ' - ' + c.tagline : '') + '  |  Powered by AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)' })
    ]);
  }
  function showReport(node) {
    const old = document.getElementById('reportModal');
    if (old) old.remove();
    const close = function () { wrap.remove(); document.body.classList.remove('printing'); };
    const wrap = el('div', { id: 'reportModal', class: 'report-modal' }, [
      el('div', { class: 'report-bar' }, [
        el('button', { class: 'btn', type: 'button', text: 'Print / Save as PDF', onclick: function () { window.print(); } }),
        el('button', { class: 'btn secondary', type: 'button', text: 'Close', onclick: close })
      ]), node]);
    document.body.appendChild(wrap);
    document.body.classList.add('printing');
    wrap.scrollTop = 0;
  }

  window.Analysis = { load: load, _split: splitByWeight, makeReport: makeReport, showReport: showReport, kpiBoxes: kpiBoxes, ready: function () { return S.loaded; } };
})();
