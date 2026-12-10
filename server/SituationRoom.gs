/* =====================================================================
 * SITUATION ROOM — election-day results from polling-unit representatives
 * SSG Gombe · AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)
 *
 * Paste this whole file into the SSG Apps Script project as a NEW file
 * called SituationRoom.gs, then add ONE line to doPost (see BUILD GUIDE
 * step 5). It only reads the existing tabs; it writes to its own tabs
 * SR-Results and SR-Log, and to one Drive folder for sheet photos.
 *
 * Actions (all names start with "sr"):
 *   srLogin        rep logs in with his membership DSN + PIN
 *   srSubmit       rep sends his PU result + photo + GPS (once)
 *   srAdminData    dashboard data for any admin
 *   srAdminPhoto   one result-sheet photo (photos stay private in Drive)
 *   srAdminConfirm any admin marks "confirmed by phone"
 *   srAdminCorrect Super Admin corrects figures (reason required, logged)
 *
 * doPost hook (one line, right after "const body = JSON.parse(raw);"):
 *   if (/^sr[A-Z]/.test(String(body.action || ''))) return srHandle_(String(body.action), body.payload || {});
 * ===================================================================== */

const SR = {
  RESULTS: 'SR-Results', LOG: 'SR-Log',
  MEMBERS: 'Members', PUS: 'Polling Units', AUTH: 'M-Authentication', SETTINGS: 'M-Settings', LISTS: 'M-Lists',
  RES_HEAD: ['Receipt', 'Mode', 'PU Code', 'Ward', 'LGA', 'Member No', 'Rep Name', 'Accredited', 'Votes Cast', 'Rejected',
    'Party 1', 'Votes 1', 'Party 2', 'Votes 2', 'Party 3', 'Votes 3', 'Our Votes', 'Photo Id', 'Lat', 'Lng',
    'Submitted At', 'Client Id', 'Flags', 'Corrected', 'Confirmed By', 'Confirmed At'],
  LOG_HEAD: ['Time', 'Admin', 'PU Code', 'Mode', 'Action', 'Change', 'Reason'],
  TOKEN_SECONDS: 6 * 3600,         // CacheService maximum is 6 hours
  LOCK_SECONDS: 1800
};

