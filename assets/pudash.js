/* =====================================================================
 * ADMIN: POLLING UNITS DASHBOARD  
 * 1. Totals that follow the filters (PUs shown, wards, with / without representative, members)
 * 2. LGA list -> ward roster (tap wards to pick one or more; "with rep / total", bar, coordinator)
 * 3. Search, Representative (All / Assigned / Unassigned), Status filters
 * 4. Table with tick boxes; ticked rows are amber
 * 5. PDF report on the letterhead: ticked rows only, or everything that matches the filters,
 *    grouped by ward with a continuous S/N
 * Read only: assigning representatives and coordinators is still done in the back office.
 * Data comes from the server route adminPollingUnits (admin token required).
 * Pages write data with textContent only (el helper), never innerHTML.
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const el = window.Portal.el;
  const PAGE = 150;                                    // rows drawn at a time (2,988 PUs statewide)
  const S = { rows: [], wards: {}, lgas: [], pick: {}, ticked: {}, limit: PAGE, loaded: false, busy: false };

  async function load() {
    if (S.busy) return;
    S.busy = true; $('pdStatus').textContent = 'Loading polling units...';
    try {
      const d = await window.Portal.adminApi('adminPollingUnits');
      S.rows = d.rows; S.wards = d.wards || {}; S.generated = d.generated;
      S.lgas = Array.from(new Set(S.rows.map(function (r) { return r.l; }).filter(Boolean))).sort();
      if (!S.loaded) wire();
      fillLga();
      S.loaded = true;
      render();
    } catch (err) {
      if (err.message !== 'Session expired') $('pdStatus').textContent = err.message;
    } finally { S.busy = false; }
  }

  function wire() {
    $('pdLga').addEventListener('change', function () { S.pick = {}; S.limit = PAGE; render(); });
    ['pdRep', 'pdStatusF'].forEach(function (id) { $(id).addEventListener('change', function () { S.limit = PAGE; render(); }); });
    $('pdQ').addEventListener('input', function () { S.limit = PAGE; render(); });
    $('pdAllWards').addEventListener('click', function () { S.pick = {}; render(); });
    $('pdMore').addEventListener('click', function () { S.limit += PAGE; render(); });
    $('pdTickAll').addEventListener('change', function () {
      const on = this.checked;
      shown().forEach(function (r) { if (on) S.ticked[r.c] = 1; else delete S.ticked[r.c]; });
      render();
    });
    $('pdClear').addEventListener('click', function () { S.ticked = {}; render(); });
    $('pdPdf').addEventListener('click', report);
  }

  function fillLga() {
    const sel = $('pdLga'), cur = sel.value;
    sel.innerHTML = '';
    sel.appendChild(el('option', { value: '', text: S.lgas.length > 1 ? 'All LGAs (' + S.lgas.length + ')' : 'All' }));
    S.lgas.forEach(function (l) { sel.appendChild(el('option', { value: l, text: l })); });
    if (S.lgas.indexOf(cur) > -1) sel.value = cur;
    const st = Array.from(new Set(S.rows.map(function (r) { return r.st; }).filter(Boolean))).sort();
    const ss = $('pdStatusF'); ss.innerHTML = '';
    ss.appendChild(el('option', { value: '', text: 'All' }));
    st.forEach(function (v) { ss.appendChild(el('option', { value: v, text: v })); });
  }

  const hasRep = function (r) { return !!String(r.rep || '').trim(); };

  /* Rows in the chosen LGA (before ward / search filters): used by the ward roster */
  function inLga() {
    const l = $('pdLga').value;
    return S.rows.filter(function (r) { return !l || r.l === l; });
  }

  function shown() {
    const q = $('pdQ').value.trim().toLowerCase(), rep = $('pdRep').value, st = $('pdStatusF').value;
    const picked = Object.keys(S.pick);
    return inLga().filter(function (r) {
      return (!picked.length || S.pick[r.w]) &&
        (!rep || (rep === 'yes' ? hasRep(r) : !hasRep(r))) &&
        (!st || r.st === st) &&
        (!q || [r.c, r.id, r.n, r.w, r.l, r.rep, r.rn, r.rg, r.pc].join(' ').toLowerCase().indexOf(q) > -1);
    });
  }

  function chips() {
    const box = $('pdChips'); box.innerHTML = '';
    const add = function (text, clear) {
      box.appendChild(el('button', { type: 'button', class: 'chip', text: text + '  ×', onclick: function () { clear(); S.limit = PAGE; render(); } }));
    };
    if ($('pdLga').value) add('LGA: ' + $('pdLga').value, function () { $('pdLga').value = ''; S.pick = {}; });
    Object.keys(S.pick).forEach(function (w) { add('Ward: ' + w, function () { delete S.pick[w]; }); });
    if ($('pdRep').value) add($('pdRep').value === 'yes' ? 'With representative' : 'Without representative', function () { $('pdRep').value = ''; });
    if ($('pdStatusF').value) add('Status: ' + $('pdStatusF').value, function () { $('pdStatusF').value = ''; });
    if ($('pdQ').value.trim()) add('Search: ' + $('pdQ').value.trim(), function () { $('pdQ').value = ''; });
  }

  function roster() {
    const box = $('pdWards'); box.innerHTML = '';
    const by = {};
    inLga().forEach(function (r) { (by[r.w] = by[r.w] || { l: r.l, t: 0, a: 0 }).t++; if (hasRep(r)) by[r.w].a++; });
    const names = Object.keys(by).sort(function (a, b) { return by[a].l.localeCompare(by[b].l) || a.localeCompare(b); });
    let lastL = '';
    names.forEach(function (w) {
      const x = by[w], co = S.wards[w] || {};
      if (!$('pdLga').value && x.l !== lastL) { box.appendChild(el('div', { class: 'pd-lga', text: x.l + ' LGA' })); lastL = x.l; }
      const pct = x.t ? Math.round(x.a / x.t * 100) : 0;
      box.appendChild(el('button', { type: 'button', class: 'pd-ward' + (S.pick[w] ? ' on' : ''),
        onclick: function () { if (S.pick[w]) delete S.pick[w]; else S.pick[w] = 1; S.limit = PAGE; render(); } }, [
        el('div', { class: 'pd-wtop' }, [el('b', { text: w }), el('span', { text: x.a + ' / ' + x.t + ' with rep' })]),
        el('div', { class: 'pd-bar' }, [el('i', { style: 'width:' + pct + '%' })]),
        el('div', { class: 'pd-co', text: co.co ? 'Coordinator: ' + co.co + (co.cg ? ' · ' + co.cg : '') : 'No coordinator yet' })
      ]));
    });
  }

  function render() {
    const list = shown(), all = inLga();
    const withRep = list.filter(hasRep).length;
    const wards = new Set(list.map(function (r) { return r.w; })).size;
    const mem = list.reduce(function (t, r) { return t + (r.m || 0); }, 0);
    $('pdTotals').innerHTML = '';
    [[list.length, 'Polling units shown'], [wards, 'Wards'], [withRep, 'With representative'], [list.length - withRep, 'Without representative'], [mem, 'Members registered']]
      .forEach(function (k) { $('pdTotals').appendChild(el('div', {}, [el('b', { text: String(k[0]) }), el('span', { text: k[1] })])); });
    $('pdStatus').textContent = 'Data loaded ' + (S.generated || '') + '. ' +
      (Object.keys(S.pick).length ? Object.keys(S.pick).length + ' ward(s) picked.' : ($('pdLga').value ? 'All wards in ' + $('pdLga').value + '.' : 'All LGAs. Pick an LGA, then tap wards.'));
    roster(); chips();
    $('pdCount').textContent = list.length + ' of ' + all.length + ' polling units';

    const t = $('pdTable'); t.innerHTML = '';
    t.appendChild(el('tr', {}, ['', 'PU code', 'Polling unit', 'Ward / LGA', 'Representative', 'Members', 'Status'].map(function (h) { return el('th', { text: h }); })));
    list.slice(0, S.limit).forEach(function (r) {
      const cb = el('input', { type: 'checkbox', 'aria-label': 'Tick ' + r.c });
      cb.checked = !!S.ticked[r.c];
      cb.addEventListener('change', function () { if (this.checked) S.ticked[r.c] = 1; else delete S.ticked[r.c]; render(); });
      const repCell = hasRep(r)
        ? el('td', {}, [el('div', { text: r.rn || r.rep }), el('small', { text: [r.rn ? r.rep : '', r.rg].filter(Boolean).join(' · ') })])
        : el('td', { class: 'pd-un', text: 'Unassigned' });
      t.appendChild(el('tr', { class: S.ticked[r.c] ? 'pd-tick' : '' }, [
        el('td', {}, [cb]),
        el('td', {}, [el('div', { text: r.c }), el('small', { text: r.id })]),
        el('td', {}, [el('div', { text: r.n }), el('small', { text: r.ra })]),
        el('td', {}, [el('div', { text: r.w }), el('small', { text: r.l })]),
        repCell,
        el('td', { text: String(r.m || 0) }),
        el('td', { text: r.st })
      ]));
    });
    if (!list.length) t.appendChild(el('tr', {}, [el('td', { colspan: '7', text: 'No polling units match.' })]));
    $('pdMore').classList.toggle('hidden', list.length <= S.limit);
    $('pdMore').textContent = 'Show more (' + Math.min(list.length - S.limit, PAGE) + ' of ' + (list.length - S.limit) + ' left)';
    $('pdTickAll').checked = list.length > 0 && list.every(function (r) { return S.ticked[r.c]; });

    const n = Object.keys(S.ticked).length;
    $('pdDock').textContent = n ? n + ' ticked: the PDF will list the ticked polling units only.'
      : 'Nothing ticked: the PDF will list all ' + list.length + ' polling units that match the filters.';
  }

  function filterLine() {
    const p = [];
    p.push($('pdLga').value ? 'LGA: ' + $('pdLga').value : 'All LGAs');
    const w = Object.keys(S.pick); if (w.length) p.push('Wards: ' + w.join(', '));
    if ($('pdRep').value) p.push($('pdRep').value === 'yes' ? 'With representative' : 'Without representative');
    if ($('pdStatusF').value) p.push('Status: ' + $('pdStatusF').value);
    if ($('pdQ').value.trim()) p.push('Search: "' + $('pdQ').value.trim() + '"');
    return p.join('  |  ');
  }

  /* PDF report: ticked rows if any, else everything matching the filters; grouped by ward */
  function report() {
    if (!window.Analysis || !window.Analysis.ready()) { $('pdStatus').textContent = 'Please wait for the analysis to finish loading, then try again.'; return; }
    const ticked = Object.keys(S.ticked).length;
    const list = (ticked ? S.rows.filter(function (r) { return S.ticked[r.c]; }) : shown())
      .slice().sort(function (a, b) { return a.l.localeCompare(b.l) || a.w.localeCompare(b.w) || a.ra.localeCompare(b.ra) || a.c.localeCompare(b.c); });
    if (!list.length) { $('pdStatus').textContent = 'Nothing to print.'; return; }
    const withRep = list.filter(hasRep).length;
    const mem = list.reduce(function (t, r) { return t + (r.m || 0); }, 0);
    const tb = el('table', { class: 'rep-table pd-rep' });
    tb.appendChild(el('tr', {}, ['S/N', 'PU Code', 'Polling Unit', 'RA', 'Representative', 'GSM', 'Members', 'Status'].map(function (h) { return el('th', { text: h }); })));
    let sn = 0, last = '';
    list.forEach(function (r) {
      const key = r.l + '|' + r.w;
      if (key !== last) {
        const co = S.wards[r.w] || {}, inW = list.filter(function (x) { return x.w === r.w && x.l === r.l; });
        tb.appendChild(el('tr', { class: 'pd-group' }, [el('td', { colspan: '8',
          text: r.w + ' Ward, ' + r.l + ' LGA  ·  ' + inW.length + ' PU(s), ' + inW.filter(hasRep).length + ' with representative' +
            (co.co ? '  ·  Coordinator: ' + co.co + (co.cg ? ' (' + co.cg + ')' : '') : '') })]));
        last = key;
      }
      sn++;
      tb.appendChild(el('tr', {}, [sn, r.c, r.n, r.ra, hasRep(r) ? (r.rn ? r.rn + ' (' + r.rep + ')' : r.rep) : 'Unassigned', r.rg, r.m || 0, r.st]
        .map(function (v) { return el('td', { text: String(v == null ? '' : v) }); })));
    });
    const A = window.Analysis;
    const node = A.makeReport('Polling Units Report',
      (ticked ? 'Ticked polling units only' : 'All polling units matching: ' + filterLine()) + '  |  Data loaded ' + (S.generated || ''),
      [A.kpiBoxes([[list.length, 'Polling units'], [new Set(list.map(function (r) { return r.w; })).size, 'Wards'], [withRep, 'With representative'], [mem, 'Members registered']]), tb], true);
    A.showReport(node);
  }

  // The Load / Refresh button works from the start (data is only fetched when asked: ~500 KB statewide)
  if ($('pdReload')) $('pdReload').addEventListener('click', load);
  window.PuDash = { load: load };
})();
