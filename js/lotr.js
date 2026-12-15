// Journey to Mount Doom — page UI (setup, board, hotseat actions, saves).
(() => {
  'use strict';
  const E = window.LotrEngine;
  const app = document.querySelector('#app');
  const SAVE_KEY = 'lotr.save';
  const read = (k) => {
    try { return localStorage.getItem(k); } catch { return null; }
  };
  const session = () => read('ahrenslabs_sessionId') || '';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, r = document) => r.querySelector(sel);
  const roleImg = (roleId, cls = 'role-pic') =>
    `<img class="${cls}" src="/img/lotr/role-${roleId}.webp?v=1" alt="" width="72" height="96" loading="lazy">`;

  const topRow = (extra = '') =>
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby"><span class="gh-arrow" aria-hidden="true">«</span> <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${extra}</div>`;
  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="/img/lotr/cover.webp" alt="Fellowship tokens on a painted path toward a volcanic mountain" class="gh-hero-img" onerror="this.style.background='#3a2818'">
        <div class="gh-shade"></div>
        <div class="gh-title"><h1 class="display">Journey to Mount Doom</h1>${withTagline ? '<p>A cooperative trek across Middle-earth. Share roles, manage supplies and corruption, face threat cards with dice, and cast the Ring into the fire.</p>' : ''}</div>
      </div>`;
  }

  function gate(html) {
    app.innerHTML = `<div class="setup gh">${heroHtml(false)}<div class="setup-card gh-card panel ol-gate">${html}</div></div>`;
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
    diff: 'quest',
    seats: [
      { human: true, name: (read('ahrenslabs_username') || 'You').slice(0, 18) },
      { human: false, name: 'Guide (AI)' },
      { human: false, name: 'Warrior (AI)' },
      { human: false, name: 'Scout (AI)' },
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

  function toast(html, ms = 3200) {
    let box = $('.toasts');
    if (!box) {
      box = document.createElement('div');
      box.className = 'toasts';
      box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = html;
    box.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  function humanSeat() {
    return G.state.players.findIndex((p) => !p.ai);
  }

  function playSeat() {
    const w = E.waitingOn(G.state);
    if (w.length) return w[0];
    return humanSeat() >= 0 ? humanSeat() : 0;
  }

  function runAiTurns() {
    while (G.state.phase !== 'over') {
      const w = E.waitingOn(G.state);
      const seat = w[0];
      if (seat == null || !G.state.players[seat]?.ai) break;
      const choice = E.aiChoose(G.state, seat);
      if (!choice) break;
      E.apply(G.state, seat, choice);
    }
  }

  function act(a) {
    const seat = playSeat();
    const r = E.apply(G.state, seat, a);
    if (!r.ok) {
      toast(esc(r.error || 'Not allowed.'));
      return;
    }
    runAiTurns();
    save();
    render();
  }

  function labelAction(a) {
    if (a.t === 'peek') return 'Guide: peek at next threat';
    if (a.t === 'discardThreat') return 'Guide: turn threat aside (−1 supply)';
    if (a.t === 'marchOn') return 'Guide: choose the road';
    if (a.t === 'risk' && a.level === 'safe') return 'March safe (−1 supply)';
    if (a.t === 'risk' && a.level === 'bold') return 'March bold';
    if (a.t === 'risk' && a.level === 'reckless') return 'March reckless';
    if (a.t === 'camp') return 'Make camp (−1 supply)';
    if (a.t === 'prepareFight') return 'Warrior: stand and fight';
    if (a.t === 'prepareEscape') return 'Scout: slip away';
    if (a.t === 'warriorBoost') return 'Warrior: spend supply (+1 die)';
    if (a.t === 'roll') return 'Roll the dice';
    if (a.t === 'cancelPrep') return 'Choose a different response';
    if (a.t === 'endure') return 'Endure the cost';
    if (a.t === 'accept') return 'Accept aid';
    if (a.t === 'phial') return 'Use Phial of light';
    if (a.t === 'rest') return 'Scout leads rest (+1 hope)';
    if (a.t === 'forage') return 'Scout: forage';
    if (a.t === 'heal') return 'Tend wounds (−1 supply)';
    if (a.t === 'useGear' && a.gearId === 'lembas') return `Share Lembas (${E.ROLES[a.role]?.name || 'hero'})`;
    if (a.t === 'useGear' && a.gearId === 'pipeweed') return 'Smoke pipe-weed (+1 hope)';
    if (a.t === 'depart') return 'Break camp — continue';
    if (a.t === 'ritual') return 'Ring-bearer: attempt this step';
    return a.t;
  }

  function phaseBlurb() {
    const s = G.state;
    const st = E.stage(s);
    const roleId = E.activeRoleId(s);
    const lead = roleId ? E.ROLES[roleId] : null;
    const who = lead ? `<b>${esc(lead.name)}</b> decides. ` : '';
    if (s.phase === 'over') return s.result.win ? s.result.reason : s.result.reason;
    if (s.phase === 'travel' && s.travelStep === 'guide') {
      return `${who}Peek at the next threat (optional), then choose the march.`;
    }
    if (s.phase === 'travel') return `${who}Pick how the fellowship marches from ${esc(st.name)}.`;
    if (s.phase === 'encounter' && s.rollPrep) {
      const pool = E.dicePool(s, s.rollPrep.kind, s.rollPrep.need, s.rollPrep.bonus || 0);
      return `${who}Ready to roll — <b>${pool.dice}</b> dice, need <b>${pool.need}</b> successes (4–6). Boost or roll when ready.`;
    }
    if (s.phase === 'encounter' && s.currentThreat) {
      return `${who}<b>${esc(s.currentThreat.name)}</b> — ${esc(s.currentThreat.text)}`;
    }
    if (s.phase === 'camp') {
      const left = s.campSpent ? 'You already acted at camp. ' : 'One recovery action, then depart. ';
      return `${who}${left}`;
    }
    if (s.phase === 'ritual') return `${who}Cracks of Doom — step ${s.ritualStep + 1} of 3.`;
    return st.name;
  }

  function renderBoard() {
    const s = G.state;
    const pips = E.STAGES.map((st, i) => {
      const cls = i === s.stage ? 'on' : i < s.stage ? 'done' : '';
      return `<div class="stage-pip ${cls}"><span class="r">${esc(st.region)}</span>${esc(st.name)}</div>`;
    }).join('');
    const active = E.activeRoleId(s);
    const roles = s.roles.map((r) => {
      const meta = E.ROLES[r.role];
      const dead = r.wounds >= 3;
      const on = r.role === active ? ' active' : '';
      return `<div class="role-card${on}" style="--rc:${meta.color};opacity:${dead ? 0.45 : 1}">
        ${roleImg(r.role)}
        <div class="role-body">
          <div class="nm">${esc(meta.name)}</div>
          <div class="meta">${esc(s.players[r.seat].name)}${s.players[r.seat].ai ? ' · AI' : ''} · wounds ${r.wounds}/3</div>
          <div class="gear">${(r.gear || []).map((g) => `<span class="chip" title="${esc(g.text)}">${esc(g.name)}</span>`).join('') || '<span class="chip">no gear</span>'}</div>
        </div>
      </div>`;
    }).join('');

    const seat = playSeat();
    const p = G.state.players[seat];
    const acts = s.phase === 'over' ? [] : (p && !p.ai ? E.actionsFor(s, seat) : []);
    const waitAi = p && p.ai && s.phase !== 'over';
    const dice = s.lastDice
      ? `<div class="dice-line">Dice (${esc(s.lastDice.kind)}): [${s.lastDice.dice.join(', ')}] » ${s.lastDice.ok}/${s.lastDice.need} successes</div>`
      : '';
    const peek = s.peek ? `<p class="blurb">Guide peeks: <b>${esc(s.peek.name)}</b> — ${esc(s.peek.text)}</p>` : '';

    return `<div class="lotr-app">
      ${topRow(`<button type="button" class="btn ghost sm" data-act="menu">Setup</button>`)}
      <div class="lotr-meters">
        <div class="meter good"><b>Hope</b><span>${s.hope}/${E.MAX_HOPE}</span></div>
        <div class="meter"><b>Supplies</b><span>${s.supplies}</span></div>
        <div class="meter bad"><b>Corruption</b><span>${s.corruption}/${E.MAX_CORRUPTION}</span></div>
      </div>
      <div class="board-path" style="background-image:url('/img/lotr/map-bg.webp')">
        <div class="path-stages">${pips}</div>
      </div>
      <div class="roles">${roles}</div>
      <div class="play-panel">
        <h2 class="display">${s.phase === 'over' ? (s.result.win ? 'Victory' : 'Defeat') : esc(E.stage(s).name)}</h2>
        ${s.phase === 'over' ? `<img class="end-scene" src="/img/lotr/scene-${s.result.win ? 'victory' : 'defeat'}.webp?v=1" alt="">` : ''}
        <p class="blurb">${phaseBlurb()}</p>
        ${peek}
        ${dice}
        <div class="actions">
          ${s.phase === 'over'
            ? `<button type="button" class="btn big" data-act="again">New journey</button><a class="btn ghost" href="/">Lobby</a>`
            : waitAi
              ? `<p class="blurb muted">Waiting for ${esc(E.ROLES[E.activeRoleId(s)]?.name || 'another hero')}…</p><button type="button" class="btn" data-act="ai">Continue</button>`
              : acts.map((a, i) => `<button type="button" class="btn" data-i="${i}">${esc(labelAction(a))}</button>`).join('')}
        </div>
      </div>
      <div class="log-box"><b>Quest log</b><ul>${s.log.slice(0, 12).map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul></div>
    </div>`;
  }

  function render() {
    if (!G) return showSetup();
    const beforeLog = G.state.log.length;
    runAiTurns();
    if (G.state.log.length !== beforeLog) save();
    app.innerHTML = renderBoard();
    const seat = playSeat();
    const p = G.state.players[seat];
    const acts = G.state.phase === 'over' || !p || p.ai ? [] : E.actionsFor(G.state, seat);
    app.querySelectorAll('[data-i]').forEach((btn) => {
      btn.addEventListener('click', () => act(acts[Number(btn.dataset.i)]));
    });
    const aiBtn = app.querySelector('[data-act="ai"]');
    if (aiBtn) aiBtn.onclick = () => { runAiTurns(); save(); render(); };
    const menu = app.querySelector('[data-act="menu"]');
    if (menu) menu.onclick = () => { if (confirm('Leave this journey and return to setup?')) showSetup(); };
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
  }

  function startGame() {
    const players = setup.seats.map((s, i) => ({
      name: s.name || E.ROLE_ORDER[i],
      ai: !s.human,
    }));
    // At least one human
    if (!players.some((p) => !p.ai)) players[0].ai = false;
    G = { mode: 'local', gid: newId(), state: E.newGame({ diff: setup.diff, players }) };
    runAiTurns();
    save();
    render();
  }

  function showSetup() {
    G = null;
    const saved = (() => {
      try { return JSON.parse(read(SAVE_KEY) || 'null'); } catch { return null; }
    })();
    const canResume = saved && saved.state && saved.state.v === E.SAVE_V && saved.state.phase !== 'over';
    const diffs = (E.DIFF_ORDER || Object.keys(E.DIFF)).map((k) => {
      const d = E.DIFF[k];
      const label = d.tierLabel || d.name;
      return `<button type="button" class="btn ghost sm${setup.diff === k ? ' on' : ''}" data-diff="${k}">${esc(label)}</button>`;
    }).join('');
    const seats = setup.seats.map((s, i) => {
      const roleId = E.ROLE_ORDER[i];
      const meta = E.ROLES[roleId];
      return `<div class="seat-row" style="--rc:${meta.color}">
        ${roleImg(roleId, 'role-pic seat-pic')}
        <div class="seat-meta">
          <b>${esc(meta.name)}</b>
          <label><input type="checkbox" data-human="${i}" ${s.human ? 'checked' : ''}> Human</label>
        </div>
        <input type="text" maxlength="18" data-name="${i}" value="${esc(s.name)}" placeholder="Name">
      </div>`;
    }).join('');

    app.innerHTML = `<div class="setup gh">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New journey</h2>
        ${canResume ? `<div class="gh-resume"><div><b>Journey in progress</b><span>${esc(E.STAGES[Math.min(saved.state.stage, E.STAGES.length - 1)].name)} · hope ${saved.state.hope}</span></div><button class="btn" id="resume">Continue</button></div>` : ''}
        <p>Cooperative board game for 1–4 players (share the fellowship). Computer seats play unused roles.</p>
        <p><b>Difficulty</b></p>
        <div class="diff-row" role="group" aria-label="Difficulty">${diffs}</div>
        <p><b>Seats</b></p>
        <div class="seats">${seats}</div>
        <button type="button" class="btn big" id="start">Begin the quest <span class="gh-arrow" aria-hidden="true">»</span></button>
        <div class="gh-links"><a class="btn ghost sm" href="/"><span class="gh-arrow" aria-hidden="true">«</span> Game lobby</a></div>
      </div>
    </div>`;

    app.querySelectorAll('[data-diff]').forEach((b) => {
      b.onclick = () => { setup.diff = b.dataset.diff; showSetup(); };
    });
    app.querySelectorAll('[data-human]').forEach((c) => {
      c.onchange = () => { setup.seats[Number(c.dataset.human)].human = c.checked; };
    });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      inp.onchange = () => { setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 18); };
    });
    $('#start').onclick = startGame;
    const resume = $('#resume');
    if (resume) {
      resume.onclick = () => {
        G = { mode: 'local', gid: saved.gid || newId(), state: saved.state };
        runAiTurns();
        save();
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
