/* =====================================================================
 * API HELPER — the only place the pages talk to the server.
 * Content-Type is text/plain on purpose: it is a "simple request", so
 * the browser does not send a CORS pre-check (OPTIONS), which the
 * server cannot answer. The body is still JSON text.
 * ===================================================================== */
(function () {
  async function api(action, payload) {
    const cfg = window.APP_CONFIG;
    // DEMO MODE: the same server code runs inside the browser with sample data.
    if (cfg && cfg.DEMO_MODE && window.DemoServer) {
      await new Promise(function (r) { setTimeout(r, 350); }); // feel of a real network
      const j = window.DemoServer.call(action, payload || {});
      if (!j.ok) throw new Error(j.error || 'Request failed.');
      return j.data;
    }
    if (!cfg || !cfg.API_URL || cfg.API_URL.indexOf('PASTE_') === 0) {
      throw new Error('The portal is not connected yet (API_URL missing in config.js).');
    }
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, (cfg.TIMEOUT_SECONDS || 90) * 1000);
    let res;
    try {
      res = await fetch(cfg.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: action, payload: payload || {} }),
        redirect: 'follow',
        signal: controller.signal
      });
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('The server is taking too long. Check your network and try again.');
      throw new Error('Could not reach the server. Check your internet connection.');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error('Server error (' + res.status + '). Please try again.');
    let json;
    try { json = await res.json(); }
    catch (e) { throw new Error('Unexpected reply from server. Please try again.'); }
    if (!json.ok) throw new Error(json.error || 'Request failed.');
    return json.data;
  }

  /* Small DOM helpers. el() always uses textContent, never innerHTML,
     so data from the sheet can never run as code in the page (XSS). */
  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  function applyTheme() {
    const t = (window.APP_CONFIG && window.APP_CONFIG.THEME) || {};
    const r = document.documentElement.style;
    if (t.primary) r.setProperty('--primary', t.primary);
    if (t.primaryDark) r.setProperty('--primary-dark', t.primaryDark);
    if (t.accent) r.setProperty('--accent', t.accent);
    if (t.background) r.setProperty('--bg', t.background);
    // Company branding goes in the FOOTER only (never at the top).
    const logo = document.getElementById('footerLogo');
    if (logo) { if (window.APP_CONFIG.COMPANY_LOGO) { logo.src = window.APP_CONFIG.COMPANY_LOGO; logo.onerror = function () { logo.style.display = 'none'; }; } else logo.style.display = 'none'; }
    const foot = document.getElementById('footerText');
    if (foot) foot.textContent = 'Powered by ' + window.APP_CONFIG.COMPANY_NAME + ' · ' + window.APP_CONFIG.COMPANY_PHONE;
  }

  /* In-page Yes/No box (works everywhere, unlike the browser's confirm()). */
  function confirmBox(message, okLabel) {
    return new Promise(function (resolve) {
      const close = function (v) { wrap.remove(); resolve(v); };
      const wrap = el('div', { class: 'modal' }, [
        el('div', { class: 'modal-box', role: 'dialog' }, [
          el('p', { text: message }),
          el('div', { class: 'btn-row' }, [
            el('button', { class: 'btn', type: 'button', text: okLabel || 'Yes, continue', onclick: function () { close(true); } }),
            el('button', { class: 'btn secondary', type: 'button', text: 'Cancel', onclick: function () { close(false); } })
          ])
        ])
      ]);
      document.body.appendChild(wrap);
    });
  }

  window.Portal = { api: api, el: el, applyTheme: applyTheme, confirmBox: confirmBox };
})();
