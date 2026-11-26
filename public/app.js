/* Freelanze front end. All data comes from /api. Everything is rendered with DOM builders (no innerHTML),
   so user-supplied text can never become markup. */
(function () {
  'use strict';

  /* ---------- tiny DOM toolkit ---------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var SVGNS = 'http://www.w3.org/2000/svg';

  function h(tag, props) {
    var el = document.createElement(tag);
    var i = 2;
    if (props && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) { i = 1; props = null; }
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === undefined || v === null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'hidden' || k === 'required') { if (v) el[k] = true; }
        else el.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else if (c.nodeType) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  var ICONS = {
    search: 'M21 21l-4.3-4.3M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
    heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z',
    star: 'M12 2l3.1 6.3 6.9 1-5 4.8 1.2 6.9L12 17.8 5.8 21 7 14.1 2 9.3l6.9-1z',
    check: 'M20 6L9 17l-5-5',
    clock: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
    pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    briefcase: 'M4 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16',
    trophy: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1.1 1.2C7.8 18.7 7 20.2 7 22M14 14.7V17c0 .6.5 1 1.1 1.2 1.1.5 1.9 2 1.9 3.8M18 2H6v7a6 6 0 0 0 12 0V2z',
    users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
    message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    wallet: 'M20 12V8H6a2 2 0 0 1 0-4h12v4M4 6v12a2 2 0 0 0 2 2h14v-4M18 12a2 2 0 0 0 0 4h4v-4z',
    bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
    sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
    moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
    plus: 'M12 5v14M5 12h14',
    x: 'M18 6L6 18M6 6l12 12',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
    send: 'M22 2L11 13M22 2l-7 20-4-9-9-4z',
    upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
    chevron: 'M9 18l6-6-6-6',
    menu: 'M3 12h18M3 6h18M3 18h18',
    dollar: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
    trend: 'M23 6l-9.5 9.5-5-5L1 18M17 6h6v6',
    code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
    pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 18h.01',
    data: 'M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3M12 8c5 0 9-1.3 9-3s-4-3-9-3-9 1.3-9 3 4 3 9 3z',
    video: 'M23 7l-7 5 7 5V7zM3 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
    file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8',
    layers: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
    mega: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'
  };
  function ic(name) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', ICONS[name] || ''); s.appendChild(p);
    return s;
  }

  /* ---------- formatting & currency ---------- */
  var CURRENCIES = {
    USD: { sym: '$', rate: 1, loc: 'en-US' },
    INR: { sym: '\u20b9', rate: 84, loc: 'en-IN' },
    EUR: { sym: '\u20ac', rate: 0.92, loc: 'en-US' },
    GBP: { sym: '\u00a3', rate: 0.79, loc: 'en-US' },
    AUD: { sym: 'A$', rate: 1.53, loc: 'en-US' },
    CAD: { sym: 'C$', rate: 1.39, loc: 'en-US' }
  };
  function money(c) {
    var cur = CURRENCIES[S.cur] || CURRENCIES.USD;
    var d = (c / 100) * cur.rate;
    var frac = (cur.rate === 1 && c % 100) ? 2 : 0;
    return cur.sym + d.toLocaleString(cur.loc, { minimumFractionDigits: frac, maximumFractionDigits: frac });
  }
  function ago(ts) {
    var s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' hours ago';
    var d = Math.floor(s / 86400);
    return d === 1 ? '1 day ago' : d + ' days ago';
  }
  var COLORS = ['#2750F5', '#0A8F51', '#B5367A', '#C25A00', '#7A3FD1', '#0B7C8C', '#B3402D', '#4A5568'];
  function avatar(name, id, size) {
    var ini = String(name || '?').split(/\s+/).map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase();
    var el = h('div', { class: 'avatar', 'aria-hidden': 'true', style: 'background:' + COLORS[(id || 0) % COLORS.length] + (size ? ';width:' + size + 'px;height:' + size + 'px' : '') }, ini);
    return el;
  }
  var CAT_ICON = { 'Web & Software': 'code', 'Mobile Apps': 'phone', 'Design & Creative': 'layers', 'Writing & Content': 'pen', 'Marketing & SEO': 'mega', 'Data & AI': 'data', 'Video & Audio': 'video', 'Business & Admin': 'briefcase' };
  var CAT_DESC = { 'Web & Software': 'Websites, APIs, e-commerce', 'Mobile Apps': 'iOS, Android, cross-platform', 'Design & Creative': 'Logos, UI, branding', 'Writing & Content': 'Articles, copy, translation', 'Marketing & SEO': 'Ads, SEO, social media', 'Data & AI': 'Models, analytics, chatbots', 'Video & Audio': 'Editing, animation, voice', 'Business & Admin': 'Assistants, research, finance' };

  /* ---------- state and API ---------- */
  var S = { me: null, csrf: null, meta: null, unreadN: 0, unreadM: 0, cur: 'USD' };
  function ApiError(res, body) {
    var e = (body && body.error) || {};
    this.status = res.status; this.code = e.code || 'error'; this.message = e.message || 'Something went wrong'; this.fields = e.fields || null;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function api(method, path, body, headers) {
    var opts = { method: method, headers: Object.assign({}, headers || {}), credentials: 'same-origin' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    if (method !== 'GET' && S.csrf) opts.headers['X-CSRF-Token'] = S.csrf;
    return fetch(path, opts).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (json) {
        if (!res.ok) throw new ApiError(res, json);
        return json;
      });
    }, function () { throw { status: 0, code: 'network', message: 'Cannot reach the server. Check your connection and try again.' }; });
  }
  function qs(o) {
    var p = new URLSearchParams();
    Object.keys(o).forEach(function (k) { if (o[k] !== '' && o[k] !== undefined && o[k] !== null && o[k] !== false) p.set(k, o[k]); });
    var s = p.toString();
    return s ? '?' + s : '';
  }
  function fieldMsg(e) {
    if (e && e.fields) { var k = Object.keys(e.fields)[0]; if (k) return e.fields[k]; }
    return (e && e.message) || 'Something went wrong';
  }
  function toast(msg, bad) {
    var t = h('div', { class: 'toast' }, ic(bad ? 'x' : 'check'), h('span', null, msg));
    $('#toasts').appendChild(t);
    setTimeout(function () {
      t.style.transition = 'opacity .45s var(--ease-cinematic), transform .45s var(--ease-cinematic)';
      t.style.opacity = '0';
      t.style.transform = 'translateY(10px) scale(.96)';
      setTimeout(function () { t.remove(); }, 460);
    }, 3600);
  }

  /* ---------- cinematic scroll & reveal engine ---------- */
  var revealObs = null;
  function observeReveals(root) {
    if (revealObs) { revealObs.disconnect(); revealObs = null; }
    var els = Array.prototype.slice.call((root || document).querySelectorAll('[data-reveal]'));
    if (!els.length) return;
    if (!('IntersectionObserver' in window) || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      els.forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }
    revealObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (ent) {
        if (!ent.isIntersecting) return;
        ent.target.classList.add('is-visible');
        revealObs.unobserve(ent.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -36px 0px' });
    els.forEach(function (el) { revealObs.observe(el); });
  }
  function reveal(el, delayMs) {
    if (!el) return el;
    el.setAttribute('data-reveal', '');
    if (delayMs) el.style.setProperty('--reveal-delay', delayMs + 'ms');
    return el;
  }
  function animateCount(el, target) {
    if (!el || !isFinite(target) || target <= 0) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = target; return; }
    var start = performance.now(), dur = 1100;
    function step(nowTs) {
      var p = Math.min(1, (nowTs - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  (function initScrollFX() {
    var ticking = false;
    function update() {
      ticking = false;
      var y = window.scrollY || window.pageYOffset || 0;
      var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      var p = Math.min(1, Math.max(0, y / max));
      var bar = $('#topbar');
      if (bar) bar.classList.toggle('scrolled', y > 10);
      var prog = $('#scroll-progress');
      if (prog) prog.style.setProperty('--scroll-p', p.toFixed(4));
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  })();

  /* ---------- router ---------- */
  var ROUTES = {
    '/': home, '/projects': projects, '/freelancers': freelancers, '/contests': contests, '/post': postProject,
    '/dashboard': dashboard, '/messages': messages, '/pricing': pricing, '/settings': settings, '/packages': packagesPage,
    '/terms': termsPage, '/privacy': privacyPage, '/verify': verifyPage, '/reset-password': resetPasswordPage, '/admin': adminPage
  };
  var NAV = [['/', 'Home'], ['/projects', 'Projects'], ['/freelancers', 'Freelancers'], ['/packages', 'Packages'], ['/contests', 'Contests'], ['/post', 'Post a project'], ['/dashboard', 'Workspace'], ['/messages', 'Messages'], ['/pricing', 'Pricing']];
  var cleanup = null;
  var navToken = 0;

  function go(url) { history.pushState(null, '', url); render(); }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-link]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); go(a.getAttribute('href'));
  });
  window.addEventListener('popstate', render);

  function link(href, cls, children) { return h('a', { href: href, 'data-link': '', class: cls }, children); }

  function drawNav() {
    var path = location.pathname.replace(/\/+$/, '') || '/';
    var nav = clear($('#nav'));
    NAV.forEach(function (n) {
      var active = path === n[0];
      nav.appendChild(h('a', { href: n[0], 'data-link': '', class: 'nav-a', style: 'padding:6px 10px;border-radius:9px;font-size:13.5px;font-weight:500;white-space:nowrap;' + (active ? 'color:var(--accent);background:var(--accent-soft)' : 'color:var(--muted)'), 'aria-current': active ? 'page' : null }, n[1] + (n[0] === '/messages' && S.unreadM ? ' (' + S.unreadM + ')' : '')));
    });
    var dr = clear($('#drawer'));
    NAV.forEach(function (n) {
      dr.appendChild(h('a', { href: n[0], 'data-link': '', class: 'nav-a', style: 'padding:11px 8px;border-radius:8px;font-weight:500;' + (path === n[0] ? 'color:var(--accent);background:var(--accent-soft)' : ''), 'aria-current': path === n[0] ? 'page' : null }, n[1]));
    });
    if (S.me && S.me.is_admin) dr.appendChild(h('a', { href: '/admin', 'data-link': '', class: 'nav-a', style: 'padding:11px 8px;border-radius:8px;font-weight:500' }, 'Admin'));
    dr.appendChild(h('a', { href: '/settings', 'data-link': '', class: 'nav-a', style: 'padding:11px 8px;border-radius:8px;font-weight:500' }, 'Settings and privacy'));
    $('#drawer').classList.remove('open');
    $('#menubtn').setAttribute('aria-expanded', 'false');
  }

  function drawAuth() {
    var slot = clear($('#authslot'));
    if (S.me) {
      if (S.me.is_admin) slot.appendChild(h('a', { href: '/admin', 'data-link': '', class: 'btn signin' }, 'Admin'));
      slot.appendChild(h('a', { href: '/settings', 'data-link': '', class: 'btn signin', 'aria-label': 'Account settings for ' + S.me.name }, S.me.name.split(' ')[0]));
      slot.appendChild(h('button', { class: 'btn signin', type: 'button', onclick: logout }, 'Sign out'));
    } else {
      slot.appendChild(h('button', { class: 'btn signin', type: 'button', onclick: function () { authModal('login'); } }, 'Sign in'));
      slot.appendChild(h('button', { class: 'btn primary signin', type: 'button', onclick: function () { authModal('register'); } }, 'Join free'));
    }
    $('#notifwrap').hidden = !S.me;
    var d = $('#ndot'); d.hidden = !S.unreadN; d.textContent = S.unreadN;
    var mode = S.meta && S.meta.payments.mode;
    $('#paymode').textContent = mode === 'stub' ? 'Payments run in test mode: no real money moves.' : 'Payments are not enabled on this server yet.';
  }

  function setMeta(title, desc) {
    document.title = title;
    var m = document.querySelector('meta[name="description"]'); if (m && desc) m.setAttribute('content', desc);
  }
  var TITLES = {
    '/': 'Freelanze: hire freelancers and find work', '/projects': 'Browse projects | Freelanze', '/freelancers': 'Find freelancers | Freelanze',
    '/contests': 'Contests | Freelanze', '/post': 'Post a project | Freelanze', '/dashboard': 'Your workspace | Freelanze',
    '/messages': 'Messages | Freelanze', '/pricing': 'Memberships | Freelanze', '/settings': 'Settings and privacy | Freelanze', '/packages': 'Service Packages | Freelanze',
    '/terms': 'Terms & Escrow Rules | Freelanze', '/privacy': 'Privacy Policy | Freelanze',
    '/verify': 'Verify Email | Freelanze', '/reset-password': 'Reset Password | Freelanze', '/admin': 'Admin Dispute Resolution | Freelanze'
  };

  function render() {
    if (cleanup) { cleanup(); cleanup = null; }
    closeModal();
    var token = ++navToken;
    var path = location.pathname.replace(/\/+$/, '') || '/';
    var view = ROUTES[path];
    var main = $('#main');
    drawNav();
    if (!view) {
      setMeta('Page not found | Freelanze');
      clear(main).appendChild(h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Page not found'), h('p', { style: 'margin:10px 0 18px' }, 'That page does not exist.'), link('/', 'btn primary', 'Back to home')));
      return;
    }
    setMeta(TITLES[path] || 'Freelanze');
    clear(main).appendChild(loadingEl('Loading'));
    Promise.resolve(view(function (node) {
      if (token === navToken) {
        node.classList.add('view-enter');
        clear(main).appendChild(node);
        observeReveals(node);
      }
    }, function (fn) { if (token === navToken) cleanup = fn; }, token))
      .catch(function (e) {
        if (token !== navToken) return;
        clear(main).appendChild(errorBox(e));
      });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (document.activeElement === document.body) main.focus({ preventScroll: true });
  }
  function loadingEl(label) {
    var cube = h('span', { class: 'cube3d', 'aria-hidden': 'true' },
      h('i', { class: 'f1' }), h('i', { class: 'f2' }), h('i', { class: 'f3' }),
      h('i', { class: 'f4' }), h('i', { class: 'f5' }), h('i', { class: 'f6' }));
    return h('div', { class: 'loading', role: 'status' },
      h('span', { class: 'spin-3d' }, h('span', { class: 'ring3d' }), cube),
      label ? h('span', { class: 'sm load-shimmer' }, label) : null);
  }
  function errorBox(e) {
    return h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'We could not load this page'), h('p', { style: 'margin:10px 0 18px' }, (e && e.message) || 'Unexpected error'),
      h('button', { class: 'btn primary', type: 'button', onclick: render }, 'Try again'));
  }
  function needSignIn(done, why) {
    done(h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Sign in to continue'), h('p', { style: 'margin:10px 0 18px' }, why),
      h('div', { class: 'row', style: 'justify-content:center' },
        h('button', { class: 'btn primary', type: 'button', onclick: function () { authModal('login'); } }, 'Sign in'),
        h('button', { class: 'btn', type: 'button', onclick: function () { authModal('register'); } }, 'Create free account'))));
  }

  /* ---------- modal ---------- */
  var lastFocus = null;
  function openModal(title, body, narrow) {
    lastFocus = document.activeElement;
    var sheet = $('#sheet'); sheet.className = 'sheet' + (narrow ? ' narrow' : '');
    clear(sheet);
    sheet.appendChild(h('button', { class: 'iconbtn x', type: 'button', 'aria-label': 'Close', onclick: closeModal }, ic('x')));
    sheet.appendChild(h('h3', { id: 'sheet-title' }, title));
    sheet.appendChild(body);
    $('#modal').hidden = false;
    document.body.style.overflow = 'hidden';
    var f = sheet.querySelector('input,textarea,select'); (f || sheet.querySelector('button')).focus();
  }
  function closeModal() {
    if ($('#modal').hidden) return;
    $('#modal').hidden = true; clear($('#sheet')); document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }
  $('#modal').addEventListener('mousedown', function (e) { if (e.target === this) closeModal(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeModal(); closeNotif(); }
    if (e.key === 'Tab' && !$('#modal').hidden) {
      var els = Array.prototype.slice.call($('#sheet').querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea')).filter(function (x) { return x.offsetParent !== null; });
      if (!els.length) return;
      var first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---------- form helpers ---------- */
  function field(label, input, hint) {
    var id = input.id || ('f' + Math.random().toString(36).slice(2, 8)); input.id = id;
    var err = h('span', { class: 'ferr', id: id + '-err', role: 'alert' });
    input.setAttribute('aria-describedby', id + '-err');
    return h('label', { class: 'f', for: id }, label, input, hint ? h('span', { class: 'sm muted', style: 'font-weight:400' }, hint) : null, err);
  }
  function showErrors(form, e) {
    form.querySelectorAll('.ferr').forEach(function (x) { x.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); });
    var summary = form.querySelector('.form-summary');
    if (summary) summary.textContent = '';
    var shown = false;
    if (e && e.fields) {
      Object.keys(e.fields).forEach(function (k) {
        var inp = form.querySelector('[name="' + k + '"]');
        if (inp) { inp.setAttribute('aria-invalid', 'true'); var er = $('#' + inp.id + '-err'); if (er) er.textContent = e.fields[k]; if (!shown) { inp.focus(); shown = true; } }
      });
    }
    if (!shown && summary) summary.textContent = (e && e.message) || 'Something went wrong';
  }
  function submitting(btn, on, label) { btn.disabled = on; btn.textContent = on ? 'Please wait' : label; }
  function summaryEl() { return h('span', { class: 'ferr form-summary', role: 'alert' }); }

  /* ---------- auth ---------- */
  function authModal(mode, after) {
    var reg = mode === 'register';
    var name = h('input', { class: 'in', name: 'name', autocomplete: 'name', required: true, maxlength: 60 });
    var email = h('input', { class: 'in', name: 'email', type: 'email', autocomplete: 'email', required: true, maxlength: 254 });
    var pw = h('input', { class: 'in', name: 'password', type: 'password', autocomplete: reg ? 'new-password' : 'current-password', required: true, maxlength: 128 });
    var btn = h('button', { class: 'btn primary lg', type: 'submit' }, reg ? 'Create account' : 'Sign in');
    var form = h('form', { class: 'stack', style: 'margin-top:16px', novalidate: true },
      reg ? field('Full name', name) : null, field('Email', email), field('Password', pw, reg ? 'At least 10 characters.' : null), btn, summaryEl(),
      h('div', { class: 'row', style: 'justify-content:space-between' },
        h('p', { class: 'sm muted' }, reg ? 'Already have an account? ' : 'New to Freelanze? ',
          h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { authModal(reg ? 'login' : 'register', after); } }, reg ? 'Sign in' : 'Create an account')),
        !reg ? h('button', { class: 'btn ghost sm', type: 'button', onclick: forgotModal }, 'Forgot password?') : null));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault(); showErrors(form, null); submitting(btn, true);
      var refCode = '';
      try { refCode = localStorage.getItem('freelanze-ref') || ''; } catch (e) { /* storage blocked */ }
      var body = reg ? { name: name.value, email: email.value, password: pw.value, ref: refCode || undefined } : { email: email.value, password: pw.value };
      api('POST', reg ? '/api/auth/register' : '/api/auth/login', body).then(function (r) {
        S.me = r.user; S.csrf = r.csrf; closeModal(); return refreshCounts().then(function () {
          drawAuth(); toast(reg ? 'Welcome to Freelanze' : 'Signed in'); if (after) after(); else render();
        });
      }).catch(function (e) { showErrors(form, e); submitting(btn, false, reg ? 'Create account' : 'Sign in'); });
    });
    openModal(reg ? 'Create your free account' : 'Welcome back', form, true);
  }
  function forgotModal() {
    var email = h('input', { class: 'in', name: 'email', type: 'email', autocomplete: 'email', required: true, maxlength: 254 });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Send reset link');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true },
      h('p', { class: 'sm muted' }, 'Enter your email address and we will send you a link to reset your password.'),
      field('Email', email),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/auth/forgot-password', { email: email.value }).then(function (r) {
        closeModal(); toast(r.message || 'Check your email for a reset link');
      }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Send reset link'); });
    });
    openModal('Reset your password', form, true);
  }
  function logout() {
    api('POST', '/api/auth/logout', {}).catch(function () { }).then(function () {
      S.me = null; S.unreadN = 0; S.unreadM = 0; return api('GET', '/api/me').then(function (r) { S.csrf = r.csrf; }).catch(function () { });
    }).then(function () { drawAuth(); toast('Signed out'); if (['/dashboard', '/messages', '/settings', '/post'].indexOf(location.pathname) > -1) go('/'); else render(); });
  }
  function refreshCounts() {
    if (!S.me) { S.unreadN = 0; S.unreadM = 0; return Promise.resolve(); }
    return api('GET', '/api/me').then(function (r) { S.unreadN = r.unread_notifications; S.unreadM = r.unread_messages; if (!r.user) { S.me = null; S.csrf = r.csrf; } }).catch(function () { });
  }
  function requireAuth(then) { if (S.me) return true; authModal('login', then); return false; }

  /* ---------- notifications ---------- */
  function closeNotif() { var p = $('#npop'); if (!p.hidden) { p.hidden = true; $('#bellbtn').setAttribute('aria-expanded', 'false'); } }
  $('#bellbtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var pop = $('#npop');
    if (!pop.hidden) { closeNotif(); return; }
    clear(pop).appendChild(h('h4', null, 'Notifications'));
    pop.appendChild(loadingEl('Loading'));
    pop.hidden = false; $('#bellbtn').setAttribute('aria-expanded', 'true');
    api('GET', '/api/notifications').then(function (r) {
      clear(pop).appendChild(h('h4', null, 'Notifications'));
      if (!r.items.length) pop.appendChild(h('p', { class: 'sm muted', style: 'padding:10px' }, 'You are all caught up.'));
      r.items.forEach(function (n) { pop.appendChild(h('div', { class: 'n' + (n.read ? ' read' : '') }, h('i'), h('span', null, n.body))); });
      if (S.unreadN) pop.appendChild(h('button', {
        class: 'btn sm', style: 'margin:8px 10px', type: 'button', onclick: function () {
          api('POST', '/api/notifications/read', {}).then(function () { S.unreadN = 0; drawAuth(); closeNotif(); });
        }
      }, 'Mark all read'));
    }).catch(function (er) { clear(pop).appendChild(h('p', { class: 'sm', style: 'padding:10px' }, er.message)); });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('#notifwrap')) closeNotif(); });

  /* ---------- shared cards ---------- */
  function chips(list) { return h('div', { class: 'skills' }, list.map(function (s) { return h('span', { class: 'chip' }, s); })); }
  function stars(r) { return h('span', { class: 'stars' }, ic('star'), Number(r).toFixed(1)); }
  function priceBox(p) {
    var hr = p.pay_type === 'hourly';
    return h('div', { class: 'price' }, h('b', null, hr ? '$' + p.min_cents / 100 + ' - $' + p.max_cents / 100 : money(p.min_cents) + ' - ' + money(p.max_cents)), h('span', null, hr ? 'per hour' : 'fixed price'));
  }
  function projectCard(p, onSaveChange) {
    var heart = h('button', { class: 'heart' + (p.saved ? ' on' : ''), type: 'button', 'aria-pressed': p.saved ? 'true' : 'false', 'aria-label': (p.saved ? 'Remove from saved: ' : 'Save: ') + p.title }, ic('heart'));
    heart.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!requireAuth()) return;
      api('PUT', '/api/projects/' + p.id + '/saved', { saved: !p.saved }).then(function (r) {
        p.saved = r.saved; heart.classList.toggle('on', p.saved); heart.setAttribute('aria-pressed', String(p.saved));
        toast(p.saved ? 'Project saved' : 'Removed from saved'); if (onSaveChange) onSaveChange();
      }).catch(function (er) { toast(er.message, true); });
    });
    var title = h('a', { href: '#', class: 'proj-link', onclick: function (e) { e.preventDefault(); projectModal(p.id); } }, h('h3', null, p.title));
    return h('article', { class: 'proj' },
      h('div', { class: 't' }, title, priceBox(p)),
      h('p', null, p.description), chips(p.skills),
      h('div', { class: 'meta' }, h('span', null, ic('clock'), ago(p.created_at)), h('span', null, ic('users'), p.bid_count + (p.bid_count === 1 ? ' bid' : ' bids')),
        p.bid_count ? h('span', null, ic('dollar'), 'avg ' + (p.pay_type === 'hourly' ? '$' + Math.round(p.avg_bid_cents / 100) + '/hr' : money(p.avg_bid_cents))) : null,
        p.client.payment_verified ? h('span', null, ic('check'), 'Verified client') : null,
        h('span', { style: 'margin-left:auto' }, heart)));
  }
  function freelancerCard(f, idx) {
    var card = h('article', { class: 'fl' },
      h('div', { class: 'h' }, avatar(f.name, f.id),
        h('div', { style: 'min-width:0' },
          h('a', { href: '#', class: 'proj-link', onclick: function (e) { e.preventDefault(); freelancerModal(f.id); } }, h('h3', null, f.name)),
          h('p', { class: 'sm muted' }, f.headline))),
      h('div', { class: 'meta' }, f.country ? h('span', null, ic('pin'), f.country) : null, f.review_count ? stars(f.rating) : h('span', null, 'New'), f.review_count ? h('span', null, '(' + f.review_count + ')') : null),
      chips(f.skills),
      h('div', { class: 'stats' }, h('div', null, h('b', null, f.hourly_rate_cents ? money(f.hourly_rate_cents) : 'n/a'), h('span', null, 'per hour')), h('div', null, h('b', null, f.jobs_done), h('span', null, 'jobs done')), h('div', null, h('b', null, f.review_count), h('span', null, 'reviews'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: function () { freelancerModal(f.id); } }, 'Profile'),
        h('button', { class: 'btn primary', style: 'flex:1', type: 'button', onclick: function () { if (requireAuth(function () { contactModal(f); })) contactModal(f); } }, 'Message ' + f.name.split(' ')[0])));
    return reveal(card, ((idx || 0) % 4) * 90);
  }
  function freelancerModal(id) {
    var box = h('div', null, loadingEl('Loading'));
    openModal('Freelancer profile', box);
    api('GET', '/api/freelancers/' + id).then(function (r) {
      var f = r.freelancer;
      $('#sheet-title').textContent = f.name;
      clear(box).appendChild(h('div', { class: 'stack', style: 'margin-top:12px' },
        h('div', { class: 'row', style: 'gap:14px;align-items:center' }, avatar(f.name, f.id, 60),
          h('div', { style: 'min-width:0;flex:1' },
            h('p', { class: 'muted' }, f.headline || 'Freelancer'),
            h('div', { class: 'meta', style: 'margin-top:6px' },
              f.country ? h('span', null, ic('pin'), f.country) : null,
              f.review_count ? stars(f.rating) : h('span', null, 'New'),
              f.review_count ? h('span', null, f.review_count + (f.review_count === 1 ? ' review' : ' reviews')) : null))),
        h('div', { class: 'grid3' },
          h('div', { class: 'card', style: 'padding:12px;text-align:center' }, h('div', { class: 'sm muted' }, 'Rate'), h('b', null, f.hourly_rate_cents ? money(f.hourly_rate_cents) + '/hr' : 'n/a')),
          h('div', { class: 'card', style: 'padding:12px;text-align:center' }, h('div', { class: 'sm muted' }, 'Jobs done'), h('b', null, f.jobs_done)),
          h('div', { class: 'card', style: 'padding:12px;text-align:center' }, h('div', { class: 'sm muted' }, 'Rating'), h('b', null, f.review_count ? Number(f.rating).toFixed(1) + ' / 5' : 'New'))),
        f.skills.length ? chips(f.skills) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: function () { if (requireAuth(function () { contactModal(f); })) contactModal(f); } }, ic('message'), 'Message ' + f.name.split(' ')[0])),
        (r.packages && r.packages.length) ? h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:6px 0' }) : null,
        (r.packages && r.packages.length) ? h('h4', null, 'Quick-Hire packages') : null,
        (r.packages && r.packages.length) ? h('div', { class: 'stack' }, r.packages.map(function (pk) {
          return h('div', { class: 'contract' },
            h('div', { class: 'ct' }, h('div', null, h('b', null, pk.title), h('div', { class: 'sm muted' }, pk.category + ' · ' + pk.delivery_days + ' days')),
              h('b', { style: 'font-family:var(--f-display)' }, money(pk.price_cents))),
            h('p', { class: 'sm muted' }, pk.description),
            h('div', { class: 'row' }, h('button', { class: 'btn primary sm', type: 'button', onclick: function () { hirePackage(pk); } }, 'Hire now')));
        })) : null,
        (r.portfolio && r.portfolio.length) ? h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:6px 0' }) : null,
        (r.portfolio && r.portfolio.length) ? h('h4', null, 'Portfolio') : null,
        (r.portfolio && r.portfolio.length) ? h('div', { class: 'stack' }, r.portfolio.map(function (pt) {
          return h('div', { class: 'contract' },
            h('div', { class: 'ct' }, h('b', null, pt.title), pt.url ? h('a', { class: 'btn sm', href: pt.url, target: '_blank', rel: 'noopener' }, 'View work') : null),
            pt.summary ? h('p', { class: 'sm muted' }, pt.summary) : null);
        })) : null,
        h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:6px 0' }),
        h('h4', null, 'Client reviews'),
        r.reviews.length ? h('div', { class: 'stack' }, r.reviews.map(function (rv) {
          return h('div', { class: 'contract' },
            h('div', { class: 'ct' }, h('div', null, h('b', null, rv.reviewer_name), h('div', { class: 'sm muted' }, rv.contract_title)), stars(rv.rating)),
            rv.comment ? h('p', { class: 'sm' }, rv.comment) : null);
        })) : h('p', { class: 'sm muted' }, 'No reviews yet.')));
    }).catch(function (e) { clear(box).appendChild(h('p', null, e.message)); });
  }
  function pagerEl(total, page, limit, onPage) {
    var pages = Math.max(1, Math.ceil(total / limit));
    if (pages <= 1) return null;
    return h('nav', { class: 'pager', 'aria-label': 'Pagination' },
      h('button', { class: 'btn sm', type: 'button', disabled: page <= 1, onclick: function () { onPage(page - 1); } }, 'Previous'),
      h('span', { class: 'sm muted' }, 'Page ' + page + ' of ' + pages),
      h('button', { class: 'btn sm', type: 'button', disabled: page >= pages, onclick: function () { onPage(page + 1); } }, 'Next'));
  }

  /* ---------- project modal and bidding ---------- */
  function projectModal(id) {
    var box = h('div', null, loadingEl('Loading'));
    openModal('Project', box);
    api('GET', '/api/projects/' + id).then(function (r) {
      var p = r.project, hr = p.pay_type === 'hourly';
      var mine = S.me && S.me.id === p.client.id;
      $('#sheet-title').textContent = p.title;
      clear(box).appendChild(h('div', null,
        h('div', { class: 'meta', style: 'margin-top:4px' }, h('span', null, p.category), h('span', null, ic('clock'), ago(p.created_at)), h('span', null, ic('users'), p.bid_count + ' bids'), p.client.country ? h('span', null, ic('pin'), p.client.country) : null),
        h('div', { class: 'grid2', style: 'margin-top:16px' },
          h('div', { class: 'card', style: 'padding:14px' }, h('div', { class: 'sm muted' }, 'Budget'), h('b', { style: 'font-family:var(--f-display);font-size:20px' }, hr ? '$' + p.min_cents / 100 + ' - $' + p.max_cents / 100 + '/hr' : money(p.min_cents) + ' - ' + money(p.max_cents))),
          h('div', { class: 'card', style: 'padding:14px' }, h('div', { class: 'sm muted' }, 'Deadline'), h('b', { style: 'font-family:var(--f-display);font-size:20px' }, p.deadline))),
        h('p', { style: 'margin-top:16px;white-space:pre-wrap;overflow-wrap:anywhere' }, p.description),
        h('div', { style: 'margin-top:14px' }, chips(p.skills)),
        h('div', { class: 'meta', style: 'margin-top:14px' }, h('b', { style: 'color:var(--ink)' }, p.client.name), h('span', null, p.client.payment_verified ? 'Payment verified' : 'Payment not verified')),
        h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:20px 0' }),
        mine ? ownerBids(p) : bidForm(p, hr)));
    }).catch(function (e) { clear(box).appendChild(h('p', null, e.message)); });
  }
  function bidForm(p, hr) {
    if (p.status !== 'open') return h('p', { class: 'notice' }, 'This project is no longer accepting bids.');
    var amt = h('input', { class: 'in', name: 'amount', type: 'number', min: '1', step: '0.01', required: true, value: p.avg_bid_cents ? (p.avg_bid_cents / 100) : (p.min_cents / 100) });
    var days = h('input', { class: 'in', name: 'days', type: 'number', min: '1', max: '365', required: true, value: 14 });
    var txt = h('textarea', { class: 'in', name: 'proposal', maxlength: 3000, required: true });
    var useCustom = false, msRows = [{ name: 'Kickoff & architecture', pct: 40 }, { name: 'Core delivery & handoff', pct: 60 }];
    var msBox = h('div', { class: 'stack', hidden: true });
    function drawMs() {
      clear(msBox);
      var total = Math.round((parseFloat(amt.value) || 0) * 100);
      msRows.forEach(function (r, idx) {
        var nIn = h('input', { class: 'in', value: r.name, maxlength: 80, placeholder: 'Milestone name', oninput: function (e) { r.name = e.target.value; } });
        var pIn = h('input', { class: 'in', type: 'number', min: '1', max: '100', value: r.pct, style: 'max-width:90px', oninput: function (e) { r.pct = parseInt(e.target.value, 10) || 0; } });
        msBox.appendChild(h('div', { class: 'row', style: 'flex-wrap:nowrap' }, nIn, pIn, h('span', { class: 'sm muted' }, '%'),
          msRows.length > 1 ? h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { msRows.splice(idx, 1); drawMs(); } }, ic('x')) : null));
      });
      msBox.appendChild(h('div', { class: 'row', style: 'justify-content:space-between' },
        msRows.length < 6 ? h('button', { class: 'btn sm', type: 'button', onclick: function () { msRows.push({ name: 'Milestone ' + (msRows.length + 1), pct: 0 }); drawMs(); } }, ic('plus'), 'Add milestone') : null,
        h('span', { class: 'sm muted' }, 'Total bid: ' + money(total) + ' (percentages must sum to 100%)')));
    }
    var msToggle = h('input', { type: 'checkbox', style: 'accent-color:var(--accent);width:17px;height:17px', onchange: function (e) { useCustom = e.target.checked; msBox.hidden = !useCustom; if (useCustom) drawMs(); } });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Submit bid');
    var form = h('form', { class: 'stack', novalidate: true }, h('h4', null, 'Place your bid'),
      h('div', { class: 'grid2' }, field(hr ? 'Your hourly rate (USD)' : 'Your bid (USD)', amt), field('Delivery in (days)', days)),
      !hr ? h('label', { class: 'f', style: 'grid-template-columns:auto 1fr;align-items:center;gap:10px' }, msToggle, 'Propose custom milestone schedule') : null,
      !hr ? msBox : null,
      field('Proposal', txt, 'Explain why you are a good fit and how you would approach this.'),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); if (!requireAuth(function () { projectModal(p.id); })) return;
      showErrors(form, null); submitting(btn, true);
      var cents = Math.round(parseFloat(amt.value) * 100);
      var payload = { amount_cents: isFinite(cents) ? cents : 0, days: parseInt(days.value, 10) || 0, proposal: txt.value };
      if (!hr && useCustom) {
        var sumPct = msRows.reduce(function (a, r) { return a + (r.pct || 0); }, 0);
        if (sumPct !== 100) { showErrors(form, { message: 'Custom milestone percentages must sum to 100%' }); submitting(btn, false, 'Submit bid'); return; }
        var acc = 0;
        payload.milestones = msRows.map(function (r, idx) {
          var amtC = idx === msRows.length - 1 ? cents - acc : Math.floor((cents * r.pct) / 100);
          acc += amtC;
          return { name: r.name, amount_cents: amtC };
        });
      }
      api('POST', '/api/projects/' + p.id + '/bids', payload).then(function () {
        closeModal(); toast('Bid submitted'); if (location.pathname === '/projects' || location.pathname === '/') render();
      }).catch(function (er) {
        if (er.fields && er.fields.amount_cents) er.fields.amount = er.fields.amount_cents;
        showErrors(form, er); submitting(btn, false, 'Submit bid');
      });
    });
    return form;
  }
  function ownerBids(p) {
    var wrap = h('div', null, h('h4', null, 'Bids on your project'), loadingEl('Loading'));
    api('GET', '/api/projects/' + p.id + '/bids').then(function (r) {
      clear(wrap).appendChild(h('h4', { style: 'margin-bottom:12px' }, 'Bids on your project'));
      if (!r.bids.length) wrap.appendChild(h('p', { class: 'muted' }, 'No bids yet. Freelancers will appear here as they bid.'));
      r.bids.forEach(function (b) {
        var row = h('div', { class: 'contract', style: 'margin-top:10px' },
          h('div', { class: 'ct' }, h('div', { class: 'row', style: 'flex-wrap:nowrap' }, avatar(b.bidder.name, b.bidder.id), h('div', null, h('b', null, b.bidder.name), h('div', { class: 'sm muted' }, b.bidder.headline || b.bidder.country))),
            h('div', { class: 'right' }, h('b', { style: 'font-family:var(--f-display);font-size:18px' }, r.pay_type === 'hourly' ? money(b.amount_cents) + '/hr' : money(b.amount_cents)), h('div', { class: 'sm muted' }, b.days + ' days'))),
          h('p', { class: 'sm', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, b.proposal),
          (b.milestones && b.milestones.length) ? h('div', { class: 'sm muted' }, 'Proposed milestones: ' + b.milestones.map(function (m) { return m.name + ' (' + money(m.amount_cents) + ')'; }).join(' · ')) : null,
          h('div', { class: 'row' },
            b.status === 'pending' && p.status === 'open' ? h('button', {
              class: 'btn primary sm', type: 'button', onclick: function (ev) {
                ev.target.disabled = true;
                api('POST', '/api/bids/' + b.id + '/accept', {}).then(function () { closeModal(); toast('Bid accepted. Fund the first milestone from your workspace.'); go('/dashboard'); }).catch(function (er) { ev.target.disabled = false; toast(er.message, true); });
              }
            }, 'Accept bid') : h('span', { class: 'chip' + (b.status === 'accepted' ? ' good' : '') }, b.status),
            h('button', { class: 'btn sm', type: 'button', onclick: function () { contactModal({ id: b.bidder.id, name: b.bidder.name }, p.title); } }, 'Message')));
        wrap.appendChild(row);
      });
    }).catch(function (e) { wrap.appendChild(h('p', null, e.message)); });
    return wrap;
  }
  function contactModal(f, subject) {
    var txt = h('textarea', { class: 'in', name: 'body', maxlength: 2000, required: true });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Send message');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true }, field('Message', txt), h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/threads', { user_id: f.id, subject: subject || '', body: txt.value }).then(function () {
        closeModal(); toast('Message sent'); refreshCounts().then(function () { drawAuth(); go('/messages'); });
      }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Send message'); });
    });
    openModal('Message ' + f.name, form, true);
  }

  /* ---------- views ---------- */
  function sectionHead(title, link2) {
    return h('div', { class: 'sh' }, h('h3', null, title), link2 ? h('a', { class: 'btn ghost sm', href: link2[0], 'data-link': '' }, link2[1], ic('chevron')) : null);
  }

  function home(done, onLeave) {
    return Promise.all([api('GET', '/api/projects' + qs({ limit: 4 })), api('GET', '/api/freelancers' + qs({ limit: 4 }))]).then(function (rs) {
      var m = S.meta, search = h('input', { class: 'in', id: 'hero-q', placeholder: 'Try: React dashboard, logo design, SEO writer', 'aria-label': 'Search projects' });
      var form = h('form', { class: 'search', role: 'search' }, search, h('button', { class: 'btn primary', type: 'submit' }, 'Search projects'));
      form.addEventListener('submit', function (e) { e.preventDefault(); go('/projects' + qs({ q: search.value.trim() })); });
      var stat = function (n, l) {
        var b = h('b', null, '0');
        setTimeout(function () { animateCount(b, n); }, 280);
        return h('div', null, b, h('span', null, l));
      };
      var ws = window.createFloatingWorkspace ? window.createFloatingWorkspace() : null;
      if (ws && onLeave) onLeave(ws.destroy);
      done(h('section', null,
        h('div', { class: 'hero' }, h('div', { class: 'wrap' },
          h('div', { class: 'hero-stagger' },
            h('h1', null, 'Hire the right freelancer for the work in front of ', h('em', null, 'you.')),
            h('p', { class: 'lead' }, 'Post a project, compare bids from freelancers, and release payment only when each milestone is delivered.'),
            form,
            h('div', { class: 'pop-tags' }, 'Popular: ', ['React', 'Logo', 'SEO', 'Python', 'Figma'].map(function (t) { return link('/projects' + qs({ q: t }), '', t); }).map(function (a) { a.style.cssText = 'border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:4px 12px;text-decoration:none'; return a; })),
            h('div', { class: 'statrow' }, stat(m.stats.projects, 'open projects'), stat(m.stats.freelancers, 'freelancers'), stat(m.stats.bids, 'bids placed'), stat(m.stats.contests, 'live contests'))),
          ws ? ws.el : null)),
        reveal(h('div', { class: 'section' }, sectionHead('Browse by category'), h('div', { class: 'grid4' }, m.categories.map(function (c, i) {
          return reveal(h('a', { class: 'cat', href: '/projects' + qs({ category: c.name }), 'data-link': '', style: 'text-decoration:none;color:inherit' }, h('div', { class: 'ico' }, ic(CAT_ICON[c.name])), h('b', null, c.name), h('span', null, (CAT_DESC[c.name] || '') + ' · ' + c.open + ' open')), (i % 4) * 80);
        }))), 0),
        reveal(h('div', { class: 'section' }, sectionHead('Latest projects', ['/projects', 'See all']), h('div', { class: 'list' }, rs[0].items.length ? rs[0].items.map(function (p, i) { return reveal(projectCard(p), i * 90); }) : h('div', { class: 'empty' }, 'No open projects yet.'))), 60),
        reveal(h('div', { class: 'band' }, h('div', { class: 'wrap' }, h('div', { class: 'sh' }, h('h3', null, 'How Freelanze works')),
          h('div', { class: 'steps' },
            [['file', 'Post your project', 'Describe the work, set a fixed or hourly budget and choose the skills you need.'], ['users', 'Compare bids', 'Freelancers send proposals with a price and timeline. Message the ones you like.'], ['shield', 'Fund milestones', 'Deposit each milestone into escrow. The freelancer starts with the money secured.'], ['check', 'Release on delivery', 'Approve the work and release the payment.']].map(function (s, i) {
              return reveal(h('div', { class: 'step' }, h('div', { class: 'ico' }, ic(s[0])), h('h4', null, s[1]), h('p', null, s[2])), i * 100);
            })))), 60),
        reveal(h('div', { class: 'section' }, sectionHead('Top-rated freelancers', ['/freelancers', 'Browse all']), h('div', { class: 'grid4' }, rs[1].items.map(freelancerCard))), 60),
        reveal(h('div', { class: 'section' }, h('div', { class: 'cta' }, h('div', null, h('h3', null, 'Have work that needs doing?'), h('p', { style: 'margin-top:6px;opacity:.85' }, 'Post it in two minutes and start receiving bids.')), link('/post', 'btn lg', 'Post a project'))), 60)));
    });
  }

  function projects(done, onLeave) {
    var P = new URLSearchParams(location.search);
    var f = { q: P.get('q') || '', category: P.get('category') || '', type: P.get('type') || '', minBudget: P.get('minBudget') || '0', sort: P.get('sort') || 'new', saved: P.get('saved') || '', page: parseInt(P.get('page') || '1', 10) || 1 };
    var listBox = h('div', { class: 'list', 'aria-live': 'polite' }), count = h('p', { class: 'muted sm', style: 'margin-bottom:12px' }), pager = h('div');
    var timer = null, seq = 0;
    onLeave(function () { clearTimeout(timer); });
    function load() {
      var my = ++seq;
      history.replaceState(null, '', '/projects' + qs({ q: f.q, category: f.category, type: f.type, minBudget: f.minBudget !== '0' ? f.minBudget : '', sort: f.sort !== 'new' ? f.sort : '', saved: f.saved, page: f.page > 1 ? f.page : '' }));
      api('GET', '/api/projects' + qs({ q: f.q, category: f.category, type: f.type, minBudget: f.minBudget !== '0' ? f.minBudget : '', sort: f.sort, saved: f.saved, page: f.page, limit: 8 })).then(function (r) {
        if (my !== seq) return;
        count.textContent = r.total + (r.total === 1 ? ' project found' : ' projects found');
        clear(listBox);
        if (!r.items.length) listBox.appendChild(h('div', { class: 'empty' }, 'No projects match these filters. Try removing one.'));
        r.items.forEach(function (p, i) { listBox.appendChild(reveal(projectCard(p, f.saved ? load : null), (i % 6) * 80)); });
        observeReveals(listBox);
        clear(pager); var pg = pagerEl(r.total, r.page, r.limit, function (n) { f.page = n; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); }); if (pg) pager.appendChild(pg);
      }).catch(function (e) { if (my === seq) { clear(listBox).appendChild(errorBox(e)); } });
    }
    function change(k, v, debounce) { f[k] = v; f.page = 1; clearTimeout(timer); if (debounce) timer = setTimeout(load, 300); else load(); }
    var q = h('input', { class: 'in', id: 'p-q', value: f.q, placeholder: 'Skill or title', oninput: function (e) { change('q', e.target.value.trim(), true); } });
    var cat = h('select', { class: 'in', id: 'p-cat', onchange: function (e) { change('category', e.target.value); } }, h('option', { value: '' }, 'All categories'), S.meta.categories.map(function (c) { return h('option', { value: c.name, selected: c.name === f.category }, c.name); }));
    var type = h('select', { class: 'in', id: 'p-type', onchange: function (e) { change('type', e.target.value); } }, h('option', { value: '' }, 'Fixed and hourly'), h('option', { value: 'fixed', selected: f.type === 'fixed' }, 'Fixed price'), h('option', { value: 'hourly', selected: f.type === 'hourly' }, 'Hourly'));
    var minv = h('b', { style: 'color:var(--ink)' }, money(parseInt(f.minBudget, 10) * 100));
    var min = h('input', { type: 'range', id: 'p-min', min: 0, max: 3000, step: 100, value: f.minBudget, 'aria-label': 'Minimum fixed budget', oninput: function (e) { minv.textContent = money(parseInt(e.target.value, 10) * 100); change('minBudget', e.target.value, true); } });
    var sort = h('select', { class: 'in', id: 'p-sort', onchange: function (e) { change('sort', e.target.value); } }, [['new', 'Newest'], ['high', 'Highest budget'], ['few', 'Fewest bids']].map(function (o) { return h('option', { value: o[0], selected: o[0] === f.sort }, o[1]); }));
    var saved = h('input', { type: 'checkbox', id: 'p-saved', checked: f.saved === '1', style: 'accent-color:var(--accent);width:18px;height:18px', onchange: function (e) { if (e.target.checked && !S.me) { e.target.checked = false; authModal('login'); return; } change('saved', e.target.checked ? '1' : ''); } });
    var lab = function (t, el, id) { return h('label', { class: 'f', for: id }, t, el); };
    done(h('section', { class: 'view' },
      h('div', { class: 'head' }, h('div', null, h('h2', null, 'Browse projects'), h('p', null, 'Find open work that matches your skills, then send a bid.')), link('/post', 'btn primary', [ic('plus'), 'Post a project'])),
      h('div', { class: 'layout' },
        h('aside', { class: 'card filters', 'aria-label': 'Project filters' }, lab('Keyword', q, 'p-q'), lab('Category', cat, 'p-cat'), lab('Payment type', type, 'p-type'),
          h('label', { class: 'f', for: 'p-min' }, ['Minimum budget: ', minv], min), lab('Sort by', sort, 'p-sort'),
          h('label', { class: 'f', for: 'p-saved', style: 'grid-template-columns:auto 1fr;align-items:center;gap:10px' }, saved, 'Saved projects only'),
          h('button', { class: 'btn sm', type: 'button', onclick: function () { go('/projects'); } }, 'Reset filters')),
        h('div', null, count, listBox, pager))));
    load();
  }

  function freelancers(done, onLeave) {
    var f = { q: '', country: '', minRating: '', maxRate: '100', sort: 'rating', page: 1 }, timer = null, seq = 0;
    onLeave(function () { clearTimeout(timer); });
    var grid = h('div', { class: 'grid3', 'aria-live': 'polite' }), count = h('p', { class: 'muted sm', style: 'margin-bottom:12px' }), pager = h('div');
    function load() {
      var my = ++seq;
      api('GET', '/api/freelancers' + qs({ q: f.q, country: f.country, minRating: f.minRating, maxRate: f.maxRate !== '100' ? f.maxRate : '', sort: f.sort, page: f.page, limit: 9 })).then(function (r) {
        if (my !== seq) return;
        count.textContent = r.total + (r.total === 1 ? ' freelancer' : ' freelancers'); clear(grid);
        if (!r.items.length) grid.appendChild(h('div', { class: 'empty', style: 'grid-column:1/-1' }, 'No freelancers match. Raise the maximum rate or clear the search.'));
        r.items.forEach(function (x, i) { grid.appendChild(freelancerCard(x, i)); });
        observeReveals(grid);
        clear(pager); var pg = pagerEl(r.total, r.page, r.limit, function (n) { f.page = n; load(); }); if (pg) pager.appendChild(pg);
      }).catch(function (e) { if (my === seq) clear(grid).appendChild(errorBox(e)); });
    }
    function change(k, v, d) { f[k] = v; f.page = 1; clearTimeout(timer); if (d) timer = setTimeout(load, 300); else load(); }
    var maxv = h('b', { style: 'color:var(--ink)' }, '$100');
    var sel = function (id, opts, key) { return h('select', { class: 'in', id: id, onchange: function (e) { change(key, e.target.value); } }, opts.map(function (o) { return h('option', { value: o[0] }, o[1]); })); };
    var box = h('div', { class: 'card row', style: 'margin-bottom:20px;align-items:end' },
      h('label', { class: 'f', for: 'f-q', style: 'flex:2;min-width:180px' }, 'Skill or name', h('input', { class: 'in', id: 'f-q', placeholder: 'e.g. Figma, Python, Priya', oninput: function (e) { change('q', e.target.value.trim(), true); } })),
      h('label', { class: 'f', for: 'f-country', style: 'flex:1;min-width:140px' }, 'Country', sel('f-country', [['', 'All countries']].concat(S.meta.countries.map(function (c) { return [c, c]; })), 'country')),
      h('label', { class: 'f', for: 'f-rate', style: 'flex:1;min-width:140px' }, 'Min rating', sel('f-rate', [['', 'Any'], ['4.5', '4.5+'], ['4.8', '4.8+']], 'minRating')),
      h('label', { class: 'f', for: 'f-max', style: 'flex:1;min-width:140px' }, ['Max hourly rate: ', maxv], h('input', { type: 'range', id: 'f-max', min: 10, max: 100, step: 5, value: 100, oninput: function (e) { maxv.textContent = '$' + e.target.value; change('maxRate', e.target.value, true); } })),
      h('label', { class: 'f', for: 'f-sort', style: 'flex:1;min-width:140px' }, 'Sort', sel('f-sort', [['rating', 'Top rated'], ['jobs', 'Most jobs'], ['low', 'Lowest rate']], 'sort')));
    done(h('section', { class: 'view' }, h('div', { class: 'head' }, h('div', null, h('h2', null, 'Find freelancers'), h('p', null, 'Search by skill, rate and rating, then message someone about your project.'))), box, count, grid, pager));
    load();
  }

  function contests(done) {
    var tab = new URLSearchParams(location.search).get('category') || '';
    return api('GET', '/api/contests' + qs({ category: tab })).then(function (r) {
      var tabs = h('div', { class: 'tabs' }, [['', 'All'], ['Design', 'Design'], ['Writing', 'Writing'], ['Naming', 'Naming']].map(function (t) {
        return h('a', { href: '/contests' + qs({ category: t[0] }), 'data-link': '', class: 'nav-a', style: 'border:1px solid var(--line);border-radius:999px;padding:7px 15px;font-weight:500;' + (tab === t[0] ? 'background:var(--accent);border-color:var(--accent);color:var(--accent-ink)' : 'background:var(--surface);color:var(--muted)'), 'aria-current': tab === t[0] ? 'page' : null }, t[1]);
      }));
      done(h('section', { class: 'view' },
        h('div', { class: 'head' }, h('div', null, h('h2', null, 'Contests'), h('p', null, 'Create a prize-backed contest or enter open contests with your best work.')),
          h('button', { class: 'btn primary', type: 'button', onclick: function () { if (requireAuth(createContestModal)) createContestModal(); } }, ic('plus'), 'Create contest')), tabs,
        r.items.length ? h('div', { class: 'grid3' }, r.items.map(function (c, i) {
          return reveal(h('article', { class: 'contest' },
            h('div', { class: 'meta', style: 'justify-content:space-between' }, h('span', null, c.category), h('span', null, ic('clock'), c.days_left + (c.days_left === 1 ? ' day left' : ' days left'))),
            h('h3', { style: 'font-size:18px' }, c.title), h('p', { class: 'muted sm' }, c.description),
            h('div', { class: 'row', style: 'justify-content:space-between' }, h('div', null, h('div', { class: 'prize' }, money(c.prize_cents)), h('span', { class: 'sm muted' }, 'prize')), h('div', { class: 'right' }, h('b', { style: 'font-family:var(--f-display);font-size:20px' }, c.entries), h('div', { class: 'sm muted' }, 'entries'))),
            h('div', { class: 'row' },
              h('button', { class: 'btn', type: 'button', onclick: function () { contestModal(c); } }, 'Details'),
              h('button', { class: 'btn primary', style: 'flex:1', type: 'button', onclick: function () { if (requireAuth(function () { entryModal(c); })) entryModal(c); } }, 'Enter contest'))), (i % 3) * 90);
        })) : h('div', { class: 'empty' }, 'No open contests in this category.')));
    });
  }
  function contestModal(c) {
    var box = h('div', null, loadingEl('Loading'));
    openModal(c.title, box);
    api('GET', '/api/contests/' + c.id).then(function (r) {
      var ct = r.contest;
      clear(box).appendChild(h('div', { class: 'stack', style: 'margin-top:12px' },
        h('div', { class: 'meta', style: 'justify-content:space-between' }, h('span', null, ct.category), h('span', null, ic('clock'), ct.days_left + (ct.days_left === 1 ? ' day left' : ' days left'))),
        h('p', null, ct.description),
        h('div', { class: 'grid2' },
          h('div', { class: 'card', style: 'padding:14px' }, h('div', { class: 'sm muted' }, 'Prize'), h('b', { class: 'prize', style: 'font-size:22px' }, money(ct.prize_cents))),
          h('div', { class: 'card', style: 'padding:14px' }, h('div', { class: 'sm muted' }, 'Total entries'), h('b', { style: 'font-family:var(--f-display);font-size:22px' }, ct.entries))),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: function () { if (requireAuth(function () { entryModal(ct); })) entryModal(ct); } }, 'Submit an entry')),
        S.me ? h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:4px 0' }) : null,
        S.me ? h('h4', null, 'Your submitted entries (' + r.my_entries.length + '/3)') : null,
        S.me && !r.my_entries.length ? h('p', { class: 'sm muted' }, 'You have not entered this contest yet.') : null,
        S.me && r.my_entries.length ? h('div', { class: 'stack' }, r.my_entries.map(function (en) {
          return h('div', { class: 'contract' },
            h('div', { class: 'ct' }, h('div', null, h('b', null, en.title), h('div', { class: 'sm muted' }, en.file_name + ' · ' + Math.round(en.file_size / 1024) + ' KB')),
              h('a', { class: 'btn sm', href: '/api/entries/' + en.id + '/file', target: '_blank', rel: 'noopener' }, 'Download')),
            en.notes ? h('p', { class: 'sm muted' }, en.notes) : null);
        })) : null,
        ct.is_owner ? h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:4px 0' }) : null,
        ct.is_owner ? h('h4', null, 'All entries (' + (r.entries_list ? r.entries_list.length : 0) + ')') : null,
        ct.is_owner && r.entries_list && !r.entries_list.length ? h('p', { class: 'sm muted' }, 'No entries submitted yet.') : null,
        ct.is_owner && r.entries_list && r.entries_list.length ? h('div', { class: 'stack' }, r.entries_list.map(function (en) {
          return h('div', { class: 'contract' },
            h('div', { class: 'ct' }, h('div', null, h('b', null, en.title), h('div', { class: 'sm muted' }, 'By ' + en.author_name + ' · ' + en.file_name)),
              h('div', { class: 'row' },
                h('a', { class: 'btn sm', href: '/api/entries/' + en.id + '/file', target: '_blank', rel: 'noopener' }, 'Download'),
                h('button', {
                  class: 'btn primary sm', type: 'button', onclick: function (ev) {
                    ev.currentTarget.disabled = true;
                    api('POST', '/api/contests/' + ct.id + '/award', { entry_id: en.id }).then(function () {
                      closeModal(); toast('Winner awarded and prize released!'); render();
                    }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
                  }
                }, 'Award winner'))),
            en.notes ? h('p', { class: 'sm muted' }, en.notes) : null);
        })) : null));
    }).catch(function (e) { clear(box).appendChild(h('p', null, e.message)); });
  }
  function createContestModal() {
    var title = h('input', { class: 'in', name: 'title', maxlength: 90, required: true, placeholder: 'e.g. Modern wordmark for fintech app' });
    var cat = h('select', { class: 'in', name: 'category' }, ['Design', 'Writing', 'Naming'].map(function (c) { return h('option', { value: c }, c); }));
    var prize = h('input', { class: 'in', name: 'prize_cents', type: 'number', min: '10', max: '100000', step: '1', value: 150, required: true });
    var days = h('input', { class: 'in', name: 'days', type: 'number', min: '1', max: '30', value: 7, required: true });
    var desc = h('textarea', { class: 'in', name: 'description', maxlength: 2000, required: true, placeholder: 'Describe your brief, deliverables, and what makes a winning entry.' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Fund & launch contest');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true },
      field('Contest title', title),
      h('div', { class: 'grid2' }, field('Category', cat), field('Prize (USD, min $10)', prize)),
      field('Duration (days)', days),
      field('Brief', desc),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/contests', {
        title: title.value, category: cat.value, description: desc.value,
        prize_cents: Math.round(parseFloat(prize.value) * 100) || 0, days: parseInt(days.value, 10) || 0
      }).then(function () {
        closeModal(); toast('Contest launched and prize held in escrow'); render();
      }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Fund & launch contest'); });
    });
    openModal('Create a contest', form, true);
  }
  function entryModal(c) {
    var title = h('input', { class: 'in', name: 'title', maxlength: 80, required: true });
    var file = h('input', { class: 'in', name: 'file', type: 'file', accept: 'image/png,image/jpeg,image/webp,application/pdf', required: true });
    var notes = h('textarea', { class: 'in', name: 'notes', maxlength: 1000 });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Submit entry');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true }, field('Entry title', title), field('File', file, 'PNG, JPEG, WebP or PDF, up to 1.5 MB.'), field('Notes for the client', notes), h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null);
      var fl = file.files[0];
      if (!fl) { showErrors(form, { fields: { file: 'Choose a file' } }); return; }
      if (fl.size > 1.5 * 1024 * 1024) { showErrors(form, { fields: { file: 'File is too large (max 1.5 MB)' } }); return; }
      submitting(btn, true);
      var rd = new FileReader();
      rd.onload = function () {
        var b64 = String(rd.result).split(',')[1] || '';
        api('POST', '/api/contests/' + c.id + '/entries', { title: title.value, notes: notes.value, file: { name: fl.name, data: b64 } }).then(function () {
          closeModal(); toast('Entry submitted. Good luck!'); render();
        }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Submit entry'); });
      };
      rd.onerror = function () { showErrors(form, { fields: { file: 'Could not read that file' } }); submitting(btn, false, 'Submit entry'); };
      rd.readAsDataURL(fl);
    });
    openModal('Enter: ' + c.title, form, true);
  }

  function packagesPage(done, onLeave) {
    var f = { q: '', category: '' }, timer = null, seq = 0;
    onLeave(function () { clearTimeout(timer); });
    var grid = h('div', { class: 'grid3', 'aria-live': 'polite' });
    function load() {
      var my = ++seq;
      api('GET', '/api/packages' + qs({ q: f.q, category: f.category })).then(function (r) {
        if (my !== seq) return;
        clear(grid);
        if (!r.items.length) grid.appendChild(h('div', { class: 'empty', style: 'grid-column:1/-1' }, 'No service packages match yet.'));
        r.items.forEach(function (pk, i) {
          grid.appendChild(reveal(h('article', { class: 'contest' },
            h('div', { class: 'meta', style: 'justify-content:space-between' }, h('span', null, pk.category), h('span', null, ic('clock'), pk.delivery_days + ' days')),
            h('h3', { style: 'font-size:18px' }, pk.title),
            h('p', { class: 'muted sm' }, pk.description),
            h('div', { class: 'row', style: 'justify-content:space-between' },
              h('div', null, h('div', { class: 'prize' }, money(pk.price_cents)), h('span', { class: 'sm muted' }, 'fixed package')),
              h('div', { class: 'right' }, h('b', null, pk.freelancer.name), h('div', { class: 'sm muted' }, pk.freelancer.review_count ? Number(pk.freelancer.rating).toFixed(1) + ' ★' : 'Freelancer'))),
            h('button', { class: 'btn primary', type: 'button', onclick: function () { hirePackage(pk); } }, 'Quick-Hire now')), (i % 3) * 80));
        });
        observeReveals(grid);
      }).catch(function (e) { if (my === seq) clear(grid).appendChild(errorBox(e)); });
    }
    var box = h('div', { class: 'card row', style: 'margin-bottom:20px;align-items:end' },
      h('label', { class: 'f', style: 'flex:2;min-width:200px' }, 'Search packages', h('input', { class: 'in', placeholder: 'e.g. Landing page, Logo, Audit', oninput: function (e) { f.q = e.target.value.trim(); clearTimeout(timer); timer = setTimeout(load, 280); } })),
      h('label', { class: 'f', style: 'flex:1;min-width:160px' }, 'Category', h('select', { class: 'in', onchange: function (e) { f.category = e.target.value; load(); } }, h('option', { value: '' }, 'All categories'), S.meta.categories.map(function (c) { return h('option', { value: c.name }, c.name); }))));
    done(h('section', { class: 'view' },
      h('div', { class: 'head' },
        h('div', null, h('h2', null, 'Quick-Hire Packages'), h('p', null, 'Fixed-price deliverables you can fund into escrow and start immediately.')),
        h('button', { class: 'btn primary', type: 'button', onclick: function () { if (requireAuth(createPackageModal)) createPackageModal(); } }, ic('plus'), 'Create package')),
      box, grid));
    load();
  }
  function createPackageModal() {
    var title = h('input', { class: 'in', name: 'title', maxlength: 90, required: true, placeholder: 'e.g. Responsive SaaS landing page in 5 days' });
    var cat = h('select', { class: 'in', name: 'category' }, S.meta.categories.map(function (c) { return h('option', { value: c.name }, c.name); }));
    var price = h('input', { class: 'in', name: 'price_cents', type: 'number', min: '5', max: '100000', step: '1', value: 250, required: true });
    var days = h('input', { class: 'in', name: 'delivery_days', type: 'number', min: '1', max: '90', value: 5, required: true });
    var desc = h('textarea', { class: 'in', name: 'description', maxlength: 2000, required: true, placeholder: 'What is included, number of revisions, and deliverables.' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Publish package');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true },
      field('Package title', title),
      h('div', { class: 'grid2' }, field('Category', cat), field('Price (USD)', price)),
      field('Delivery time (days)', days),
      field('What is included', desc),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/packages', {
        title: title.value, category: cat.value, description: desc.value,
        price_cents: Math.round(parseFloat(price.value) * 100) || 0, delivery_days: parseInt(days.value, 10) || 0
      }).then(function () { closeModal(); toast('Package published'); render(); })
        .catch(function (er) { showErrors(form, er); submitting(btn, false, 'Publish package'); });
    });
    openModal('Create a Quick-Hire package', form, true);
  }
  function hirePackage(pk) {
    if (!requireAuth(function () { hirePackage(pk); })) return;
    var btn = h('button', {
      class: 'btn primary', type: 'button', onclick: function () {
        btn.disabled = true;
        api('POST', '/api/packages/' + pk.id + '/hire', {}).then(function () {
          closeModal(); toast('Order placed and funded in escrow!'); go('/dashboard');
        }).catch(function (er) { btn.disabled = false; toast(er.message, true); });
      }
    }, 'Fund ' + money(pk.price_cents) + ' & start');
    openModal('Confirm Quick-Hire', h('div', { class: 'stack', style: 'margin-top:12px' },
      h('p', null, pk.title),
      h('p', { class: 'sm muted' }, 'By ' + pk.freelancer.name + ' · Delivered in ' + pk.delivery_days + ' days · Held in escrow until you release.'),
      S.me && S.me.has_referral_discount ? h('p', { class: 'notice sm' }, 'Referral discount active: 0% platform fee on your first contract.') : null,
      h('div', { class: 'row' }, btn)), true);
  }

  function postProject(done) {
    if (!S.me) return needSignIn(done, 'Create a free account to post a project and receive bids.');
    var skills = [], pay = 'fixed';
    var title = h('input', { class: 'in', name: 'title', maxlength: 90, placeholder: 'e.g. Build a booking website for my salon', required: true });
    var desc = h('textarea', { class: 'in', name: 'description', maxlength: 4000, placeholder: 'What needs to be built or written, what you already have, and what a great result looks like.', required: true });
    var cat = h('select', { class: 'in', name: 'category' }, S.meta.categories.map(function (c) { return h('option', { value: c.name }, c.name); }));
    var dl = h('select', { class: 'in', name: 'deadline' }, ['Within 3 days', 'Within 1 week', 'Within 2 weeks', 'Within 1 month', 'Flexible'].map(function (d) { return h('option', { value: d, selected: d === 'Within 1 week' }, d); }));
    var preBudget = parseInt(new URLSearchParams(location.search).get('budget') || '0', 10);
    var min = h('input', { class: 'in', name: 'min_cents', type: 'number', min: '1', step: '0.01', value: preBudget > 0 ? Math.max(50, Math.round(preBudget * 0.7)) : 300, required: true });
    var max = h('input', { class: 'in', name: 'max_cents', type: 'number', min: '1', step: '0.01', value: preBudget > 0 ? preBudget : 800, required: true });
    var minL = h('span', null), maxL = h('span', null);
    var tagbox = h('div', { class: 'tagbox' }), tagin = h('input', { id: 'n-tagin', 'aria-label': 'Add a skill', placeholder: 'Type a skill and press Enter', maxlength: 30 });
    function drawTags() { clear(tagbox); skills.forEach(function (s, i) { tagbox.appendChild(h('span', { class: 'chip accent' }, s, h('button', { type: 'button', 'aria-label': 'Remove ' + s, onclick: function () { skills.splice(i, 1); drawTags(); } }, ic('x')))); }); tagbox.appendChild(tagin); }
    tagin.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); var v = tagin.value.trim().replace(/,$/, ''); if (v && skills.length < 8 && skills.map(function (s) { return s.toLowerCase(); }).indexOf(v.toLowerCase()) < 0) { skills.push(v); tagin.value = ''; drawTags(); tagin.focus(); } } });
    drawTags();
    function setPay(t) { pay = t; fixedBtn.setAttribute('aria-pressed', String(t === 'fixed')); hourBtn.setAttribute('aria-pressed', String(t === 'hourly')); if (t === 'hourly') { min.value = 15; max.value = 30; } else if (!preBudget) { min.value = 300; max.value = 800; } minL.textContent = t === 'hourly' ? 'Minimum rate (USD per hour)' : 'Minimum budget (USD)'; maxL.textContent = t === 'hourly' ? 'Maximum rate (USD per hour)' : 'Maximum budget (USD)'; }
    var fixedBtn = h('button', { type: 'button', onclick: function () { setPay('fixed'); } }, 'Fixed price'), hourBtn = h('button', { type: 'button', onclick: function () { setPay('hourly'); } }, 'Hourly rate');
    var TEMPLATES = [
      { label: 'Web App MVP', title: 'Build a responsive SaaS web app MVP', cat: 'Web & Software', min: 800, max: 1800, skills: ['React', 'Node.js', 'SQLite'], desc: 'We need a clean, responsive web application MVP with user authentication, dashboard, and REST API.\n\nDeliverables:\n1. Interactive UI and mobile layout\n2. Backend API + database setup\n3. Deployment guide and source code.' },
      { label: 'Brand & Logo Kit', cat: 'Design & Creative', title: 'Design a minimal modern brand identity & logo kit', min: 250, max: 600, skills: ['Logo Design', 'Figma', 'Branding'], desc: 'Looking for a minimal, memorable logo and brand kit (SVG, PNG, typography, and color palette) for our product launch.' },
      { label: 'SEO & Content Sprint', cat: 'Writing & Content', title: 'Write 6 SEO-optimized product & landing articles', min: 200, max: 450, skills: ['SEO', 'Copywriting', 'Content'], desc: 'Need 6 well-researched, conversion-focused articles (1,000+ words each) with clear headings, meta descriptions, and internal link suggestions.' }
    ];
    var tplBar = h('div', { class: 'row', style: 'margin-bottom:14px' }, h('span', { class: 'sm muted' }, 'Quick templates:'), TEMPLATES.map(function (tp) {
      return h('button', {
        class: 'btn sm', type: 'button', onclick: function () {
          title.value = tp.title; cat.value = tp.cat; desc.value = tp.desc;
          setPay('fixed'); min.value = tp.min; max.value = tp.max;
          skills = tp.skills.slice(); drawTags(); toast('Template applied');
        }
      }, tp.label);
    }));
    var btn = h('button', { class: 'btn primary lg', type: 'submit' }, 'Post project');
    var form = h('form', { class: 'card stack', novalidate: true },
      tplBar,
      field('Project title', title), field('Describe the work', desc), h('div', { class: 'grid2' }, field('Category', cat), field('Deadline', dl)),
      h('div', { class: 'f' }, h('span', null, 'Skills required'), tagbox),
      h('div', { class: 'f' }, h('span', null, 'Payment type'), h('div', { class: 'seg' }, fixedBtn, hourBtn)),
      h('div', { class: 'grid2' }, field(minL, min), field(maxL, max)), h('div', { class: 'row' }, btn, summaryEl()));
    setPay('fixed');
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/projects', { title: title.value, description: desc.value, category: cat.value, pay_type: pay, deadline: dl.value, min_cents: Math.round(parseFloat(min.value) * 100) || 0, max_cents: Math.round(parseFloat(max.value) * 100) || 0, skills: skills }).then(function () {
        toast('Project posted. Bids will appear soon.'); go('/dashboard');
      }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Post project'); });
    });
    done(h('section', { class: 'view' },
      h('div', { class: 'head' }, h('div', null, h('h2', null, 'Post a project'), h('p', null, 'Tell freelancers what you need. Posting is free.'))),
      S.me.has_referral_discount ? h('p', { class: 'notice', style: 'margin-bottom:16px' }, 'Referral perk active: 0% platform fee on your first contract!') : null,
      form));
  }

  function dashboard(done) {
    if (!S.me) return needSignIn(done, 'Sign in to see your bids, contracts and wallet.');
    return Promise.all([api('GET', '/api/me/dashboard'), api('GET', '/api/wallet/transactions')]).then(function (res) {
      var d = res[0], txns = res[1].items || [];
      var stat = function (icn, label, val, idx) { return reveal(h('div', { class: 'card stat' }, h('span', null, ic(icn), label), h('b', null, val)), (idx || 0) * 80); };
      var payOn = S.meta.payments.mode === 'stub';
      var year = d.earned_cents;
      done(h('section', { class: 'view' },
        h('div', { class: 'head' }, h('div', null, h('h2', null, 'Welcome back, ' + S.me.name.split(' ')[0]), h('p', null, 'Track bids, contracts and money in one place.')),
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: function () { moneyModal('deposit', d.balance_cents); } }, ic('plus'), 'Deposit'), h('button', { class: 'btn primary', type: 'button', onclick: function () { moneyModal('withdraw', d.balance_cents); } }, ic('wallet'), 'Withdraw'))),
        payOn ? null : h('p', { class: 'notice', style: 'margin-bottom:16px' }, 'Payments are not enabled on this server yet, so deposits and withdrawals are unavailable.'),
        h('div', { class: 'grid4' }, stat('wallet', 'Wallet balance', money(d.balance_cents), 0), stat('shield', 'Held in escrow', money(d.escrow_cents), 1), stat('trend', 'Earned, last 12 months', money(year), 2), stat('briefcase', 'My bids', d.bids.length, 3)),
        h('div', { class: 'dgrid' },
          reveal(h('div', { class: 'card' }, h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:10px' }, h('h4', null, 'Earnings, last 12 months'), h('span', { class: 'chip accent' }, money(year) + ' total')), earningsChart(d.earnings)), 80),
          reveal(h('div', { class: 'card' }, h('h4', { style: 'margin-bottom:14px' }, 'Contracts and milestones'), contractsEl(d)), 140)),
        h('div', { class: 'dgrid' },
          reveal(h('div', { class: 'card' }, h('h4', { style: 'margin-bottom:8px' }, 'My bids'), bidsTable(d.bids)), 100),
          reveal(h('div', { class: 'card' }, h('h4', { style: 'margin-bottom:8px' }, 'Projects I posted'), myProjects(d.projects)), 160)),
        S.me.referral_code ? reveal(h('div', { class: 'card row', style: 'margin-top:18px;justify-content:space-between' },
          h('div', null, h('h4', null, 'Bring your own client — 0% fee'), h('p', { class: 'sm muted', style: 'margin-top:4px' }, 'Share your invite link. Clients who join via your link pay 0% platform fee on their first escrow contract.')),
          h('div', { class: 'row' },
            h('code', { class: 'sm', style: 'padding:6px 10px;border-radius:8px;background:var(--surface2)' }, location.origin + '/?ref=' + S.me.referral_code),
            h('button', {
              class: 'btn sm primary', type: 'button', onclick: function () {
                var linkUrl = location.origin + '/?ref=' + S.me.referral_code;
                if (navigator.clipboard) navigator.clipboard.writeText(linkUrl).then(function () { toast('Referral link copied'); });
                else toast(linkUrl);
              }
            }, 'Copy link'))), 110) : null,
        reveal(h('div', { class: 'card', style: 'margin-top:18px' }, h('h4', { style: 'margin-bottom:8px' }, 'Recent wallet ledger'), transactionsEl(txns)), 120)));
    });
  }
  function transactionsEl(txns) {
    if (!txns.length) return h('p', { class: 'muted sm' }, 'No wallet transactions yet.');
    var LABELS = { deposit: 'Deposit', withdrawal: 'Withdrawal', fund: 'Funded escrow', release_credit: 'Milestone payout', contest_escrow: 'Contest prize escrow', escrow_refund: 'Escrow refund' };
    return h('div', null, txns.slice(0, 12).map(function (t) {
      var pos = t.amount_cents > 0;
      return h('div', { class: 'tx-row' },
        h('div', null, h('b', null, LABELS[t.kind] || t.kind), t.ref ? h('span', { class: 'sm muted', style: 'margin-left:8px' }, t.ref) : null),
        h('div', { class: 'row', style: 'gap:14px' },
          h('span', { class: 'sm muted' }, ago(t.created_at)),
          h('b', { style: 'font-variant-numeric:tabular-nums;color:' + (pos ? 'var(--good)' : 'var(--ink)') }, (pos ? '+' : '') + money(t.amount_cents))));
    }));
  }
  function earningsChart(rows) {
    var W = 640, H = 250, L = 48, B = 30, T = 14, R = 8, n = rows.length;
    var max = Math.max.apply(null, rows.map(function (r) { return r.cents; }).concat([0]));
    var step = max > 500000 ? 100000 : max > 100000 ? 50000 : max > 20000 ? 10000 : 2500;
    var top = Math.max(step, Math.ceil(max / step) * step);
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('class', 'chart'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Monthly earnings for the last 12 months. Total ' + money(rows.reduce(function (a, r) { return a + r.cents; }, 0)) + '.');
    function el(tag, attrs, text) { var e = document.createElementNS(SVGNS, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); if (text !== undefined) e.textContent = text; svg.appendChild(e); return e; }
    for (var v = 0; v <= top; v += step) {
      var y = H - B - (v / top) * (H - B - T);
      el('line', { 'class': 'gl', x1: L, x2: W - R, y1: y, y2: y });
      el('text', { x: L - 8, y: y + 4, 'text-anchor': 'end' }, v ? '$' + (v / 100 >= 1000 ? (v / 100000) + 'k' : v / 100) : '0');
    }
    var bw = (W - L - R) / n, MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    rows.forEach(function (r, i) {
      var hh = (r.cents / top) * (H - B - T), x = L + i * bw + bw * 0.16;
      var rect = el('rect', { 'class': 'bar' + (i === n - 1 ? ' cur' : ''), x: x, y: H - B - hh, width: bw * 0.68, height: Math.max(hh, r.cents ? 2 : 0), rx: 4, style: 'animation-delay:' + (i * 55) + 'ms' });
      rect.appendChild(Object.assign(document.createElementNS(SVGNS, 'title'), { textContent: r.month + ': ' + money(r.cents) }));
      el('text', { x: x + bw * 0.34, y: H - 10, 'text-anchor': 'middle' }, MO[parseInt(r.month.slice(5), 10) - 1]);
    });
    return svg;
  }
  function contractsEl(d) {
    if (!d.contracts.length) return h('p', { class: 'muted sm' }, 'No contracts yet. When a bid is accepted, its milestones appear here.');
    return h('div', null, d.contracts.map(function (c) {
      var emp = c.role === 'employer';
      return h('div', { class: 'contract' },
        h('div', { class: 'ct' }, h('div', null, h('b', { style: 'font-family:var(--f-display)' }, c.title), h('div', { class: 'sm muted' }, (emp ? 'You hired ' : 'Working for ') + c.counterparty)), h('span', { class: 'chip ' + (emp ? 'accent' : 'good') }, emp ? 'Employer' : 'Freelancer')),
        c.milestones.map(function (m) {
          var st = { released: ['good', 'Released'], funded: ['accent', 'Funded'], review: ['warn', 'In review'], pending: ['', 'Not funded'] }[m.status];
          var act = null;
          if (emp && m.status === 'pending') act = msBtn('Fund', m, 'fund', false);
          else if (emp && (m.status === 'funded' || m.status === 'review')) act = msBtn('Release', m, 'release', true);
          else if (!emp && m.status === 'funded') act = h('button', { class: 'btn primary sm', type: 'button', onclick: function () { submitMilestoneModal(m); } }, 'Submit work');
          var extras = [];
          if (m.status !== 'pending') extras.push(h('button', { class: 'btn sm', type: 'button', onclick: function () { invoiceModal(m); } }, 'Invoice'));
          if (m.status === 'funded' || m.status === 'review') {
            if (!m.dispute) extras.push(h('button', { class: 'btn sm', type: 'button', onclick: function () { disputeMilestoneModal(m); } }, 'Dispute'));
            if (!emp) extras.push(msBtn('Refund', m, 'refund', false));
          }
          return h('div', { class: 'stack', style: 'gap:6px' },
            h('div', { class: 'ms-row' }, h('span', { style: 'flex:1;min-width:120px' }, m.name), h('b', { style: 'font-variant-numeric:tabular-nums' }, money(m.amount_cents)), h('span', { class: 'chip ' + st[0] }, st[1]), act, extras),
            (m.submission_note || m.submission_url) ? h('div', { class: 'sm muted', style: 'padding-left:4px' },
              m.submission_note ? h('span', null, 'Deliverable: ' + m.submission_note + ' ') : null,
              m.submission_url ? h('a', { href: m.submission_url, target: '_blank', rel: 'noopener', style: 'text-decoration:underline;color:var(--ink)' }, 'Open link') : null) : null,
            m.dispute ? h('div', { class: 'notice sm' }, 'Dispute open: ' + m.dispute.reason) : null);
        }),
        (c.can_cancel || (c.status === 'completed' && !c.reviewed)) ? h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:4px' },
          c.can_cancel ? h('button', {
            class: 'btn sm', type: 'button', style: 'border-color:var(--danger);color:var(--danger)', onclick: function (ev) {
              ev.currentTarget.disabled = true;
              api('POST', '/api/contracts/' + c.id + '/cancel', {}).then(function () { toast('Contract cancelled'); render(); }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
            }
          }, 'Cancel contract') : null,
          (c.status === 'completed' && !c.reviewed) ? h('button', { class: 'btn primary sm', type: 'button', onclick: function () { reviewModal(c); } }, ic('star'), 'Leave review') : null) : null);
    }));
  }
  function reviewModal(c) {
    var score = 5;
    var picks = h('div', { class: 'star-pick', role: 'group', 'aria-label': 'Rating' });
    function drawStars() {
      clear(picks);
      [1, 2, 3, 4, 5].forEach(function (n) {
        picks.appendChild(h('button', { type: 'button', 'aria-pressed': String(n <= score), onclick: function () { score = n; drawStars(); } }, ic('star'), n));
      });
    }
    drawStars();
    var comment = h('textarea', { class: 'in', name: 'comment', maxlength: 1000, placeholder: 'Share how it was working with ' + c.counterparty + '...' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Submit review');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true },
      h('div', { class: 'f' }, h('span', null, 'Rating'), picks),
      field('Review (optional)', comment),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/contracts/' + c.id + '/review', { rating: score, comment: comment.value }).then(function () {
        closeModal(); toast('Review submitted'); render();
      }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Submit review'); });
    });
    openModal('Review ' + c.counterparty, form, true);
  }
  function msBtn(label, m, action, primary) {
    return h('button', {
      class: 'btn sm' + (primary ? ' primary' : ''), type: 'button', onclick: function (e) {
        var b = e.currentTarget; b.disabled = true;
        api('POST', '/api/milestones/' + m.id + '/' + action, {}, { 'Idempotency-Key': (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '') }).then(function () {
          toast(action === 'fund' ? 'Milestone funded and held in escrow' : action === 'release' ? 'Payment released' : action === 'refund' ? 'Escrow refunded to client' : 'Submitted for review'); render();
        }).catch(function (er) { b.disabled = false; toast(er.message, true); });
      }
    }, label);
  }
  function submitMilestoneModal(m) {
    var note = h('textarea', { class: 'in', name: 'note', maxlength: 1000, placeholder: 'Summarize what you built or delivered...' });
    var url = h('input', { class: 'in', name: 'url', type: 'url', maxlength: 300, placeholder: 'https://github.com/... or Figma / Drive link (optional)' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Submit for review');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true },
      field('Deliverable summary', note),
      field('Deliverable link (optional)', url),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/milestones/' + m.id + '/submit', { note: note.value, url: url.value }, { 'Idempotency-Key': (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).replace(/[^A-Za-z0-9_-]/g, '') })
        .then(function () { closeModal(); toast('Submitted for review'); render(); })
        .catch(function (er) { showErrors(form, er); submitting(btn, false, 'Submit for review'); });
    });
    openModal('Submit work: ' + m.name, form, true);
  }
  function invoiceModal(m) {
    var box = h('div', null, loadingEl('Loading'));
    openModal('Escrow Invoice', box, true);
    api('GET', '/api/milestones/' + m.id + '/invoice').then(function (r) {
      var inv = r.invoice;
      $('#sheet-title').textContent = 'Invoice ' + inv.number;
      clear(box).appendChild(h('div', { class: 'stack', style: 'margin-top:12px' },
        h('div', { class: 'est-rows', style: 'border-top:0;padding-top:0' },
          h('div', { class: 'est-row' }, h('span', { class: 'muted' }, 'Contract'), h('b', null, inv.contract_title)),
          h('div', { class: 'est-row' }, h('span', { class: 'muted' }, 'Milestone'), h('b', null, inv.milestone_name)),
          h('div', { class: 'est-row' }, h('span', { class: 'muted' }, 'Client'), h('span', null, inv.client_name)),
          h('div', { class: 'est-row' }, h('span', { class: 'muted' }, 'Freelancer'), h('span', null, inv.freelancer_name)),
          h('div', { class: 'est-row' }, h('span', { class: 'muted' }, 'Status'), h('span', null, inv.status)),
          h('div', { class: 'est-row', style: 'padding-top:8px;border-top:1px solid var(--line)' }, h('span', { class: 'muted' }, 'Gross amount'), h('b', null, money(inv.gross_cents))),
          h('div', { class: 'est-row' }, h('span', { class: 'muted' }, 'Platform fee (' + (inv.fee_bps / 100) + '%)'), h('b', null, money(inv.fee_cents))),
          h('div', { class: 'est-row', style: 'padding-top:8px;border-top:1px solid var(--line)' }, h('b', null, 'Net payout'), h('b', null, money(inv.net_cents)))),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: function () { window.print(); } }, 'Print / Save PDF'))));
    }).catch(function (e) { clear(box).appendChild(h('p', null, e.message)); });
  }
  function disputeMilestoneModal(m) {
    var reason = h('textarea', { class: 'in', name: 'reason', maxlength: 1000, required: true, placeholder: 'Explain the issue clearly (at least 10 characters)...' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Open dispute');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true },
      field('Reason for dispute', reason),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/milestones/' + m.id + '/dispute', { reason: reason.value })
        .then(function () { closeModal(); toast('Dispute opened'); render(); })
        .catch(function (er) { showErrors(form, er); submitting(btn, false, 'Open dispute'); });
    });
    openModal('Dispute milestone: ' + m.name, form, true);
  }
  function bidsTable(bids) {
    if (!bids.length) return h('p', { class: 'muted sm' }, 'No bids yet. Browse projects to place your first one.');
    return h('div', { class: 'tw' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Project'), h('th', { class: 'num' }, 'My bid'), h('th', null, 'Status'), h('th', null, ''))),
      h('tbody', null, bids.map(function (b) {
        return h('tr', null, h('td', null, b.title), h('td', { class: 'num' }, b.pay_type === 'hourly' ? money(b.amount_cents) + '/hr' : money(b.amount_cents)),
          h('td', null, h('span', { class: 'chip' + (b.status === 'accepted' ? ' good' : '') }, b.status)),
          h('td', { class: 'right' }, b.status === 'pending' ? h('button', {
            class: 'btn sm', type: 'button', onclick: function (ev) {
              ev.currentTarget.disabled = true;
              api('POST', '/api/bids/' + b.id + '/withdraw', {}).then(function () { toast('Bid withdrawn'); render(); }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
            }
          }, 'Withdraw') : null));
      }))));
  }
  function myProjects(list) {
    if (!list.length) return h('p', { class: 'muted sm' }, 'You have not posted a project yet.');
    return h('div', null, list.map(function (p) {
      return h('div', { class: 'mrow', style: 'padding:10px 0;border-bottom:1px solid var(--line)' }, h('span', { class: 'nm' }, h('b', null, p.title), h('div', { class: 'sm muted' }, p.pay_type === 'hourly' ? '$' + p.min_cents / 100 + ' - $' + p.max_cents / 100 + '/hr' : money(p.min_cents) + ' - ' + money(p.max_cents))),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { projectModal(p.id); } }, p.bid_count + (p.bid_count === 1 ? ' bid' : ' bids')),
        p.status === 'open' ? h('button', {
          class: 'btn sm', type: 'button', onclick: function (ev) {
            ev.currentTarget.disabled = true;
            api('POST', '/api/projects/' + p.id + '/close', {}).then(function () { toast('Project closed'); render(); }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
          }
        }, 'Close') : null,
        h('span', { class: 'chip ' + (p.status === 'open' ? 'good' : '') }, p.status));
    }));
  }
  function moneyModal(kind, balance) {
    if (S.meta.payments.mode !== 'stub') { toast('Payments are not enabled on this server yet', true); return; }
    var dep = kind === 'deposit';
    var amt = h('input', { class: 'in', name: 'amount_cents', type: 'number', min: '1', max: '10000', step: '0.01', value: dep ? 500 : Math.min(200, balance / 100), required: true });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, dep ? 'Deposit' : 'Withdraw');
    var key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).replace(/[^A-Za-z0-9_-]/g, '');
    var form = h('form', { class: 'stack', style: 'margin-top:14px', novalidate: true }, h('p', { class: 'sm muted' }, 'Balance: ' + money(balance) + '. Test mode: no real money moves.'), field('Amount (USD)', amt), h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/wallet/' + kind, { amount_cents: Math.round(parseFloat(amt.value) * 100) || 0 }, { 'Idempotency-Key': key }).then(function () { closeModal(); toast(dep ? 'Deposit complete' : 'Withdrawal complete'); render(); })
        .catch(function (er) { showErrors(form, er); submitting(btn, false, dep ? 'Deposit' : 'Withdraw'); });
    });
    openModal(dep ? 'Deposit funds' : 'Withdraw funds', form, true);
  }

  function messages(done, onLeave) {
    if (!S.me) return needSignIn(done, 'Sign in to talk to clients and freelancers.');
    return api('GET', '/api/threads').then(function (r) {
      var cur = parseInt(new URLSearchParams(location.search).get('t') || '0', 10) || (r.threads[0] && r.threads[0].id) || 0;
      var threadsBox = h('div', { class: 'threads', role: 'group', 'aria-label': 'Conversations' }), phead = h('div', { class: 'ph' }), msgs = h('div', { class: 'msgs', 'aria-live': 'polite' });
      var last = 0, timer = null, alive = true;
      onLeave(function () { alive = false; clearTimeout(timer); });
      function drawThreads() {
        clear(threadsBox);
        if (!r.threads.length) threadsBox.appendChild(h('p', { class: 'muted sm', style: 'padding:16px' }, 'No conversations yet. Message a freelancer or a bidder to start one.'));
        r.threads.forEach(function (t) {
          threadsBox.appendChild(h('button', { class: 'thread', type: 'button', 'aria-current': t.id === cur ? 'true' : 'false', onclick: function () { cur = t.id; history.replaceState(null, '', '/messages?t=' + cur); drawThreads(); loadMsgs(true); } },
            avatar(t.other.name, t.other.id), h('div', { style: 'min-width:0' }, h('b', null, t.other.name + (t.unread ? ' (' + t.unread + ')' : '')), h('span', null, t.last_body || 'No messages yet'))));
        });
      }
      function bubble(m) { return h('div', { class: 'm' + (m.mine ? ' me' : '') }, m.body, h('small', null, new Date(m.created_at).toLocaleString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }))); }
      function loadMsgs(reset) {
        var t = r.threads.filter(function (x) { return x.id === cur; })[0];
        if (!t) { clear(phead); clear(msgs); return Promise.resolve(); }
        if (reset) { last = 0; clear(msgs); clear(phead).appendChild(avatar(t.other.name, t.other.id)); phead.appendChild(h('div', null, h('b', { style: 'font-family:var(--f-display)' }, t.other.name), h('div', { class: 'sm muted' }, t.subject || 'Conversation'))); }
        return api('GET', '/api/threads/' + cur + '/messages' + (reset ? '' : qs({ after: last }))).then(function (m) {
          if (!alive) return;
          m.messages.forEach(function (x) { msgs.appendChild(bubble(x)); last = Math.max(last, x.id); });
          if (m.messages.length) { msgs.scrollTop = msgs.scrollHeight; refreshCounts().then(drawAuth); }
        }).catch(function () { });
      }
      function poll() { if (!alive) return; timer = setTimeout(function () { if (document.hidden) return poll(); loadMsgs(false).then(poll); }, 5000); }
      var input = h('input', { class: 'in', id: 'msgin', placeholder: 'Write a message', 'aria-label': 'Message', maxlength: 2000, autocomplete: 'off' });
      var form = h('form', { class: 'composer' }, input, h('button', { class: 'btn primary', type: 'submit' }, ic('send'), 'Send'));
      form.addEventListener('submit', function (e) {
        e.preventDefault(); var v = input.value.trim(); if (!v || !cur) return; input.value = '';
        api('POST', '/api/threads/' + cur + '/messages', { body: v }).then(function (res) { msgs.appendChild(bubble(res.message)); msgs.scrollTop = msgs.scrollHeight; })
          .catch(function (er) { input.value = v; toast(er.message, true); });
      });
      drawThreads();
      done(h('section', { class: 'view' }, h('div', { class: 'head' }, h('div', null, h('h2', null, 'Messages'), h('p', null, 'Talk to clients and freelancers before and during a project.'))),
        h('div', { class: 'card pad0 chat' }, threadsBox, h('div', { class: 'pane' }, phead, msgs, form))));
      loadMsgs(true).then(poll);
    });
  }

  function pricing(done) {
    var plans = [['Free', 0, ['8 bids per month', 'Standard support', 'Basic profile', S.meta.fee_bps / 100 + '% fee on released payments']],
    ['Plus', 5, ['More bids', 'Highlighted profile', 'Email support']], ['Professional', 19, ['Priority in search', 'Chat support', 'Lower fees', 'Skill badges']], ['Premier', 49, ['Unlimited bids', 'Featured in search', 'Dedicated manager']]];
    done(h('section', { class: 'view' },
      h('div', { class: 'head', style: 'justify-content:center;text-align:center' }, h('div', null, h('h2', null, 'Memberships'), h('p', { style: 'margin-inline:auto' }, 'The Free plan is live. Paid plans are not available yet.'))),
      h('div', { class: 'grid4', style: 'align-items:stretch' }, plans.map(function (p) {
        var free = p[1] === 0;
        return h('div', { class: 'card plan' + (free ? ' hot' : '') }, h('h3', { style: 'font-size:20px' }, p[0]),
          h('div', null, h('span', { class: 'p' }, free ? '$0' : '$' + p[1]), h('span', { class: 'muted sm' }, free ? ' / month' : ' / month, planned')),
          h('ul', null, p[2].map(function (f) { return h('li', null, ic('check'), f); })),
          h('button', { class: 'btn', style: 'margin-top:auto', type: 'button', disabled: true }, free ? 'Included' : 'Coming soon'));
      })),
      h('div', { class: 'section faq' }, h('h3', { style: 'font-size:26px;margin-bottom:12px' }, 'Questions'),
        [['How does milestone escrow work?', 'The client deposits the amount for a milestone before work starts. The money is held until the client approves the delivery and releases it.'],
        ['What fees does Freelanze charge?', 'Posting is free. A ' + S.meta.fee_bps / 100 + '% service fee is taken from each released milestone.'],
        ['How many bids can I place?', 'The Free plan allows ' + S.meta.free_bids_per_month + ' bids per calendar month.'],
        ['What if I am not happy with the result?', 'Dispute handling is not available yet. Do not release a milestone until you are satisfied with the work.']].map(function (q) {
          return h('details', null, h('summary', null, q[0]), h('p', null, q[1]));
        }))));
  }

  function termsPage(done) {
    done(h('section', { class: 'view' },
      h('div', { class: 'head' }, h('div', null, h('h2', null, 'Terms & Escrow Rules'), h('p', null, 'Clear rules for clients, freelancers, milestones, and contest prizes.'))),
      h('div', { class: 'card stack' },
        h('h3', null, '1. Milestone Escrow'),
        h('p', { class: 'muted' }, 'Clients fund each milestone into escrow before work begins. Funds remain locked until the client releases payment upon delivery or the freelancer issues a voluntary refund.'),
        h('h3', null, '2. Platform Fee'),
        h('p', { class: 'muted' }, 'Posting projects is free. A ' + (S.meta.fee_bps / 100) + '% service fee is deducted from each released milestone or awarded contest prize.'),
        h('h3', null, '3. Disputes & Cancellations'),
        h('p', { class: 'muted' }, 'Unfunded contracts can be cancelled by either party. Funded milestones can be disputed by either party to pause release and coordinate a resolution or refund.'),
        h('h3', null, '4. Payment Mode'),
        h('p', { class: 'muted' }, S.meta.payments.mode === 'stub' ? 'This environment runs in test mode (no real money moves).' : 'Real-money deposits and withdrawals require an active payment provider.'))));
  }
  function privacyPage(done) {
    done(h('section', { class: 'view' },
      h('div', { class: 'head' }, h('div', null, h('h2', null, 'Privacy Policy'), h('p', null, 'What Freelanze stores, why, and how you control your data.'))),
      h('div', { class: 'card stack' },
        h('h3', null, '1. Data We Collect'),
        h('p', { class: 'muted' }, 'We store your account name, email, hashed password, profile details, messages, bids, contracts, and double-entry ledger records.'),
        h('h3', null, '2. Your Rights & Controls'),
        h('p', { class: 'muted' }, 'From Settings and privacy, you can export all personal data held about you as JSON at any time, or permanently delete your account once your wallet is empty and no active contracts remain.'),
        h('h3', null, '3. Security'),
        h('p', { class: 'muted' }, 'Sessions use HttpOnly cookies with SHA-256 hashed tokens, per-session CSRF protection, and strict Content Security Policy headers.'))));
  }

  function verifyPage(done) {
    var tok = new URLSearchParams(location.search).get('token') || '';
    if (!tok) {
      done(h('section', { class: 'view' }, h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Missing verification token'), h('p', { style: 'margin:10px 0 18px' }, 'Open the verification link from your email.'), link('/', 'btn primary', 'Back to home'))));
      return;
    }
    return api('POST', '/api/auth/verify-email', { token: tok }).then(function () {
      if (S.me) S.me.email_verified = true;
      done(h('section', { class: 'view' }, h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Email verified'), h('p', { style: 'margin:10px 0 18px' }, 'Your email address has been verified.'), link('/dashboard', 'btn primary', 'Go to workspace'))));
    }).catch(function (e) {
      done(h('section', { class: 'view' }, h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Verification failed'), h('p', { style: 'margin:10px 0 18px' }, e.message), link('/', 'btn primary', 'Back to home'))));
    });
  }
  function resetPasswordPage(done) {
    var tok = new URLSearchParams(location.search).get('token') || '';
    if (!tok) {
      done(h('section', { class: 'view' }, h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Invalid reset link'), h('p', { style: 'margin:10px 0 18px' }, 'Request a new password reset link from Sign in.'), link('/', 'btn primary', 'Back to home'))));
      return;
    }
    var pw = h('input', { class: 'in', name: 'new_password', type: 'password', autocomplete: 'new-password', required: true, maxlength: 128 });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Update password');
    var form = h('form', { class: 'card stack', style: 'max-width:440px;margin:40px auto', novalidate: true },
      h('h3', null, 'Set a new password'),
      field('New password', pw, 'At least 10 characters.'),
      h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      api('POST', '/api/auth/reset-password', { token: tok, new_password: pw.value }).then(function () {
        toast('Password updated. You can now sign in.');
        go('/');
        authModal('login');
      }).catch(function (er) { showErrors(form, er); submitting(btn, false, 'Update password'); });
    });
    done(h('section', { class: 'view' }, form));
  }
  function adminPage(done) {
    if (!S.me) return needSignIn(done, 'Sign in with an admin account to resolve disputes.');
    if (!S.me.is_admin) {
      done(h('section', { class: 'view' }, h('div', { class: 'empty', style: 'margin-top:40px' }, h('h2', null, 'Admin access required'), h('p', { style: 'margin:10px 0 18px' }, 'Add your email to ADMIN_EMAILS to access founder dispute resolution.'), link('/dashboard', 'btn primary', 'Back to workspace'))));
      return;
    }
    return api('GET', '/api/admin/disputes').then(function (r) {
      done(h('section', { class: 'view' },
        h('div', { class: 'head' }, h('div', null, h('h2', null, 'Dispute Resolution'), h('p', null, 'Review disputed milestones and release or refund escrowed funds.'))),
        r.items.length ? h('div', { class: 'stack' }, r.items.map(function (d) {
          var open = d.status === 'open';
          return h('div', { class: 'card stack', style: 'gap:12px' },
            h('div', { class: 'ct' },
              h('div', null, h('b', { style: 'font-family:var(--f-display);font-size:17px' }, d.contract_title + ' — ' + d.milestone_name),
                h('div', { class: 'sm muted' }, 'Client: ' + d.employer_name + ' · Freelancer: ' + d.freelancer_name + ' · Opened by ' + d.opened_by_name)),
              h('div', { class: 'right' }, h('b', { style: 'font-family:var(--f-display);font-size:18px' }, money(d.amount_cents)), h('div', { class: 'sm muted' }, d.status))),
            h('p', { class: 'sm' }, 'Dispute reason: ' + d.reason),
            d.submission_note ? h('p', { class: 'sm muted' }, 'Deliverable: ' + d.submission_note) : null,
            open ? h('div', { class: 'row' },
              h('button', {
                class: 'btn sm', type: 'button', style: 'border-color:var(--danger);color:var(--danger)', onclick: function (ev) {
                  ev.currentTarget.disabled = true;
                  api('POST', '/api/admin/disputes/' + d.id + '/resolve', { decision: 'refund' }).then(function () { toast('Refunded to client'); render(); }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
                }
              }, 'Force refund client'),
              h('button', {
                class: 'btn primary sm', type: 'button', onclick: function (ev) {
                  ev.currentTarget.disabled = true;
                  api('POST', '/api/admin/disputes/' + d.id + '/resolve', { decision: 'release' }).then(function () { toast('Released to freelancer'); render(); }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
                }
              }, 'Force release to freelancer')) : null);
        })) : h('div', { class: 'empty' }, 'No disputes in the queue.')));
    });
  }

  function settings(done) {
    if (!S.me) return needSignIn(done, 'Sign in to manage your profile and privacy.');
    var u = S.me;
    var name = h('input', { class: 'in', name: 'name', value: u.name, maxlength: 60 }), headline = h('input', { class: 'in', name: 'headline', value: u.headline || '', maxlength: 120 });
    var country = h('input', { class: 'in', name: 'country', value: u.country || '', maxlength: 56 });
    var rate = h('input', { class: 'in', name: 'hourly_rate_cents', type: 'number', min: '1', step: '0.01', value: u.hourly_rate_cents ? u.hourly_rate_cents / 100 : '' });
    var skills = h('input', { class: 'in', name: 'skills', value: (u.skills || []).join(', '), placeholder: 'React, Figma, SEO' });
    var fl = h('input', { type: 'checkbox', id: 'is-fl', checked: !!u.is_freelancer, style: 'accent-color:var(--accent);width:18px;height:18px' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Save profile');
    var form = h('form', { class: 'card stack', novalidate: true }, h('h3', { style: 'font-size:20px' }, 'Profile'),
      h('label', { class: 'f', for: 'is-fl', style: 'grid-template-columns:auto 1fr;align-items:center;gap:10px' }, fl, 'List me in the freelancer directory'),
      field('Name', name), field('Headline', headline), h('div', { class: 'grid2' }, field('Country', country), field('Hourly rate (USD)', rate)), field('Skills', skills, 'Separate with commas, up to 10.'), h('div', { class: 'row' }, btn, summaryEl()));
    form.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(form, null); submitting(btn, true);
      var r = parseFloat(rate.value);
      api('PATCH', '/api/me', { name: name.value, headline: headline.value, country: country.value, hourly_rate_cents: isFinite(r) && rate.value !== '' ? Math.round(r * 100) : null, is_freelancer: fl.checked, skills: skills.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean) })
        .then(function (res) { S.me = res.user; drawAuth(); toast('Profile saved'); submitting(btn, false, 'Save profile'); })
        .catch(function (er) { if (er.fields && er.fields.hourly_rate_cents) er.fields.hourly_rate_cents = er.fields.hourly_rate_cents; showErrors(form, er); submitting(btn, false, 'Save profile'); });
    });
    var cur = h('input', { class: 'in', name: 'current_password', type: 'password', autocomplete: 'current-password', maxlength: 128 }), nw = h('input', { class: 'in', name: 'new_password', type: 'password', autocomplete: 'new-password', maxlength: 128 });
    var pbtn = h('button', { class: 'btn', type: 'submit' }, 'Change password');
    var pform = h('form', { class: 'card stack', novalidate: true }, h('h3', { style: 'font-size:20px' }, 'Password'), field('Current password', cur), field('New password', nw, 'At least 10 characters. Other devices are signed out.'), h('div', { class: 'row' }, pbtn, summaryEl()));
    pform.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(pform, null); submitting(pbtn, true);
      api('POST', '/api/auth/change-password', { current_password: cur.value, new_password: nw.value }).then(function () { cur.value = ''; nw.value = ''; toast('Password changed'); submitting(pbtn, false, 'Change password'); })
        .catch(function (er) { showErrors(pform, er); submitting(pbtn, false, 'Change password'); });
    });
    var delpw = h('input', { class: 'in', name: 'password', type: 'password', autocomplete: 'current-password', maxlength: 128 });
    var dbtn = h('button', { class: 'btn', type: 'submit', style: 'border-color:var(--danger);color:var(--danger)' }, 'Delete my account');
    var dform = h('form', { class: 'card stack', novalidate: true }, h('h3', { style: 'font-size:20px' }, 'Your data'),
      h('p', { class: 'sm muted' }, 'Download everything we hold about you as a JSON file. Deleting your account removes your profile, skills, saved projects, notifications and contest files, and blanks the text of your projects and bids. Messages you sent stay visible to the people you wrote to, under the name Deleted user. Contract and payment records are kept without your name. Your wallet must be empty and you must have no active contracts.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: exportData }, 'Download my data')),
      h('hr', { style: 'border:0;border-top:1px solid var(--line)' }), field('Confirm your password to delete', delpw), h('div', { class: 'row' }, dbtn, summaryEl()));
    dform.addEventListener('submit', function (e) {
      e.preventDefault(); showErrors(dform, null); submitting(dbtn, true);
      api('DELETE', '/api/me', { password: delpw.value }).then(function () { S.me = null; S.unreadN = 0; S.unreadM = 0; return api('GET', '/api/me').then(function (r) { S.csrf = r.csrf; }); })
        .then(function () { drawAuth(); toast('Your account was deleted'); go('/'); }).catch(function (er) { showErrors(dform, er); submitting(dbtn, false, 'Delete my account'); });
    });
    var portBox = h('div', { class: 'card stack' }, h('h3', { style: 'font-size:20px' }, 'Portfolio showcase'), loadingEl('Loading'));
    api('GET', '/api/me/portfolio').then(function (r) {
      clear(portBox).appendChild(h('h3', { style: 'font-size:20px' }, 'Portfolio showcase'));
      if (r.items.length) {
        r.items.forEach(function (it) {
          portBox.appendChild(h('div', { class: 'contract' },
            h('div', { class: 'ct' }, h('div', null, h('b', null, it.title), it.summary ? h('div', { class: 'sm muted' }, it.summary) : null),
              h('button', {
                class: 'btn sm', type: 'button', onclick: function () {
                  api('DELETE', '/api/portfolio/' + it.id, {}).then(function () { toast('Removed'); render(); });
                }
              }, 'Remove'))));
        });
      }
      if (r.items.length < 6) {
        var pt = h('input', { class: 'in', name: 'title', maxlength: 80, placeholder: 'Project title (e.g. Fintech Dashboard UI)', required: true });
        var pu = h('input', { class: 'in', name: 'url', type: 'url', maxlength: 300, placeholder: 'https://... (optional)' });
        var ps = h('textarea', { class: 'in', name: 'summary', maxlength: 400, placeholder: 'Short outcome or tech stack...' });
        var pSub = h('button', { class: 'btn primary sm', type: 'submit' }, 'Add portfolio item');
        var pf = h('form', { class: 'stack', novalidate: true }, field('Title', pt), field('Link (optional)', pu), field('Summary (optional)', ps), h('div', { class: 'row' }, pSub, summaryEl()));
        pf.addEventListener('submit', function (ev) {
          ev.preventDefault(); showErrors(pf, null); submitting(pSub, true);
          api('POST', '/api/portfolio', { title: pt.value, url: pu.value, summary: ps.value }).then(function () {
            toast('Portfolio item added'); render();
          }).catch(function (er) { showErrors(pf, er); submitting(pSub, false, 'Add portfolio item'); });
        });
        portBox.appendChild(pf);
      }
    }).catch(function () { });

    done(h('section', { class: 'view' },
      h('div', { class: 'head' },
        h('div', null, h('h2', null, 'Settings and privacy'), h('p', null, u.email + (u.email_verified ? ' · Verified' : ' · Unverified'))),
        !u.email_verified ? h('button', {
          class: 'btn', type: 'button', onclick: function (ev) {
            ev.currentTarget.disabled = true;
            api('POST', '/api/auth/resend-verification', {}).then(function () { toast('Verification email sent'); }).catch(function (er) { ev.currentTarget.disabled = false; toast(er.message, true); });
          }
        }, 'Resend verification email') : null),
      h('div', { class: 'grid2', style: 'align-items:start' }, h('div', { class: 'stack' }, form, portBox, pform), dform)));
  }
  function exportData() {
    api('GET', '/api/me/export').then(function (data) {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var a = h('a', { href: URL.createObjectURL(blob), download: 'freelanze-my-data.json' }); document.body.appendChild(a); a.click(); a.remove();
      toast('Download started');
    }).catch(function (e) { toast(e.message, true); });
  }

  /* ---------- theme, menu, boot ---------- */
  function setTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('freelanze-theme', t); } catch (e) { /* storage blocked */ }
    var btn = $('#themebtn');
    var icon = ic(t === 'dark' ? 'sun' : 'moon');
    icon.classList.add('theme-ico');
    clear(btn).appendChild(icon);
    btn.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }
  $('#themebtn').addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduced) { setTheme(next); return; }
    var rect = this.getBoundingClientRect();
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    var endR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    var vt = document.startViewTransition(function () { setTheme(next); });
    vt.ready.then(function () {
      document.documentElement.animate(
        { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + endR + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 760, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(function () { });
  });
  clear($('#bellbtn')).appendChild(ic('bell')); $('#bellbtn').appendChild(h('span', { class: 'dot', id: 'ndot', hidden: true }, '0'));
  $('#menubtn').appendChild(ic('menu'));
  $('#menubtn').addEventListener('click', function () { var d = $('#drawer'); var open = d.classList.toggle('open'); this.setAttribute('aria-expanded', String(open)); });
  (function captureRef() {
    var ref = new URLSearchParams(location.search).get('ref');
    if (ref) { try { localStorage.setItem('freelanze-ref', ref.slice(0, 32)); } catch (e) { /* storage blocked */ } }
  })();
  (function initCurrency() {
    var sel = $('#currbtn');
    if (!sel) return;
    try { var saved = localStorage.getItem('freelanze-currency'); if (saved && CURRENCIES[saved]) S.cur = saved; } catch (e) { /* storage blocked */ }
    Object.keys(CURRENCIES).forEach(function (k) {
      sel.appendChild(h('option', { value: k, selected: k === S.cur }, k + ' ' + CURRENCIES[k].sym));
    });
    sel.addEventListener('change', function () {
      S.cur = sel.value;
      try { localStorage.setItem('freelanze-currency', S.cur); } catch (e) { /* storage blocked */ }
      render();
    });
  })();
  (function initTheme() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t !== 'dark' && t !== 'light') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    setTheme(t);
  })();

  Promise.all([api('GET', '/api/me'), api('GET', '/api/meta')]).then(function (rs) {
    S.me = rs[0].user; S.csrf = rs[0].csrf; S.unreadN = rs[0].unread_notifications; S.unreadM = rs[0].unread_messages; S.meta = rs[1];
    drawAuth(); render();
  }).catch(function (e) {
    clear($('#main')).appendChild(errorBox(e));
  });
})();