/* ---------- 1. Entry point: called from doPost ---------- */
function srHandle_(action, payload) {
  let out;
  try {
    const fn = {
      srLogin: srLogin_, srSubmit: srSubmit_, srAdminData: srAdminData_,
      srAdminPhoto: srAdminPhoto_, srAdminConfirm: srAdminConfirm_, srAdminCorrect: srAdminCorrect_
    }[action];
    if (!fn) throw new Error('Unknown action.');
    out = { ok: true, data: fn(payload || {}) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 2. Small helpers ---------- */
/* This file lives in the standalone "SSG Membership API" project, so it reaches the
 * SSG Gombe sheet through the project's own ss_() and getSettings_() helpers. */
function srSettings_() { return getSettings_(); }
function srMode_(cfg) { return String(cfg.SR_ElectionMode || 'Live').trim().toLowerCase() === 'drill' ? 'Drill' : 'Live'; }
function srOur_(cfg) { return String(cfg.SR_OurParty || 'APC').trim().toUpperCase(); }
function srDigits_(x) { return String(x == null ? '' : x).replace(/\D/g, '').replace(/^0+/, ''); }
/** Text typed by people must never start a formula in the sheet ("=", "+", "-", "@"). */
function srSafe_(s) { s = String(s == null ? '' : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function srNow_() { return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'); }

/** Reads a tab by its header names. find() returns a row index (0-based in rows) or -1. */
function srTable_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab: ' + name);
  const v = sh.getDataRange().getValues();
  const head = v[0].map(function (h) { return String(h).trim(); });
  const rows = v.slice(1);
  const col = function (h) { const i = head.indexOf(h); if (i < 0) throw new Error('Column "' + h + '" not found in ' + name); return i; };
  return {
    sh: sh, head: head, rows: rows, col: col,
    get: function (r, h) { return rows[r][col(h)]; },
    find: function (h, value, digits) {
      const c = col(h), want = digits ? srDigits_(value) : String(value).trim().toUpperCase();
      for (let i = 0; i < rows.length; i++) {
        const got = digits ? srDigits_(rows[i][c]) : String(rows[i][c]).trim().toUpperCase();
        if (got && got === want) return i;
      }
      return -1;
    }
  };
}

function srParties_(our) {
  const t = srTable_(SR.LISTS), out = [];
  t.rows.forEach(function (r) {
    if (String(r[t.col('List')]).trim() === 'Party' && String(r[t.col('Active')]).trim() !== 'No') out.push(String(r[t.col('Value')]).trim().toUpperCase());
  });
  if (out.indexOf(our) < 0) out.unshift(our);
  return out;
}

/** Rep session saved in the cache at login. */
function srSession_(token) {
  const s = token && CacheService.getScriptCache().get('srTok_' + token);
  if (!s) throw new Error('SR_SESSION_EXPIRED');
  return JSON.parse(s);
}

/** ADAPTER: returns the logged-in admin's email, using the portal's existing admin session check.
 *  At go-live Claude reads Admin code and puts the portal's own function name here. */
function srAdminEmail_(token) {
  return String(requireAdmin_(token));   // the portal's own check: throws ADMIN_SESSION_EXPIRED
}
function srIsSuper_(email, cfg) {
  const list = String(cfg.SR_SuperAdmins || cfg.PinAdminEmails || '').toLowerCase().split(/[,\s]+/).filter(String);
  return list.indexOf(String(email).toLowerCase()) > -1;
}

/* ---------- 3. The figure checks (same rules run in the rep's browser) ---------- */
function srClean_(f, our, parties) {
  const n = function (x, label) {
    const s = String(x == null ? '' : x).trim();
    if (!/^\d{1,6}$/.test(s)) throw new Error('Type a whole number for ' + label + '.');
    return Number(s);
  };
  const v = { acc: n(f.acc, 'accredited voters'), cast: n(f.cast, 'votes cast'), rej: n(f.rej, 'rejected votes'), our: n(f.our, 'our votes'), p: [] };
  for (let i = 0; i < 3; i++) {
    const row = (f.p || [])[i] || [];
    const name = String(row[0] || '').trim().toUpperCase();
    if (!name || parties.indexOf(name) < 0) throw new Error('Choose party ' + (i + 1) + ' from the list.');
    v.p.push([name, n(row[1], 'party ' + (i + 1) + ' votes')]);
  }
  if (new Set(v.p.map(function (x) { return x[0]; })).size < 3) throw new Error('The three parties must be different.');
  if (v.p[0][1] < v.p[1][1] || v.p[1][1] < v.p[2][1]) throw new Error('Enter parties from highest to lowest votes.');
  if (v.rej > v.cast) throw new Error('Rejected votes cannot be more than votes cast.');
  const valid = v.cast - v.rej, sum = v.p[0][1] + v.p[1][1] + v.p[2][1];
  if (sum > valid) throw new Error('The top three add up to ' + sum + ', more than the ' + valid + ' valid votes.');
  const line = v.p.filter(function (x) { return x[0] === our; })[0];
  if (line && line[1] !== v.our) throw new Error(our + ' is in your top three with ' + line[1] + ' votes, so "our votes" must also be ' + line[1] + '.');
  if (!line && v.our > v.p[2][1]) throw new Error(our + ' has more votes than the 3rd party, so ' + our + ' must be in the top three.');
  v.flags = srFlags_(v, our);
  return v;
}
function srFlags_(v, our) {
  const f = [];
  if (v.cast > v.acc) f.push('Over-voting');
  return f.join(', ');
}

/* ---------- 4. Rep login ---------- */
function srLogin_(p) {
  const dsn = String(p.dsn || '').replace(/\D/g, ''), pin = String(p.pin || '').replace(/\D/g, '');
  if (!/^\d{6,12}$/.test(dsn) || !/^\d{4,12}$/.test(pin)) throw new Error('Type the DSN and PIN exactly as printed on your card.');
  const cache = CacheService.getScriptCache(), cfg = srSettings_();
  const max = Number(cfg.MaxFailedTries || 5), tries = Number(cache.get('srTry_' + dsn) || 0);
  if (tries >= max) throw new Error('Too many wrong tries. This card is locked for 30 minutes.');

  const auth = srTable_(SR.AUTH), a = auth.find('DSN', dsn, true);
  if (a < 0 || srDigits_(auth.get(a, 'PIN')) !== srDigits_(pin)) {
    cache.put('srTry_' + dsn, String(tries + 1), SR.LOCK_SECONDS);
    throw new Error('DSN or PIN is not correct. ' + (max - tries - 1) + ' tries left.');
  }
  cache.remove('srTry_' + dsn);
  if (String(auth.get(a, 'Status')).trim() === 'Blocked') throw new Error('This card is blocked. Call the Situation Room.');

  // Card -> member: AppCode holds the Membership Number when the card was used; fall back to Members > Enter DSN.
  const mem = srTable_(SR.MEMBERS);
  let m = -1;
  const code = String(auth.get(a, 'AppCode') || '').trim();
  if (code) m = mem.find('Membership Number', code);
  if (m < 0) m = mem.find('Enter DSN', dsn, true);
  if (m < 0) throw new Error('This card was not used to register a member, so it cannot open the Situation Room.');
  const memberNo = String(mem.get(m, 'Membership Number')).trim();

  // Member -> PU: his Membership Number must be in Polling Units > PU Representative.
  const pus = srTable_(SR.PUS), u = pus.find('PU Representative', memberNo);
  if (u < 0) throw new Error('Your Membership No. (' + memberNo + ') is not listed as representative of any polling unit. Call the Situation Room.');
  const info = {
    code: String(pus.get(u, 'Polling Unit Code (INEC)')), name: String(pus.get(u, 'Polling Unit Name')),
    ward: String(pus.get(u, 'Ward')), lga: String(pus.get(u, 'LGA Name')),
    memberNo: memberNo, rep: String(mem.get(m, 'Full Name'))
  };
  const token = Utilities.getUuid();
  cache.put('srTok_' + token, JSON.stringify(info), SR.TOKEN_SECONDS);

  const mode = srMode_(cfg), our = srOur_(cfg), prev = srFindResult_(info.code, mode);
  return {
    token: token, pu: info, mode: mode, ourParty: our, parties: srParties_(our),
    title: String(cfg.SR_ElectionTitle || 'Election'), done: prev ? prev.pub : null
  };
}

/* ---------- 5. Rep submits (once per PU per mode) ---------- */
function srSubmit_(p) {
  const info = srSession_(p.token), cfg = srSettings_(), our = srOur_(cfg), mode = srMode_(cfg);
  const v = srClean_(p.form || {}, our, srParties_(our));
  const ph = p.photo || {};
  if (!ph.base64) throw new Error('Attach the photo of the signed result sheet.');
  if (ph.base64.length * 0.75 > 3 * 1024 * 1024) throw new Error('The photo is too large. Take it again.');
  const clientId = String(p.clientId || '').slice(0, 60);

  // Already sent? (also catches a retry whose first reply was lost on the network)
  const before = srFindResult_(info.code, mode);
  if (before) return { already: true, result: before.pub };

  // Save the photo first (slow part) OUTSIDE the lock, so the lock is held only for the quick sheet write.
  const folder = DriveApp.getFolderById(String(cfg.SR_PhotoFolderId).trim());
  const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(ph.base64), 'image/jpeg',
    mode + '_' + info.code + '_' + Date.now() + '.jpg'));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) { file.setTrashed(true); throw new Error('BUSY'); }
  try {
    const again = srFindResult_(info.code, mode);
    if (again) { file.setTrashed(true); return { already: true, result: again.pub }; }
    const gps = Array.isArray(p.gps) ? p.gps : [];
    const receipt = 'SR-' + info.code.replace(/\D/g, '') + '-' + Math.floor(1000 + Math.random() * 9000);
    const row = [receipt, mode, info.code, info.ward, info.lga, info.memberNo, info.rep, v.acc, v.cast, v.rej,
      v.p[0][0], v.p[0][1], v.p[1][0], v.p[1][1], v.p[2][0], v.p[2][1], v.our, file.getId(),
      Number(gps[0]) || '', Number(gps[1]) || '', srNow_(), clientId, v.flags, '', '', ''];
    srResultsSheet_().appendRow(row);
    SpreadsheetApp.flush();
    return { already: false, result: srRowPub_(SR.RES_HEAD, row) };
  } finally { lock.releaseLock(); }
}

function srResultsSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(SR.RESULTS);
  if (!sh) { sh = ss.insertSheet(SR.RESULTS); sh.appendRow(SR.RES_HEAD); sh.setFrozenRows(1); sh.getRange('C:C').setNumberFormat('@'); }
  return sh;
}
function srRowPub_(head, r) {
  const g = function (h) { return r[head.indexOf(h)]; };
  return {
    rcpt: g('Receipt'), mode: g('Mode'), c: String(g('PU Code')), acc: Number(g('Accredited')), cast: Number(g('Votes Cast')),
    rej: Number(g('Rejected')), p: [[g('Party 1'), Number(g('Votes 1'))], [g('Party 2'), Number(g('Votes 2'))], [g('Party 3'), Number(g('Votes 3'))]],
    our: Number(g('Our Votes')), gps: g('Lat') ? [Number(g('Lat')), Number(g('Lng'))] : null,
    t: String(g('Submitted At')).slice(11, 16), by: g('Member No'), flags: g('Flags'), corr: g('Corrected') === 'Yes',
    conf: g('Confirmed By') ? { by: g('Confirmed By'), t: String(g('Confirmed At')).slice(11, 16) } : null
  };
}
function srFindResult_(code, mode) {
  const sh = srResultsSheet_(), v = sh.getDataRange().getValues(), head = v[0];
  const ci = head.indexOf('PU Code'), mi = head.indexOf('Mode');
  for (let i = v.length - 1; i >= 1; i--) {
    if (String(v[i][ci]) === String(code) && v[i][mi] === mode) return { row: i + 1, head: head, pub: srRowPub_(head, v[i]) };
  }
  return null;
}

/* ---------- 6. Admin dashboard data ---------- */
function srAdminData_(p) {
  const email = srAdminEmail_(p.token), cfg = srSettings_(), mode = srMode_(cfg), our = srOur_(cfg);
  const mem = srTable_(SR.MEMBERS), byNo = {};
  mem.rows.forEach(function (r, i) { byNo[String(r[mem.col('Membership Number')]).trim().toUpperCase()] = i; });
  const pus = srTable_(SR.PUS);
  const list = pus.rows.map(function (r, i) {
    const no = String(r[pus.col('PU Representative')] || '').trim(), m = byNo[no.toUpperCase()];
    return {
      c: String(r[pus.col('Polling Unit Code (INEC)')]), n: String(r[pus.col('Polling Unit Name')]),
      w: String(r[pus.col('Ward')]), l: String(r[pus.col('LGA Name')]), mid: no,
      rep: m == null ? '' : String(mem.rows[m][mem.col('Full Name')]),
      ph: m == null ? String(r[pus.col('PU Rep GSM')] || '') : String(mem.rows[m][mem.col('GSM')] || r[pus.col('PU Rep GSM')] || '')
    };
  });
  const sh = srResultsSheet_(), v = sh.getDataRange().getValues(), head = v[0];
  const res = v.slice(1).filter(function (r) { return r[head.indexOf('Mode')] === mode; }).map(function (r) { return srRowPub_(head, r); });
  const lg = ss_().getSheetByName(SR.LOG);
  const log = lg ? lg.getDataRange().getValues().slice(1).reverse().slice(0, 200).map(function (r) {
    return { t: String(r[0]), by: r[1], c: r[2], ch: r[5], why: r[6] };
  }) : [];
  return {
    mode: mode, our: our, title: String(cfg.SR_ElectionTitle || 'Election'), isSuper: srIsSuper_(email, cfg),
    admin: email, pus: list, res: res, log: log, generated: srNow_()
  };
}

function srAdminPhoto_(p) {
  srAdminEmail_(p.token);
  const r = srFindResult_(p.code, srMode_(srSettings_()));
  if (!r) throw new Error('No result for this PU.');
  const id = r.head ? srResultsSheet_().getRange(r.row, r.head.indexOf('Photo Id') + 1).getValue() : '';
  if (!id) throw new Error('No photo saved.');
  return { base64: Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()) };
}

