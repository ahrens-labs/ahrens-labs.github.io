// Varsity Cup — card season UI (hand build + weekly contests).
(() => {
  'use strict';
  const E = window.VarsityEngine;
  const Cards = window.VarsityCards;
  const app = document.querySelector('#app');
  const SAVE_KEY = 'varsity.save';
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const session = () => read('ahrenslabs_sessionId') || '';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, r = document) => r.querySelector(sel);

  const SCHOOL_ART = ['northridge', 'cedar', 'riverbend', 'summit'];
  const SPORT_ART = {
    football_b: 'football', basketball_b: 'basketball', basketball_g: 'basketball',
    soccer_b: 'soccer', soccer_g: 'soccer', volleyball_g: 'volleyball', flag_g: 'flag',
    wrestling_b: 'wrestling', baseball_b: 'baseball', softball_g: 'softball',
    track_b: 'track', track_g: 'track', xc_b: 'xc', xc_g: 'xc', gymnastics_g: 'gymnastics',
    cheer_g: 'cheer',
  };
  const schoolImg = (i, cls = 'school-crest') => {
    const key = SCHOOL_ART[i] || SCHOOL_ART[i % SCHOOL_ART.length];
    return `<img class="${cls}" src="/img/varsity/school-${key}.webp?v=1" alt="" width="48" height="48" loading="lazy">`;
  };
  const sportImg = (sportId) => {
    const sp = E.SPORTS[sportId];
    const key = SPORT_ART[sportId] || 'football';
    return sp ? `${sp.icon} <img class="sport-ico" src="/img/varsity/sport-${key === 'cheer' ? 'volleyball' : key}.webp?v=1" alt="" width="28" height="28" loading="lazy">` : '';
  };

  const TYPE_STYLE = {
    player: { label: 'Player', cls: 't-player' },
    event: { label: 'Event', cls: 't-event' },
    gear: { label: 'Gear', cls: 't-gear' },
    coach: { label: 'Coach', cls: 't-coach' },
  };

  let buildUi = { stash: new Set(), discard: new Set() };
  let playUi = { main: null, gear: null };

  function cardAccent(d) {
    const map = { player: '#1f4d8c', event: '#c62828', gear: '#2e7d32', coach: '#6a1b9a' };
    return map[d.type] || '#1f4d8c';
  }

  function sportScopeHtml(d) {
    if (!d.sports || !d.sports.length) return '<b>All sports</b>';
    const week = G && G.state ? E.weekSport(G.state) : null;
    return d.sports.slice(0, 4).map((sid) => {
      const sp = E.SPORTS[sid];
      const key = SPORT_ART[sid] || 'football';
      const hit = week && sid === week;
      return `<span class="vc-sport-chip${hit ? ' spec' : ''}" title="${esc(sp?.name || sid)}">${sp?.icon || ''}<img class="sport-ico xs" src="/img/varsity/sport-${key === 'cheer' ? 'volleyball' : key}.webp?v=1" alt=""></span>`;
    }).join('');
  }

  function cardHtml(card, opts = {}) {
    const d = E.cardDef(card);
    if (!d) return '';
    const ts = TYPE_STYLE[d.type] || TYPE_STYLE.player;
    const sel = opts.selected ? ' on' : '';
    const dis = opts.disabled;
    const nl = d.name.length;
    const nameCls = nl > 11 && nl <= 15 ? 'long' : '';
    const art = Cards.cardArtUrl(d.id);
    const sc = cardAccent(d);
    const weekSport = G && G.state ? E.weekSport(G.state) : null;
    const specialist = d.sports && weekSport && d.sports.includes(weekSport);
    const pts = d.strength != null
      ? `<div class="dc-pts" title="Strength">${d.strength}</div>`
      : (d.type === 'coach' ? '<div class="dc-pts" title="Coach">★</div>' : '');
    const badge = `<span class="dc-tag">${ts.label}</span>`;
    const ab = d.ability ? esc(d.ability.text || '') : '';
    const inner = `<div class="dcard ${ts.cls} pick${sel ? ' held' : ''}${specialist ? ' specialist' : ''}" title="${esc(d.name)}">
      ${badge}
      <div class="dc-head"><div class="dc-name ${nameCls}">${esc(d.name)}</div>${pts}</div>
      <div class="dc-art" style="--sc:${sc}"><img src="${art}" alt="" loading="lazy" draggable="false"></div>
      <div class="dc-price specialty"><small>Sports</small><span class="spec-line">${sportScopeHtml(d)}</span></div>
      <div class="dc-ab"><span class="dc-type">${ts.label}</span>${ab}</div>
    </div>`;
    if (opts.noBtn) return inner;
    return `<button type="button" class="dcard-wrap${sel}" data-card="${card.uid}" ${dis ? 'disabled' : ''}>${inner}</button>`;
  }

  const topRow = (extra = '') =>
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby">← <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${extra}</div>`;

  function playTopbar() {
    const s = G.state;
    const phaseLabel = s.phase === 'build' ? 'Hand building' : s.phase === 'compete' ? `Competing · R${(s.round || 0) + 1}/${E.ROUNDS_PER_WEEK}` : s.phase;
    return `<header class="topbar">
      <div class="brand">
        <img src="/img/varsity-favicon-96.png?v=3" alt="" class="brand-logo" width="46" height="46">
        <div><h1 class="display">Varsity Cup</h1><small>Week ${s.week} · ${esc(phaseLabel)}</small></div>
      </div>
      <div class="top-mid"><div class="top-chips"><span class="chip">${esc(G.state.players[activeSeat()].name)}</span></div></div>
      <div class="top-actions">
        <button type="button" class="btn ghost sm" data-act="home" title="Return to setup">🏆<span class="bt"> New season</span></button>
        <a class="btn ghost sm" href="/" title="Lobby"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""><span class="bt"> Lobby</span></a>
      </div>
    </header>`;
  }

  async function askLeaveSetup() {
    return window.GamesConfirm.ask({
      title: 'Return to setup?',
      message: 'Leave this season?',
      okLabel: 'Leave',
      cancelLabel: 'Keep playing',
    });
  }

  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="/img/varsity/cover.webp?v=2" alt="" class="gh-hero-img">
        <div class="gh-shade"></div>
        <div class="gh-title"><h1 class="display">Varsity Cup</h1>${withTagline ? '<p>Build a five-card hand each week, then battle through five matchups in that week\'s sport. Stash specialists, gear up players, hire coaches.</p>' : ''}</div>
      </div>`;
  }

  function gate(html) {
    app.innerHTML = `<div class="setup gh">${heroHtml(false)}<div class="setup-card gh-card panel">${html}</div></div>`;
  }

  if (!session()) {
    const back = encodeURIComponent(location.pathname.replace(/^\//, '') + location.search);
    gate(`<h2>🔒 Sign in to play</h2><a class="btn big" href="/account.html?return=${back}">Log in or sign up</a>`);
    return;
  }
  const isAdmin = window.AhrensGamesAdmin && window.AhrensGamesAdmin.isAdmin
    ? window.AhrensGamesAdmin.isAdmin()
    : (read('ahrenslabs_email') || '').trim().toLowerCase() === 'calebahrens2011@gmail.com';
  if (!isAdmin) {
    gate('<h2>This game is in private testing</h2><a class="btn big" href="/">Back to Ahrens Games</a>');
    return;
  }

  let G = null;
  const defaultName = () => (read('ahrenslabs_username') || 'Northridge High').slice(0, 22);
  let setup = {
    mode: 'ai',
    schoolCount: 4,
    playerCount: 2,
    seats: [
      { name: defaultName() },
      { name: 'Cedar Valley' },
      { name: 'Riverbend Prep' },
      { name: 'Summit Academy' },
    ],
  };

  function newId() {
    return Array.from({ length: 12 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join('');
  }

  const validSave = (g) => {
    if (!g || g.mode !== 'local' || !g.state || g.state.phase === 'over') return false;
    if (g.state.v < E.SAVE_V && E.migrateState) E.migrateState(g.state);
    return g.state.v === E.SAVE_V && Array.isArray(g.state.deck);
  };
  const lastStatus = (gid) => (gid && window.BoardSaves ? window.BoardSaves.status('varsity', gid) : 'here');
  function loadSave() {
    try {
      const g = JSON.parse(read(SAVE_KEY) || 'null');
      return validSave(g) && lastStatus(g.gid) === 'here' ? g : null;
    } catch { return null; }
  }
  function keepInSaves(data) {
    const BS = window.BoardSaves;
    if (!BS || !data || data.mode !== 'local') return;
    const s = data.state;
    if (s.phase === 'over') {
      if (BS.list('varsity').some((m) => m.id === data.gid)) BS.remove('varsity', data.gid);
      return;
    }
    if (data.moved === false) return;
    const humans = (s.players || []).filter((p) => p && !p.ai).length;
    BS.put('varsity', data.gid, data, {
      mode: humans > 1 ? 'local' : 'ai',
      names: (s.players || []).map((p) => p.name),
      round: s.week || 1,
      rounds: E.WEEKS,
      moved: true,
    });
  }
  function save() {
    if (!G || G.mode !== 'local') return;
    G.gid = G.gid || newId();
    const data = { mode: 'local', state: G.state, gid: G.gid, moved: G.moved !== false };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
    keepInSaves(data);
  }

  function toast(html, ms = 2800) {
    let box = $('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = html;
    box.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  function humanSeat() {
    const i = G.state.players.findIndex((p) => !p.ai);
    return i >= 0 ? i : 0;
  }

  function activeSeat() {
    const wait = E.waitingOn(G.state);
    if (wait.includes(humanSeat()) && !G.state.players[humanSeat()].ai) return humanSeat();
    if (setup.mode === 'local' && wait.length) return wait[0];
    return wait[0] != null ? wait[0] : humanSeat();
  }

  function canHumanAct() {
    const seat = activeSeat();
    const p = G.state.players[seat];
    if (p.ai && setup.mode !== 'local') return false;
    if (setup.mode === 'local') return E.waitingOn(G.state).includes(seat);
    return seat === humanSeat();
  }

  function tick() {
    E.runComputers(G.state);
    save();
    render();
  }

  function act(a, seat) {
    const who = seat != null ? seat : activeSeat();
    const r = E.apply(G.state, who, a);
    if (!r.ok) { toast(esc(r.error || 'Not allowed.')); return; }
    G.moved = true;
    buildUi = { stash: new Set(), discard: new Set() };
    playUi = { main: null, gear: null };
    tick();
  }

  function standingsHtml() {
    const ranked = G.state.players.map((p, seat) => ({ p, seat }))
      .sort((a, b) => (b.p.seasonPoints || 0) - (a.p.seasonPoints || 0));
    return `<div class="standings">${ranked.map(({ p, seat }) =>
      `<div class="school-card" style="background:${p.color}">${schoolImg(seat)}<div><b>${esc(p.name)}</b><div class="pts">${p.seasonPoints || 0} season pts</div><div class="pts muted-sm">${p.weekScore || 0} this week</div></div></div>`
    ).join('')}</div>`;
  }

  function calendarHtml() {
    const sportId = E.weekSport(G.state);
    return `<div class="calendar vc-cal">${G.state.calendar.map((w) => {
      const cls = w.week === G.state.week ? 'on' : w.week < G.state.week ? 'done' : '';
      const sp = E.SPORTS[w.sportId];
      return `<div class="week-pip ${cls}" title="${esc(sp?.name || '')}">W${w.week}<span>${sp?.icon || ''}</span></div>`;
    }).join('')}<div class="vc-now-sport">${sportImg(sportId)} <b>${esc(E.SPORTS[sportId]?.name || '')}</b></div></div>`;
  }

  function marketHtml() {
    const slots = (G.state.market || []).map((c, i) =>
      c ? `<div class="vc-market-slot"><div class="dcard-wrap view">${cardHtml(c, { noBtn: true })}</div><small class="vc-slot-lbl">Market ${i + 1}</small></div>`
        : `<div class="vc-market-slot empty">Open slot</div>`
    ).join('');
    return `<div class="market vc-market-dino"><div class="m-title">Build market</div>
      <div class="m-row vc-m-row">
        <div class="deck-back" style="--stack:${Math.min(6, G.state.deck.length)}" title="${G.state.deck.length} cards in deck">
          <span>🏆</span><small>${G.state.deck.length}</small>
        </div>
        ${slots}
      </div>
      <p class="hint">Discard pile: ${G.state.discard.length} cards</p></div>`;
  }

  function renderBuild() {
    const seat = activeSeat();
    const p = G.state.players[seat];
    const locked = G.state._buildLocks[seat];
    const stashMax = E.STASH_MAX;
    const hand = (p.hand || []).map((c) =>
      cardHtml(c, { selected: buildUi.stash.has(c.uid) || buildUi.discard.has(c.uid) })
    ).join('');
    const stashNote = p.stash && p.stash.length ? `<p class="hint">Waiting next week: ${p.stash.length} stashed.</p>` : '';
    if (locked) {
      return `<div class="board-panel"><h2 class="display">Hand locked</h2><p>Waiting for other schools…</p>${stashNote}</div>`;
    }
    return `<div class="board-panel">
      <h2 class="display">Build your hand — ${esc(p.name)}</h2>
      <p>Stash up to <b>${stashMax}</b> cards for next week, then discard up to <b>2</b> and draw from the deck or market. Finish with exactly <b>5</b> cards.</p>
      ${stashNote}
      ${marketHtml()}
      <h3>Your hand (${p.hand.length}/5)</h3>
      <div class="card-grid vc-hand">${hand}</div>
      <div class="actions vc-build-actions">
        <button type="button" class="btn sm" data-build="stash">Stash selected (${buildUi.stash.size})</button>
        <button type="button" class="btn sm" data-build="discard">Discard selected &amp; draw (${buildUi.discard.size})</button>
        <button type="button" class="btn" data-build="confirm" ${p.hand.length !== 5 ? 'disabled' : ''}>Lock hand &amp; compete</button>
      </div>
    </div>`;
  }

  function renderCompete() {
    const seat = activeSeat();
    const p = G.state.players[seat];
    const sportId = E.weekSport(G.state);
    const round = G.state.round || 0;
    const results = (G.state.weekResults || []).slice(-3).map((r) => {
      const a = G.state.players[r.a].name.split(/\s+/)[0];
      const b = G.state.players[r.b].name.split(/\s+/)[0];
      return `<li>R${r.round + 1}: ${a} ${r.totA.total} vs ${b} ${r.totB.total} → +${r.scored.add}</li>`;
    }).join('');
    const coaches = (p.coaches || []).map((co) => {
      const d = Cards.cardDef(co.defId);
      return d ? `<span class="vc-coach-chip">${esc(d.name)}</span>` : '';
    }).join('');
    if (p._ready) {
      return `<div class="board-panel"><h2 class="display">Round ${round + 1} — card played</h2><p>Waiting for other schools…</p><ul class="vc-mini-log">${results}</ul></div>`;
    }
    const hand = (p.hand || []).map((c) => {
      const d = E.cardDef(c);
      const mainSel = playUi.main === c.uid;
      const gearSel = playUi.gear === c.uid;
      return cardHtml(c, { selected: mainSel || gearSel });
    }).join('');
    return `<div class="board-panel">
      <h2 class="display">Round ${round + 1} of ${E.ROUNDS_PER_WEEK}</h2>
      <p>${sportImg(sportId)} Play one card: <b>Player</b> (optional Gear), <b>Event</b>, or <b>Coach</b>. Players + d6 vs rival — winner scores using ${esc(E.SPORTS[sportId]?.name || 'sport')} rules.</p>
      ${coaches ? `<p>Coaches in play: ${coaches}</p>` : ''}
      <ul class="vc-mini-log">${results}</ul>
      <div class="card-grid vc-hand">${hand}</div>
      <div class="actions">
        <button type="button" class="btn" data-play="submit" ${!playUi.main ? 'disabled' : ''}>Play selected</button>
        <button type="button" class="btn ghost sm" data-play="clear">Clear</button>
      </div>
    </div>`;
  }

  function renderOver() {
    const ranked = G.state.result.ranked;
    return `<div class="board-panel">
      <h2 class="display">Varsity Cup champion</h2>
      <p><b>${esc(ranked[0].name)}</b> with ${ranked[0].points} season points.</p>
      <ol>${ranked.map((r) => `<li>${esc(r.name)} — ${r.points}</li>`).join('')}</ol>
      <button type="button" class="btn big" data-act="again">New season</button>
    </div>`;
  }

  function render() {
    if (!G) return showSetup();
    let body = '';
    if (G.state.phase === 'build') body = renderBuild();
    else if (G.state.phase === 'compete') body = renderCompete();
    else if (G.state.phase === 'over') body = renderOver();

    app.innerHTML = `${playTopbar()}<div class="vc-app">
      ${standingsHtml()}
      ${calendarHtml()}
      ${body}
      <div class="log-box"><b>Season log</b><ul>${G.state.log.slice(0, 12).map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul></div>
    </div>`;

    app.querySelectorAll('[data-card]').forEach((b) => {
      b.onclick = () => {
        if (!canHumanAct()) return;
        const uid = b.dataset.card;
        const seat = activeSeat();
        const p = G.state.players[seat];
        const card = p.hand.find((c) => c.uid === uid);
        const d = E.cardDef(card);
        if (G.state.phase === 'build') {
          if (buildUi.discard.has(uid)) buildUi.discard.delete(uid);
          else if (buildUi.stash.has(uid)) buildUi.stash.delete(uid);
          else if (buildUi.stash.size < E.STASH_MAX) buildUi.stash.add(uid);
          else buildUi.discard.add(uid);
          render();
          return;
        }
        if (G.state.phase === 'compete') {
          if (!d) return;
          if (d.type === 'gear') {
            playUi.gear = playUi.gear === uid ? null : uid;
          } else {
            playUi.main = playUi.main === uid ? null : uid;
            if (d.type !== 'player') playUi.gear = null;
          }
          render();
        }
      };
    });

    const stashBtn = app.querySelector('[data-build="stash"]');
    if (stashBtn) stashBtn.onclick = () => {
      if (!buildUi.stash.size) { toast('Select cards to stash first.'); return; }
      act({ t: 'stash', uids: [...buildUi.stash] });
    };
    const discBtn = app.querySelector('[data-build="discard"]');
    if (discBtn) discBtn.onclick = () => {
      const n = buildUi.discard.size;
      if (!n || n > 2) { toast('Select 1–2 cards to discard.'); return; }
      const seat = activeSeat();
      const p = G.state.players[seat];
      if (p.hand.length - n + n > 5) { toast('Hand size must stay at 5.'); return; }
      const draws = [...buildUi.discard].map((_, i) => {
        const slot = G.state.market.findIndex(Boolean);
        if (slot >= 0) return { source: 'market', slot };
        return { source: 'deck' };
      });
      act({ t: 'discardDraw', discardUids: [...buildUi.discard], draws });
    };
    const confirmBtn = app.querySelector('[data-build="confirm"]');
    if (confirmBtn) confirmBtn.onclick = () => act({ t: 'confirmBuild' });

    const playSubmit = app.querySelector('[data-play="submit"]');
    if (playSubmit) playSubmit.onclick = () => {
      if (!playUi.main) return;
      const a = { t: 'play', mainUid: playUi.main };
      if (playUi.gear) a.gearUid = playUi.gear;
      act(a);
    };
    const playClear = app.querySelector('[data-play="clear"]');
    if (playClear) playClear.onclick = () => { playUi = { main: null, gear: null }; render(); };

    const home = app.querySelector('[data-act="home"]');
    if (home) home.onclick = async () => { if (await askLeaveSetup()) showSetup(); };
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
  }

  function startFrom(data) {
    G = { mode: 'local', gid: data.gid || newId(), state: data.state, moved: data.moved !== false };
    if (E.migrateState) E.migrateState(G.state);
    save();
    tick();
  }

  function setupModeClass() {
    const m = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    return m === 'local' ? ' is-local' : m === 'online' ? ' is-online' : '';
  }

  function countSeg(id, val, min, max) {
    let btns = '';
    for (let n = min; n <= max; n++) btns += `<button type="button" class="${val === n ? 'on' : ''}" data-${id}="${n}">${n}</button>`;
    return `<div class="seg" role="radiogroup">${btns}</div>`;
  }

  function buildPlayersFromSetup() {
    const count = setup.mode === 'local' ? setup.playerCount : setup.schoolCount;
    const n = Math.min(4, Math.max(2, count | 0));
    const players = [];
    for (let i = 0; i < n; i++) {
      const human = setup.mode === 'local' || (setup.mode === 'ai' && i === 0);
      players.push({ name: (setup.seats[i] && setup.seats[i].name) || E.SCHOOL_NAMES[i], ai: !human });
    }
    return players;
  }

  function startGame() {
    if (setup.mode === 'online') { toast('Online coming soon.'); return; }
    G = { mode: 'local', gid: newId(), state: E.newGame({ players: buildPlayersFromSetup() }), moved: false };
    tick();
  }

  function showSetup() {
    G = null;
    const saved = loadSave();
    const mode = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    const localRows = setup.playerCount;
    const seatRows = (max) => setup.seats.slice(0, max).map((s, i) =>
      `<div class="seat-row" style="--rc:${E.SCHOOL_COLORS[i]}">${schoolImg(i, 'school-crest seat-crest')}
        <p><b>${esc(E.SCHOOL_NAMES[i])}</b></p>
        <input type="text" maxlength="22" data-name="${i}" value="${esc(s.name)}"></div>`
    ).join('');

    app.innerHTML = `<div class="setup gh${setupModeClass()}">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New card season</h2>
        ${saved ? `<div class="gh-resume"><p><b>Continue</b> week ${saved.state.week}</p><button class="btn" id="resume">Resume</button></div>` : ''}
        <div class="gh-modes" id="mode">
          <button type="button" data-v="ai" class="gh-mode${mode === 'ai' ? ' on' : ''}"><span>🤖</span><b>Computer</b></button>
          <button type="button" data-v="local" class="gh-mode${mode === 'local' ? ' on' : ''}"><span>📱</span><b>Same device</b></button>
          <button type="button" data-v="online" class="gh-mode${mode === 'online' ? ' on' : ''}"><span>🌐</span><b>Online</b></button>
        </div>
        <div class="field ai-only"><span class="label">Your school</span>
          <input type="text" maxlength="22" data-name="0" value="${esc(setup.seats[0].name)}"></div>
        <div class="field ai-only"><span class="label">Schools</span>${countSeg('school-count', setup.schoolCount, 2, 4)}</div>
        <div class="field local-only"><span class="label">Players</span>${countSeg('player-count', setup.playerCount, 2, 4)}</div>
        <div class="seats local-only">${seatRows(localRows)}</div>
        <button type="button" class="btn big offline-only" id="start">Deal in »</button>
        <a class="btn ghost sm" href="/">Lobby</a>
      </div></div>`;

    app.querySelectorAll('#mode [data-v]').forEach((b) => { b.onclick = () => { setup.mode = b.dataset.v; showSetup(); }; });
    app.querySelectorAll('[data-school-count]').forEach((b) => { b.onclick = () => { setup.schoolCount = Number(b.dataset.schoolCount); showSetup(); }; });
    app.querySelectorAll('[data-player-count]').forEach((b) => { b.onclick = () => { setup.playerCount = Number(b.dataset.playerCount); showSetup(); }; });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      const on = () => { setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 22); };
      inp.oninput = on; inp.onchange = on;
    });
    $('#start').onclick = startGame;
    const resume = $('#resume');
    if (resume) resume.onclick = () => startFrom(saved);
  }

  if (!Cards || !E) {
    gate('<p>Game failed to load — refresh the page.</p>');
    return;
  }

  const params = new URLSearchParams(location.search);
  const localId = params.get('local');
  if (localId && /^[a-z0-9]{4,40}$/i.test(localId)) {
    const here = loadSave();
    if (here && here.gid === localId) startFrom(here);
    else if (window.BoardSaves) {
      window.BoardSaves.load('varsity', localId).then((g) => {
        if (validSave(g)) startFrom(g);
        else { showSetup(); toast('Game not found.'); }
      });
    } else showSetup();
  } else showSetup();
})();