/* =====================================================================
 * APPLICANT PAGE LOGIC
 * Flow:  load settings -> card check -> form -> slip (shown once)
 *        A used card is refused by the server with a message only.
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const api = window.Portal.api;
  const el = window.Portal.el;

  const state = { cfg: null, token: null, dsn: null, expiresAt: 0, timerId: null, photo: null, slip: null };

  /* ---------- 1. Small UI helpers ---------- */
  function show(view) {
    ['viewCard', 'viewForm', 'viewSlip'].forEach(function (v) { $(v).classList.toggle('hidden', v !== view); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function alertBox(id, type, msg) {
    const b = $(id);
    if (!msg) { b.classList.add('hidden'); return; }
    b.className = 'alert ' + type;
    b.textContent = msg;
  }
  function busy(btn, on, label) {
    if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = ''; btn.appendChild(el('span', { class: 'spinner' })); btn.appendChild(document.createTextNode(' ' + (label || 'Please wait...'))); }
    else { btn.disabled = false; btn.textContent = btn.dataset.label || btn.textContent; }
  }
  function fillSelect(sel, values, placeholder) {
    sel.innerHTML = '';
    sel.appendChild(el('option', { value: '', text: placeholder || '-- Choose --' }));
    (values || []).forEach(function (v) { sel.appendChild(el('option', { value: v, text: v })); });
  }

  /* ---------- 2. Load school settings and dropdown lists ---------- */
  async function init() {
    window.Portal.applyTheme();
    try {
      const cfg = await api('getPublicConfig');
      state.cfg = cfg;
      document.title = cfg.schoolName + ' · Registration';
      $('schoolName').textContent = cfg.schoolName || 'Registration Portal';
      $('schoolAddress').textContent = cfg.schoolAddress || '';
      if (cfg.schoolLogoUrl) { $('schoolLogo').src = cfg.schoolLogoUrl; $('schoolLogo').classList.remove('hidden'); }
      if (cfg.programmeLogoUrl) { $('progLogo').src = cfg.programmeLogoUrl; $('progLogo').classList.remove('hidden'); }
      if (cfg.principalPhotoUrl) {
        $('principalPhoto').src = cfg.principalPhotoUrl;
        $('principalName').textContent = cfg.principalName || '';
        $('principalTitle').textContent = cfg.principalTitle || '';
        $('principalBox').classList.remove('hidden');
      }
      if (cfg.session) { $('sessionPill').textContent = cfg.session; $('sessionPill').classList.remove('hidden'); }
      if (!cfg.registrationOpen) alertBox('globalAlert', 'warn', 'Registration is closed at the moment. Please contact the programme office.');

      const L = cfg.lists || {};
      $('lgaName').textContent = cfg.lgaName || '';
      if (cfg.lgaWards) {
        // Statewide: LGA first, then only that LGA's wards
        $('lgaWrap').classList.add('hidden');
        $('lgaBox').classList.remove('hidden');
        $('lga').required = true;
        fillSelect($('lga'), Object.keys(cfg.lgaWards).sort());
        fillSelect($('ward'), []);
      } else {
        fillSelect($('ward'), Object.keys(cfg.wardsPu || {}).sort());
      }
      fillSelect($('gender'), L.Gender);
      fillSelect($('occupation'), L.Occupation);
      fillSelect($('idType'), cfg.idTypes);
    } catch (err) {
      alertBox('globalAlert', 'error', err.message);
      $('cardBtn').disabled = true;
    }
  }

  /* LGA -> its wards (statewide portals only) */
  $('lga').addEventListener('change', function () {
    const wards = (state.cfg && state.cfg.lgaWards && state.cfg.lgaWards[this.value]) || [];
    fillSelect($('ward'), wards);
    $('ward').dispatchEvent(new Event('change'));
  });

  /* Ward -> its Polling Units. The option VALUE is the INEC PU code,
     because some PU names repeat inside a ward. */
  $('ward').addEventListener('change', function () {
    const pus = (state.cfg && state.cfg.wardsPu[this.value]) || [];
    const sel = $('puCode');
    sel.innerHTML = '';
    sel.appendChild(el('option', { value: '', text: pus.length ? '-- Choose Polling Unit --' : 'Choose ward first' }));
    pus.forEach(function (p) { sel.appendChild(el('option', { value: p[0], text: p[0] + ' · ' + p[1] })); });
  });

  $('idType').addEventListener('change', function () {
    const nin = this.value === 'NIN';
    $('idNumber').value = '';
    $('idNumber').setAttribute('inputmode', nin ? 'numeric' : 'text');
    $('idHint').textContent = !this.value ? 'Choose ID type first.' :
      nin ? '11 digits, as on your NIN slip.' : '19 letters/numbers (VIN) on the voter card.';
  });

  /* ---------- 3. Card check ---------- */
  $('cardForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    alertBox('cardAlert');
    const dsn = $('dsn').value.replace(/\s+/g, '');
    const pin = $('pin').value.replace(/\s+/g, '');
    if (!/^\d{6,12}$/.test(dsn) || !/^\d{4,12}$/.test(pin)) {
      alertBox('cardAlert', 'error', 'DSN and PIN must be numbers only, as printed on the card.');
      return;
    }
    const btn = $('cardBtn');
    busy(btn, true, 'Checking card...');
    try {
      const res = await api('verifyCard', { dsn: dsn, pin: pin });
      $('pin').value = '';
      state.token = res.token;
      state.dsn = res.dsn;
      state.expiresAt = Date.now() + res.minutes * 60000;
      $('formDsn').textContent = res.dsn;
      startTimer();
      show('viewForm');
    } catch (err) {
      alertBox('cardAlert', 'error', err.message);
    } finally {
      busy(btn, false);
    }
  });

  function startTimer() {
    clearInterval(state.timerId);
    state.timerId = setInterval(function () {
      const left = Math.max(0, state.expiresAt - Date.now());
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      $('timer').textContent = 'Time left to submit: ' + m + ':' + String(s).padStart(2, '0');
      if (left <= 0) {
        clearInterval(state.timerId);
        alertBox('formAlert', 'error', 'Time is up. Click Cancel and enter your DSN and PIN again (the card is still unused).');
        $('submitBtn').disabled = true;
      }
    }, 1000);
  }

  /* ---------- 4. Photo: check, shrink to max 600px, preview ---------- */
  $('photo').addEventListener('change', async function () {
    state.photo = null;
    alertBox('formAlert');
    const file = this.files && this.files[0];
    if (!file) return;
    const maxMB = (state.cfg && state.cfg.photoMaxMB) || 2;
    if (['image/jpeg', 'image/png'].indexOf(file.type) === -1) { alertBox('formAlert', 'error', 'Photo must be JPG or PNG.'); this.value = ''; return; }
    // Phone photos are often 3-8 MB, so we accept up to 15 MB here and shrink
    // it in the browser. The server then checks the SHRUNK photo against maxMB.
    if (file.size > 15 * 1024 * 1024) { alertBox('formAlert', 'error', 'Photo file is too large. Choose a smaller one.'); this.value = ''; return; }
    try {
      state.photo = await shrinkImage(file, 600, 0.85);
      if (state.photo.base64.length * 0.75 > maxMB * 1024 * 1024) throw new Error('too big');
      $('photoPreview').src = 'data:image/jpeg;base64,' + state.photo.base64;
    } catch (err) {
      alertBox('formAlert', 'error', 'Could not read this photo. Try another one.');
      this.value = '';
    }
  });

  function shrinkImage(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        const img = new Image();
        img.onerror = reject;
        img.onload = function () {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          const dataUrl = c.toDataURL('image/jpeg', quality);
          resolve({ base64: dataUrl.split(',')[1], mime: 'image/jpeg' });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- 5. Submit registration ---------- */
  $('regForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    alertBox('formAlert');
    const required = ['fullName', 'gender', 'dob', 'occupation', 'gsm', 'address', 'ward', 'puCode', 'idType', 'idNumber'];
    if (state.cfg && state.cfg.lgaWards) required.splice(6, 0, 'lga');
    for (let i = 0; i < required.length; i++) {
      const f = $(required[i]);
      if (!f.value.trim()) {
        const label = document.querySelector('label[for="' + required[i] + '"]');
        alertBox('formAlert', 'error', 'Please fill: ' + (label ? label.firstChild.textContent.trim() : required[i]));
        f.focus();
        return;
      }
    }
    if (!state.photo) { alertBox('formAlert', 'error', 'Please attach a passport photo.'); return; }

    const form = {
      fullName: $('fullName').value, popular: $('popular').value, gender: $('gender').value,
      dob: $('dob').value, occupation: $('occupation').value, box: $('box').value,
      gsm: $('gsm').value, email: $('email').value,
      address: $('address').value, lga: $('lga').value, ward: $('ward').value, puCode: $('puCode').value,
      idType: $('idType').value, idNumber: $('idNumber').value
    };
    if (!(await window.Portal.confirmBox('Submit now? Your card will be marked as USED and cannot be used again.', 'Yes, submit'))) return;

    const btn = $('submitBtn');
    busy(btn, true, 'Submitting...');
    try {
      const res = await api('submitRegistration', { token: state.token, form: form, photo: state.photo });
      clearInterval(state.timerId);
      state.token = null;
      $('regForm').reset();
      $('photoPreview').removeAttribute('src');
      state.photo = null;
      renderSlip(res.slip, 'ok', 'Registration successful. Your card is now used. IMPORTANT: this slip is shown only once. ' +
        'Tap "Send slip to my WhatsApp" or "Print / Save as PDF" NOW.' +
        (res.emailSent ? ' A copy was also sent to your email.' : ''));
    } catch (err) {
      alertBox('formAlert', 'error', err.message);
    } finally {
      busy(btn, false);
    }
  });

  $('cancelBtn').addEventListener('click', function () {
    clearInterval(state.timerId);
    state.token = null;
    $('submitBtn').disabled = false;
    show('viewCard');
  });

  /* ---------- 6. Slip ---------- */
  function renderSlip(slip, type, message) {
    alertBox('slipAlert', type, message);
    const box = $('slipBox');
    box.innerHTML = '';
    const cfg = state.cfg || {};
    if (!slip) {
      box.appendChild(el('p', { text: 'The registration record was not found. Please contact the programme office.' }));
      show('viewSlip');
      return;
    }
    state.slip = slip;
    box.appendChild(buildSlipDoc(slip, cfg));

    const wa = $('waBtn');
    if (cfg.whatsAppNumber) {
      const msg = 'Assalamu alaikum. I have registered for ' + (cfg.schoolName || 'the programme') + '.\nRegistration No: ' + slip.memberId +
        '\nName: ' + slip.fullName + '\nWard: ' + slip.ward + '\nPolling Unit: ' + slip.puName;
      wa.href = 'https://wa.me/' + cfg.whatsAppNumber + '?text=' + encodeURIComponent(msg);
      wa.classList.remove('hidden');
    } else {
      wa.classList.add('hidden');
    }
    show('viewSlip');
  }

  /* Printable slip in the campaign letterhead style (same as the Polling Units
     report): logo left, organisation centre, principal's photo right,
     then title, key-figure boxes, details table with her photo, footer. */
  function letterhead(cfg) {
    return el('div', { class: 'lh' }, [
      el('div', { class: 'lh-logo' }, [cfg.schoolLogoUrl ? el('img', { src: cfg.schoolLogoUrl, alt: 'Logo' }) : null]),
      el('div', { class: 'lh-mid' }, [
        el('div', { class: 'lh-name', text: cfg.letterheadName || cfg.schoolName || '' }),
        cfg.tagline ? el('div', { class: 'lh-tag', text: cfg.tagline }) : null,
        cfg.motto ? el('div', { class: 'lh-motto', text: cfg.motto }) : null
      ]),
      el('div', { class: 'lh-person' }, cfg.principalPhotoUrl ? [
        el('img', { src: cfg.principalPhotoUrl, alt: '' }),
        el('b', { text: cfg.principalName || '' }), el('span', { text: cfg.principalTitle || '' })
      ] : [])
    ]);
  }

  function buildSlipDoc(slip, cfg) {
    const kpi = function (v, l) { return el('div', { class: 'kpi' }, [el('b', { text: v || '-' }), el('span', { text: l })]); };
    const rows = slipRows(slip);
    const table = el('table', { class: 'slip-table' }, [el('tr', {}, [el('th', { text: 'Item' }), el('th', { text: 'Details' })])]
      .concat(rows.map(function (r) { return el('tr', {}, [el('td', { text: r[0] }), el('td', { text: r[1] || '-' })]); })));
    table.appendChild(el('tr', {}, [el('td', { text: 'Status' }),
      el('td', {}, [el('span', { class: 'status-badge ' + (slip.status || '').replace(/\s/g, ''), text: slip.status || 'Registered' })])]));
    return el('div', { class: 'slip' }, [
      letterhead(cfg),
      el('div', { class: 'prog' }, [
        cfg.programmeLogoUrl ? el('img', { src: cfg.programmeLogoUrl, alt: 'Party logo' }) : null,
        el('div', {}, [
          el('div', { class: 'prog-name', text: cfg.schoolName || '' }),
          el('div', { class: 'prog-sub', text: [(cfg.areaLine || ''), slip.session].filter(Boolean).join('  |  ') })
        ])
      ]),
      el('h2', { class: 'slip-h', text: 'Membership Registration Slip' }),
      el('div', { class: 'kpis' }, [kpi(slip.memberId, 'Membership No.'), kpi(slip.ward, 'Ward'), kpi(slip.puCode, 'Polling Unit'), kpi(slip.role || 'Member', 'Role')]),
      el('div', { class: 'slip-body' }, [table,
        el('div', { class: 'slip-side' }, [
          slip.photo ? el('img', { class: 'slip-photo', src: slip.photo, alt: 'Photo' }) : el('div', { class: 'slip-photo' }),
          el('div', { class: 'sign', text: 'Applicant signature / thumbprint' }),
          el('div', { class: 'sign', text: 'Official stamp' })
        ])
      ]),
      el('div', { class: 'slip-note', text: (cfg.slipNote || '') + (cfg.contactPhone ? '  Enquiries: ' + cfg.contactPhone : '') }),
      el('div', { class: 'slip-foot', text: 'Generated ' + slip.submittedOn + '  |  ' + (cfg.letterheadName || cfg.schoolName || '') +
        (cfg.tagline ? ' - ' + cfg.tagline : '') + '  |  Powered by AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)' })
    ]);
  }

  function slipRows(slip) {
    return [
      ['Membership No.', slip.memberId], ['Full name', slip.fullName], ['Popular name', slip.popular],
      ['Gender', slip.gender], ['Date of birth', slip.dob], ['Occupation', slip.occupation], ['Phone', slip.gsm],
      ['LGA / Ward', [slip.lga, slip.ward].filter(Boolean).join(' / ')],
      ['Polling Unit', slip.puCode + ' · ' + slip.puName], ['Box', slip.box],
      [slip.idType || 'ID', slip.idMasked], ['Card DSN', slip.dsn], ['Registered on', slip.submittedOn]
    ];
  }

  /* ---------- 7. Slip as a picture, shared to WhatsApp (free) ----------
     The browser draws the slip on a canvas and hands the PNG to the phone's
     share sheet. The woman picks WhatsApp -> "Message yourself" or family.
     No WhatsApp Business API, no cost, no risk of number ban. */
  function loadImg(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);
      const i = new Image();
      i.onload = function () { resolve(i); };
      i.onerror = function () { resolve(null); };
      i.src = src;
    });
  }

  async function slipPng(slip) {
    const cfg = state.cfg || {};
    const green = '#0F4D2E', red = '#C8102E', grey = '#555';
    const W = 1240, rows = slipRows(slip).concat([['Status', slip.status || 'Registered']]);
    const H = 660 + rows.length * 50 + 200;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'top';
    // letterhead
    const logo = await loadImg(cfg.schoolLogoUrl), person = await loadImg(cfg.principalPhotoUrl);
    if (logo) g.drawImage(logo, 50, 40, 190, 197);
    if (person) drawCover(g, person, W - 200, 30, 150, 220);
    g.textAlign = 'center';
    g.fillStyle = green; fitText(g, cfg.letterheadName || cfg.schoolName || '', W / 2, 90, W - 560, 42, 24);
    g.fillStyle = red; g.font = 'italic 25px Arial'; g.fillText(cfg.tagline || '', W / 2, 148);
    g.fillStyle = grey; g.font = '22px Arial'; g.fillText(cfg.motto || '', W / 2, 188);
    g.fillStyle = '#222'; g.font = 'bold 17px Arial'; g.fillText(cfg.principalName || '', W - 125, 258);
    g.font = '16px Arial'; wrapCenter(g, cfg.principalTitle || '', W - 125, 280, 210, 19);
    g.textAlign = 'left';
    // programme band: party logo + programme title
    g.fillStyle = '#F2F7F3'; g.fillRect(50, 330, W - 100, 118);
    g.fillStyle = green; g.fillRect(50, 330, 8, 118); g.fillStyle = red; g.fillRect(W - 58, 330, 8, 118);
    const plogo = await loadImg(cfg.programmeLogoUrl);
    let px0 = 80;
    if (plogo) { g.drawImage(plogo, 80, 336, 89, 106); px0 = 195; }
    g.fillStyle = green; fitText(g, (cfg.schoolName || '').toUpperCase(), px0, 356, W - px0 - 90, 40, 22);
    g.fillStyle = grey; g.font = '20px Arial';
    g.fillText([(cfg.areaLine || ''), slip.session].filter(Boolean).join('  |  '), px0, 408);
    // title
    g.fillStyle = '#111'; g.font = 'bold 30px Arial'; g.fillText('Membership Registration Slip', 50, 470);
    g.translate(0, 100);
    // key boxes
    const k = [[slip.memberId, 'Membership No.'], [slip.ward, 'Ward'], [slip.puCode, 'Polling Unit'], [slip.role || 'Member', 'Role']];
    const bw = (W - 100) / 4;
    g.strokeStyle = '#cfd8d2'; g.lineWidth = 2; g.strokeRect(50, 412, W - 100, 92);
    k.forEach(function (x, i) {
      if (i) { g.beginPath(); g.moveTo(50 + i * bw, 412); g.lineTo(50 + i * bw, 504); g.stroke(); }
      g.fillStyle = '#111'; fitText(g, String(x[0] || '-'), 64 + i * bw, 424, bw - 28, 30, 16);
      g.fillStyle = grey; g.font = '18px Arial'; g.fillText(x[1], 64 + i * bw, 468);
    });
    // details table
    const photo = await loadImg(slip.photo);
    const tableW = W - 100 - 230;
    let y = 530;
    g.fillStyle = green; g.fillRect(50, y, tableW, 2);
    rows.forEach(function (r, i) {
      y += 6;
      g.fillStyle = i % 2 ? '#fff' : '#f3f7f4'; g.fillRect(50, y, tableW, 44);
      g.fillStyle = grey; g.font = '20px Arial'; g.fillText(r[0], 62, y + 11);
      g.fillStyle = '#111'; fitText(g, String(r[1] || '-'), 300, y + 11, tableW - 262, 20, 13);
      y += 44;
    });
    const px = W - 50 - 200;
    g.strokeStyle = green; g.lineWidth = 3; g.strokeRect(px, 536, 200, 245);
    if (photo) drawCover(g, photo, px + 3, 539, 194, 239);
    g.fillStyle = grey; g.font = '17px Arial';
    [['Applicant signature', 850], ['Official stamp', 960]].forEach(function (s2) {
      if (s2[1] < y) { g.fillRect(px, s2[1], 200, 1); g.fillText(s2[0], px, s2[1] + 8); }
    });
    g.fillStyle = '#333'; g.font = '19px Arial';
    wrapText(g, (cfg.slipNote || '') + (cfg.contactPhone ? '  Enquiries: ' + cfg.contactPhone : ''), 50, y + 26, W - 100, 24, 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#cfd8d2'; g.fillRect(50, H - 62, W - 100, 2);
    g.fillStyle = grey; g.font = '16px Arial';
    fitText(g, 'Generated ' + slip.submittedOn + '  |  ' + (cfg.letterheadName || '') + (cfg.tagline ? ' - ' + cfg.tagline : '') +
      '  |  Powered by AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)', 50, H - 46, W - 100, 16, 11, '');
    return new Promise(function (resolve) { c.toBlob(resolve, 'image/png'); });
  }

  /* Draw an image to fill a box without stretching (crop, keep the face: upper part). */
  function drawCover(g, img, x, y, w, h) {
    const r = Math.max(w / img.width, h / img.height);
    const sw = w / r, sh = h / r;
    const sx = (img.width - sw) / 2, sy = Math.max(0, (img.height - sh) * 0.25);
    g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  function wrapCenter(g, text, x, y, maxW, lineH) {
    const words = String(text).split(' '); let line = '', n = 0;
    words.forEach(function (w) {
      const t = line ? line + ' ' + w : w;
      if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y + n++ * lineH); line = w; } else line = t;
    });
    if (line) g.fillText(line, x, y + n * lineH);
  }

  /* Writes text over up to maxLines lines; returns the number of lines used. */
  function wrapText(g, text, x, y, maxW, lineH, maxLines) {
    const words = String(text).split(' ');
    let line = '', n = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (g.measureText(test).width > maxW && line) {
        g.fillText(line, x, y + n * lineH); n++; line = words[i];
        if (n >= maxLines) return n;
      } else line = test;
    }
    if (line && n < maxLines) { g.fillText(line, x, y + n * lineH); n++; }
    return n;
  }

  /* One line: shrink the font until the whole value fits (long PU names). */
  function fitText(g, text, x, y, maxW, size, minSize, weight) {
    const wt = weight === undefined ? 'bold ' : weight;
    let px = size;
    do { g.font = wt + px + 'px Arial'; px--; } while (g.measureText(text).width > maxW && px >= minSize);
    g.fillText(text, x, y + (size - px - 1) / 2);
  }

  $('waSlipBtn').addEventListener('click', async function () {
    if (!state.slip) return;
    const btn = this;
    busy(btn, true, 'Preparing slip...');
    try {
      const blob = await slipPng(state.slip);
      const name = 'Slip-' + state.slip.memberId + '.png';
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Registration slip', text: 'My registration slip: ' + state.slip.memberId });
      } else {
        showSlipPicture(blob, name);
      }
    } catch (err) {
      if (err && err.name !== 'AbortError') alertBox('slipAlert', 'warn', 'Could not open WhatsApp sharing on this device. Use Print / Save as PDF instead.');
    } finally { busy(btn, false); }
  });

  /* Fallback for computers and old phones: show the picture to download. */
  function showSlipPicture(blob, name) {
    const url = URL.createObjectURL(blob);
    const close = function () { wrap.remove(); URL.revokeObjectURL(url); };
    const wrap = el('div', { class: 'modal' }, [
      el('div', { class: 'modal-box' }, [
        el('p', { text: 'Download this picture, then send it to yourself on WhatsApp.' }),
        el('img', { src: url, alt: 'Slip', class: 'slip-picture' }),
        el('div', { class: 'btn-row' }, [
          el('a', { class: 'btn', href: url, download: name, text: 'Download picture' }),
          el('a', { class: 'btn whatsapp', href: 'https://wa.me/', target: '_blank', rel: 'noopener', text: 'Open WhatsApp' }),
          el('button', { class: 'btn secondary', type: 'button', text: 'Close', onclick: close })
        ])
      ])
    ]);
    document.body.appendChild(wrap);
  }

  $('printBtn').addEventListener('click', function () { window.print(); });
  $('againBtn').addEventListener('click', function () {
    state.slip = null;
    $('slipBox').innerHTML = '';
    $('dsn').value = '';
    show('viewCard');
  });

  init();
})();
