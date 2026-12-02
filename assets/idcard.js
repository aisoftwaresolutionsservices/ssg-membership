/* =====================================================================
 * ADMIN: MEMBERSHIP ID CARD GENERATOR (CR80 plastic card, PORTRAIT 54 x 85.6 mm)
 * 1. List members (newest first), "New: no card yet" filter
 * 2. Card PDF for one member, or one PDF for all members shown
 * 3. Each card = 2 PDF pages of 54 x 85.6 mm (portrait): FRONT then BACK,
 *    ready for a PVC ID card printer (Evolis, Zebra, Fargo...)
 * Front QR = Membership Number (e.g. SSG2600041) for the attendance scan.
 * Back QR  = website link from M-Settings "CardBackUrl".
 * Drawn on a canvas at 300 dpi (638 x 1011 px) with textContent-safe
 * canvas text, then put into the PDF with jsPDF (assets/vendor).
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const el = window.Portal.el;
  const W = 638, H = 1011;                        // 54 x 85.6 mm (portrait) at 300 dpi
  // Card colours: config.js CARD_COLORS can override them per client
  const CC = (window.APP_CONFIG && window.APP_CONFIG.CARD_COLORS) || {};
  const GREEN = CC.main || '#0F4D2E', RED = CC.stripe || '#C8102E', GOLD = CC.gold || '#C8922A', GREY = '#555';
  const SOFT = CC.soft || '#F2F7F3', TITLE = CC.title || '#F7D37A', FOOT = CC.footText || '#CFE3D5';
  const S = { cfg: null, rows: [], loaded: false, busy: false, imgs: {} };

  /* ---------- 1. Load the member list (same light rows as the analysis) ---------- */
  async function load() {
    try {
      const d = await window.Portal.adminApi('adminAnalysis');
      S.cfg = d.cfg; S.rows = d.rows.slice().sort(function (a, b) { return (b.d || '').localeCompare(a.d || '') || b.m.localeCompare(a.m); });
      if (!S.loaded) {
        const wards = Object.keys(S.cfg.wardsPu || {}).sort();
        const sel = $('icWard');
        sel.appendChild(el('option', { value: '', text: 'All wards' }));
        wards.forEach(function (w) { sel.appendChild(el('option', { value: w, text: w })); });
        ['icShow', 'icWard'].forEach(function (id) { $(id).addEventListener('change', renderList); });
        $('icSearch').addEventListener('input', renderList);
        $('icBatch').addEventListener('click', batch);
        $('icOneForm').addEventListener('submit', function (e) { e.preventDefault(); makePdf([$('icOne').value.trim().toUpperCase()]); });
      }
      S.loaded = true;
      renderList();
    } catch (err) {
      if (err.message !== 'Session expired') msg('error', err.message);
    }
  }

  function msg(kind, text) {
    const b = $('icAlert');
    if (!text) { b.className = 'alert hidden'; return; }
    b.className = 'alert ' + kind; b.textContent = text;
  }

  function shown() {
    const q = $('icSearch').value.trim().toLowerCase(), w = $('icWard').value, mode = $('icShow').value;
    return S.rows.filter(function (r) {
      return (!w || r.w === w) && (mode !== 'new' || !r.ci) &&
        (!q || r.n.toLowerCase().indexOf(q) > -1 || r.m.toLowerCase().indexOf(q) > -1);
    });
  }

  function renderList() {
    const list = shown();
    const t = $('icTable'); t.innerHTML = '';
    t.appendChild(el('tr', {}, ['Membership No.', 'Name', 'Ward', 'Registered', 'Card issued', ''].map(function (h) { return el('th', { text: h }); })));
    list.slice(0, 200).forEach(function (r) {
      t.appendChild(el('tr', { class: r.ci ? '' : 'new-card' }, [
        el('td', { text: r.m }), el('td', { text: r.n }), el('td', { text: r.w }), el('td', { text: r.d }),
        el('td', { text: r.ci || 'New' }),
        el('td', {}, [el('button', { class: 'btn small', type: 'button', text: 'Card PDF', onclick: function () { makePdf([r.m]); } })])
      ]));
    });
    if (!list.length) t.appendChild(el('tr', {}, [el('td', { colspan: '6', text: 'No members for these filters.' })]));
    $('icCount').textContent = list.length + ' member(s) shown' + (list.length > 200 ? ' (first 200 listed)' : '') +
      ' · ' + S.rows.filter(function (r) { return !r.ci; }).length + ' without a card';
    $('icBatch').textContent = 'Batch PDF: ' + Math.min(list.length, 50) + ' card(s)';
  }

  function batch() {
    const ids = shown().slice(0, 50).map(function (r) { return r.m; });
    if (!ids.length) { msg('warn', 'No members to print for these filters.'); return; }
    window.Portal.confirmBox('Make one PDF with ' + ids.length + ' ID card(s)?' + ($('icMark').checked ? ' They will be marked as issued.' : ''), 'Make PDF')
      .then(function (yes) { if (yes) makePdf(ids); });
  }

  /* ---------- 2. Build the PDF ---------- */
  async function makePdf(ids) {
    if (S.busy || !ids.length || !ids[0]) return;
    if (!window.jspdf || !window.qrcode) { msg('error', 'Card tools did not load. Refresh the page.'); return; }
    S.busy = true; msg('warn', 'Preparing ' + ids.length + ' card(s)... please wait.');
    const btns = document.querySelectorAll('#icCard button'); btns.forEach(function (b) { b.disabled = true; });
    try {
      const doc = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: [54, 85.6], compress: true });
      let made = 0;
      for (let i = 0; i < ids.length; i++) {
        msg('warn', 'Preparing card ' + (i + 1) + ' of ' + ids.length + '...');
        const card = await window.Portal.adminApi('adminMemberCard', { memberId: ids[i], markIssued: $('icMark').checked });
        const front = await drawFront(card), back = await drawBack(card);
        if (made) doc.addPage([54, 85.6], 'portrait');
        doc.addImage(front.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, 54, 85.6);
        doc.addPage([54, 85.6], 'portrait');
        doc.addImage(back.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, 54, 85.6);
        made++;
        if (i === ids.length - 1) preview(front, back, card);
        const row = S.rows.filter(function (r) { return r.m === card.memberId; })[0];
        if (row && $('icMark').checked && !row.ci) row.ci = toIso(card.cardIssued);
      }
      const name = ids.length === 1 ? ids[0] + '-ID-card.pdf' : (S.cfg.idPrefix || 'Member') + '-ID-cards-' + made + '.pdf';
      doc.save(name);
      msg('ok', made + ' card(s) ready: ' + name + ' (' + (made * 2) + ' pages: front, back). Print on CR80 cards, portrait, double-sided.' +
        (window.APP_CONFIG.DEMO_MODE ? ' Demo: downloads are blocked in this viewer, so the last card is shown below.' : ''));
      renderList();
    } catch (err) {
      msg('error', err.message || 'Could not make the card.');
    } finally {
      S.busy = false; btns.forEach(function (b) { b.disabled = false; });
    }
  }
  function toIso(d) { const p = String(d).split('/'); return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : d; }

  function preview(front, back, card) {
    const box = $('icPreview'); box.innerHTML = '';
    box.appendChild(el('p', { class: 'hint', text: 'Last card made: ' + card.memberId + ' · ' + card.fullName }));
    box.appendChild(el('div', { class: 'ic-pair' }, [
      el('img', { src: front.toDataURL('image/jpeg', 0.9), alt: 'Card front' }),
      el('img', { src: back.toDataURL('image/jpeg', 0.9), alt: 'Card back' })
    ]));
  }

  /* ---------- 3. Drawing helpers ---------- */
  function img(src) {
    if (!src) return Promise.resolve(null);
    if (S.imgs[src]) return Promise.resolve(S.imgs[src]);
    return new Promise(function (res) {
      const i = new Image();
      i.onload = function () { S.imgs[src] = i; res(i); };
      i.onerror = function () { res(null); };
      i.src = src;
    });
  }
  function canvas() { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }
  function round(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fit(g, text, x, y, maxW, size, min, weight, align) {
    let px = size;
    do { g.font = (weight || '') + ' ' + px + 'px Arial'; px--; } while (g.measureText(text).width > maxW && px >= min);
    g.textAlign = align || 'left'; g.fillText(text, x, y); g.textAlign = 'left';
  }
  function cover(g, im, x, y, w, h) {
    const r = Math.max(w / im.width, h / im.height), sw = w / r, sh = h / r;
    g.drawImage(im, (im.width - sw) / 2, Math.max(0, (im.height - sh) * 0.25), sw, sh, x, y, w, h);
  }
  function contain(g, im, x, y, w, h) {
    const r = Math.min(w / im.width, h / im.height), dw = im.width * r, dh = im.height * r;
    g.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
  /** QR code drawn module by module (qrcode-generator, error level M). */
  function qr(g, text, x, y, size) {
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), quiet = 2, cell = size / (n + quiet * 2);
    g.fillStyle = '#fff'; g.fillRect(x, y, size, size);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (q.isDark(r, c)) g.fillRect(Math.floor(x + (c + quiet) * cell), Math.floor(y + (r + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
    }
  }
  function wrap(g, text, x, y, maxW, lineH, maxLines) {
    const words = String(text).split(' '); let line = '', n = 0;
    for (let i = 0; i < words.length; i++) {
      const t = line ? line + ' ' + words[i] : words[i];
      if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y + n * lineH); n++; line = words[i]; if (n >= maxLines) return n; } else line = t;
    }
    if (line) { g.fillText(line, x, y + n * lineH); n++; }
    return n;
  }

  /* ---------- FRONT (portrait) ---------- */
  async function drawFront(card) {
    const c = S.cfg, cv = canvas(), g = cv.getContext('2d');
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = SOFT; g.beginPath(); g.arc(W + 60, 820, 300, 0, Math.PI * 2); g.fill();   // soft background mark
    // header band: logos, organisation, card title
    g.fillStyle = GREEN; g.fillRect(0, 0, W, 214);
    g.fillStyle = RED; g.fillRect(0, 214, W, 10);
    const logo = await img(c.schoolLogoUrl), pdp = await img(c.programmeLogoUrl);
    g.fillStyle = '#fff'; round(g, 24, 20, 122, 122, 16); g.fill(); if (logo) contain(g, logo, 29, 25, 112, 112);
    if (pdp) { round(g, W - 118, 20, 94, 122, 12); g.fill(); contain(g, pdp, W - 114, 24, 86, 114); }
    // organisation name on two lines between the logos (from M-Settings LetterheadName)
    const words = (c.letterheadName || '').split(' ');
    const cut = Math.min(2, words.length - 1);
    g.fillStyle = '#fff'; fit(g, words.slice(0, cut).join(' '), W / 2, 72, 300, 42, 22, 'bold', 'center');
    g.fillStyle = '#fff'; fit(g, words.slice(cut).join(' '), W / 2, 116, 300, 30, 16, 'bold', 'center');
    g.fillStyle = TITLE; fit(g, 'MEMBERSHIP IDENTITY CARD', W / 2, 192, W - 50, 31, 18, 'bold', 'center');
    // photo, centred
    const px = (W - 236) / 2, py = 248;
    g.fillStyle = GREEN; g.fillRect(px, py, 236, 290);
    const ph = await img(card.photo);
    if (ph) cover(g, ph, px + 4, py + 4, 228, 282);
    else { g.fillStyle = '#E7ECE9'; g.fillRect(px + 4, py + 4, 228, 282); g.fillStyle = '#9AA8A0'; g.beginPath(); g.arc(W / 2, py + 105, 52, 0, Math.PI * 2); g.fill(); g.fillRect(W / 2 - 70, py + 175, 140, 100); }
    // name
    g.fillStyle = '#111'; fit(g, card.fullName.toUpperCase(), W / 2, 590, W - 50, 38, 20, 'bold', 'center');
    g.fillStyle = GREY; fit(g, [card.popular ? '"' + card.popular + '"' : '', card.gender].filter(Boolean).join('  ·  '), W / 2, 626, W - 60, 25, 15, '', 'center');
    // details (left) + attendance QR (right)
    const rows = [['Membership No.', card.memberId, RED, 32], [c.lgaWards ? 'LGA / Ward / PU' : 'Ward / PU', (c.lgaWards && card.lga ? card.lga + ' / ' : '') + card.ward + (card.puCode ? ' · ' + card.puCode : ''), '#111', 25],
      ['Role', card.role, '#111', 25],
      [c.cardValidUntil ? 'Issued  /  Valid until' : 'Issued', (card.cardIssued || card.registered) + (c.cardValidUntil ? '  –  ' + c.cardValidUntil : ''), '#111', 25]];
    let y = 680;
    rows.forEach(function (r) {
      g.fillStyle = GREY; g.font = '18px Arial'; g.fillText(r[0], 30, y);
      g.fillStyle = r[2]; fit(g, r[1], 30, y + 32, 330, r[3], 14, 'bold');
      y += 66;
    });
    qr(g, card.memberId, 384, 664, 226);
    g.fillStyle = GREY; fit(g, 'Scan for attendance', 497, 914, 226, 18, 12, '', 'center');
    // footer band
    g.fillStyle = GREEN; g.fillRect(0, 952, W, 59);
    g.fillStyle = '#fff'; fit(g, c.tagline || 'Connecting the grassroots digitally', W / 2, 991, W - 40, 22, 13, 'italic', 'center');
    return cv;
  }

  /* ---------- BACK (portrait) ---------- */
  async function drawBack(card) {
    const c = S.cfg, cv = canvas(), g = cv.getContext('2d');
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = GREEN; g.fillRect(0, 0, W, 18); g.fillStyle = RED; g.fillRect(0, 18, W, 6);
    g.fillStyle = GREEN; fit(g, c.letterheadName || '', W / 2, 82, W - 50, 32, 18, 'bold', 'center');
    g.fillStyle = GREY; fit(g, c.motto || '', W / 2, 118, W - 50, 21, 13, '', 'center');
    // website QR, centred
    const url = c.cardBackUrl || location.href.replace(/admin\.html.*$/, '');
    qr(g, url, (W - 290) / 2, 150, 290);
    g.fillStyle = GREY; fit(g, 'Scan to visit our website', W / 2, 474, W - 60, 21, 13, '', 'center');
    g.fillStyle = '#111'; fit(g, url.replace(/^https?:\/\//, '').replace(/\/$/, ''), W / 2, 502, W - 50, 17, 10, '', 'center');
    // terms
    g.fillStyle = '#222'; g.font = '22px Arial'; g.textAlign = 'left';
    let n = wrap(g, 'This card is the property of ' + (c.letterheadName || 'the organisation') + '. It identifies the holder as a registered member and is not transferable.', 40, 566, W - 80, 30, 5);
    g.fillStyle = RED; g.font = 'bold 21px Arial';
    wrap(g, 'If found, please return it to the nearest office' + (c.contactPhone ? ' or call ' + c.contactPhone : '') + '.', 40, 566 + n * 30 + 20, W - 80, 29, 3);
    // signature
    const sig = await img(c.principalSignatureUrl);
    if (sig) contain(g, sig, (W - 300) / 2, 770, 300, 80);
    g.strokeStyle = '#333'; g.lineWidth = 2; g.beginPath(); g.moveTo(120, 858); g.lineTo(W - 120, 858); g.stroke();
    g.fillStyle = GREY; fit(g, 'Authorised signature', W / 2, 882, W - 80, 17, 12, '', 'center');
    g.fillStyle = '#111'; fit(g, c.principalName || '', W / 2, 910, W - 60, 22, 14, 'bold', 'center');
    g.fillStyle = GREY; fit(g, c.principalTitle || '', W / 2, 936, W - 60, 17, 11, '', 'center');
    // footer
    g.fillStyle = GREEN; g.fillRect(0, 956, W, 55);
    g.fillStyle = TITLE; fit(g, card.memberId, 26, 991, 260, 21, 13, 'bold');
    g.fillStyle = FOOT; fit(g, 'Powered by AHLIY IMAM SOFTWARE SOLUTIONS', W - 26, 991, 330, 15, 10, '', 'right');
    return cv;
  }

  window.IdCards = { load: load, _front: drawFront, _back: drawBack };
})();
