/* =====================================================================
 * ADMIN: PRINT ePIN CARDS LITTLE BY LITTLE
 * 1. Stock: total cards, not yet printed, printed, used.
 * 2. "How many cards?" -> the server gives the NEXT unprinted Unused cards (DSN order),
 *    marks them printed (M-Authentication K PrintedOn, L PrintedBy, M PrintNote) and logs it,
 *    so the same card never comes out twice.
 * 3. Reprint by DSN range (for a spoiled page) - only Unused cards, logged as a reprint.
 * 4. The PDF is drawn here in the browser with jsPDF: A4, 5 tri-fold cards per page,
 *    same design as the printed sample (fonts in assets/fonts, OFL licence).
 * PINs reach this page only after the admin email-code login, at most 500 per request.
 * Pages write data with textContent only (el helper), never innerHTML.
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const el = window.Portal.el;
  const CFG = window.APP_CONFIG || {};
  const COL = Object.assign({ main: '#0D47A1', dark: '#0B2F6B', gold: '#F2B705', gold2: '#B8860B', red: '#D7192A',
    cream: '#FBF6E6', border: '#7FA6E0' }, CFG.PIN_CARD_COLORS || {});
  const COMPANY = 'AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)', COMPANY_PHONE = '08065725007';
  const S = { design: null, busy: false, assets: null };

  function msg(kind, text) {
    const b = $('pcAlert');
    if (!text) { b.className = 'alert hidden'; return; }
    b.className = 'alert ' + kind; b.textContent = text;
  }

  async function load() {
    try {
      const d = await window.Portal.adminApi('adminPinPrint', { mode: 'stock' });
      S.design = d.design;
      showStock(d.stock); showHistory(d.history);
    } catch (err) { if (err.message !== 'Session expired') msg('error', err.message); }
  }

  function showStock(s) {
    const box = $('pcStock'); box.innerHTML = '';
    [[s.total, 'Cards in stock'], [s.notPrinted, 'Not yet printed'], [s.printed, 'Printed'], [s.used, 'Used (registered)'], [s.blocked, 'Blocked']]
      .forEach(function (k) { box.appendChild(el('div', {}, [el('b', { text: Number(k[0]).toLocaleString() }), el('span', { text: k[1] })])); });
    $('pcNext').textContent = s.nextDsn ? 'Next card to print: DSN ' + s.nextDsn : 'No unprinted cards left.';
  }

  function showHistory(h) {
    const t = $('pcHistory'); t.innerHTML = '';
    t.appendChild(el('tr', {}, ['When', 'What', 'Cards (DSN range) | note | by'].map(function (x) { return el('th', { text: x }); })));
    if (!h || !h.length) { t.appendChild(el('tr', {}, [el('td', { colspan: '3', text: 'Nothing printed yet.' })])); return; }
    h.forEach(function (r) {
      t.appendChild(el('tr', {}, [el('td', { text: r.t }), el('td', { text: r.a === 'PINS_PRINTED' ? 'Printed' : 'Reprint' }), el('td', { text: r.d })]));
    });
  }

  /* ---------- assets: fonts and pictures, loaded once ---------- */
  async function b64(url) {
    const buf = await (await fetch(url)).arrayBuffer();
    let s = '', bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function dataUrl(url) {
    return new Promise(function (ok, bad) {
      const im = new Image();
      im.onload = function () {
        const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
        c.getContext('2d').drawImage(im, 0, 0);
        const png = /\.png$/i.test(url);
        ok({ url: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.92), w: im.naturalWidth, h: im.naturalHeight, type: png ? 'PNG' : 'JPEG' });
      };
      im.onerror = function () { bad(new Error('Could not load ' + url)); };
      im.src = url;
    });
  }
  async function assets() {
    if (S.assets) return S.assets;
    const fonts = {};
    const list = [['PopB', 'Poppins-Bold.ttf'], ['PopM', 'Poppins-Medium.ttf'], ['PopI', 'Poppins-Italic.ttf'], ['Anton', 'Anton-Regular.ttf'], ['Archivo', 'ArchivoBlack-Regular.ttf']];
    for (const f of list) fonts[f[0]] = { file: f[1], data: await b64('assets/fonts/' + f[1]) };
    S.assets = {
      fonts: fonts,
      photo: await dataUrl('assets/candidate.jpg'),
      logo: await dataUrl('assets/org-logo.png'),
      party: await dataUrl('assets/party-logo.png')
    };
    return S.assets;
  }

  /* ---------- PDF drawing (mm, origin bottom-left like the print design) ---------- */
  function makePdf(cards, design, A) {
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    Object.keys(A.fonts).forEach(function (k) { doc.addFileToVFS(A.fonts[k].file, A.fonts[k].data); doc.addFont(A.fonts[k].file, k, 'normal'); });
    const PW = 210, PH = 297, SH = 50, MX = 10, BW = PW - 2 * MX, MY = (PH - 5 * SH) / 2;
    const FW = BW * 0.37, IW = BW * 0.38, PWD = BW - FW - IW, X1 = MX + FW, X2 = MX + FW + IW;

    const rect = function (x, y, w, h, fill, stroke, lw) {
      doc.setFillColor(fill);
      if (stroke) { doc.setDrawColor(stroke); doc.setLineWidth(lw || 0.2); }
      doc.rect(x, PH - y - h, w, h, stroke ? 'FD' : 'F');
    };
    const txt = function (t, x, y, maxw, size, font, color) {
      doc.setFont(font, 'normal'); doc.setTextColor(color);
      let s = size;
      doc.setFontSize(s);
      while (s > 4.5 && doc.getTextWidth(t) > maxw) { s -= 0.25; doc.setFontSize(s); }
      doc.text(t, x, PH - y, { align: 'center' });
    };
    const img = function (im, x, y, w, h, alias) {   // fit inside the box, keep shape
      const r = im.w / im.h;
      let nw = w, nh = w / r;
      if (nh > h) { nh = h; nw = h * r; }
      doc.addImage(im.url, im.type, x + (w - nw) / 2, PH - (y + (h - nh) / 2) - nh, nw, nh, alias, 'FAST');
    };
    // QR (same link on every card): modules drawn once as a list, reused
    const qr = window.qrcode(0, 'M'); qr.addData(design.url || ''); qr.make();
    const nMod = qr.getModuleCount();
    const qrDraw = function (x, y, size) {
      const m = size / nMod;
      doc.setFillColor('#000000');
      for (let r = 0; r < nMod; r++) {
        let c = 0;
        while (c < nMod) {
          if (!qr.isDark(r, c)) { c++; continue; }
          let e = c; while (e < nMod && qr.isDark(r, e)) e++;
          doc.rect(x + c * m, PH - (y + size) + r * m, (e - c) * m + 0.01, m + 0.01, 'F');
          c = e;
        }
      }
    };
    const urlLines = (function (u) {
      const s = String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
      const i = s.indexOf('.');
      return i > 0 ? [s.slice(0, i), s.slice(i)] : [s];
    })(design.url);

    function front(y, dsn) {
      const x = MX, p = 2;
      rect(x + p, y + p, FW - 2 * p, 6.5, '#FFFFFF', COL.gold, 0.3);
      txt((design.serialPrefix || '') + dsn, x + FW / 2, y + p + 1.9, FW - 8, 12, 'Archivo', COL.dark);
      const by = y + p + 7.3;
      rect(x, by, FW, 6.3, COL.dark); rect(x, by, FW, 0.6, COL.gold);
      txt(design.title || '', x + FW / 2, by + 2.0, FW - 6, 10.5, 'PopB', '#FFFFFF');
      const top = by + 7.1, ih = y + SH - p - top;
      const pw = (ih - 1.2) * A.photo.w / A.photo.h + 1.2;
      rect(x + p, top, pw, ih, COL.gold);
      img(A.photo, x + p + 0.6, top + 0.6, pw - 1.2, ih - 1.2, 'photo');
      const lx = x + p + pw + 1.5, lw = x + FW - p - lx;
      rect(lx, top, lw, ih, '#FFFFFF');
      const nh = (design.name1 || design.name2) ? 7.5 : 0, lh = ih - nh - 1.5;
      img(A.logo, lx + 1, top + nh + 0.8, lw * 0.56 - 1.5, lh, 'logo');
      img(A.party, lx + lw * 0.56, top + nh + 0.8, lw * 0.44 - 1, lh, 'party');
      if (nh) {
        txt(design.name1 || '', lx + lw / 2, top + 4.2, lw - 2, 7.5, 'PopB', COL.dark);
        txt(design.name2 || '', lx + lw / 2, top + 1.3, lw - 2, 6.2, 'PopB', COL.gold2);
      }
    }

    function instructions(y) {
      const x = X1, p = 2.5, hb = 6;
      rect(x + p, y + SH - p - hb, IW - 2 * p, hb, COL.dark); rect(x + p, y + SH - p - hb, IW - 2 * p, 0.5, COL.gold);
      txt('INSTRUCTIONS', x + IW / 2, y + SH - p - hb + 1.9, IW - 8, 10, 'PopB', '#FFFFFF');
      const low = y + 8.3, high = y + SH - p - hb - 1.6;
      const bx = x + p, bw = 38.5, bh = high - low;
      rect(bx, low, bw, bh, '#FFFFFF', COL.border, 0.45);
      const lines = [['To Register, Visit:', 'PopB', 7.2, COL.dark]]
        .concat(urlLines.map(function (u) { return [u, 'PopM', 6.3, '#1a1a1a']; }))
        .concat([['Or', 'PopI', 6.6, '#444444'], ['Scan the QR code beside', 'PopB', 6.8, COL.dark], ['', '', 2, null],
          ['For more info call:', 'PopM', 6.4, '#333333'], [design.phone || '', 'Archivo', 8, COL.red]]);
      const pt = 0.3528;    // 1 pt in mm
      const tot = lines.reduce(function (t, l) { return t + (l[2] + 1.7) * pt; }, 0);
      let ty = low + bh / 2 + tot / 2 - 7 * pt;
      lines.forEach(function (l) {
        if (l[0]) txt(l[0], bx + bw / 2, ty, bw - 2, l[2], l[1], l[3]);
        ty -= (l[2] + 1.7) * pt;
      });
      const qs = Math.min(23, bh - 5), qx = x + IW - p - qs;
      rect(qx, high - 4.4, qs, 4.4, '#2b2b2b');
      txt('Scan to Register', qx + qs / 2, high - 3.2, qs - 1, 7.2, 'PopB', '#FFFFFF');
      rect(qx, low, qs, qs, '#FFFFFF');
      qrDraw(qx + 0.9, low + 0.9, qs - 1.8);
      if (design.sponsor) {
        txt('Sponsored by: ' + design.sponsor, x + IW / 2, y + 4.4, IW - 5, 8.5, 'PopB', COL.gold);
        txt('Powered by: ' + COMPANY + '  ' + COMPANY_PHONE, x + IW / 2, y + 1.6, IW - 5, 5.2, 'PopM', '#FFFFFF');
      } else {
        txt('Powered by: ' + COMPANY, x + IW / 2, y + 5.0, IW - 5, 6, 'PopM', '#FFFFFF');
        txt(COMPANY_PHONE, x + IW / 2, y + 2.3, IW - 5, 6, 'PopB', '#FFFFFF');
      }
    }

    function pinPanel(y, dsn, pin) {
      const x = X2, p = 2.2;
      rect(x + p, y + p, PWD - 2 * p, SH - 2 * p, '#FFFFFF');
      const iw = PWD - 4 * p, ih = SH - 4 * p, bh = (ih - 2) / 2;
      [['DSN', dsn], ['PIN', pin]].forEach(function (b, k) {
        const top = y + SH - 2 * p - k * (bh + 2), band = bh * 0.52;
        rect(x + 2 * p, top - band, iw, band, COL.dark);
        txt(b[0], x + PWD / 2, top - band + band * 0.2, iw - 4, band * 2.2, 'Anton', '#FFFFFF');
        const vb = bh - band - 1;
        rect(x + 2 * p, top - bh, iw, vb, COL.cream, '#BBBBBB', 0.1);
        txt(b[1], x + PWD / 2, top - bh + vb * 0.25, iw - 3, 14, 'Archivo', COL.red);
      });
    }

    function dashes(n) {
      doc.setDrawColor('#FFFFFF'); doc.setLineWidth(0.78); doc.setLineDashPattern([2.1, 1.4], 0);
      [X1, X2].forEach(function (xx) { doc.line(xx, PH - (MY + (5 - n) * SH + 1.5), xx, PH - (MY + 5 * SH - 1.5)); });
      for (let k = 5 - n + 1; k < 5; k++) { const yy = PH - (MY + k * SH); doc.line(MX + 3, yy, MX + BW - 3, yy); }
      doc.setLineDashPattern([], 0);
    }

    for (let i = 0; i < cards.length; i += 5) {
      if (i) doc.addPage();
      const page = cards.slice(i, i + 5);
      rect(MX, MY + (5 - page.length) * SH, BW, page.length * SH, COL.main);
      page.forEach(function (cd, slot) {
        const y = MY + (4 - slot) * SH;
        front(y, cd.d); instructions(y); pinPanel(y, cd.d, cd.p);
      });
      dashes(page.length);
    }
    return doc;
  }

  async function run(mode) {
    if (S.busy) return;
    if (!window.jspdf || !window.qrcode) { msg('error', 'Print tools did not load. Refresh the page.'); return; }
    const payload = { mode: mode, note: $('pcNote').value.trim() };
    if (mode === 'next') {
      payload.count = Number($('pcCount').value);
      if (!(payload.count >= 1 && payload.count <= 500)) { msg('warn', 'Type how many cards: 1 to 500. Tip: use a multiple of 5 (one A4 page = 5 cards).'); return; }
    } else {
      payload.from = $('pcFrom').value.trim(); payload.to = $('pcTo').value.trim();
      if (!payload.from || !payload.to) { msg('warn', 'Type the first and last DSN to reprint.'); return; }
    }
    const ask = mode === 'next'
      ? 'Make a print file with the next ' + payload.count + ' cards? They will be marked as printed and will not come out again.'
      : 'Reprint the unused cards from DSN ' + payload.from + ' to ' + payload.to + '? Destroy the spoiled copies first.';
    const yes = await window.Portal.confirmBox(ask);
    if (!yes) return;
    S.busy = true; msg('info', 'Preparing the print file...');
    ['pcGo', 'pcReprint'].forEach(function (id) { $(id).disabled = true; });
    try {
      const A = await assets();
      const d = await window.Portal.adminApi('adminPinPrint', payload);
      const doc = makePdf(d.cards, d.design, A);
      const name = 'SSG_PIN_Cards_' + d.range + (mode === 'reprint' ? '_REPRINT' : '') + '.pdf';
      doc.save(name);
      msg('ok', d.cards.length + ' cards (' + d.range + ') saved as ' + name + ' - ' + Math.ceil(d.cards.length / 5) +
        ' A4 page(s). Print at 100% / Actual size. Delete the file after printing.');
      $('pcCount').value = '';
      load();
    } catch (err) {
      if (err.message !== 'Session expired') msg('error', err.message);
    } finally {
      S.busy = false; ['pcGo', 'pcReprint'].forEach(function (id) { $(id).disabled = false; });
    }
  }

  if ($('pcGo')) {
    $('pcGo').addEventListener('click', function () { run('next'); });
    $('pcReprint').addEventListener('click', function () { run('reprint'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-pc]'), function (b) {
      b.addEventListener('click', function () { $('pcCount').value = b.getAttribute('data-pc'); });
    });
  }
  window.PinCards = { load: load, _makePdf: makePdf, _assets: assets };
})();
