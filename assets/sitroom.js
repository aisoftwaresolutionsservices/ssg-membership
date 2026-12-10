/* =====================================================================
 * SITUATION ROOM — admin section (admin.html, card #srCard)
 * Loads srAdminData, shows standings, LGA > ward > PU drill-down,
 * not-reported list, flags, corrections log; PU detail with the rep's
 * photo / GSM / Call / WhatsApp / "confirmed by phone"; Super Admin
 * corrections; letterhead PDF via the shared Analysis report.
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  if (!$('srCard')) return;
  const el = window.Portal.el;
  const S = { d: null, R: {}, byCode: {}, tab: 'area', lga: '', ward: '', timer: null, busy: false };
  const fmt = function (n) { return Number(n || 0).toLocaleString('en-NG'); };
  const pct = function (a, b) { return b ? 100 * a / b : 0; }, p1 = function (x) { return x.toFixed(1) + '%'; };
  const INFO = ['Corrected', 'Confirmed by phone'];
  const adminApi = function (a, p) { return window.Portal.adminApi(a, p); };

  /* ---------- 1. Load ---------- */
  async function load() {
    if (S.busy) return; S.busy = true; $('srStatus').textContent = 'Loading results...';
    try {
      const d = await adminApi('srAdminData');
      S.d = d; S.R = {}; S.byCode = {};
      d.pus.forEach(function (p) { S.byCode[p.c] = p; });
      d.res.forEach(function (r) { S.R[r.c] = r; });
      $('srStatus').textContent = (d.mode === 'Drill' ? 'DRILL MODE: practice results only. ' : 'LIVE. ') + 'Updated ' + d.generated;
      $('srBody').classList.remove('hidden');
      render();
    } catch (err) { if (err.message !== 'Session expired') $('srStatus').textContent = err.message; }
    finally { S.busy = false; }
  }
  $('srLoad').addEventListener('click', load);
  $('srAuto').addEventListener('change', function () {
    clearInterval(S.timer);
    if (this.checked) { load(); S.timer = setInterval(function () { if (!document.hidden) load(); }, 60000); }
  });

  /* ---------- 2. Sums and flags ---------- */
  function flagsOf(r) {
    const our = S.d.our, f = [], valid = r.cast - r.rej, sum = r.p.reduce(function (t, x) { return t + x[1]; }, 0);
    const line = r.p.filter(function (x) { return x[0] === our; })[0];
    if (r.cast > r.acc) f.push('Over-voting');
    if (sum > valid) f.push('Top 3 exceed valid votes');
    if (line && line[1] !== r.our) f.push('Our votes ≠ ' + our + ' line');
    if (r.corr) f.push('Corrected');
    if (r.conf) f.push('Confirmed by phone');
    return f;
  }
  const real = function (f) { return f.filter(function (x) { return INFO.indexOf(x) < 0; }); };
  function agg(list) {
    const our = S.d.our, a = { pu: 0, acc: 0, cast: 0, rej: 0, our: 0, party: {}, flags: 0 };
    list.forEach(function (r) {
      a.pu++; a.acc += r.acc; a.cast += r.cast; a.rej += r.rej; a.our += r.our;
      r.p.forEach(function (x) { if (x[0] !== our) a.party[x[0]] = (a.party[x[0]] || 0) + x[1]; });
      if (real(flagsOf(r)).length) a.flags++;
    });
    a.party[our] = a.our; a.valid = a.cast - a.rej;
    a.rank = Object.keys(a.party).map(function (k) { return [k, a.party[k]]; }).sort(function (x, y) { return y[1] - x[1]; });
    a.rival = a.rank.filter(function (x) { return x[0] !== our; })[0] || ['-', 0];
    a.lead = a.our - a.rival[1];
    return a;
  }
  const resOf = function (pus) { return pus.map(function (p) { return S.R[p.c]; }).filter(Boolean); };

  /* ---------- 3. Top of the section ---------- */
  function render() {
    const d = S.d, all = d.res, A = agg(all), tot = d.pus.length, our = d.our;
    $('srHead').textContent = !A.pu ? 'Waiting for the first result' : A.lead >= 0
      ? our + ' leads by ' + fmt(A.lead) + ' votes with ' + p1(pct(A.our, A.valid)) + ' of valid votes'
      : our + ' trails ' + A.rival[0] + ' by ' + fmt(-A.lead) + ' votes, ' + p1(pct(A.our, A.valid)) + ' of valid votes';
    const k = $('srKpis'); k.innerHTML = '';
    [[fmt(A.pu) + ' / ' + fmt(tot), 'PUs reported'], [fmt(A.our), our + ' votes'], [p1(pct(A.our, A.valid)), our + ' share of valid votes'],
     [(A.lead >= 0 ? '+' : '') + fmt(A.lead), 'Lead over ' + A.rival[0]], [p1(pct(A.cast, A.acc)), 'Votes cast / accredited'], [fmt(A.flags), 'Results flagged']]
      .forEach(function (x) { k.appendChild(el('div', {}, [el('b', { text: x[0] }), el('span', { text: x[1] })])); });
    const pb = $('srParties'); pb.innerHTML = '';
    const max = A.rank.length ? A.rank[0][1] || 1 : 1;
    A.rank.slice(0, 6).forEach(function (x) {
      pb.appendChild(el('div', { class: 'sr-prow' + (x[0] === our ? ' us' : ''), title: x[0] + ': ' + fmt(x[1]) }, [
        el('b', { text: x[0] }), el('div', {}, [el('i', { style: 'width:' + (100 * x[1] / max).toFixed(1) + '%' })]),
        el('span', { text: fmt(x[1]) + ' · ' + p1(pct(x[1], A.valid)) })]));
    });
    const bins = new Array(14).fill(0);
    all.forEach(function (r) { const t = String(r.t || '14:00').split(':').map(Number); bins[Math.max(0, Math.min(13, Math.floor(((t[0] - 14) * 60 + t[1]) / 30)))]++; });
    const bm = Math.max.apply(null, bins.concat([1])), tl = $('srTl'); tl.innerHTML = '';
    bins.forEach(function (b, i) { tl.appendChild(el('div', { style: 'height:' + (100 * b / bm).toFixed(1) + '%', title: (14 + Math.floor(i / 2)) + ':' + (i % 2 ? '30' : '00') + ' · ' + b + ' result(s)' })); });
    tab();
  }

  /* ---------- 4. Tabs ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('#srTabs button'), function (b) {
    b.addEventListener('click', function () { S.tab = b.getAttribute('data-t'); tab(); });
  });
  function td(t, cls) { return el('td', { class: cls || '', text: String(t == null ? '' : t) }); }
  function flagCell(f) { return el('td', {}, f.map(function (x) { return el('span', { class: 'sr-flag' + (INFO.indexOf(x) > -1 ? ' i' : ''), text: x }); })); }
  function repCell(p) { return el('td', {}, [el('div', { text: p.rep || 'Not assigned' }), p.ph ? el('a', { href: 'tel:' + p.ph, text: p.ph }) : null]); }

  function tab() {
    Array.prototype.forEach.call(document.querySelectorAll('#srTabs button'), function (b) { b.classList.toggle('on', b.getAttribute('data-t') === S.tab); });
    const P = $('srTab'); P.innerHTML = '';
    const pus = S.d.pus;
    if (S.tab === 'area') {
      const cr = el('div', { class: 'sr-crumb' }, [el('button', { type: 'button', text: 'All LGAs', onclick: function () { S.lga = ''; S.ward = ''; tab(); } })]);
      if (S.lga) cr.appendChild(el('span', {}, [' › ', el('button', { type: 'button', text: S.lga + ' LGA', onclick: function () { S.ward = ''; tab(); } })]));
      if (S.ward) cr.appendChild(el('span', { text: ' › ' + S.ward + ' Ward' }));
      P.appendChild(cr);
      let lvl, groups;
      const uniq = function (a) { return Array.from(new Set(a)).sort(); };
      if (!S.lga) { lvl = 'LGA'; groups = uniq(pus.map(function (p) { return p.l; })).map(function (l) { return [l, pus.filter(function (p) { return p.l === l; })]; }); }
      else if (!S.ward) { lvl = 'Ward'; const inL = pus.filter(function (p) { return p.l === S.lga; }); groups = uniq(inL.map(function (p) { return p.w; })).map(function (w) { return [w, inL.filter(function (p) { return p.w === w; })]; }); }
      else { lvl = 'PU'; groups = pus.filter(function (p) { return p.l === S.lga && p.w === S.ward; }).map(function (p) { return [p.c, [p]]; }); }
      const t = el('table', { class: 'data' });
      t.appendChild(el('tr', {}, [lvl === 'PU' ? 'PU / Representative' : lvl, 'Reported', 'Accredited', 'Cast', S.d.our, 'Runner-up', 'Lead', S.d.our + ' share', 'Flags'].map(function (h) { return el('th', { text: h }); })));
      groups.forEach(function (g) {
        const rs = resOf(g[1]), a = agg(rs), sh = pct(a.our, a.valid), pu = lvl === 'PU' ? g[1][0] : null, r = pu ? S.R[pu.c] : null;
        const first = pu ? el('td', {}, [el('b', { text: pu.c + ' · ' + pu.n }), el('div', { class: 'hint', text: (pu.rep || 'No representative') + (pu.ph ? ' · ' + pu.ph : '') })]) : td(g[0]);
        const tr = el('tr', { class: 'click', tabindex: '0' }, [first,
          td(pu ? (r ? 'Yes' : 'Missing') : a.pu + ' / ' + g[1].length), td(fmt(a.acc)), td(fmt(a.cast)), td(fmt(a.our)),
          td(a.pu ? a.rival[0] + ' ' + fmt(a.rival[1]) : ''), td(a.pu ? (a.lead >= 0 ? '+' : '') + fmt(a.lead) : ''),
          el('td', {}, [el('span', { class: 'sr-mini' }, [el('i', { style: 'width:' + sh.toFixed(0) + '%' })]), a.pu ? p1(sh) : '-']),
          pu ? flagCell(r ? flagsOf(r) : []) : td(a.flags ? a.flags + ' flagged' : '')]);
        const go = function () { if (lvl === 'LGA') S.lga = g[0]; else if (lvl === 'Ward') S.ward = g[0]; else return puCard(g[0]); tab(); };
        tr.addEventListener('click', go); tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
        t.appendChild(tr);
      });
      P.appendChild(el('div', { class: 'table-wrap' }, [t]));
    } else if (S.tab === 'miss') {
      const m = pus.filter(function (p) { return !S.R[p.c]; });
      P.appendChild(el('p', { text: fmt(m.length) + ' polling units have not sent a result. Call the representative.' }));
      const t = el('table', { class: 'data' });
      t.appendChild(el('tr', {}, ['PU', 'Polling unit', 'Ward / LGA', 'Representative'].map(function (h) { return el('th', { text: h }); })));
      m.slice(0, 300).forEach(function (p) {
        const tr = el('tr', { class: 'click' }, [td(p.c), td(p.n), td(p.w + ', ' + p.l), repCell(p)]);
        tr.addEventListener('click', function () { puCard(p.c); }); t.appendChild(tr);
      });
      P.appendChild(el('div', { class: 'table-wrap' }, [t]));
      if (m.length > 300) P.appendChild(el('p', { class: 'hint', text: 'First 300 shown. Use the LGA tab to narrow down.' }));
    } else if (S.tab === 'flags') {
      const f = S.d.res.filter(function (r) { return real(flagsOf(r)).length; });
      P.appendChild(el('p', { text: f.length ? f.length + ' results need a second look: check the photo, call the rep, then confirm or correct.' : 'No flagged results.' }));
      const t = el('table', { class: 'data' });
      t.appendChild(el('tr', {}, ['PU', 'Ward / LGA', 'Accredited', 'Cast', S.d.our, 'Representative', 'Problem'].map(function (h) { return el('th', { text: h }); })));
      f.forEach(function (r) {
        const p = S.byCode[r.c] || { w: '', l: '' };
        const tr = el('tr', { class: 'click' }, [td(r.c), td(p.w + ', ' + p.l), td(fmt(r.acc)), td(fmt(r.cast)), td(fmt(r.our)), repCell(p), flagCell(flagsOf(r))]);
        tr.addEventListener('click', function () { puCard(r.c); }); t.appendChild(tr);
      });
      P.appendChild(el('div', { class: 'table-wrap' }, [t]));
    } else {
      if (!S.d.log.length) { P.appendChild(el('p', { class: 'hint', text: 'No corrections or phone confirmations yet. Each one is recorded here with who, when, what changed and why.' })); return; }
      const t = el('table', { class: 'data' });
      t.appendChild(el('tr', {}, ['When', 'PU', 'By', 'Change', 'Reason'].map(function (h) { return el('th', { text: h }); })));
      S.d.log.forEach(function (a) { t.appendChild(el('tr', {}, [td(a.t), td(a.c), td(a.by), td(a.ch), td(a.why)])); });
      P.appendChild(el('div', { class: 'table-wrap' }, [t]));
    }
  }

  /* ---------- 5. PU detail: rep contact, figures, photo, confirm, correct ---------- */
  function modal(children) {
    const old = document.getElementById('srModal'); if (old) old.remove();
    const box = el('div', { class: 'modal-box' }, children.concat([el('div', { class: 'btn-row' }, [el('button', { class: 'btn secondary', type: 'button', text: 'Close', onclick: function () { wrap.remove(); } })])]));
    const wrap = el('div', { id: 'srModal', class: 'modal sr-modal' }, [box]);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.remove(); });
    document.body.appendChild(wrap);
    return box;
  }
  function puCard(code) {
    const p = S.byCode[code], r = S.R[code]; if (!p) return;
    const av = el('div', { class: 'sr-av', text: (p.rep || '?').split(' ').map(function (x) { return x[0]; }).slice(0, 2).join('') });
    const rep = el('div', { class: 'sr-rep' }, [av,
      el('div', {}, [el('div', { class: 'hint', text: 'PU Representative' }), el('b', { text: p.rep || 'Not assigned' }), el('div', { class: 'hint', text: p.mid || '' }), el('div', { class: 'gsm', text: p.ph || 'No GSM' }),
        r && r.conf ? el('span', { class: 'sr-flag i', text: 'Confirmed by phone · ' + r.conf.by + ' · ' + r.conf.t }) : null]),
      el('div', { class: 'btn-row' }, [
        p.ph ? el('a', { class: 'btn', href: 'tel:' + p.ph, text: 'Call' }) : null,
        p.ph ? el('a', { class: 'btn whatsapp', href: 'https://wa.me/234' + String(p.ph).replace(/\D/g, '').replace(/^0/, ''), target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null,
        r && !r.conf ? el('button', { class: 'btn secondary', type: 'button', text: 'Mark confirmed by phone', onclick: function () { confirmRes(code, this); } }) : null])]);
    // Rep's passport photo: reuse the ID-card action, which already finds member photos (does NOT mark the card issued).
    if (p.mid) adminApi('adminMemberCard', { memberId: p.mid, markIssued: false }).then(function (c) {
      if (c && c.photo) { const img = el('img', { class: 'sr-av', alt: p.rep, src: c.photo }); av.replaceWith(img); }
    }).catch(function () {});
    const head = [el('h2', { text: 'PU ' + code + ' · ' + p.n }), el('p', { class: 'hint', text: p.w + ' Ward, ' + p.l + ' LGA' + (r ? ' · Received ' + r.t + ' · Receipt ' + r.rcpt : '') }), rep];
    if (!r) { modal(head.concat([el('p', { text: 'No result yet. Call the representative now.' })])); return; }
    const our = S.d.our;
    const dl = el('div', { class: 'sr-dl' }, [[r.acc, 'Accredited'], [r.cast, 'Votes cast'], [r.rej, 'Rejected']]
      .concat(r.p.map(function (x, i) { return [x[1], (i + 1) + '. ' + x[0]]; })).concat([[r.our, 'Our votes (' + our + ')']])
      .map(function (x) { return el('div', {}, [el('b', { text: fmt(x[0]) }), el('span', { text: x[1] })]); }));
    const photo = el('p', { class: 'hint', text: 'Loading result-sheet photo...' });
    const box = modal(head.concat([el('div', {}, flagsOf(r).map(function (f) { return el('span', { class: 'sr-flag' + (INFO.indexOf(f) > -1 ? ' i' : ''), text: f }); })), dl, photo,
      el('p', { class: 'hint' }, [r.gps ? 'Location: ' + r.gps.join(', ') + ' · ' : 'Location not captured', r.gps ? el('a', { href: 'https://maps.google.com/?q=' + r.gps.join(','), target: '_blank', rel: 'noopener', text: 'open map' }) : null])]));
    adminApi('srAdminPhoto', { code: code }).then(function (x) { photo.replaceWith(el('img', { class: 'sr-sheet', alt: 'Result sheet', src: 'data:image/jpeg;base64,' + x.base64 })); })
      .catch(function (e) { photo.textContent = 'Photo: ' + e.message; });
    if (S.d.isSuper) box.insertBefore(correctForm(code, r), box.lastChild);
    else box.insertBefore(el('p', { class: 'hint', text: 'View only. Corrections are limited to the Super Admin.' }), box.lastChild);
  }

  async function confirmRes(code, btn) {
    btn.disabled = true;
    try { S.R[code] = await adminApi('srAdminConfirm', { code: code }); await load(); puCard(code); }
    catch (e) { btn.disabled = false; btn.textContent = e.message; }
  }

  function correctForm(code, r) {
    const inp = function (id, label, val) { return el('div', {}, [el('label', { for: id, text: label }), el('input', { id: id, inputmode: 'numeric', value: String(val) })]); };
    const parties = Array.from(new Set(S.d.res.reduce(function (a, x) { return a.concat(x.p.map(function (y) { return y[0]; })); }, [S.d.our])));
    const sel = function (i) { const s = el('select', { id: 'srP' + i }, parties.map(function (p) { return el('option', { value: p, text: p }); })); s.value = r.p[i][0]; return s; };
    const msg = el('div', { class: 'alert hidden' });
    const f = el('details', {}, [el('summary', { text: 'Correct this result (Super Admin)' }),
      el('div', { class: 'grid' }, [inp('srAcc', 'Accredited', r.acc), inp('srCast', 'Votes cast', r.cast), inp('srRej', 'Rejected', r.rej), inp('srOur', 'Our votes', r.our)]),
      el('div', { class: 'grid' }, [0, 1, 2].map(function (i) { return el('div', {}, [el('label', { text: (i + 1) + '. party / votes' }), sel(i), el('input', { id: 'srV' + i, inputmode: 'numeric', value: String(r.p[i][1]) })]); })),
      el('label', { for: 'srWhy', text: 'Reason (required)' }), el('input', { id: 'srWhy', placeholder: 'e.g. Confirmed with rep by phone: typing error' }), msg,
      el('div', { class: 'btn-row' }, [el('button', { class: 'btn', type: 'button', text: 'Save correction', onclick: async function () {
        const btn = this; btn.disabled = true;
        try {
          const form = { acc: $('srAcc').value, cast: $('srCast').value, rej: $('srRej').value, our: $('srOur').value,
            p: [0, 1, 2].map(function (i) { return [$('srP' + i).value, $('srV' + i).value]; }) };
          await adminApi('srAdminCorrect', { code: code, form: form, reason: $('srWhy').value });
          await load(); puCard(code);
        } catch (e) { msg.className = 'alert error'; msg.textContent = e.message; btn.disabled = false; }
      } })])]);
    return f;
  }

  /* ---------- 6. Letterhead PDF (shared Analysis report) ---------- */
  $('srPdf').addEventListener('click', function () {
    if (!S.d) { $('srStatus').textContent = 'Load the results first.'; return; }
    if (!window.Analysis || !window.Analysis.ready()) { $('srStatus').textContent = 'Please wait for the analysis to finish loading, then try again.'; return; }
    const A = agg(S.d.res), our = S.d.our, Ana = window.Analysis;
    const table = function (heads, rows) {
      const t = el('table', { class: 'rep-table' });
      t.appendChild(el('tr', {}, heads.map(function (h) { return el('th', { text: h }); })));
      rows.forEach(function (r) { t.appendChild(el('tr', {}, r.map(function (v) { return el('td', { text: String(v) }); }))); });
      return t;
    };
    const lgas = Array.from(new Set(S.d.pus.map(function (p) { return p.l; }))).sort().map(function (l) {
      const pus = S.d.pus.filter(function (p) { return p.l === l; }), a = agg(resOf(pus));
      return [l, a.pu + '/' + pus.length, fmt(a.cast), fmt(a.our), a.pu ? a.rival[0] + ' ' + fmt(a.rival[1]) : '', (a.lead >= 0 ? '+' : '') + fmt(a.lead), p1(pct(a.our, a.valid))];
    });
    const flagged = S.d.res.filter(function (r) { return real(flagsOf(r)).length; }).map(function (r) { const p = S.byCode[r.c] || {}; return [r.c, p.w + ', ' + p.l, fmt(r.cast), fmt(r.our), real(flagsOf(r)).join(', ')]; });
    const node = Ana.makeReport('Situation Room Report: ' + S.d.title + (S.d.mode === 'Drill' ? ' (DRILL)' : ''),
      fmt(A.pu) + ' of ' + fmt(S.d.pus.length) + ' polling units reported · data loaded ' + S.d.generated, [
        Ana.kpiBoxes([[fmt(A.our), our + ' votes'], [p1(pct(A.our, A.valid)), our + ' share'], [(A.lead >= 0 ? '+' : '') + fmt(A.lead), 'Lead over ' + A.rival[0]], [fmt(A.flags), 'Flagged']]),
        el('h4', { text: 'Party standings (other parties counted only where in a PU\'s top three)' }),
        table(['Party', 'Votes', 'Share'], A.rank.slice(0, 8).map(function (x) { return [x[0], fmt(x[1]), p1(pct(x[1], A.valid))]; })),
        el('h4', { text: 'By LGA' }), table(['LGA', 'PUs', 'Cast', our, 'Runner-up', 'Lead', our + ' %'], lgas),
        flagged.length ? el('h4', { text: 'Flagged results' }) : null, flagged.length ? table(['PU', 'Ward / LGA', 'Cast', our, 'Problem'], flagged) : null
      ], true);
    Ana.showReport(node);
  });

  window.SitRoom = { load: load };
})();
