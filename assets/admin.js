/* =====================================================================
 * ADMIN PAGE LOGIC
 * Login: email -> one-time code by email -> admin token (kept in
 * sessionStorage, so it is forgotten when the browser tab is closed).
 * ===================================================================== */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const api = window.Portal.api;
  const el = window.Portal.el;
  const KEY = 'ssgm_admin_token';   // own key per portal (other portals share this GitHub domain)
  const list = { page: 1, pages: 1 };

  function token() { try { return sessionStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch (e) {} }

  function alertBox(id, type, msg) {
    const b = $(id);
    if (!msg) { b.classList.add('hidden'); return; }
    b.className = 'alert ' + type;
    b.textContent = msg;
  }

  /** Calls an admin action; if the session expired, go back to login. */
  async function adminApi(action, payload) {
    try {
      return await api(action, Object.assign({ token: token() }, payload || {}));
    } catch (err) {
      if (err.message === 'ADMIN_SESSION_EXPIRED') {
        setToken('');
        showLogin('Your admin session has expired. Please log in again.');
        throw new Error('Session expired');
      }
      throw err;
    }
  }

  function showLogin(msg) {
    $('viewDash').classList.add('hidden');
    $('viewLogin').classList.remove('hidden');
    $('emailForm').classList.remove('hidden');
    $('codeForm').classList.add('hidden');
    alertBox('loginAlert', msg ? 'warn' : '', msg);
  }

  /* ---------- 1. Login ---------- */
  $('emailForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = $('sendCodeBtn');
    btn.disabled = true;
    try {
      const res = await api('adminRequestCode', { email: $('adminEmail').value });
      alertBox('loginAlert', 'ok', res.message);
      $('emailForm').classList.add('hidden');
      $('codeForm').classList.remove('hidden');
      $('adminCode').focus();
    } catch (err) {
      alertBox('loginAlert', 'error', err.message);
    } finally { btn.disabled = false; }
  });

  $('codeForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = $('verifyBtn');
    btn.disabled = true;
    try {
      const res = await api('adminVerifyCode', { email: $('adminEmail').value, code: $('adminCode').value });
      setToken(res.token);
      $('adminCode').value = '';
      await loadDashboard();
    } catch (err) {
      alertBox('loginAlert', 'error', err.message);
    } finally { btn.disabled = false; }
  });

  $('backBtn').addEventListener('click', function () { showLogin(''); });

  $('logoutBtn').addEventListener('click', async function () {
    try { await api('adminLogout', { token: token() }); } catch (e) {}
    setToken('');
    showLogin('You have logged out.');
  });

  /* ---------- 2. Dashboard ---------- */
  function stat(n, label, cls) {
    return el('div', { class: 'stat ' + (cls || '') }, [el('div', { class: 'n', text: String(n) }), el('div', { class: 'l', text: label })]);
  }
  function table(id, headers, rows) {
    const t = $(id);
    t.innerHTML = '';
    t.appendChild(el('tr', {}, headers.map(function (h) { return el('th', { text: h }); })));
    if (!rows.length) { t.appendChild(el('tr', {}, [el('td', { colspan: String(headers.length), text: 'No records' })])); return; }
    rows.forEach(function (r) { t.appendChild(el('tr', {}, r.map(function (c) { return el('td', {}, [c instanceof Node ? c : document.createTextNode(c == null ? '' : String(c))]); }))); });
  }

  async function loadDashboard() {
    const d = await adminApi('adminDashboard');
    $('viewLogin').classList.add('hidden');
    $('viewDash').classList.remove('hidden');
    $('adminWho').textContent = 'Logged in as ' + d.admin;

    const c = d.cards;
    const cs = $('cardStats');
    cs.innerHTML = '';
    [stat(c.total, 'Total cards'), stat(c.Unused || 0, 'Unused', 'gold'), stat(c.Used || 0, 'Used'),
     stat(c.Blocked || 0, 'Blocked', 'red'), stat(c.locked || 0, 'Locked now', 'red')].forEach(function (x) { cs.appendChild(x); });

    const r = d.registrations;
    const rs = $('regStats');
    rs.innerHTML = '';
    rs.appendChild(stat(r.total, 'Members'));
    rs.appendChild(stat(r.today, 'Today', 'gold'));
    Object.keys(r.byStatus).forEach(function (k) { rs.appendChild(stat(r.byStatus[k], k)); });

    const fb = $('fBatch');
    const current = fb.value;
    fb.innerHTML = '';
    fb.appendChild(el('option', { value: '', text: 'All' }));
    Object.keys(d.batches).forEach(function (b) {
      const x = d.batches[b];
      fb.appendChild(el('option', { value: b, text: b + ' (' + (x.Unused || 0) + ' unused / ' + x.total + ')' }));
    });
    fb.value = current;

    table('recentTable', ['Membership No.', 'Name', 'Ward', 'Occupation', 'Status', 'DSN', 'Registered'],
      d.recent.map(function (x) { return [x.memberId, x.fullName, x.ward, x.area, x.status, x.dsn, x.submittedOn]; }));
    table('wardTable', ['Ward', 'Members'],
      Object.keys(r.byWard).sort().map(function (k) { return [k, r.byWard[k]]; }));
    table('areaTable', ['Occupation', 'Members'],
      Object.keys(r.byArea).sort().map(function (k) { return [k, r.byArea[k]]; }));
    table('failTable', ['Time', 'DSN', 'Result'],
      d.recentFailures.map(function (x) { return [x.time, x.dsn, x.result]; }));
    if (window.Analysis) window.Analysis.load();
    if (window.IdCards) window.IdCards.load();
    // e-PIN printing is only for the emails in M-Settings > PinAdminEmails.
    // The server sends canPrintPins:false for other admins and also refuses adminPinPrint for them.
    const canPrint = d.canPrintPins !== false;
    $('pcCard').classList.toggle('hidden', !canPrint);
    if (canPrint && window.PinCards) window.PinCards.load();
  }

  $('refreshBtn').addEventListener('click', function () { loadDashboard().catch(function () {}); });

  // Hand the logged-in API caller to the analysis section (assets/analysis.js)
  window.Portal.adminApi = adminApi;

  /* ---------- 3. Find a card + actions ---------- */
  $('findForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    alertBox('findAlert');
    $('findResult').innerHTML = '';
    try { renderCard(await adminApi('adminFindCard', { dsn: $('findDsn').value.trim() })); }
    catch (err) { alertBox('findAlert', 'error', err.message); }
  });

  function actionBtn(label, action, dsn, cls) {
    return el('button', {
      class: 'btn small ' + (cls || ''), type: 'button', text: label,
      onclick: async function () {
        if (!(await window.Portal.confirmBox(label + ' card ' + dsn + '?', label))) return;
        try {
          renderCard(await adminApi('adminSetCardStatus', { dsn: dsn, action: action }));
          alertBox('findAlert', 'ok', label + ' done.');
        } catch (err) { alertBox('findAlert', 'error', err.message); }
      }
    });
  }

  function renderCard(c) {
    const box = $('findResult');
    box.innerHTML = '';
    const rows = [['DSN', c.dsn], ['PIN (masked)', c.pinMasked], ['Status', c.status], ['Batch', c.batch],
      ['Used on', c.usedOn], ['Application code', c.appCode], ['Applicant', c.applicantName],
      ['Failed tries', c.failedTries], ['Locked until', c.lockedUntil || '-']];
    if (c.slip) rows.push(['Membership No.', c.slip.memberId], ['Ward / PU', c.slip.ward + ' / ' + c.slip.puCode + ' · ' + c.slip.puName],
      ['Occupation', c.slip.occupation], ['Gender', c.slip.gender], ['Role', c.slip.role], [c.slip.idType || 'ID', c.slip.idMasked], ['Phone', c.slip.gsm], ['Status', c.slip.status]);
    const t = el('table', { class: 'data' }, rows.map(function (r) { return el('tr', {}, [el('td', { text: r[0] }), el('td', { text: String(r[1] == null || r[1] === '' ? '-' : r[1]) })]); }));
    box.appendChild(el('div', { class: 'table-wrap' }, [t]));
    const btns = el('div', { class: 'btn-row' });
    if (c.status === 'Unused') btns.appendChild(actionBtn('Block', 'block', c.dsn, 'danger'));
    if (c.status === 'Blocked') btns.appendChild(actionBtn('Unblock', 'unblock', c.dsn));
    if (c.lockedUntil || c.failedTries) btns.appendChild(actionBtn('Unlock', 'unlock', c.dsn, 'gold'));
    box.appendChild(btns);
  }

  /* ---------- 4. Card list with paging ---------- */
  async function loadList() {
    try {
      const res = await adminApi('adminListCards', { status: $('fStatus').value, batch: $('fBatch').value, page: list.page, pageSize: 50 });
      list.pages = res.pages;
      $('pageInfo').textContent = 'Page ' + res.page + ' of ' + res.pages + ' (' + res.total + ' cards)';
      table('cardTable', ['DSN', 'Status', 'Batch', 'Used on', 'App code', 'Applicant'],
        res.rows.map(function (x) { return [x.dsn, x.status, x.batch, x.usedOn, x.appCode, x.applicantName]; }));
    } catch (err) {
      $('pageInfo').textContent = err.message;
    }
  }
  $('listBtn').addEventListener('click', function () { list.page = 1; loadList(); });
  $('prevBtn').addEventListener('click', function () { if (list.page > 1) { list.page--; loadList(); } });
  $('nextBtn').addEventListener('click', function () { if (list.page < list.pages) { list.page++; loadList(); } });

  /* ---------- Start ---------- */
  window.Portal.applyTheme();
  if (token()) loadDashboard().catch(function (err) { if (err.message !== 'Session expired') showLogin(err.message); });
})();
