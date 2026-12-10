/* =====================================================================
 * SITUATION ROOM — PU representative page (situation.html)
 * 1 login (member DSN + PIN)  2 result form  3 receipt
 * The result is saved on the phone FIRST (localStorage "srOutbox"), then
 * sent. If the network fails it keeps retrying until the server confirms.
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const api = window.Portal.api, el = window.Portal.el;
  const S = { token: null, pu: null, our: 'APC', parties: [], photo: null, gps: null, mode: 'Live', timer: null };
  const BOX = 'srOutbox';

  window.Portal.applyTheme();

  /* ---------- small helpers ---------- */
  function show(id) { ['vLogin', 'vForm', 'vDone'].forEach(function (v) { $(v).classList.toggle('hidden', v !== id); }); window.scrollTo(0, 0); }
  function alertBox(id, kind, text) { const b = $(id); if (!text) { b.className = 'alert hidden'; return; } b.className = 'alert ' + kind; b.textContent = text; }
  function busy(btn, on, label) { btn.disabled = on; if (on) { btn.dataset.t = btn.textContent; btn.textContent = label; } else if (btn.dataset.t) btn.textContent = btn.dataset.t; }
  function store(v) { try { if (v) localStorage.setItem(BOX, JSON.stringify(v)); else localStorage.removeItem(BOX); } catch (e) {} }
  function stored() { try { return JSON.parse(localStorage.getItem(BOX) || 'null'); } catch (e) { return null; } }
  const retriable = function (m) { return /BUSY|reach the server|taking too long|Server error|Unexpected reply/i.test(m || ''); };
  const fmt = function (n) { return Number(n || 0).toLocaleString('en-NG'); };

  /* ---------- 1. Login ---------- */
  $('fLogin').addEventListener('submit', async function (e) {
    e.preventDefault(); alertBox('lAlert');
    const btn = $('lBtn'); busy(btn, true, 'Checking card...');
    try {
      const d = await api('srLogin', { dsn: $('dsn').value, pin: $('pin').value });
      $('pin').value = '';
      S.token = d.token; S.pu = d.pu; S.our = d.ourParty; S.parties = d.parties; S.mode = d.mode;
      $('srTitle').textContent = d.title;
      $('srMode').textContent = d.mode === 'Drill' ? 'DRILL (practice)' : 'LIVE';
      $('srMode').classList.remove('hidden');
      const box = stored();
      if (d.done) { store(null); receipt(d.done, true); return; }
      if (box && box.code === d.pu.code) { sendOutbox(); return; }   // a saved result is waiting: send it now
      openForm();
    } catch (err) { alertBox('lAlert', 'error', err.message); }
    finally { busy(btn, false); }
  });

  /* ---------- 2. Form ---------- */
  function openForm() {
    $('fRes').reset(); S.photo = null; S.gps = null;
    $('photoPrev').classList.add('hidden'); $('gpsTxt').textContent = 'Not captured yet.'; alertBox('fAlert');
    $('puBox').innerHTML = '';
    $('puBox').appendChild(el('div', {}, [
      el('b', { text: S.pu.rep }), ' · ' + S.pu.memberNo, el('br'),
      'PU ', el('b', { text: S.pu.code }), ' · ' + S.pu.name, el('br'),
      S.pu.ward + ' Ward, ' + S.pu.lga + ' LGA']));
    Array.prototype.forEach.call(document.querySelectorAll('.ourp'), function (s) { s.textContent = S.our; });
    const rows = $('pRows'); rows.innerHTML = '';
    ['1st', '2nd', '3rd'].forEach(function (w, i) {
      const sel = el('select', { id: 'pp' + i }, [el('option', { value: '', text: 'Choose party' })].concat(S.parties.map(function (p) { return el('option', { value: p, text: p }); })));
      rows.appendChild(el('div', { class: 'grid' }, [
        el('div', {}, [el('label', { for: 'pp' + i, text: w + ' highest party' }), sel]),
        el('div', {}, [el('label', { for: 'pv' + i, text: 'Votes' }), el('input', { id: 'pv' + i, inputmode: 'numeric', maxlength: '6' })])]));
    });
    rows.addEventListener('input', syncOur); rows.addEventListener('change', syncOur);
    syncOur();
    show('vForm');
  }

  /** APC in the top three: "our votes" copies that line and cannot be typed. Otherwise the rep types it. */
  function syncOur() {
    const o = $('our'), hint = $('ourHint');
    let i = -1;
    for (let k = 0; k < 3; k++) if ($('pp' + k) && $('pp' + k).value === S.our) i = k;
    if (i > -1) {
      o.value = $('pv' + i).value; o.readOnly = true; o.dataset.auto = '1';
      hint.textContent = 'Filled automatically from the ' + S.our + ' line (' + ['1st', '2nd', '3rd'][i] + ').';
    } else {
      if (o.dataset.auto) { o.value = ''; delete o.dataset.auto; }
      o.readOnly = false;
      const any = [0, 1, 2].some(function (k) { return $('pp' + k) && $('pp' + k).value; });
      hint.textContent = any ? S.our + ' is not in the top three: type ' + S.our + '\'s votes from the sheet.'
        : 'Fills in by itself when you choose ' + S.our + ' above. Type it only if ' + S.our + ' is not in the top three.';
    }
  }

  $('photo').addEventListener('change', async function () {
    const f = this.files[0]; S.photo = null; if (!f) return;
    try {
      S.photo = await shrink(f, 1200, 0.72);
      $('photoPrev').src = 'data:image/jpeg;base64,' + S.photo.base64; $('photoPrev').classList.remove('hidden');
    } catch (e) { alertBox('fAlert', 'error', 'Could not read this photo. Take it again.'); }
  });
  function shrink(file, max, q) {
    return new Promise(function (res, rej) {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res({ base64: c.toDataURL('image/jpeg', q).split(',')[1] });
      };
      img.onerror = rej; img.src = url;
    });
  }

  $('gpsBtn').addEventListener('click', function () {
    if (!navigator.geolocation) { $('gpsTxt').textContent = 'This phone cannot give a location. You can still submit.'; return; }
    $('gpsTxt').textContent = 'Getting location...';
    navigator.geolocation.getCurrentPosition(function (p) {
      S.gps = [Number(p.coords.latitude.toFixed(5)), Number(p.coords.longitude.toFixed(5))];
      $('gpsTxt').textContent = S.gps.join(', ') + ' (±' + Math.round(p.coords.accuracy) + ' m)';
    }, function () { $('gpsTxt').textContent = 'Location not allowed or not found. Turn on location and try again, or submit without it.'; },
    { enableHighAccuracy: true, timeout: 15000 });
  });

  function readForm() {
    return { acc: $('acc').value.trim(), cast: $('cast').value.trim(), rej: $('rej').value.trim(), our: $('our').value.trim(),
      p: [0, 1, 2].map(function (i) { return [$('pp' + i).value, $('pv' + i).value.trim()]; }) };
  }

  /** Same rules as srClean_ on the server, so the rep sees mistakes before sending. */
  function check(f) {
    const num = function (s) { return /^\d{1,6}$/.test(s) ? Number(s) : NaN; };
    const v = { acc: num(f.acc), cast: num(f.cast), rej: num(f.rej), our: num(f.our), p: f.p.map(function (x) { return [x[0], num(x[1])]; }) };
    const labels = { acc: 'accredited voters', cast: 'votes cast', rej: 'rejected votes', our: 'our votes' };
    for (const k in labels) if (isNaN(v[k])) return { err: 'Type a whole number for ' + labels[k] + '.' };
    for (let i = 0; i < 3; i++) { if (!v.p[i][0]) return { err: 'Choose party ' + (i + 1) + '.' }; if (isNaN(v.p[i][1])) return { err: 'Type votes for party ' + (i + 1) + '.' }; }
    if (new Set(v.p.map(function (x) { return x[0]; })).size < 3) return { err: 'The three parties must be different.' };
    if (v.p[0][1] < v.p[1][1] || v.p[1][1] < v.p[2][1]) return { err: 'Enter parties from highest to lowest votes.' };
    if (v.rej > v.cast) return { err: 'Rejected votes cannot be more than votes cast.' };
    const valid = v.cast - v.rej, sum = v.p[0][1] + v.p[1][1] + v.p[2][1];
    if (sum > valid) return { err: 'The top three add up to ' + fmt(sum) + ', more than the ' + fmt(valid) + ' valid votes (cast minus rejected).' };
    const line = v.p.filter(function (x) { return x[0] === S.our; })[0];
    if (line && line[1] !== v.our) return { err: S.our + ' is in your top three with ' + fmt(line[1]) + ' votes, so "our votes" must also be ' + fmt(line[1]) + '.' };
    if (!line && v.our > v.p[2][1]) return { err: S.our + ' has more votes than the 3rd party, so ' + S.our + ' must be in the top three.' };
    if (!S.photo) return { err: 'Attach the photo of the signed result sheet.' };
    return { v: v, warn: v.cast > v.acc ? 'Votes cast are more than accredited voters (over-voting). Submit only if the sheet really shows this; it will be flagged.' : '' };
  }

  $('fRes').addEventListener('submit', async function (e) {
    e.preventDefault(); alertBox('fAlert');
    const f = readForm(), k = check(f);
    if (k.err) { alertBox('fAlert', 'error', k.err); return; }
    const v = k.v;
    const ok = await window.Portal.confirmBox('Send result for PU ' + S.pu.code + '?\n' +
      'Accredited ' + fmt(v.acc) + ' · Cast ' + fmt(v.cast) + ' · Rejected ' + fmt(v.rej) + '\n' +
      v.p.map(function (x) { return x[0] + ' ' + fmt(x[1]); }).join(' · ') + ' · Our votes ' + fmt(v.our) +
      (k.warn ? '\n' + k.warn : '') + '\nOnce sent it is locked.', 'Yes, send result');
    if (!ok) return;
    // Save on the phone first, with a one-time id so a repeated send can never create a second row.
    store({ code: S.pu.code, form: f, photo: S.photo, gps: S.gps, clientId: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), tries: 0 });
    sendOutbox();
  });

  /* ---------- 3. Send (with automatic retries) ---------- */
  async function sendOutbox() {
    clearTimeout(S.timer);
    const box = stored(); if (!box) return;
    show('vDone'); waitView(box);
    try {
      const d = await api('srSubmit', { token: S.token, form: box.form, photo: box.photo, gps: box.gps, clientId: box.clientId });
      store(null); $('srQueue').classList.add('hidden');
      receipt(d.result, d.already);
    } catch (err) {
      if (err.message === 'SR_SESSION_EXPIRED' || !S.token) {
        S.token = null; show('vLogin');
        alertBox('lAlert', 'warn', 'Your login expired. Log in again: your saved result will be sent automatically.');
        return;
      }
      if (retriable(err.message)) {
        box.tries++; store(box);
        const wait = Math.min(60, 5 * box.tries);
        waitView(box, 'Network problem. Trying again in ' + wait + ' seconds (attempt ' + box.tries + ').');
        S.timer = setTimeout(sendOutbox, wait * 1000);
        return;
      }
      // A rule the server refused: put the figures back in the form to fix.
      store(null); openForm(); fill(box); alertBox('fAlert', 'error', err.message);
    }
  }
  function fill(box) {
    ['acc', 'cast', 'rej', 'our'].forEach(function (k) { $(k).value = box.form[k]; });
    box.form.p.forEach(function (x, i) { $('pp' + i).value = x[0]; $('pv' + i).value = x[1]; });
    S.photo = box.photo; S.gps = box.gps; syncOur();
    if (S.photo) { $('photoPrev').src = 'data:image/jpeg;base64,' + S.photo.base64; $('photoPrev').classList.remove('hidden'); }
  }
  function waitView(box, line) {
    const d = $('vDone'); d.innerHTML = '';
    d.appendChild(el('h2', { text: 'Sending result for PU ' + box.code + '...' }));
    d.appendChild(el('p', { class: 'hint', text: line || 'Please wait.' }));
    d.appendChild(el('p', { text: 'Do not close this page. Your result is saved on this phone and will be sent as soon as the network allows.' }));
  }
  function receipt(r, already) {
    show('vDone');
    const d = $('vDone'); d.innerHTML = '';
    d.appendChild(el('div', { class: 'sr-receipt' }, [
      el('div', { class: already ? 'sr-warn' : 'sr-ok', text: already ? 'This PU has already sent its result' : 'Result received by the Situation Room' }),
      el('div', { class: 'sr-no', text: r.rcpt }),
      el('div', { class: 'hint', text: 'Receipt number · ' + (r.t || '') + ' · ' + (r.mode || S.mode) + ' mode' })]));
    d.appendChild(el('p', { text: 'PU ' + r.c + ': ' + S.our + ' ' + fmt(r.our) + ' of ' + fmt(r.cast) + ' votes cast. Locked. To correct a mistake, call the Situation Room and give this receipt number.' }));
    d.appendChild(el('div', { class: 'btn-row' }, [el('button', { class: 'btn secondary', type: 'button', text: 'Log out', onclick: logout })]));
  }
  function logout() { S.token = null; S.pu = null; clearTimeout(S.timer); show('vLogin'); }
  $('outBtn').addEventListener('click', logout);

  // On opening the page: warn if a result is still waiting on this phone.
  const waiting = stored();
  if (waiting) {
    const q = $('srQueue'); q.classList.remove('hidden');
    q.textContent = 'A result for PU ' + waiting.code + ' is saved on this phone but not yet sent. Log in to send it.';
  }
})();
