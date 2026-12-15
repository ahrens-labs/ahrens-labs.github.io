// Varsity Cup — page UI (draft, weekly lineups, results, saves).
(() => {
  'use strict';
  const E = window.VarsityEngine;
  const app = document.querySelector('#app');
  const SAVE_KEY = 'varsity.save';
  const read = (k) => {
    try { return localStorage.getItem(k); } catch { return null; }
  };
  const session = () => read('ahrenslabs_sessionId') || '';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, r = document) => r.querySelector(sel);
  const SCHOOL_ART = ['northridge', 'cedar', 'riverbend', 'summit'];
  const SPORT_ART = {
    football_b: 'football', basketball_b: 'basketball', basketball_g: 'basketball',
    soccer_b: 'soccer', soccer_g: 'soccer', volleyball_g: 'volleyball',
    flag_b: 'flag', flag_g: 'flag', wrestling_b: 'wrestling',
    baseball_b: 'baseball', softball_g: 'softball',
    track_b: 'track', track_g: 'track', xc_b: 'xc', xc_g: 'xc', gymnastics_g: 'gymnastics',
  };
  const schoolImg = (i, cls = 'school-crest') => {
    const key = SCHOOL_ART[i] || SCHOOL_ART[i % SCHOOL_ART.length];
    return `<img class="${cls}" src="/img/varsity/school-${key}.webp?v=1" alt="" width="48" height="48" loading="lazy">`;
  };
  const sportImg = (sportId) => {
    const key = SPORT_ART[sportId] || 'football';
    return `<img class="sport-ico" src="/img/varsity/sport-${key}.webp?v=1" alt="" width="36" height="36" loading="lazy">`;
  };

  const topRow = (extra = '') =>
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby"><span class="gh-arrow" aria-hidden="true">«</span> <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${extra}</div>`;
  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="/img/varsity/cover.webp" alt="Letterman jackets and trophies on a high-school athletics board game box" class="gh-hero-img">
        <div class="gh-shade"></div>
        <div class="gh-title"><h1 class="display">Varsity Cup</h1>${withTagline ? '<p>Draft athletes, fill a 12-week calendar of boys and girls sports, and race rival schools for the most season points.</p>' : ''}</div>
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
  let setup = {
    seats: [
      { human: true, name: (read('ahrenslabs_username') || 'Northridge High').slice(0, 22) },
      { human: false, name: 'Cedar Valley' },
      { human: false, name: 'Riverbend Prep' },
      { human: false, name: '' },
    ],
  };

  function newId() {
    return Array.from({ length: 12 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join('');
  }

  // Local-only while admin-testing — do not touch BoardSaves / UserAccount DO.
  function save() {
    if (!G || G.mode !== 'local') return;
    const data = { mode: 'local', state: G.state, gid: G.gid, moved: true };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
  }

  function toast(html, ms = 2800) {
    let box = $('.toasts');
    if (!box) {
      box = document.createElement('div');
      box.className = 'toasts';
      document.body.appendChild(box);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = html;
    box.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  function mySeat() {
    const i = G.state.players.findIndex((p) => !p.ai);
    return i >= 0 ? i : 0;
  }

  function tick() {
    E.runComputers(G.state);
    save();
    render();
  }

  function act(a) {
    const r = E.apply(G.state, mySeat(), a);
    if (!r.ok) {
      toast(esc(r.error || 'Not allowed.'));
      return;
    }
    tick();
  }

  function standingsHtml() {
    const ranked = G.state.players.map((p, seat) => ({ p, seat })).sort((a, b) => b.p.points - a.p.points);
    return `<div class="standings">${ranked.map(({ p, seat }) =>
      `<div class="school-card" style="background:${p.color}">${schoolImg(seat)}<div><b>${esc(p.name)}${p.ai ? ' · AI' : ''}</b><div class="pts">${p.points} pts</div></div></div>`
    ).join('')}</div>`;
  }

  function calendarHtml() {
    return `<div class="calendar">${G.state.calendar.map((w) => {
      const cls = w.week === G.state.week ? 'on' : w.week < G.state.week ? 'done' : '';
      return `<div class="week-pip ${cls}">W${w.week}</div>`;
    }).join('')}</div>`;
  }

  function athStats(a) {
    return `Sp ${a.speed} · Po ${a.power} · Sk ${a.skill} · St ${a.stamina}${a.fatigue ? ` · fat ${a.fatigue}` : ''}`;
  }

  function renderDraft() {
    const seat = E.currentDraftSeat(G.state);
    const mine = seat === mySeat();
    const school = G.state.players[seat];
    return `<div class="board-panel">
      <h2 class="display">Preseason draft</h2>
      <p>Round ${G.state.draftRound + 1} of ${E.DRAFT_ROUNDS} — <b>${esc(school.name)}</b> picks.${mine ? '' : ' (computer)'}</p>
      <div class="pool">${G.state.pool.slice(0, 16).map((ath) =>
        `<button type="button" data-draft="${ath.id}" ${mine ? '' : 'disabled'}>
          <b>${esc(ath.name)}</b><div class="st">${ath.gender} · ${athStats(ath)}</div>
        </button>`
      ).join('')}</div>
      <h3 style="margin:1rem 0 .4rem">Your roster</h3>
      <div class="roster">${G.state.players[mySeat()].roster.map((a) =>
        `<div class="ath"><b>${esc(a.name)}</b><div class="st">${a.gender} · ${athStats(a)}</div></div>`
      ).join('') || '<div class="ath">No athletes yet</div>'}</div>
    </div>`;
  }

  function renderAssign() {
    const seat = mySeat();
    const p = G.state.players[seat];
    const week = G.state.calendar[G.state.week - 1];
    const asg = p.assignments[G.state.week] || {};
    const locked = !!(G.state._locks && G.state._locks[`${G.state.week}:${seat}`]);
    const events = week.events.map((sportId) => {
      const sp = E.SPORTS[sportId];
      const picks = p.roster.filter((a) => E.eligible(a, sportId));
      return `<div class="event-row">
        <div class="ttl">${sportImg(sportId)} ${esc(sp.name)}</div>
        <div class="pick-grid">${picks.map((a) =>
          `<button type="button" class="${asg[sportId] === a.id ? 'on' : ''}" data-assign="${sportId}" data-ath="${a.id}" ${locked ? 'disabled' : ''}>
            ${esc(a.name)} <small>(${E.athleteScore(a, sportId)})</small>
          </button>`
        ).join('') || '<em>No eligible athletes</em>'}</div>
      </div>`;
    }).join('');
    return `<div class="board-panel">
      <h2 class="display">Week ${G.state.week} lineups</h2>
      <p>Assign one eligible athlete to each contest, then lock your card.</p>
      <div class="events">${events}</div>
      <div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn ghost sm" data-act="clear" ${locked ? 'disabled' : ''}>Clear</button>
        <button type="button" class="btn" data-act="lock" ${locked ? 'disabled' : ''}>${locked ? 'Locked — waiting…' : 'Lock lineup'}</button>
      </div>
    </div>`;
  }

  function renderResultsTrain() {
    const res = (G.state.lastResults || []).map((r) =>
      `<div class="res-card"><b>${sportImg(r.sportId)} ${esc(r.name)}</b>
        <table><thead><tr><th>#</th><th>School</th><th>Athlete</th><th>Score</th><th>Pts</th></tr></thead>
        <tbody>${r.entries.map((e) =>
          `<tr><td>${e.place}</td><td>${esc(e.school)}</td><td>${esc(e.athlete)}</td><td>${e.total}</td><td>${e.pts}</td></tr>`
        ).join('')}</tbody></table>
      </div>`
    ).join('');
    const seat = mySeat();
    const trained = G.state._trained && G.state._trained[seat];
    const roster = G.state.players[seat].roster.map((a) =>
      `<button type="button" class="btn sm ghost" data-train="${a.id}" ${trained ? 'disabled' : ''}>Train ${esc(a.name)}</button>`
    ).join('');
    return `<div class="board-panel">
      <h2 class="display">Week ${G.state.week} results</h2>
      <div class="results">${res}</div>
      <h3 style="margin:1rem 0 .4rem">Optional training</h3>
      <p>Train one athlete (small stat bump, more fatigue) or skip.</p>
      <div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">
        ${roster}
        <button type="button" class="btn" data-act="skipTrain" ${trained ? 'disabled' : ''}>${trained ? 'Waiting on rivals…' : 'Skip training'}</button>
      </div>
    </div>`;
  }

  function renderOver() {
    const ranked = G.state.result.ranked;
    return `<div class="board-panel">
      <h2 class="display">Season complete</h2>
      <p><b>${esc(ranked[0].name)}</b> lifts the Varsity Cup with ${ranked[0].points} points.</p>
      <ol>${ranked.map((r) => `<li>${esc(r.name)} — ${r.points} pts</li>`).join('')}</ol>
      <button type="button" class="btn big" data-act="again">New season</button>
      <a class="btn ghost" href="/">Lobby</a>
    </div>`;
  }

  function render() {
    if (!G) return showSetup();
    let body = '';
    if (G.state.phase === 'draft') body = renderDraft();
    else if (G.state.phase === 'assign') body = renderAssign();
    else if (G.state.phase === 'train') body = renderResultsTrain();
    else if (G.state.phase === 'over') body = renderOver();

    app.innerHTML = `<div class="vc-app">
      <div class="vc-banner" style="background-image:url('/img/varsity/map-bg.webp?v=1')">
        <div class="vc-banner-shade"></div>
        <div class="vc-head">
          <h1 class="display">Varsity Cup</h1>
          <button type="button" class="btn ghost sm" data-act="menu">Setup</button>
        </div>
      </div>
      ${standingsHtml()}
      ${calendarHtml()}
      ${body}
      <div class="log-box"><b>Season log</b><ul>${G.state.log.slice(0, 10).map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul></div>
    </div>`;

    app.querySelectorAll('[data-draft]').forEach((b) => {
      b.onclick = () => act({ t: 'draft', id: b.dataset.draft });
    });
    app.querySelectorAll('[data-assign]').forEach((b) => {
      b.onclick = () => act({ t: 'assign', sport: b.dataset.assign, athlete: b.dataset.ath });
    });
    app.querySelectorAll('[data-train]').forEach((b) => {
      b.onclick = () => act({ t: 'train', athlete: b.dataset.train });
    });
    const clear = app.querySelector('[data-act="clear"]');
    if (clear) clear.onclick = () => act({ t: 'clear' });
    const lock = app.querySelector('[data-act="lock"]');
    if (lock) lock.onclick = () => act({ t: 'lock' });
    const skip = app.querySelector('[data-act="skipTrain"]');
    if (skip) skip.onclick = () => act({ t: 'skipTrain' });
    const menu = app.querySelector('[data-act="menu"]');
    if (menu) menu.onclick = () => { if (confirm('Leave this season and return to setup?')) showSetup(); };
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
  }

  function startGame() {
    const players = setup.seats.filter((s) => s.name || s.human).map((s, i) => ({
      name: s.name || E.SCHOOL_NAMES[i],
      ai: !s.human,
    }));
    while (players.length < 2) players.push({ name: E.SCHOOL_NAMES[players.length], ai: true });
    if (!players.some((p) => !p.ai)) players[0].ai = false;
    G = { mode: 'local', gid: newId(), state: E.newGame({ players }) };
    tick();
  }

  function showSetup() {
    G = null;
    const saved = (() => {
      try { return JSON.parse(read(SAVE_KEY) || 'null'); } catch { return null; }
    })();
    const canResume = saved && saved.state && saved.state.v === E.SAVE_V && saved.state.phase !== 'over';
    const seats = setup.seats.map((s, i) =>
      `<div class="seat-row" style="--rc:${E.SCHOOL_COLORS[i]}">
        ${schoolImg(i, 'school-crest seat-crest')}
        <div class="seat-meta">
          <b>${esc(E.SCHOOL_NAMES[i] || `School ${i + 1}`)}</b>
          <label><input type="checkbox" data-human="${i}" ${s.human ? 'checked' : ''}> Human</label>
        </div>
        <input type="text" maxlength="22" data-name="${i}" value="${esc(s.name)}" placeholder="${esc(E.SCHOOL_NAMES[i] || 'School')}">
      </div>`
    ).join('');

    app.innerHTML = `<div class="setup gh">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New season</h2>
        ${canResume ? `<div class="gh-resume"><div><b>Season in progress</b><span>Week ${saved.state.week}</span></div><button class="btn" id="resume">Continue</button></div>` : ''}
        <p>Competitive board game for 2–4 schools. Draft a mixed boys/girls roster, then score points across a 12-week calendar.</p>
        <div class="seats">${seats}</div>
        <button type="button" class="btn big" id="start">Tip off <span class="gh-arrow" aria-hidden="true">»</span></button>
        <div class="gh-links"><a class="btn ghost sm" href="/"><span class="gh-arrow" aria-hidden="true">«</span> Game lobby</a></div>
      </div>
    </div>`;

    app.querySelectorAll('[data-human]').forEach((c) => {
      c.onchange = () => { setup.seats[Number(c.dataset.human)].human = c.checked; };
    });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      inp.onchange = () => { setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 22); };
    });
    $('#start').onclick = startGame;
    const resume = $('#resume');
    if (resume) {
      resume.onclick = () => {
        G = { mode: 'local', gid: saved.gid || newId(), state: saved.state };
        render();
      };
    }
  }

  const params = new URLSearchParams(location.search);
  if (params.has('home')) {
    try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
  }
  showSetup();
})();
