/* Прототип единой админки (PUBLIC_ADMIN_DEMO=1): вместо сервера отвечает копия с боя из window.__AK_DEMO.
   Подменяет fetch и XMLHttpRequest только для /ak-save/* (админка сайта) и /api/admin/* (админка магазина,
   она открыта во фрейме и берёт данные у родительской страницы). Наружу ничего не уходит: правки живут
   в памяти вкладки, сохранение товаров «проходит» без коммита, действия магазина отвечают «в прототипе не сохраняется». */
(function () {
  var D = window.__AK_DEMO;
  try { if (!D && window.parent !== window) D = window.parent.__AK_DEMO; } catch (e) {}
  D = D || {};
  window.__AK_DEMO = D;
  try {
    if (!sessionStorage.getItem('ak_admin_auth') && !localStorage.getItem('ak_admin_keep')) {
      sessionStorage.setItem('ak_admin_auth', JSON.stringify({ login: 'prototype', pass: 'prototype' }));
    }
  } catch (e) {}
  var NO = 'Это прототип – действие не сохраняется';
  var now = function () { return new Date().toISOString().replace(/\.\d+Z$/, 'Z'); };
  var crm = D.crm || (D.crm = {});
  var promos = D.promo || (D.promo = []);
  var lastSha = '';

  function ok(o, s) { return { status: s || 200, body: o }; }
  function err(text, s) { return { status: s || 409, body: { error: text, message: text } }; }
  function parse(b) { try { return typeof b === 'string' ? JSON.parse(b) : b || {}; } catch (e) { return {}; } }

  function akSave(method, path, q, body) {
    if (method === 'GET' && path === '/zayavki') {
      var list = ((D.zayavki && D.zayavki.orders) || []).map(function (o) {
        var c = crm[o.num];
        return c ? Object.assign({}, o, { crm: Object.assign({}, o.crm || {}, c) }) : o;
      });
      return ok({ orders: list, at: (D.zayavki && D.zayavki.at) || now() });
    }
    if (method === 'GET' && path === '/metrika') return ok(Object.assign({ running: false }, D.metrika || { views: {} }));
    if (path === '/metrika/refresh') return ok({ ok: true, running: false, note: NO });
    if (method === 'GET' && path === '/promo') return ok({ promotions: promos });
    if (method === 'POST' && path === '/promo') {
      var b = parse(body);
      if (b.delete) { D.promo = promos = promos.filter(function (p) { return p.id !== b.delete; }); return ok({ deleted: b.delete }); }
      var id = b.id || 'demo-' + Date.now();
      var row = Object.assign({ id: id, used: 0, reserved: 0, discountTotalRub: 0, createdAt: now() }, b.promo, { updatedAt: now() });
      D.promo = promos = promos.filter(function (p) { return p.id !== id; }).concat([row]);
      return ok({ id: id });
    }
    if (method === 'POST' && path === '/crm') {
      var c = parse(body), e = crm[c.num] || {}, t = now();
      e.log = e.log || [];
      if (c.kind === 'comment') { e.comments = (e.comments || []).concat([{ at: t, who: 'прототип', text: String(c.value) }]); }
      else if (c.kind === 'test') { e.test = !!c.value; e.log.push({ at: t, who: 'прототип', text: c.value ? 'Отмечен как тестовый' : 'Снята отметка «тестовый»' }); }
      else { e[c.kind] = c.value; if (c.kind === 'status' && c.value === 'delivered') e.deliveredAt = t; e.log.push({ at: t, who: 'прототип', text: (c.kind === 'stage' ? 'Этап: ' : 'Статус: ') + c.value }); }
      e.at = t; crm[c.num] = e;
      return ok({ num: c.num, crm: e, shop: c.kind === 'status' ? { ok: false, message: NO } : undefined });
    }
    if (method === 'POST' && path === '/commit') { lastSha = 'prototype' + Date.now(); return ok({ sha: lastSha }); }
    if (method === 'GET' && path === '/state') return ok({ head: lastSha, deployed: lastSha, at: now(), done: true, failed: false });
    if (method === 'GET' && path === '/file') return { file: q.get('path') };
    return err(NO, 404);
  }

  function shop(method, path, search, body) {
    var S = D.shop || {};
    if (method === 'POST') {
      if (path === '/api/admin/logout' || path === '/api/admin/logout-all') return ok({ ok: true });
      return err(NO);
    }
    var hit = S[path + search] || S[path];
    if (/^\/api\/admin\/customers$/.test(path) && search) {
      var base = (S['/api/admin/customers'] || {}).body || { items: [] };
      var qs = new URLSearchParams(search), needle = (qs.get('q') || qs.get('search') || '').toLowerCase();
      var items = (base.items || []).filter(function (c) { return !needle || JSON.stringify(c).toLowerCase().indexOf(needle) >= 0; });
      return ok(Object.assign({}, base, { items: items, next: null }));
    }
    var m = path.match(/^\/api\/admin\/customers\/(\d+)\/contacts$/);
    if (m) {
      var card = (S['/api/admin/customers/' + m[1]] || {}).body || {};
      var c = card.customer || card;
      return ok({ email: c.email || null, phone: c.phone || null, address: c.address || null });
    }
    if (hit) return { status: hit.status, body: hit.body };
    return err('В копии с боя этих данных нет', 404);
  }

  function route(method, url, body) {
    var u = new URL(url, location.href), p = u.pathname;
    var i = p.indexOf('/ak-save/');
    if (i >= 0) return akSave(method, p.slice(i + 8), u.searchParams, body);
    var j = p.indexOf('/api/admin/');
    if (j >= 0) return shop(method, p.slice(j), u.search, body);
    return null;
  }

  var realFetch = window.fetch.bind(window);
  function respond(r) {
    if (r.file) {
      var src = (D.files || {})[r.file];
      if (!src) return Promise.resolve(new Response(JSON.stringify({ error: 'нет файла' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
      return realFetch(src).then(function (x) { return x.text(); }).then(function (text) {
        return new Response(JSON.stringify({ path: r.file, text: text }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
    }
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } }));
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input && input.url;
    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    var r = url ? route(method, url, init && init.body) : null;
    return r ? new Promise(function (res) { setTimeout(function () { res(respond(r)); }, 120); }) : realFetch(input, init);
  };

  /* XMLHttpRequest – им админка отправляет фото и видео товара (прогресс отправки) */
  var XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) { this.__demo = route(String(method).toUpperCase(), String(url), null) ? [String(method).toUpperCase(), String(url)] : null; return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    if (!this.__demo) return XS.apply(this, arguments);
    var x = this, r = route(this.__demo[0], this.__demo[1], body);
    var def = function (k, v) { Object.defineProperty(x, k, { configurable: true, get: function () { return v; } }); };
    var steps = [25, 60, 100], k = 0;
    var tick = function () {
      if (k < steps.length) { if (x.upload && x.upload.onprogress) x.upload.onprogress({ lengthComputable: true, loaded: steps[k], total: 100 }); k++; return setTimeout(tick, 150); }
      def('status', r.status); def('readyState', 4); def('responseText', JSON.stringify(r.body));
      if (x.onload) x.onload(); if (x.onreadystatechange) x.onreadystatechange();
    };
    setTimeout(tick, 100);
  };
})();
