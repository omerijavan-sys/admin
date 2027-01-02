// Aurora Admin: one admin app for Primegram X, PIXEL, XORA, Aurora AI, the Prime Store and the rest of AURORA EMPIRE.
// It holds only the public Supabase address and publishable key. Every read and every action goes through
// role-checked database functions or row rules, so what this page shows or hides is never the only guard.
(() => {
  'use strict';
  // Aurora Admin's address is admin.auroraprime.co.ke. The old GitHub Pages address sends people there.
  if (location.hostname === 'omerijavan-sys.github.io') { location.replace('https://admin.auroraprime.co.ke/' + location.hash); return; }
  const URL_ = 'https://nrtvvddlnreqskzqksss.supabase.co';
  const KEY = 'sb_publishable_162c4qCCxAvlUjAXeczauw_ir2m2XwI'; // public by design
  // Google may only return to Aurora Empire's sign-in page, which hands the session back here.
  const GOOGLE = 'https://auroraprime.co.ke/ai/signin/?return=admin&go=google';
  const HANDOFF = '#hub-session=';

  // Entry code pass: given by the server after a right entry code, kept for this tab only, sent with every
  // database call as x-admin-gate. The server refuses Aurora Admin's functions without a valid one once a code is set.
  const GATE = 'aurora-admin-gate';
  const gatePass = () => { try { const g = JSON.parse(sessionStorage.getItem(GATE)); return g && typeof g.pass === 'string' && Date.parse(g.expires_at) > Date.now() ? g.pass : ''; } catch { return ''; } };
  const keepPass = g => { try { g ? sessionStorage.setItem(GATE, JSON.stringify({ pass: g.pass, expires_at: g.expires_at })) : sessionStorage.removeItem(GATE); } catch { /* private browsing */ } };
  const gatedFetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith(URL_ + '/rest/v1/')) {
      const headers = new Headers(init.headers || (typeof input === 'string' ? undefined : input.headers));
      headers.set('x-admin-gate', gatePass() || 'none');
      init = { ...init, headers };
    }
    return fetch(input, init);
  };
  const sb = window.supabase.createClient(URL_, KEY, {
    // Kept for this tab only: closing the tab signs you out, so an admin session never lingers on a shared computer.
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'aurora-admin-auth', storage: window.sessionStorage },
    global: { fetch: gatedFetch },
  });
  const pixel = () => sb.schema('pixel');

  // ---------- small helpers (text only, never innerHTML with data) ----------
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
    return e;
  };
  const $app = document.getElementById('app');
  const num = n => Number(n || 0).toLocaleString();
  const when = t => { if (!t) return ''; const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };
  const day = t => { if (!t) return ''; const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { dateStyle: 'medium' }); };
  const safeImg = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
  const avatar = (u, name) => safeImg(u) ? h('img', { class: 'av', src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'av' }, (name || '?').trim().charAt(0).toUpperCase() || '?');
  const who = p => p.display_name || p.name || (p.username ? '@' + p.username : '') || 'Account';
  let toastTimer;
  const toast = (text, bad) => {
    document.querySelector('.toast')?.remove();
    const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, text);
    document.body.append(t); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 4200);
  };
  const errText = e => (e && (e.message || e.error_description || e.msg)) || 'That didn’t work. Check your connection and try again.';
  // One call shape for every database function: throws a readable error.
  const rpc = async (fn, args, schema) => {
    const { data, error } = await (schema === 'pixel' ? pixel() : sb).rpc(fn, args || {});
    if (error && error.message === 'ENTRY_CODE_NEEDED') { keepPass(null); entryPage('Enter the entry code again.'); throw new Error('Enter the entry code again.'); }
    if (error) throw new Error(error.message || 'Refused');
    return data;
  };
  const act = async (btn, work, ok) => {
    if (btn) btn.disabled = true;
    try { const r = await work(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); return { value: r }; }
    catch (e) { toast(errText(e), true); return null; }
    finally { if (btn) btn.disabled = false; }
  };
  const ask = (q) => window.confirm(q);
  const loading = () => h('p', { class: 'empty' }, 'Loading…');
  const failed = (e, retry) => h('div', { class: 'card' }, h('p', { class: 'err' }, errText(e)), retry ? h('button', { onclick: retry }, 'Try again') : null);

  // ---------- state ----------
  let me = null;          // from admin_hub_me(): { level: 'main' | 'admin' | 'minor', ... }
  const full = () => me && me.level !== 'minor';
  const main = () => me && me.level === 'main';

  // ---------- sign-in ----------
  const takeHandoff = async () => {
    if (!location.hash.startsWith(HANDOFF)) return;
    const raw = location.hash.slice(HANDOFF.length);
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const b = raw.replaceAll('-', '+').replaceAll('_', '/');
      const s = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0))));
      if (typeof s.access_token === 'string' && typeof s.refresh_token === 'string') {
        await sb.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
      }
    } catch { /* a damaged link: just show the sign-in page */ }
  };

  const signInPage = (problem) => {
    const msg = h('p', { class: 'msg' + (problem ? ' bad' : ''), role: 'status' }, problem || '');
    const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', required: true, 'aria-label': 'Email' });
    const pass = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true, minlength: '6', 'aria-label': 'Password' });
    const go = h('button', { class: 'primary', type: 'submit' }, 'Sign in');
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); go.disabled = true; msg.className = 'msg'; msg.textContent = 'Signing in…';
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        go.disabled = false;
        if (error) { msg.className = 'msg bad'; msg.textContent = error.message === 'Invalid login credentials' ? 'That email and password don’t match an account.' : error.message; return; }
        start();
      },
    }, email, pass, go);
    $app.replaceChildren(h('main', { class: 'signin' },
      h('img', { src: 'icon.svg', alt: '', width: '56', height: '56', style: null, class: '' }),
      h('h1', {}, 'Aurora Admin'),
      h('p', {}, 'Sign in with your Primegram account. Only Primegram admins and minor admins can get in.'),
      h('button', { class: 'google', type: 'button', onclick: () => location.assign(GOOGLE) }, 'Continue with Google'),
      h('p', { class: 'or' }, 'or with email'),
      form, msg));
  };

  const mfaPage = async () => {
    const { data } = await sb.auth.mfa.listFactors();
    const factor = (data && data.totp || []).find(f => f.status === 'verified');
    if (!factor) return false;
    const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: '6-digit code', maxlength: '6', 'aria-label': 'Two-factor code' });
    const msg = h('p', { class: 'msg', role: 'status' });
    const go = h('button', { class: 'primary', type: 'submit' }, 'Continue');
    $app.replaceChildren(h('main', { class: 'signin' },
      h('h1', {}, 'Two-step check'),
      h('p', {}, 'Enter the code from your authenticator app.'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault(); go.disabled = true;
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.value.trim() });
        go.disabled = false;
        if (error) { msg.className = 'msg bad'; msg.textContent = 'That code didn’t work. Try the newest one.'; return; }
        start();
      } }, code, go), msg,
      h('button', { class: 'plain', type: 'button', onclick: signOut }, 'Sign out')));
    return true;
  };

  const signOut = async () => { me = null; keepPass(null); const { error } = await sb.auth.signOut(); if (error) boot(); };

  // ---------- entry code (before sign-in) ----------
  function entryPage(problem) {
    const msg = h('p', { class: 'msg' + (problem ? ' bad' : ''), role: 'status' }, problem || '');
    const code = h('input', { type: 'password', placeholder: 'Entry code', autocomplete: 'off', required: true, maxlength: '64', 'aria-label': 'Entry code' });
    const go = h('button', { class: 'primary', type: 'submit' }, 'Continue');
    $app.replaceChildren(h('main', { class: 'signin' },
      h('img', { src: 'icon.svg', alt: '', width: '56', height: '56' }),
      h('h1', {}, 'Aurora Admin'),
      h('p', {}, 'Enter the entry code to continue.'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault(); go.disabled = true; msg.className = 'msg'; msg.textContent = 'Checking…';
        try {
          const r = await rpc('admin_hub_gate_enter', { _code: code.value });
          if (!r || !r.ok) { msg.className = 'msg bad'; msg.textContent = (r && r.error) || 'That entry code isn’t right.'; code.value = ''; return; }
          if (r.pass) keepPass(r);
          start();
        } catch (err) { msg.className = 'msg bad'; msg.textContent = errText(err); }
        finally { go.disabled = false; }
      } }, code, go), msg));
    setTimeout(() => code.focus(), 0);
  }
  async function boot() {
    let g;
    try { g = await rpc('admin_hub_gate_status'); }
    catch (e) { return entryPage(errText(e)); }
    if (g && g.set && !g.pass_ok) { keepPass(null); return entryPage(); }
    start();
  }

  async function start() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return signInPage();
    // Two-step: if the account has an authenticator, ask for it before anything else.
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') { if (await mfaPage()) return; }
    try { me = await rpc('admin_hub_me'); }
    catch (e) { if (/entry code/i.test(errText(e))) return; return signInPage(errText(e)); }
    if (!me) { refused = 'This account isn’t a Primegram admin or minor admin, so it can’t use the admin app.'; await sb.auth.signOut(); return signInPage(refused); }
    shell();
  }

  // ---------- layout ----------
  const SECTIONS = [
    { group: 'Everywhere', items: [
      { id: 'overview', label: 'Overview', show: () => true, view: viewOverview },
      { id: 'people', label: 'People', show: () => true, view: viewPeople },
      { id: 'aimod', label: 'Aurora AI checks', show: () => true, view: viewAiMod, count: o => o.ai_mod && (Number(o.ai_mod.waiting || 0) + Number(o.ai_mod.appeals || 0) + Number(o.ai_mod.urgent || 0)) },
      { id: 'activity', label: 'Admin activity', show: () => true, view: viewActivity },
      { id: 'entrycode', label: 'Entry code', show: main, view: viewEntryCode, count: () => (me && !me.entry_code_set ? 1 : 0) },
    ] },
    { group: 'Primegram X', items: [
      { id: 'content', label: 'Posts and reels', show: () => true, view: viewContent },
      { id: 'reports', label: 'Reports', show: () => true, view: viewReports, count: o => o.primegram.open_reports },
      { id: 'appeals', label: 'Appeals', show: () => true, view: viewAppeals, count: o => o.primegram.open_appeals },
      { id: 'verification', label: 'Blue tick requests', show: full, view: viewVerification, count: o => o.primegram_full && o.primegram_full.pending_verification },
      { id: 'team', label: 'Minor admins', show: full, view: viewTeam },
    ] },
    { group: 'Apps', items: [
      { id: 'pixel', label: 'PIXEL', show: () => true, view: viewPixel, count: o => o.pixel.open_reports },
      { id: 'xora', label: 'XORA', show: full, view: viewXora, count: o => o.xora.open_reports },
      { id: 'ai', label: 'Aurora AI', show: full, view: viewAI },
      { id: 'store', label: 'Prime Store', show: full, view: viewStore, count: o => o.store && (o.store.pending_apps + o.store.pending_developers) },
      { id: 'auralis', label: 'Auralis', show: full, view: viewAuralis, count: o => o.auralis && (Number(o.auralis.requests) + Number(o.auralis.songs)) },
      { id: 'playsafe', label: 'PlaySafe', show: full, view: viewPlaySafe },
      { id: 'events', label: 'Aurora Events', show: full, view: viewEvents, count: o => o.events && o.events.pending },
      { id: 'more', label: 'Other apps', show: () => true, view: viewMore },
    ] },
  ];
  let overview = null;
  const route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview');

  function shell() {
    const nav = h('nav', { id: 'nav' });
    const content = h('main', { id: 'content' });
    $app.replaceChildren(h('div', { class: 'shell' }, nav, content));
    drawNav();
    window.onhashchange = () => { document.getElementById('nav')?.classList.remove('open'); drawNav(); draw(); };
    draw();
    rpc('admin_hub_overview').then(o => { overview = Object.assign(o, overview && overview.ai_mod ? { ai_mod: overview.ai_mod } : {}); drawNav(); }).catch(() => {});
    refreshAiCount();
    if (full()) { refreshEventsCount(); refreshAuralisCount(); }
  }
  // Artists and songs waiting on Auralis.
  const refreshAuralisCount = () => rpc('admin_hub_auralis_counts').then(c => { overview = Object.assign(overview || {}, { auralis: c }); drawNav(); }).catch(() => {});
  // Organisers waiting for a check on Aurora Events.
  const refreshEventsCount = () => rpc('ev_admin_organizer_counts').then(c => { overview = Object.assign(overview || {}, { events: c }); drawNav(); }).catch(() => {});
  // The Aurora AI checks count lives beside the overview numbers, so the menu shows what waits for a person.
  const refreshAiCount = () => rpc('admin_hub_ai_stats').then(a => { overview = Object.assign(overview || {}, { ai_mod: a }); drawNav(); }).catch(() => {});
  function drawNav() {
    const nav = document.getElementById('nav'); if (!nav) return;
    const here = route();
    const kids = [h('div', { class: 'brand' }, h('img', { src: 'icon.svg', alt: '' }), 'Aurora Admin')];
    for (const g of SECTIONS) {
      const items = g.items.filter(i => i.show());
      if (!items.length) continue;
      kids.push(h('div', { class: 'group' }, g.group));
      for (const i of items) {
        let c = 0;
        // counts arrive one by one; a number that isn't in yet is simply not shown
        try { c = overview && i.count ? Number(i.count(overview) || 0) : 0; } catch { c = 0; }
        kids.push(h('a', { href: '#/' + i.id, class: here === i.id ? 'on' : '' }, i.label, c > 0 ? h('span', { class: 'count' }, String(c)) : null));
      }
    }
    const lvl = { main: 'Main admin', admin: 'Full admin', minor: 'Minor admin' }[me.level];
    kids.push(h('div', { class: 'me' }, avatar(me.avatar_url, me.display_name || me.username),
      h('div', { class: 'grow' }, h('b', {}, me.display_name || '@' + me.username), h('small', {}, lvl)),
      h('button', { class: 'plain', onclick: signOut, title: 'Sign out' }, 'Sign out')));
    nav.replaceChildren(...kids);
  }
  function draw() {
    const id = route();
    const item = SECTIONS.flatMap(g => g.items).find(i => i.id === id && i.show()) || SECTIONS[0].items[0];
    const content = document.getElementById('content'); if (!content) return;
    const menu = h('button', { class: 'menu-btn', onclick: () => document.getElementById('nav').classList.toggle('open') }, 'Menu');
    content.replaceChildren(menu, h('div', { id: 'view' }, loading()));
    Promise.resolve(item.view(document.getElementById('view'))).catch(e => document.getElementById('view')?.replaceChildren(failed(e, draw)));
  }
  const page = (el, title, lead, ...body) => el.replaceChildren(h('h1', {}, title), lead ? h('p', { class: 'lead' }, lead) : null, ...body);
  const tiles = (pairs) => h('div', { class: 'tiles' }, pairs.filter(Boolean).map(([label, value]) => h('div', { class: 'tile' }, h('b', {}, value), h('span', {}, label))));

  // ---------- Entry code (main admin only; the server refuses anyone else) ----------
  async function viewEntryCode(el) {
    const a = h('input', { type: 'password', placeholder: 'New entry code', autocomplete: 'new-password', maxlength: '64', 'aria-label': 'New entry code' });
    const b = h('input', { type: 'password', placeholder: 'Type it again', autocomplete: 'new-password', maxlength: '64', 'aria-label': 'Type the new entry code again' });
    const msg = h('p', { class: 'msg', role: 'status' });
    const save = h('button', { class: 'primary', type: 'submit' }, me.entry_code_set ? 'Change entry code' : 'Set entry code');
    page(el, 'Entry code', me.entry_code_set
      ? 'Everyone is asked for this code before they can sign in. Changing it sends everyone else back to the entry screen.'
      : 'No entry code is set yet, so the entry screen is skipped. Set one to turn it on.',
      h('div', { class: 'card' }, h('form', { class: 'list', onsubmit: async (e) => {
        e.preventDefault();
        if (a.value.trim().length < 4) { msg.className = 'msg bad'; msg.textContent = 'Use at least 4 characters. Longer codes are much harder to guess.'; return; }
        if (a.value !== b.value) { msg.className = 'msg bad'; msg.textContent = 'The two codes don’t match.'; return; }
        save.disabled = true;
        try {
          const r = await rpc('admin_hub_gate_set', { _code: a.value.trim() });
          if (r && r.pass) keepPass(r);
          me.entry_code_set = true; a.value = b.value = '';
          msg.className = 'msg good'; msg.textContent = 'Saved. Share the code only with your admins, never in a chat.';
          drawNav();
        } catch (err) { msg.className = 'msg bad'; msg.textContent = errText(err); }
        finally { save.disabled = false; }
      } }, a, b, h('div', { class: 'line' }, save), msg,
        h('p', { class: 'note' }, 'The code is stored only in a scrambled form that can’t be read back. Five wrong tries from one place, or thirty in all, pause tries for 15 minutes. The entry code adds to the sign-in: admins still sign in with their own account.'))));
  }

  // ---------- Overview ----------
  async function viewOverview(el) {
    const o = overview = Object.assign(await rpc('admin_hub_overview'), overview && overview.ai_mod ? { ai_mod: overview.ai_mod } : {}); drawNav();
    const p = o.primegram;
    const parts = [
      main() && !me.entry_code_set ? h('div', { class: 'card' }, h('h2', {}, 'Set the entry code'),
        h('p', { class: 'note' }, 'Anyone who opens Aurora Admin will be asked for this code before they can sign in. Only you can set or change it.'),
        h('div', { class: 'line' }, h('a', { href: '#/entrycode' }, 'Set it now'))) : null,
      h('div', { class: 'card' }, h('h2', {}, 'Primegram X'), tiles([
        ['People', num(p.people)], ['New today', num(p.new_24h)], ['Posts today', num(p.posts_24h)], ['Reels today', num(p.reels_24h)],
        ['Banned now', num(p.banned)], ['Open reports', num(p.open_reports)], ['Open appeals', num(p.open_appeals)], ['Minor admins', num(p.minor_admins)],
        o.primegram_full && ['Blue tick requests', num(o.primegram_full.pending_verification)], o.primegram_full && ['Open support tickets', num(o.primegram_full.open_tickets)],
      ])),
      h('div', { class: 'card' }, h('h2', {}, 'PIXEL'), tiles([['People', num(o.pixel.people)], ['Open reports', num(o.pixel.open_reports)]])),
      h('div', { class: 'card' }, h('h2', {}, 'XORA'), tiles([['Posts', num(o.xora.posts)], ['Open reports', num(o.xora.open_reports)]])),
    ];
    if (o.aurora_ai) parts.push(h('div', { class: 'card' }, h('h2', {}, 'Aurora AI, Prime Store, Aurora Market'), tiles([
      ['Aurora AI accounts', num(o.aurora_ai.members)], ['AI questions today', num(o.aurora_ai.questions_24h)],
      ['Apps waiting for review', num(o.store.pending_apps)], ['Developers waiting', num(o.store.pending_developers)],
      ['Open market disputes', num(o.market.open_disputes)],
    ])));
    page(el, 'Overview', me.level === 'minor'
      ? 'You are a minor admin: you can ban, remove posts and reels, handle reports and appeals, and give blue ticks. Money, plans, roles and the store are for full admins.'
      : 'Everything across your apps, from Primegram’s database. Numbers are live.', ...parts);
  }

  // ---------- People (one account across every app) ----------
  async function viewPeople(el) {
    const q = h('input', { type: 'search', placeholder: 'Search by username, name or account id', 'aria-label': 'Search people' });
    const filter = h('select', { 'aria-label': 'Filter' }, ['all', 'banned', 'staff', 'verified'].map(v => h('option', { value: v }, { all: 'Everyone', banned: 'Banned', staff: 'Admins', verified: 'Blue tick' }[v])));
    const list = h('div', { class: 'list' }, loading());
    let offset = 0; let timer;
    const more = h('button', { onclick: () => load(true) }, 'Show more');
    const load = async (append) => {
      if (!append) { offset = 0; list.replaceChildren(loading()); }
      try {
        const rows = await rpc('admin_hub_users', { _q: q.value.trim(), _filter: filter.value, _limit: 40, _offset: offset });
        if (!append) list.replaceChildren();
        if (!rows.length && !offset) list.append(h('p', { class: 'empty' }, 'No one matches.'));
        rows.forEach(u => list.append(personRow(u, () => load())));
        offset += rows.length; more.hidden = rows.length < 40;
      } catch (e) { list.replaceChildren(failed(e, () => load())); }
    };
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(), 300); };
    filter.onchange = () => load();
    page(el, 'People', 'One Primegram account signs in to every app. Bans here apply to Primegram X, XORA and the Aurora apps that check bans.',
      h('div', { class: 'bar' }, q, filter), list, more);
    load();
  }
  const staffTag = s => s ? h('span', { class: 'tag ' + s }, { main: 'main admin', admin: 'admin', minor: 'minor admin' }[s]) : null;
  function personRow(u, reload) {
    return h('div', { class: 'row' }, avatar(u.avatar_url, who(u)),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, who(u), u.is_verified ? h('span', { class: 'tag blue' }, 'blue tick') : null, staffTag(u.staff), u.banned ? h('span', { class: 'tag bad' }, 'banned') : null),
        h('div', { class: 'sub' }, (u.username ? '@' + u.username + ' · ' : '') + 'joined ' + day(u.created_at) + (u.premium_tier ? ' · ' + u.premium_tier : ''))),
      h('div', { class: 'acts' }, h('button', { onclick: () => personSheet(u, reload) }, 'Manage')));
  }
  function sheet(title, ...body) {
    const close = () => back.remove();
    const back = h('div', { class: 'sheet-back', onclick: e => { if (e.target === back) close(); } },
      h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'line' }, h('h2', { class: 'grow', style: null }, title), h('button', { class: 'plain', onclick: () => close() }, 'Close')), ...body));
    document.body.append(back);
    back.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    return close;
  }
  function personSheet(u, reload) {
    const done = () => { close(); reload && reload(); };
    const sections = [];
    sections.push(h('p', { class: 'note' }, (u.username ? '@' + u.username + ' · ' : '') + 'account ' + u.user_id));
    // Blue tick: full and minor admins (minor admins can't change staff accounts or their own).
    sections.push(h('section', {}, h('h3', {}, 'Blue tick'),
      h('div', { class: 'line' }, h('button', { onclick: e => act(e.target, () => rpc('admin_set_blue_tick', { _user: u.user_id, _on: !u.is_verified }), u.is_verified ? 'Blue tick removed.' : 'Blue tick given.').then(x => x && done()) },
        u.is_verified ? 'Remove blue tick' : 'Give blue tick'))));
    // Ban across apps.
    const reason = h('input', { placeholder: 'Reason (they see this)', maxlength: '500' });
    const days = h('select', {}, [['', 'No end'], ['1', '1 day'], ['3', '3 days'], ['7', '7 days'], ['30', '30 days'], ['365', '1 year']].map(([v, t]) => h('option', { value: v }, t)));
    sections.push(h('section', {}, h('h3', {}, u.banned ? 'Banned' : 'Ban'),
      u.banned ? h('p', { class: 'note' }, (u.ban_reason || 'No reason given') + (u.ban_until ? ' · until ' + when(u.ban_until) : ' · no end date')) : null,
      u.banned
        ? h('div', { class: 'line' }, h('button', { class: 'good', onclick: e => ask(`Lift the ban on ${who(u)}?`) && act(e.target, () => rpc('admin_hub_unban', { _user: u.user_id }), 'Ban lifted.').then(x => x && done()) }, 'Lift ban'))
        : h('div', { class: 'line' }, reason, days, h('button', { class: 'danger', onclick: e => {
            if (reason.value.trim().length < 3) return toast('Give a reason for the ban.', true);
            if (!ask(`Ban ${who(u)} ${days.value ? 'for ' + days.selectedOptions[0].text : 'with no end date'}? They can't use Primegram X, XORA or Aurora apps until the ban ends.`)) return;
            act(e.target, () => rpc('admin_hub_ban', { _user: u.user_id, _reason: reason.value.trim(), _days: days.value ? Number(days.value) : null }), 'Banned.').then(x => x && done());
          } }, 'Ban'))));
    if (full()) {
      // Aura deduction (full admins only, logged with a reason).
      const pts = h('input', { type: 'number', min: '1', placeholder: 'Points' });
      const why = h('input', { placeholder: 'Reason', maxlength: '500' });
      sections.push(h('section', {}, h('h3', {}, 'Deduct Aura'),
        h('div', { class: 'line' }, pts, why, h('button', { class: 'danger', onclick: e => {
          const n = Math.floor(Number(pts.value));
          if (!(n > 0)) return toast('Enter how many Aura points.', true);
          if (!ask(`Take up to ${num(n)} Aura from ${who(u)}?`)) return;
          act(e.target, () => rpc('admin_deduct_aura', { _user: u.user_id, _points: n, _reason: why.value.trim() }), r => `Done. ${who(u)} has ${num(r)} Aura now.`).then(x => x && done());
        } }, 'Deduct'))));
      sections.push(h('section', {}, h('h3', {}, 'Founding creator'),
        h('p', { class: 'note' }, u.founding_creator_until && new Date(u.founding_creator_until) > new Date() ? 'Founding creator until ' + day(u.founding_creator_until) : 'Not a founding creator.'),
        h('div', { class: 'line' },
          h('button', { onclick: e => act(e.target, () => rpc('admin_set_founding_creator', { _user: u.user_id, _on: true }), 'Founding creator for 90 days.').then(x => x && done()) }, 'Make founding creator (90 days)'),
          h('button', { onclick: e => act(e.target, () => rpc('admin_set_founding_creator', { _user: u.user_id, _on: false }), 'Founding creator removed.').then(x => x && done()) }, 'Remove'))));
    }
    if (main() && u.staff !== 'main' && u.staff !== 'admin') {
      const isMinor = u.staff === 'minor';
      sections.push(h('section', {}, h('h3', {}, 'Minor admin'),
        h('p', { class: 'note' }, isMinor ? 'They can ban, remove posts and reels, handle reports and appeals, and give blue ticks.' : 'Make them a minor admin to let them moderate.'),
        h('div', { class: 'line' }, h('button', { class: isMinor ? 'danger' : 'primary', onclick: e => ask(isMinor ? `Remove ${who(u)} as a minor admin?` : `Make ${who(u)} a minor admin? They will be able to ban people and remove posts.`) &&
          act(e.target, () => rpc('admin_set_minor_admin', { _user: u.user_id, _on: !isMinor }), isMinor ? 'No longer a minor admin.' : 'Now a minor admin.').then(x => x && done()) }, isMinor ? 'Remove minor admin' : 'Make minor admin'))));
    }
    if (me.pixel_role === 'owner') {
      const role = h('select', {}, [['', 'Not on the PIXEL team'], ['moderator', 'PIXEL moderator'], ['admin', 'PIXEL admin'], ['owner', 'PIXEL owner']].map(([v, t]) => h('option', { value: v, selected: (u.pixel_role || '') === v }, t)));
      sections.push(h('section', {}, h('h3', {}, 'PIXEL team'),
        h('div', { class: 'line' }, role, h('button', { onclick: e => act(e.target, () => rpc('set_team_role', { _user_id: u.user_id, _role: role.value || null }, 'pixel'), 'PIXEL team updated.').then(x => x && done()) }, 'Save'))));
    }
    const close = sheet(who(u), ...sections);
  }

  // ---------- Aurora AI checks (Primegram X, XORA, PIXEL) ----------
  const APP_NAME = { primegram: 'Primegram X', xora: 'XORA', pixel: 'PIXEL' };
  const usd = n => '$' + Number(n || 0).toFixed(Number(n || 0) < 1 ? 3 : 2);
  async function viewAiMod(el) {
    const st = await rpc('admin_hub_ai_stats');
    overview = Object.assign(overview || {}, { ai_mod: st }); drawNav();
    const set = st.settings || {};
    const show = h('select', { 'aria-label': 'Show' }, [['review', 'Waiting for a person'], ['appeals', 'Appeals'], ['urgent', 'Child safety'], ['removed', 'Removed by Aurora AI'], ['done', 'Decided'], ['all', 'Everything checked']]
      .map(([v, t]) => h('option', { value: v }, t)));
    const app = h('select', { 'aria-label': 'App' }, [['', 'All apps'], ['primegram', 'Primegram X'], ['xora', 'XORA'], ['pixel', 'PIXEL']].map(([v, t]) => h('option', { value: v }, t)));
    const list = h('div', { class: 'list' });
    let offset = 0;
    const more = h('button', { onclick: () => load(true) }, 'Show more');
    const load = async (append) => {
      if (!append) { offset = 0; list.replaceChildren(loading()); }
      try {
        const rows = await rpc('admin_hub_ai_queue', { _view: show.value, _app: app.value || null, _limit: 40, _offset: offset });
        if (!append) list.replaceChildren();
        if (!rows.length && !offset) list.append(h('p', { class: 'empty' }, show.value === 'review' ? 'Nothing is waiting. Aurora AI is handling it.' : 'Nothing here.'));
        rows.forEach(r => list.append(aiModRow(r, () => { load(); refreshAiCount(); })));
        offset += rows.length; more.hidden = rows.length < 40;
      } catch (e) { list.replaceChildren(failed(e, () => load())); }
    };
    show.onchange = () => load(); app.onchange = () => load();
    const parts = [
      tiles([['Waiting for a person', num(st.waiting)], ['Appeals', num(st.appeals)], ['Child safety', num(st.urgent)], ['Checked today', num(st.checked_24h)],
        ['Removed today', num(st.removed_24h)], ['Sent to a person today', num(st.review_24h)], ['Videos watched today', `${num(st.videos_today)} of ${num(set.video_daily_limit)}`],
        ['AI cost today', usd(st.cost_today_usd)], ['AI cost, 30 days', usd(st.cost_30d_usd)]]),
    ];
    if (!set.enabled) parts.push(h('div', { class: 'card' }, h('p', { class: 'err' }, 'Aurora AI checks are switched off. New posts are not being checked.')));
    else if (!set.auto_remove) parts.push(h('div', { class: 'card' }, h('p', { class: 'note' }, 'Automatic removal is off: everything Aurora AI flags waits here for a person, except possible child abuse, which always comes down.')));
    if (full()) {
      const on = h('input', { type: 'checkbox', checked: !!set.enabled, style: 'width:auto' });
      const auto = h('input', { type: 'checkbox', checked: !!set.auto_remove, style: 'width:auto' });
      const lim = h('input', { type: 'number', min: '0', max: '5000', value: String(set.video_daily_limit ?? 300), style: 'width:110px' });
      parts.push(h('div', { class: 'card' }, h('h2', {}, 'Settings'),
        h('div', { class: 'bar' }, h('label', {}, on, ' Check new posts, reels, stories and comments'), h('label', {}, auto, ' Take down clear breaks at once')),
        h('div', { class: 'bar' }, h('label', {}, 'Videos to watch each day '), lim,
          h('button', { class: 'primary', onclick: e => act(e.target, () => rpc('admin_hub_ai_settings', { _enabled: on.checked, _auto_remove: auto.checked, _video_daily_limit: Math.floor(Number(lim.value)) }), 'Saved.').then(x => x && draw()) }, 'Save')),
        h('p', { class: 'note' }, 'Words and photos are checked by OpenAI’s moderation model, which is free. Videos are watched by Gemini Flash, about $0.001 to $0.01 each; past the daily number only the cover picture is checked. Three removals an admin confirms within 90 days suspend the account for 7 days (never staff).')));
    }
    page(el, 'Aurora AI checks', 'Aurora AI checks every new post, reel, story and comment on Primegram X, XORA and PIXEL. Clear breaks come down at once and the owner can appeal; unsure ones stay up and wait here.',
      ...parts, h('div', { class: 'bar' }, show, app), list, more);
    load();
  }
  function aiModRow(r, reload) {
    const media = Array.isArray(r.media) ? r.media : [];
    const pic = media.map(m => safeImg(m.type === 'image' ? m.url : m.thumb)).find(Boolean);
    const scores = Object.entries(r.scores || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ');
    const label = `${APP_NAME[r.app] || r.app} ${r.kind}`;
    const status = { review: ['warn', 'waiting'], removed: ['bad', 'removed'], confirmed: ['bad', 'removal confirmed'], kept: ['admin', 'kept up'], restored: ['admin', 'put back'], clear: ['', 'fine'] }[r.status] || ['', r.status];
    const decide = (action, btn, q, okText, needNote) => {
      let note = null;
      if (needNote !== undefined) { note = window.prompt(needNote, ''); if (note == null) return; }
      else if (q && !ask(q)) return;
      act(btn, () => rpc('admin_hub_ai_decide', { _id: r.id, _action: action, _note: note && note.trim() ? note.trim() : null }), okText).then(x => x && reload());
    };
    const acts = [];
    if (r.status === 'review') {
      acts.push(h('button', { class: 'danger', onclick: e => decide('remove', e.target, null, 'Removed. They were told and can appeal.', 'Remove it? Give the reason they will see (or leave empty to use Aurora AI’s):') }, 'Remove'));
      acts.push(h('button', { class: 'good', onclick: e => decide('keep', e.target, 'Keep this up? Aurora AI won’t flag it again unless it is edited.', 'Kept up.') }, 'Keep up'));
    } else if (r.status === 'removed') {
      acts.push(h('button', { class: 'good', onclick: e => decide('restore', e.target, null, 'Put back. They were told.', r.appeal ? 'Put it back? Reply to their appeal (optional):' : 'Put it back? Note (optional):') }, 'Put back'));
      acts.push(h('button', { class: 'danger', onclick: e => decide('confirm', e.target, null, 'Removal confirmed. It counts as a strike.', r.appeal ? 'Keep it removed? Reply to their appeal (optional):' : 'Keep it removed? This counts as a strike. Note (optional):') }, 'Keep removed'));
    }
    const open = media.filter(m => safeImg(m.url)).slice(0, 4).map((m, i) => h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, m.type === 'video' ? `Video ${i + 1}` : `Photo ${i + 1}`));
    return h('div', { class: 'row' },
      r.urgent ? h('span', { class: 'thumb' }) : pic ? h('img', { class: 'thumb', src: pic, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'thumb' }),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, (r.username ? '@' + r.username : r.display_name || 'Account') + ' · ' + label,
          h('span', { class: 'tag ' + status[0] }, status[1]), r.urgent ? h('span', { class: 'tag bad' }, 'child safety') : null,
          Number(r.strikes) > 0 ? h('span', { class: 'tag warn' }, `${r.strikes} strike${Number(r.strikes) === 1 ? '' : 's'}`) : null),
        h('div', { class: 'sub' }, (r.reason || 'No reason') + ' · ' + when(r.checked_at || r.created_at) + (scores ? ' · ' + scores : '')),
        r.urgent ? h('div', { class: 'sub err' }, 'Hidden because it may involve a child. Don’t open, download or share it. If it is abuse, report it to the police; only full admins can act on it.') : null,
        r.excerpt ? h('div', { class: 'sub' }, '“' + r.excerpt + '”') : null,
        r.appeal ? h('div', { class: 'sub' }, h('b', {}, 'Appeal: '), '“' + r.appeal + '”') : null,
        r.review_note ? h('div', { class: 'sub' }, 'Admin note: ' + r.review_note) : null,
        !r.urgent && open.length ? h('div', { class: 'sub' }, ...open.flatMap((a, i) => i ? [' · ', a] : [a])) : null),
      acts.length ? h('div', { class: 'acts' }, ...acts) : null);
  }

  // ---------- Admin activity ----------
  async function viewActivity(el) {
    const rows = await rpc('admin_hub_activity', { _limit: 200 });
    const label = a => String(a || '').replace(/^hub_/, '').replaceAll('_', ' ');
    page(el, 'Admin activity', full() ? 'What admins did across the apps, newest first.' : 'What you did, newest first.',
      rows.length ? h('div', { class: 'card' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Who'), h('th', {}, 'What'), h('th', {}, 'Account'), h('th', {}, 'Note'))),
        h('tbody', {}, rows.map(r => h('tr', {}, h('td', {}, when(r.created_at)), h('td', {}, r.actor ? '@' + r.actor : ''),
          h('td', {}, (r.app && r.app !== 'primegram' ? r.app + ': ' : '') + label(r.action)), h('td', {}, r.target ? '@' + r.target : ''),
          h('td', {}, (r.details && (r.details.reason || r.details.note)) || '')))))) : h('p', { class: 'empty' }, 'Nothing yet.'));
  }

  // ---------- Primegram posts and reels ----------
  function removeContent(kind, id, label, after) {
    const why = window.prompt(`Why remove this ${label}? The owner sees this and can appeal.`);
    if (why == null) return;
    if (why.trim().length < 3) return toast('Give a reason of 3 or more characters.', true);
    act(null, () => rpc('remove_content', { _table: kind, _id: id, _reason: why.trim() }), `The ${label} was removed.`).then(x => { if (x) after && after(); });
  }
  async function viewContent(el) {
    const kind = h('select', { 'aria-label': 'Kind' }, h('option', { value: 'posts' }, 'Posts'), h('option', { value: 'reels' }, 'Reels'));
    const q = h('input', { type: 'search', placeholder: 'Search captions or @username', 'aria-label': 'Search posts' });
    const list = h('div', { class: 'list' });
    let timer;
    const load = async () => {
      list.replaceChildren(loading());
      try {
        const rows = await rpc('admin_hub_content', { _kind: kind.value, _q: q.value.trim(), _limit: 40, _offset: 0 });
        list.replaceChildren(...(rows.length ? rows.map(r => {
          const pic = safeImg(r.thumbnail_url) || (r.media_type === 'image' ? safeImg(r.media_url) : null);
          const open = safeImg(r.media_url);
          return h('div', { class: 'row' }, pic ? h('img', { class: 'thumb', src: pic, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'thumb' }),
            h('div', { class: 'grow' }, h('div', { class: 'title' }, r.caption || '(no caption)'),
              h('div', { class: 'sub' }, (r.username ? '@' + r.username : 'unknown') + ' · ' + when(r.created_at) + ' · ' + num(r.likes_count) + ' likes · ' + num(r.views_count) + ' views', r.by_staff ? h('span', { class: 'tag admin' }, 'staff') : null)),
            h('div', { class: 'acts' }, open ? h('a', { href: open, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : null,
              (!r.by_staff || full()) ? h('button', { class: 'danger', onclick: () => removeContent(kind.value, r.id, kind.value === 'reels' ? 'reel' : 'post', load) }, 'Remove') : null));
        }) : [h('p', { class: 'empty' }, 'Nothing found.')]));
      } catch (e) { list.replaceChildren(failed(e, load)); }
    };
    kind.onchange = load; q.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    page(el, 'Posts and reels', 'Newest first. Removing keeps a copy so the owner can appeal and an admin can put it back.', h('div', { class: 'bar' }, kind, q), list);
    load();
  }

  async function viewReports(el) {
    const show = h('select', {}, h('option', { value: 'open' }, 'Open'), h('option', { value: 'all' }, 'All'));
    const list = h('div', { class: 'list' });
    const load = async () => {
      list.replaceChildren(loading());
      try {
        const rows = await rpc('admin_hub_reports', { _open: show.value === 'open' });
        list.replaceChildren(...(rows.length ? rows.map(r => h('div', { class: 'row' },
          safeImg(r.media) ? h('img', { class: 'thumb', src: r.media, alt: '', referrerpolicy: 'no-referrer' }) : null,
          h('div', { class: 'grow' },
            h('div', { class: 'title' }, `${r.target_type}: ${r.reason || 'no reason'}`, h('span', { class: 'tag ' + (r.status === 'pending' || r.status === 'open' ? 'warn' : '') }, r.status)),
            h('div', { class: 'sub' }, (r.target_username ? 'About @' + r.target_username + ' · ' : '') + (r.reporter ? 'from @' + r.reporter + ' · ' : '') + when(r.created_at)),
            r.details ? h('div', { class: 'sub' }, r.details) : null, r.caption ? h('div', { class: 'sub' }, '“' + r.caption + '”') : null),
          h('div', { class: 'acts' },
            (r.target_type === 'post' || r.target_type === 'reel') && r.caption !== undefined ? h('button', { class: 'danger', onclick: () => removeContent(r.target_type + 's', r.target_id, r.target_type, async () => { await rpc('admin_hub_set_report', { _id: r.id, _status: 'resolved' }).catch(() => {}); load(); }) }, 'Remove it') : null,
            r.status !== 'resolved' ? h('button', { class: 'good', onclick: e => act(e.target, () => rpc('admin_hub_set_report', { _id: r.id, _status: 'resolved' }), 'Marked resolved.').then(x => x && load()) }, 'Resolved') : null,
            r.status !== 'dismissed' ? h('button', { onclick: e => act(e.target, () => rpc('admin_hub_set_report', { _id: r.id, _status: 'dismissed' }), 'Dismissed.').then(x => x && load()) }, 'Dismiss') : null)))
          : [h('p', { class: 'empty' }, 'No reports here.')]));
      } catch (e) { list.replaceChildren(failed(e, load)); }
    };
    show.onchange = load;
    page(el, 'Reports', 'What people reported on Primegram X.', h('div', { class: 'bar' }, show), list);
    load();
  }

  async function viewAppeals(el) {
    const rows = await rpc('admin_hub_appeals');
    const decide = (a, reverse, btn) => {
      const reply = window.prompt(reverse ? 'Reply to them (the ban is lifted or the post comes back):' : 'Reply to them (the decision stays):');
      if (reply == null) return;
      if (reply.trim().length < 3) return toast('Write a short reply.', true);
      act(btn, () => rpc('decide_appeal', { _id: a.id, _reverse: reverse, _reply: reply.trim() }), r => (reverse ? 'Appeal accepted.' : 'Decision kept.') + (r || '')).then(x => x && draw());
    };
    page(el, 'Appeals', 'People asking for a ban or a removal to be undone.',
      rows.length ? h('div', { class: 'list' }, rows.map(a => h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, `${who(a)} · ${a.kind === 'ban' ? 'ban' : 'removed ' + (a.source_table || 'content')}`),
          h('div', { class: 'sub' }, (a.kind === 'ban' ? 'Ban reason: ' + (a.ban_reason || 'none') : 'Removed for: ' + (a.removed_for || 'no reason')) + ' · ' + when(a.created_at)),
          h('div', { class: 'sub' }, '“' + (a.message || '') + '”')),
        h('div', { class: 'acts' }, h('button', { class: 'good', onclick: e => decide(a, true, e.target) }, 'Accept'), h('button', { onclick: e => decide(a, false, e.target) }, 'Keep decision')))))
        : h('p', { class: 'empty' }, 'No open appeals.'));
  }

  async function viewVerification(el) {
    const rows = await rpc('admin_hub_verification');
    page(el, 'Blue tick requests', 'Approving gives the blue tick on Primegram X. Their ID document opens in Primegram X’s own admin page.',
      rows.length ? h('div', { class: 'list' }, rows.map(v => h('div', { class: 'row' }, avatar(v.avatar_url, who(v)),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, `${v.full_name || who(v)} (${v.category})`),
          h('div', { class: 'sub' }, (v.username ? '@' + v.username + ' · ' : '') + when(v.created_at) + (v.has_document ? ' · has ID document' : '')),
          v.note ? h('div', { class: 'sub' }, v.note) : null,
          (v.links || []).length ? h('div', { class: 'sub' }, 'Links: ' + v.links.join(', ')) : null),
        h('div', { class: 'acts' },
          h('button', { class: 'good', onclick: e => ask(`Give ${v.full_name || who(v)} the blue tick?`) && act(e.target, () => rpc('review_verification', { _id: v.id, _approve: true, _reason: null }), 'Approved.').then(x => x && draw()) }, 'Approve'),
          h('button', { class: 'danger', onclick: e => { const why = window.prompt('Why are you turning this down? They see this.'); if (why == null) return; act(e.target, () => rpc('review_verification', { _id: v.id, _approve: false, _reason: why.trim() }), 'Turned down.').then(x => x && draw()); } }, 'Turn down')))))
        : h('p', { class: 'empty' }, 'No requests waiting.'));
  }

  async function viewTeam(el) {
    const rows = await rpc('admin_list_minor_admins');
    page(el, 'Minor admins', main()
      ? 'Minor admins can ban, remove posts and reels, handle reports and appeals, and give blue ticks. To add one, find them in People and open Manage.'
      : 'Only the main admin account can add or remove minor admins.',
      rows.length ? h('div', { class: 'list' }, rows.map(m => h('div', { class: 'row' }, avatar(m.avatar_url, who(m)),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, who(m)), h('div', { class: 'sub' }, (m.username ? '@' + m.username + ' · ' : '') + 'since ' + day(m.since))),
        main() ? h('div', { class: 'acts' }, h('button', { class: 'danger', onclick: e => ask(`Remove ${who(m)} as a minor admin?`) && act(e.target, () => rpc('admin_set_minor_admin', { _user: m.user_id, _on: false }), 'Removed.').then(x => x && draw()) }, 'Remove')) : null)))
        : h('p', { class: 'empty' }, 'No minor admins.'));
  }

  // ---------- PIXEL (its own team: owner, admin, moderator) ----------
  async function viewPixel(el) {
    let o;
    try { o = await rpc('team_overview', {}, 'pixel'); }
    catch (e) {
      return page(el, 'PIXEL', null, h('div', { class: 'card' }, h('p', {}, 'PIXEL has its own team. Your account isn’t on it, so PIXEL refuses its admin tools for you.'),
        h('p', { class: 'note' }, 'A PIXEL owner can add you from People › Manage › PIXEL team. (' + errText(e) + ')')));
    }
    const lvl = { owner: 3, admin: 2, moderator: 1 }[me.pixel_role] || 1;
    const tabsEl = h('div', { class: 'bar' });
    const body = h('div');
    const tabs = [['reports', 'Reports'], ['members', 'Members'], lvl >= 1 ? ['team', 'Team'] : null, ['log', 'Team log']].filter(Boolean);
    const open = (t) => { tabsEl.replaceChildren(...tabs.map(([id, l]) => h('button', { class: id === t ? 'primary' : '', onclick: () => open(id) }, l))); body.replaceChildren(loading()); ({ reports: pxReports, members: pxMembers, team: pxTeam, log: pxLog })[t](body, lvl).catch(e => body.replaceChildren(failed(e))); };
    page(el, 'PIXEL', `Your PIXEL role: ${me.pixel_role || 'team member'}. PIXEL keeps its own plans, Verified badge and team, apart from Primegram X.`,
      tiles([['Members', num(o.members)], ['Open reports', num(o.open_reports)], ['Urgent reports', num(o.urgent_reports)], ['Open appeals', num(o.open_appeals)], ['Suspended', num(o.suspended)],
        ['New this week', num(o.week && o.week.new_members)], ['Active this week', num(o.week && o.week.active)]]), tabsEl, body);
    open('reports');
  }
  async function pxReports(body) {
    const rows = await rpc('moderation_reports', { _open: true }, 'pixel');
    const run = (r, action, btn) => {
      let daysN = null;
      if (action === 'suspend') { const d = window.prompt('Suspend for how many days? (1 to 365, empty = until lifted)', '7'); if (d == null) return; daysN = d.trim() ? Number(d) : null; }
      if (action === 'remove' && !ask('Remove this from PIXEL? The owner is told.')) return;
      act(btn, () => rpc('moderate_report', { _report_id: r.id, _action: action, _days: daysN }, 'pixel'), 'Done.').then(x => x && pxReports(body));
    };
    body.replaceChildren(rows.length ? h('div', { class: 'list' }, rows.map(r => h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, `${r.content_type.replaceAll('_', ' ')}: ${r.reason.replaceAll('_', ' ')}`, ['child_safety', 'self_harm'].includes(r.reason) ? h('span', { class: 'tag bad' }, 'urgent') : null),
        h('div', { class: 'sub' }, `About @${r.target_username || '?'} · from @${r.reporter_username || '?'} · reported ${r.times_reported}× · ${when(r.created_at)}`),
        r.details ? h('div', { class: 'sub' }, r.details) : null, r.snapshot ? h('div', { class: 'sub' }, '“' + String(r.snapshot).slice(0, 300) + '”') : null),
      h('div', { class: 'acts' }, r.can_remove ? h('button', { class: 'danger', onclick: e => run(r, 'remove', e.target) }, 'Remove') : null,
        h('button', { class: 'danger', onclick: e => run(r, 'suspend', e.target) }, 'Suspend'),
        h('button', { onclick: e => run(r, 'dismiss', e.target) }, 'Dismiss')))))
      : h('p', { class: 'empty' }, 'No open PIXEL reports.'));
  }
  async function pxMembers(body, lvl) {
    const q = h('input', { type: 'search', placeholder: 'Search PIXEL members' });
    const filter = h('select', {}, [['all', 'Everyone'], ['reported', 'Reported'], ['suspended', 'Suspended'], ['plan', 'On a plan'], ['verified', 'Verified']].map(([v, t]) => h('option', { value: v }, t)));
    const list = h('div', { class: 'list' });
    let plans = [];
    if (lvl >= 2) { try { const p = await rpc('team_plans', {}, 'pixel'); plans = (Array.isArray(p) ? p : (p && p.plans) || []).map(x => x.plan || x).filter(x => typeof x === 'string'); } catch { /* list stays empty */ } }
    if (!plans.length) plans = ['spark', 'nova', 'eclipse'];
    let timer;
    const load = async () => {
      list.replaceChildren(loading());
      try {
        const rows = await rpc('team_find_members', { _query: q.value.trim(), _filter: filter.value, _offset: 0 }, 'pixel');
        list.replaceChildren(...(rows.length ? rows.map(m => h('div', { class: 'row' }, avatar(m.avatar_url, m.full_name || m.username),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, m.full_name || '@' + m.username, m.verified ? h('span', { class: 'tag blue' }, 'verified') : null, m.role ? h('span', { class: 'tag minor' }, m.role) : null, m.is_suspended ? h('span', { class: 'tag bad' }, 'suspended') : null),
            h('div', { class: 'sub' }, `@${m.username} · ${num(m.posts)} posts · ${num(m.reports)} reports` + (m.plan ? ` · ${m.plan} until ${day(m.plan_until)}` : ''))),
          lvl >= 2 ? h('div', { class: 'acts' },
            h('button', { onclick: e => { const plan = window.prompt(`Give which plan? (${plans.join(', ')})`, plans[0]); if (!plan) return; const d = Number(window.prompt('For how many days? (1 to 365)', '30')); if (!d) return;
              act(e.target, () => rpc('team_give_plan', { _user_id: m.id, _plan: plan.trim().toLowerCase(), _days: d }, 'pixel'), 'Plan given.').then(x => x && load()); } }, 'Give plan'),
            m.plan ? h('button', { class: 'danger', onclick: e => ask(`End ${m.username}'s ${m.plan} plan now?`) && act(e.target, () => rpc('team_end_plan', { _user_id: m.id }, 'pixel'), 'Plan ended.').then(x => x && load()) }, 'End plan') : null) : null))
          : [h('p', { class: 'empty' }, 'No one matches.')]));
      } catch (e) { list.replaceChildren(failed(e, load)); }
    };
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 300); }; filter.onchange = load;
    body.replaceChildren(h('div', { class: 'bar' }, q, filter), list); load();
  }
  async function pxTeam(body) {
    const rows = await rpc('team_members', {}, 'pixel');
    body.replaceChildren(h('p', { class: 'note' }, 'PIXEL owners change roles from People › Manage › PIXEL team.'),
      h('div', { class: 'list' }, rows.map(m => h('div', { class: 'row' }, avatar(m.avatar_url, m.full_name || m.username),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, m.full_name || '@' + m.username, h('span', { class: 'tag minor' }, m.role)),
          h('div', { class: 'sub' }, '@' + m.username + (m.two_factor ? ' · two-step on' : ' · two-step off')))))));
  }
  async function pxLog(body) {
    const rows = await rpc('team_log', { _offset: 0 }, 'pixel');
    body.replaceChildren(rows.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Who'), h('th', {}, 'What'), h('th', {}, 'Account'), h('th', {}, 'Note'))),
      h('tbody', {}, rows.map(r => h('tr', {}, h('td', {}, when(r.created_at)), h('td', {}, '@' + (r.admin_username || '?')), h('td', {}, String(r.action || '').replaceAll('_', ' ') + (r.content_type ? ' ' + r.content_type : '')), h('td', {}, r.target_username ? '@' + r.target_username : ''), h('td', {}, r.note || '')))))
      : h('p', { class: 'empty' }, 'Nothing yet.'));
  }

  // ---------- XORA ----------
  async function viewXora(el) {
    const s = await rpc('xora_admin_stats');
    const reports = h('div', { class: 'list' }, loading());
    const people = h('div', { class: 'list' });
    const q = h('input', { type: 'search', placeholder: 'Search XORA people' });
    let timer;
    const loadReports = async () => {
      const { data, error } = await sb.from('xora_reports').select('id, post_id, reason, status, created_at').eq('status', 'open').order('created_at', { ascending: false }).limit(100);
      if (error) return reports.replaceChildren(failed(error));
      const ids = [...new Set(data.map(r => r.post_id).filter(Boolean))];
      const posts = ids.length ? ((await sb.from('xora_posts').select('id, content, user_id').in('id', ids)).data || []) : [];
      const byId = Object.fromEntries(posts.map(p => [p.id, p]));
      reports.replaceChildren(...(data.length ? data.map(r => h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, r.reason || 'Report'), h('div', { class: 'sub' }, when(r.created_at)),
          byId[r.post_id] ? h('div', { class: 'sub' }, '“' + String(byId[r.post_id].content || '').slice(0, 300) + '”') : h('div', { class: 'sub' }, 'The post is gone.')),
        h('div', { class: 'acts' },
          byId[r.post_id] ? h('button', { class: 'danger', onclick: e => ask('Delete this XORA post? Its reports go with it.') && act(e.target, () => rpc('admin_hub_xora_report', { _id: r.id, _status: 'actioned', _delete_post: true }), 'Post deleted.').then(x => x && loadReports()) }, 'Delete post') : null,
          h('button', { onclick: e => act(e.target, () => rpc('admin_hub_xora_report', { _id: r.id, _status: 'dismissed', _delete_post: false }), 'Dismissed.').then(x => x && loadReports()) }, 'Dismiss'))))
        : [h('p', { class: 'empty' }, 'No open XORA reports.')]));
    };
    const loadPeople = async () => {
      people.replaceChildren(loading());
      try {
        const rows = await rpc('xora_admin_users', { _q: q.value.trim(), _limit: 30 });
        people.replaceChildren(...rows.map(u => h('div', { class: 'row' }, avatar(u.avatar_url, who(u)),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, who(u), u.xora_verified ? h('span', { class: 'tag blue' }, 'checked') : null, u.is_staff ? h('span', { class: 'tag admin' }, 'staff') : null, u.banned ? h('span', { class: 'tag bad' }, 'banned') : null),
            h('div', { class: 'sub' }, '@' + (u.username || '?') + ' · ' + num(u.xora_posts) + ' XORA posts')),
          h('div', { class: 'acts' }, h('button', { onclick: () => personSheet({ ...u, staff: u.is_admin ? 'admin' : (u.is_staff ? 'minor' : null) }, loadPeople) }, 'Manage')))));
      } catch (e) { people.replaceChildren(failed(e, loadPeople)); }
    };
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(loadPeople, 300); };
    page(el, 'XORA', 'XORA uses Primegram accounts, so a ban here is the same ban as on Primegram X.',
      tiles([['People who posted', num(s.xora_users)], ['Posts', num(s.posts)], ['Replies', num(s.replies)], ['Posts today', num(s.posts_today)], ['Likes', num(s.likes)], ['Messages', num(s.messages)], ['Open reports', num(s.open_reports)]]),
      h('div', { class: 'card' }, h('h2', {}, 'Reports'), reports), h('div', { class: 'card' }, h('h2', {}, 'People'), h('div', { class: 'bar' }, q), people));
    loadReports(); loadPeople();
  }

  // ---------- Aurora AI ----------
  async function viewAI(el) {
    const s = await rpc('ai_admin_credit_stats');
    const ksh = n => 'KSh ' + num(n);
    const q = h('input', { type: 'search', placeholder: 'Search by name, username, email or id' });
    const plan = h('select', {}, [['', 'All plans'], ['free', 'Free'], ['lite', 'Lite'], ['pro', 'Pro'], ['ultra', 'Ultra'], ['max', 'Max']].map(([v, t]) => h('option', { value: v }, t)));
    const list = h('div', { class: 'list' });
    const health = h('div', {}, loading());
    let timer;
    const load = async () => {
      list.replaceChildren(loading());
      try {
        const rows = await rpc('ai_admin_credit_users', { p_plan: plan.value || null, p_query: q.value.trim(), p_limit: 60 });
        list.replaceChildren(...(rows.length ? rows.map(m => h('div', { class: 'row' }, avatar(m.avatar, m.name || m.username),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, m.name || m.username || m.email || 'Member', h('span', { class: 'tag' }, m.plan), m.blocked ? h('span', { class: 'tag bad' }, 'blocked') : null),
            h('div', { class: 'sub' }, `${num(m.available)} credits left` + (m.last_used ? ' · active ' + when(m.last_used) : ''))),
          h('div', { class: 'acts' }, h('button', { onclick: () => aiSheet(m, load) }, 'Manage')))) : [h('p', { class: 'empty' }, 'No one matches.')]));
      } catch (e) { list.replaceChildren(failed(e, load)); }
    };
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 300); }; plan.onchange = load;
    page(el, 'Aurora AI', 'Plans, credits and blocks for Aurora AI. Every change is checked and logged on the server.',
      tiles([['Members', num(s.members)], ['On a paid plan', num(s.paid_members)], ['Active today', num(s.active_24h)], ['Messages today', num(s.messages_24h)],
        ['Credits used, 30 days', num(s.credits_used_30d)], s.revenue_30d != null && ['Revenue, 30 days', ksh(s.revenue_30d)], s.revenue_all != null && ['Revenue, all time', ksh(s.revenue_all)]]),
      h('div', { class: 'card' }, h('h2', {}, 'Members'), h('div', { class: 'bar' }, q, plan), list),
      h('div', { class: 'card' }, h('h2', {}, 'Model health (last test)'), health));
    load();
    rpc('ai_admin_model_health').then(m => health.replaceChildren(h('p', { class: 'note' }, 'Tested ' + when(m.tested_at)),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Model'), h('th', {}, 'Plan'), h('th', {}, 'Credits'), h('th', {}, 'Answers'))),
        h('tbody', {}, (m.models || []).map(x => h('tr', {}, h('td', {}, x.name), h('td', {}, x.min_plan || ''), h('td', {}, String(x.credits ?? '')),
          h('td', {}, x.ok ? h('span', { class: 'tag admin' }, 'yes') : h('span', { class: 'tag bad', title: x.error || '' }, 'no')))))))).catch(e => health.replaceChildren(failed(e)));
  }
  function aiSheet(m, reload) {
    const done = () => { close(); reload(); };
    const name = m.name || m.username || m.email || 'this member';
    const amount = h('input', { type: 'number', min: '1', value: '500' });
    const note = h('input', { placeholder: 'Note (optional)' });
    const plan = h('select', {}, ['lite', 'pro', 'ultra', 'max'].map(p => h('option', { value: p }, p)));
    const days = h('select', {}, [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']].map(([v, t]) => h('option', { value: String(v), selected: v === 30 }, t)));
    const reason = h('input', { placeholder: 'Reason' });
    const blockDays = h('select', {}, [['7', '7 days'], ['30', '30 days'], ['', 'Until unblocked']].map(([v, t]) => h('option', { value: v }, t)));
    const close = sheet(name,
      h('p', { class: 'note' }, `${m.plan} plan · ${num(m.available)} credits available` + (m.email ? ' · ' + m.email : '')),
      h('section', {}, h('h3', {}, 'Credits'), h('div', { class: 'line' }, amount, note),
        h('div', { class: 'line' },
          h('button', { class: 'good', onclick: e => act(e.target, () => rpc('ai_admin_add_credits', { p_user: m.user_id, p_credits: Math.floor(Number(amount.value)), p_note: note.value.trim() }), 'Credits added.').then(x => x && done()) }, 'Add top-up credits'),
          h('button', { class: 'danger', onclick: e => ask(`Take up to ${amount.value} top-up credits from ${name}?`) && act(e.target, () => rpc('ai_admin_add_credits', { p_user: m.user_id, p_credits: -Math.floor(Number(amount.value)), p_note: note.value.trim() }), 'Credits taken.').then(x => x && done()) }, 'Take credits'),
          h('button', { onclick: e => ask(`Reset ${name}'s plan credits now? Top-ups stay.`) && act(e.target, () => rpc('ai_admin_reset_credits', { p_user: m.user_id, p_note: note.value.trim() }), 'Credits reset.').then(x => x && done()) }, 'Reset credits'))),
      h('section', {}, h('h3', {}, 'Plan'), h('div', { class: 'line' }, plan, days,
        h('button', { class: 'primary', onclick: e => ask(`Give ${name} Aurora AI ${plan.value} for ${days.selectedOptions[0].text}, free of charge?`) && act(e.target, () => rpc('ai_admin_set_credit_plan', { p_user: m.user_id, p_plan: plan.value, p_days: Number(days.value), p_note: note.value.trim() }), 'Plan given.').then(x => x && done()) }, 'Give plan')),
        m.plan !== 'free' ? h('div', { class: 'line' }, h('button', { class: 'danger', onclick: e => ask(`Move ${name} to Free? Plan credits go without a refund.`) && act(e.target, () => rpc('ai_admin_set_credit_plan', { p_user: m.user_id, p_plan: 'free', p_days: null, p_note: note.value.trim() }), 'Moved to Free.').then(x => x && done()) }, 'Move to Free')) : null),
      h('section', {}, h('h3', {}, 'Block from Aurora AI'),
        m.blocked ? h('div', { class: 'line' }, h('button', { class: 'good', onclick: e => act(e.target, () => rpc('ai_admin_unblock', { p_user: m.user_id }), 'Unblocked.').then(x => x && done()) }, 'Unblock'))
          : h('div', { class: 'line' }, reason, blockDays, h('button', { class: 'danger', onclick: e => ask(`Block ${name} from Aurora AI?`) && act(e.target, () => rpc('ai_admin_block', { p_user: m.user_id, p_reason: reason.value.trim(), p_days: blockDays.value ? Number(blockDays.value) : null }), 'Blocked.').then(x => x && done()) }, 'Block'))));
  }

  // ---------- Prime Store ----------
  async function viewStore(el) {
    const [apps, devs] = await Promise.all([rpc('store_submissions_admin'), rpc('store_developers_admin')]);
    const review = (fn, args, status, label, btn) => {
      const note = window.prompt(status === 'approved' ? `Note for the developer (optional):` : `Why are you turning down ${label}? The developer sees this.`, '');
      if (note == null) return;
      act(btn, () => rpc(fn, { ...args, p_status: status, p_note: note.trim() }), status === 'approved' ? 'Approved.' : 'Turned down.').then(x => x && draw());
    };
    page(el, 'Prime Store', 'Apps and developers sent to the Prime Store from Primegram X.',
      h('div', { class: 'card' }, h('h2', {}, 'Apps'), apps.length ? h('div', { class: 'list' }, apps.map(a => h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, `${a.app_name} ${a.version || ''}`, h('span', { class: 'tag ' + (a.status === 'pending' ? 'warn' : a.status === 'approved' ? 'admin' : 'bad') }, a.status)),
          h('div', { class: 'sub' }, `${a.developer_name || 'Developer'} · ${a.category || ''} · ${a.package_name || ''} · ${num(Math.round((a.file_bytes || 0) / 1048576))} MB · ${when(a.created_at)}`),
          a.summary ? h('div', { class: 'sub' }, a.summary) : null, a.review_note ? h('div', { class: 'sub' }, 'Note: ' + a.review_note) : null),
        h('div', { class: 'acts' },
          a.status !== 'approved' ? h('button', { class: 'good', onclick: e => review('store_submission_review', { p_id: a.id, p_seen: a.updated_at }, 'approved', a.app_name, e.target) }, 'Approve') : null,
          a.status !== 'rejected' ? h('button', { class: 'danger', onclick: e => review('store_submission_review', { p_id: a.id, p_seen: a.updated_at }, 'rejected', a.app_name, e.target) }, 'Turn down') : null))))
        : h('p', { class: 'empty' }, 'No apps sent in yet.')),
      h('div', { class: 'card' }, h('h2', {}, 'Developers'), devs.length ? h('div', { class: 'list' }, devs.map(d => h('div', { class: 'row' }, avatar(d.avatar_url, d.developer_name),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, d.developer_name, h('span', { class: 'tag ' + (d.status === 'pending' ? 'warn' : d.status === 'approved' ? 'admin' : 'bad') }, d.status)),
          h('div', { class: 'sub' }, (d.username ? '@' + d.username + ' · ' : '') + (d.website || '') + ' · ' + when(d.created_at)), d.about ? h('div', { class: 'sub' }, d.about) : null),
        h('div', { class: 'acts' },
          d.status !== 'approved' ? h('button', { class: 'good', onclick: e => review('store_developer_review', { p_user: d.user_id, p_seen: d.updated_at }, 'approved', d.developer_name, e.target) }, 'Approve') : null,
          d.status !== 'rejected' ? h('button', { class: 'danger', onclick: e => review('store_developer_review', { p_user: d.user_id, p_seen: d.updated_at }, 'rejected', d.developer_name, e.target) }, 'Turn down') : null))))
        : h('p', { class: 'empty' }, 'No developers yet.')));
  }

  // ---------- Aurora Events: who may sell tickets ----------
  async function viewEvents(el) {
    const counts = await rpc('ev_admin_organizer_counts');
    let status = 'pending';
    const list = h('div', { class: 'list' });
    const tabs = h('div', { class: 'bar' });
    const drawTabs = () => tabs.replaceChildren(...[['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Turned down'], ['suspended', 'Suspended'], ['all', 'All']].map(([k, l]) =>
      h('button', { class: status === k ? 'good' : '', onclick: () => { status = k; drawTabs(); load(); } }, l + (counts[k] != null ? ` (${num(counts[k])})` : ''))));
    const decide = (o, to, btn) => {
      const msg = to === 'approved' ? `Approve ${o.name}? They can sell tickets on Aurora Events at once.`
        : to === 'rejected' ? `Why are you turning down ${o.name}? They see this.` : `Why are you suspending ${o.name}? Their unsold events come off sale. They see this.`;
      let note = null;
      if (to === 'approved') { if (!ask(msg)) return; }
      else { note = window.prompt(msg, ''); if (note == null) return; if (note.trim().length < 3) { toast('Give them a reason.', true); return; } }
      act(btn, () => rpc('ev_admin_review_organizer', { p_user: o.user_id, p_status: to, p_note: note, p_seen: o.updated_at }),
        { approved: 'Approved.', rejected: 'Turned down.', suspended: 'Suspended.' }[to]).then(x => { if (x) { refreshEventsCount(); draw(); } });
    };
    const row = o => h('div', { class: 'row' }, avatar(o.avatar_url, o.name),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, o.name, o.blue_tick ? h('span', { class: 'tag blue' }, 'blue tick') : null, o.banned ? h('span', { class: 'tag bad' }, 'banned') : null,
          h('span', { class: 'tag ' + (o.status === 'pending' ? 'warn' : o.status === 'approved' ? 'admin' : 'bad') }, o.status)),
        h('div', { class: 'sub' }, [o.username ? '@' + o.username : null, o.phone, o.city, 'sent ' + when(o.updated_at)].filter(Boolean).join(' · ')),
        h('div', { class: 'sub' }, o.about),
        safeImg(o.link) ? h('div', { class: 'sub' }, h('a', { href: o.link, target: '_blank', rel: 'noopener noreferrer nofollow' }, o.link)) : null,
        h('div', { class: 'sub' }, `${num(o.events)} events · ${num(o.tickets_sold)} tickets sold`),
        o.review_note ? h('div', { class: 'sub' }, 'Note: ' + o.review_note) : null),
      h('div', { class: 'acts' },
        o.status !== 'approved' && o.status !== 'suspended' ? h('button', { class: 'good', onclick: e => decide(o, 'approved', e.target) }, 'Approve') : null,
        o.status === 'pending' ? h('button', { class: 'danger', onclick: e => decide(o, 'rejected', e.target) }, 'Turn down') : null,
        o.status === 'approved' ? h('button', { class: 'danger', onclick: e => decide(o, 'suspended', e.target) }, 'Suspend') : null,
        o.status === 'suspended' ? h('button', { class: 'good', onclick: e => decide(o, 'approved', e.target) }, 'Lift suspension') : null));
    const load = async () => {
      list.replaceChildren(loading());
      try {
        const rows = await rpc('ev_admin_organizers', { p_status: status });
        list.replaceChildren(...(rows.length ? rows.map(row) : [h('p', { class: 'empty' }, status === 'pending' ? 'Nobody is waiting.' : 'Nobody here.')]));
      } catch (e) { list.replaceChildren(failed(e, load)); }
    };
    drawTabs();
    page(el, 'Aurora Events organisers', 'Only approved organisers and Primegram admins can sell tickets on Aurora Events. Blue-tick accounts are approved as soon as they apply. Check the link and the phone before you approve, because organisers receive ticket money.',
      tiles([['Waiting', num(counts.pending)], ['Approved', num(counts.approved)], ['Turned down', num(counts.rejected)], ['Suspended', num(counts.suspended)]]),
      h('div', { class: 'card' }, tabs, list));
    load();
  }

  // ---------- Auralis: artist verification, song review, bans ----------
  let auralisTab = 'requests';
  async function viewAuralis(el) {
    const counts = await rpc('admin_hub_auralis_counts');
    overview = Object.assign(overview || {}, { auralis: counts }); drawNav();
    const list = h('div', { class: 'list' });
    const tabs = h('div', { class: 'bar' });
    const search = h('input', { type: 'search', placeholder: 'Search artist or song', 'aria-label': 'Search artist or song', onchange: () => load() });
    const TABS = [['requests', `Verification (${num(counts.requests)})`], ['pending', `Songs to check (${num(counts.songs)})`], ['all', 'Artists'], ['verified', 'Verified'], ['suspended', 'Suspended'], ['live', 'Live songs'], ['hidden', 'Hidden songs']];
    const songTab = () => ['pending', 'live', 'hidden'].includes(auralisTab);
    const drawTabs = () => tabs.replaceChildren(...TABS.map(([k, l]) => h('button', { class: auralisTab === k ? 'good' : '', onclick: () => { auralisTab = k; drawTabs(); load(); } }, l)), search);
    // Returns the typed reason, or null when the admin backs out or gives none.
    const reason = q => { const r = window.prompt(q, ''); if (r == null) return null; if (r.trim().length < 3) { toast('Give a reason.', true); return null; } return r.trim(); };
    const done = x => { if (x) draw(); };
    const verify = (a, on, btn) => {
      let note = null;
      if (on) { if (!ask(`Give ${a.stage_name} the blue tick? Their new songs will go live without review.`)) return; }
      else { note = reason(a.verified ? `Why are you removing ${a.stage_name}'s blue tick?` : `Why are you turning down ${a.stage_name}? They see this.`); if (!note) return; }
      act(btn, () => rpc('admin_hub_auralis_verify', { _user: a.user_id, _verified: on, _note: note }), on ? 'Verified.' : 'Done.').then(done);
    };
    const suspend = (a, on, btn) => {
      let why = null;
      if (on) { why = reason(`Why are you banning ${a.stage_name} from Auralis? Their songs are hidden and they see this reason.`); if (!why) return; }
      else if (!ask(`Lift the ban on ${a.stage_name}? Their hidden songs go back to review.`)) return;
      act(btn, () => rpc('admin_hub_auralis_suspend', { _user: a.user_id, _on: on, _reason: why }), on ? 'Banned from Auralis.' : 'Ban lifted.').then(done);
    };
    const banAll = (a, btn) => {
      const why = reason(`Ban ${a.stage_name} from all of Primegram, not only Auralis? Type the reason.`); if (!why) return;
      act(btn, async () => {
        await rpc('admin_hub_ban', { _user: a.user_id, _reason: why, _days: null });
        await rpc('admin_hub_auralis_suspend', { _user: a.user_id, _on: true, _reason: why });
      }, 'Banned everywhere.').then(done);
    };
    const setSong = (t, to, btn) => {
      let note = null;
      if (to !== 'live') { note = reason(`Why are you ${to === 'rejected' ? 'turning down' : to === 'hidden' ? 'hiding' : 'removing'} "${t.title}"? The artist sees this.`); if (!note) return; }
      else if (!ask(`Put "${t.title}" live for everyone?`)) return;
      act(btn, () => rpc('admin_hub_auralis_song', { _track: t.id, _status: to, _note: note }), 'Saved.').then(done);
    };
    const links = text => h('div', { class: 'sub' }, String(text || '').split(/(\s+)/).map(w => /^https:\/\/\S+$/.test(w) ? h('a', { href: w, target: '_blank', rel: 'noopener noreferrer nofollow' }, w) : w));
    const artistRow = a => h('div', { class: 'row' }, avatar(a.avatar_url, a.stage_name),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, a.stage_name, a.verified ? h('span', { class: 'tag blue' }, 'blue tick') : null, a.suspended_reason ? h('span', { class: 'tag bad' }, 'banned') : null, a.request_status === 'pending' ? h('span', { class: 'tag warn' }, 'wants a tick') : null),
        h('div', { class: 'sub' }, [a.username ? '@' + a.username : null, a.location, `${num(a.songs)} songs`].filter(Boolean).join(' · ')),
        a.legal_name ? h('div', { class: 'sub' }, [a.legal_name, a.phone, 'sent ' + when(a.submitted_at)].filter(Boolean).join(' · ')) : null,
        a.about ? h('div', { class: 'sub' }, a.about) : null,
        a.links ? links(a.links) : null,
        a.suspended_reason ? h('div', { class: 'sub' }, 'Ban reason: ' + a.suspended_reason) : null),
      h('div', { class: 'acts' },
        !a.verified && !a.suspended_reason ? h('button', { class: 'good', onclick: e => verify(a, true, e.target) }, 'Verify') : null,
        a.request_status === 'pending' ? h('button', { class: 'danger', onclick: e => verify(a, false, e.target) }, 'Turn down') : null,
        a.verified ? h('button', { class: 'danger', onclick: e => verify(a, false, e.target) }, 'Remove tick') : null,
        a.suspended_reason ? h('button', { class: 'good', onclick: e => suspend(a, false, e.target) }, 'Lift ban') : h('button', { class: 'danger', onclick: e => suspend(a, true, e.target) }, 'Ban from Auralis'),
        h('button', { class: 'danger', onclick: e => banAll(a, e.target) }, 'Ban everywhere')));
    const songRow = t => h('div', { class: 'row' },
      safeImg(t.cover_url) ? h('img', { class: 'thumb', src: t.cover_url, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb' }),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, t.title, t.verified ? h('span', { class: 'tag blue' }, 'verified artist') : null),
        h('div', { class: 'sub' }, [t.stage_name, t.username ? '@' + t.username : null, t.genre, `${num(t.play_count)} plays`, when(t.created_at)].filter(Boolean).join(' · ')),
        safeImg(t.audio_url) ? h('audio', { controls: true, preload: 'none', src: t.audio_url }) : null,
        t.review_note ? h('div', { class: 'sub' }, 'Note: ' + t.review_note) : null),
      h('div', { class: 'acts' },
        t.status !== 'live' ? h('button', { class: 'good', onclick: e => setSong(t, 'live', e.target) }, t.status === 'pending' ? 'Approve' : 'Restore') : null,
        t.status === 'pending' ? h('button', { class: 'danger', onclick: e => setSong(t, 'rejected', e.target) }, 'Turn down') : null,
        t.status === 'live' ? h('button', { class: 'danger', onclick: e => setSong(t, 'hidden', e.target) }, 'Hide') : null,
        h('button', { class: 'danger', onclick: e => setSong(t, 'removed', e.target) }, 'Delete')));
    const load = async () => {
      const tab = auralisTab;
      list.replaceChildren(loading());
      try {
        const rows = songTab() ? await rpc('admin_hub_auralis_songs', { _status: tab, _q: search.value }) : await rpc('admin_hub_auralis_artists', { _filter: tab, _q: search.value });
        if (tab !== auralisTab) return;
        list.replaceChildren(...(rows.length ? rows.map(songTab() ? songRow : artistRow) : [h('p', { class: 'empty' }, 'Nothing here.')]));
      } catch (e) { list.replaceChildren(failed(e, load)); }
    };
    drawTabs();
    page(el, 'Auralis', 'Check artists before they get the blue tick, and check songs from unverified artists before they go live.',
      tiles([['Artists', num(counts.artists)], ['Verified', num(counts.verified)], ['Banned', num(counts.suspended)]]),
      h('div', { class: 'card' }, tabs, list));
    load();
  }

  // ---------- PlaySafe: Google Play copies of the apps ----------
  // Each file link follows the app's newest release, so a new build shows up here by itself.
  const downloadIcon = () => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [k, v] of [['viewBox', '0 0 24 24'], ['width', '18'], ['height', '18'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2.2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(k, v);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M12 3v12m-5-5 5 5 5-5M5 21h14');
    svg.append(path);
    return svg;
  };
  const PRIMEGRAM_PLAY = 'https://github.com/omerijavan-sys/liquid-dream-social/releases/latest/download/';
  const PIXEL_PLAY = 'https://github.com/omerijavan-sys/PIXEL/releases/download/pixel-play-latest/';
  const PLAY_APPS = [{
    name: 'Primegram X', id: 'com.primegram.app', base: PRIMEGRAM_PLAY,
    about: 'Targets Android 16. No Paystack or M-Pesa purchases, random video chat, APK downloads, accessibility, draw-over-apps, contacts, call or gallery permissions.',
    files: [['AAB (upload this to Play)', 'primegram-play.aab'], ['APK (to test on a phone)', 'primegram-play.apk']],
  }, {
    name: 'PIXEL', id: 'com.pixel.social', base: PIXEL_PLAY,
    about: 'Targets Android 16. No paid plans, tips or fundraisers, no “Hey Aurora”, Deezer or Spotify song lists, gallery or precise-location permissions. Music is Audius and PIXEL artists.',
    files: [['AAB (upload this to Play)', 'PIXEL-play.aab'], ['APK (to test on a phone)', 'PIXEL-play.apk']],
  }];
  const PIXEL_TODO = [
    'Privacy policy: https://pixel.auroraprime.co.ke/privacy',
    'Account deletion link: https://pixel.auroraprime.co.ke/delete-account',
    'Child safety standards: https://pixel.auroraprime.co.ke/community-rules',
    'Target audience: PIXEL’s terms allow ages 13 and over. Including under-18s brings Google’s extra family rules; decide before you fill this in.',
    'Fill in Data safety and the content rating, and give Google a test account. Do the same sign-in fingerprint step as for Primegram X.',
  ];
  const PLAY_TODO = [
    'Make a Google Play developer account (you must be 18 or older). A new personal account needs 12 testers opted in for 14 days before it can publish.',
    'Target audience: 18 and over only.',
    'Privacy policy: https://primegramx.co.ke/privacy',
    'Account deletion link: https://primegramx.co.ke/delete-account',
    'Child safety standards: https://primegramx.co.ke/child-safety. Check that support@primegramx.co.ke receives mail, and that child abuse reports really are passed to the authorities.',
    'Fill in Data safety and the content rating, and give Google a test account that can sign in.',
    'After the first upload, add the SHA-1 of Play’s app signing key to the Google sign-in Android client, and its SHA-256 to the site’s app links.',
  ];
  async function viewPlaySafe(el) {
    page(el, 'PlaySafe', 'Copies of your apps built for Google Play’s rules. Google decides on approval; these have not been reviewed by Google yet.',
      h('div', { class: 'list' }, PLAY_APPS.map(a => h('div', { class: 'card' },
        h('h2', {}, a.name), h('p', { class: 'note' }, a.id), h('p', {}, a.about),
        h('div', { class: 'bar' }, a.files.map(([label, file]) => h('a', { class: 'dl', href: a.base + file, rel: 'noopener noreferrer' }, downloadIcon(), label)))))),
      h('div', { class: 'card' }, h('h2', {}, 'Before you submit Primegram X'), h('ol', {}, PLAY_TODO.map(t => h('li', {}, t)))),
      h('div', { class: 'card' }, h('h2', {}, 'Before you submit PIXEL'), h('p', {}, 'The developer account step above covers this app too.'), h('ol', {}, PIXEL_TODO.map(t => h('li', {}, t)))),
      h('div', { class: 'card' }, h('h2', {}, 'Other Prime Store apps'), h('p', {}, 'No Play copy yet. Each one needs its own check first. Prime Store itself can’t go on Google Play, because Play does not allow an app that installs other apps from outside Play.')));
  }

  // ---------- Everything else ----------
  async function viewMore(el) {
    const apps = [
      ['Primegram X admin', 'Money: withdrawals, receipts, revenue, support tickets, features and challenges.', 'https://primegramx.co.ke/admin'],
      ['Aurora AI admin', 'Model switches, prices per model, payments and feedback.', 'https://auroraprime.co.ke/ai/'],
      ['Aura Code usage', 'Prompts and tokens per person in Aura Code.', 'https://auroraprime.co.ke/admin/'],
      ['Auri', 'Movies, dramas and Live TV. Content comes from outside sources; no admin tools yet.', 'https://auroraprime.co.ke/cinema/'],
      ['Aurora Market', 'Disputes and payouts still go through the market’s own pages.', 'https://auroraprime.co.ke/market/'],
      ['Aurora Chat, Video Studio, Astria Studio, BlockTown, AURA FIGHTERS', 'Not in this admin app yet.', null],
    ];
    page(el, 'Other apps', 'What this admin app doesn’t cover yet, and where to manage it for now.',
      h('div', { class: 'list' }, apps.map(([n, d, u]) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, n), h('div', { class: 'sub' }, d)),
        u && full() ? h('div', { class: 'acts' }, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, 'Open')) : null))));
  }

  // ---------- go ----------
  let refused = '';
  sb.auth.onAuthStateChange((event) => {
    if (event !== 'SIGNED_OUT') return;
    me = null;
    if (refused) { refused = ''; return; } // the page already says why
    keepPass(null); setTimeout(boot, 0);
  });
  takeHandoff().finally(boot);
})();