function srLog_(email, code, mode, action, change, reason) {
  const ss = ss_();
  let sh = ss.getSheetByName(SR.LOG);
  if (!sh) { sh = ss.insertSheet(SR.LOG); sh.appendRow(SR.LOG_HEAD); sh.setFrozenRows(1); }
  sh.appendRow([srNow_(), email, code, mode, action, srSafe_(change), srSafe_(reason)]);
}

function srAdminConfirm_(p) {
  const email = srAdminEmail_(p.token), mode = srMode_(srSettings_());
  const r = srFindResult_(p.code, mode);
  if (!r) throw new Error('No result for this PU.');
  const sh = srResultsSheet_();
  sh.getRange(r.row, r.head.indexOf('Confirmed By') + 1, 1, 2).setValues([[email, srNow_()]]);
  srLog_(email, p.code, mode, 'Confirmed by phone', 'Result confirmed verbally with the PU representative', String(p.note || 'Phone call').slice(0, 200));
  return srFindResult_(p.code, mode).pub;
}

function srAdminCorrect_(p) {
  const email = srAdminEmail_(p.token), cfg = srSettings_(), mode = srMode_(cfg), our = srOur_(cfg);
  if (!srIsSuper_(email, cfg)) throw new Error('Only the Super Admin can correct results.');
  const reason = String(p.reason || '').trim();
  if (reason.length < 5) throw new Error('Type the reason for the correction.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const r = srFindResult_(p.code, mode);
    if (!r) throw new Error('No result for this PU.');
    const old = r.pub;
    const v = srClean_(p.form || {}, our, srParties_(our));
    const sh = srResultsSheet_(), h = r.head, set = function (col, val) { sh.getRange(r.row, h.indexOf(col) + 1).setValue(val); };
    const pairs = [['Accredited', old.acc, v.acc], ['Votes Cast', old.cast, v.cast], ['Rejected', old.rej, v.rej], ['Our Votes', old.our, v.our]];
    for (let i = 0; i < 3; i++) pairs.push(['Party ' + (i + 1), old.p[i][0], v.p[i][0]], ['Votes ' + (i + 1), old.p[i][1], v.p[i][1]]);
    const changed = pairs.filter(function (x) { return String(x[1]) !== String(x[2]); });
    if (!changed.length) throw new Error('Nothing changed.');
    changed.forEach(function (x) { set(x[0], x[2]); });
    set('Flags', v.flags); set('Corrected', 'Yes');
    srLog_(email, p.code, mode, 'Correction', changed.map(function (x) { return x[0] + ' ' + x[1] + '→' + x[2]; }).join('; '), reason.slice(0, 300));
    return srFindResult_(p.code, mode).pub;
  } finally { lock.releaseLock(); }
}

/* ---------- 7. One-time self-check: run from the editor (Run > srTestSetup) ---------- */
function srTestSetup() {
  const cfg = srSettings_(), out = [];
  ['SR_ElectionTitle', 'SR_OurParty', 'SR_ElectionMode', 'SR_PhotoFolderId'].forEach(function (k) { out.push((cfg[k] ? 'OK   ' : 'MISSING ') + k + ' = ' + (cfg[k] || '')); });
  try { out.push('OK   Photo folder: ' + DriveApp.getFolderById(String(cfg.SR_PhotoFolderId).trim()).getName()); } catch (e) { out.push('FAIL Photo folder: ' + e.message); }
  const our = srOur_(cfg), parties = srParties_(our);
  out.push((parties.length > 3 ? 'OK   ' : 'CHECK ') + 'Parties (' + parties.length + '): ' + parties.join(', '));
  const mem = srTable_(SR.MEMBERS), nos = {};
  mem.rows.forEach(function (r) { nos[String(r[mem.col('Membership Number')]).trim().toUpperCase()] = 1; });
  const pus = srTable_(SR.PUS), seen = {};
  let withRep = 0; const bad = [], dup = [];
  pus.rows.forEach(function (r) {
    const no = String(r[pus.col('PU Representative')] || '').trim().toUpperCase(); if (!no) return;
    withRep++;
    if (!nos[no]) bad.push(r[pus.col('Polling Unit Code (INEC)')] + ' (' + no + ')');
    if (seen[no]) dup.push(no); seen[no] = 1;
  });
  out.push('INFO ' + withRep + ' of ' + pus.rows.length + ' polling units have a representative Membership No.');
  out.push((bad.length ? 'FIX  ' : 'OK   ') + bad.length + ' PU(s) list a Membership No. that is not in Members' + (bad.length ? ': ' + bad.slice(0, 20).join(', ') : ''));
  out.push((dup.length ? 'FIX  ' : 'OK   ') + dup.length + ' member(s) listed for more than one PU (login opens only the first)' + (dup.length ? ': ' + dup.slice(0, 20).join(', ') : ''));
  srResultsSheet_(); out.push('OK   Tab ' + SR.RESULTS + ' ready');
  Logger.log(out.join('\n'));
  return out;
}
