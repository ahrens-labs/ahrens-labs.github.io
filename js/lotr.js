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
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby">← <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${extra}</div>`;

  function playTopbar() {
    const s = G.state;
    const st = E.stage(s);
    const role = E.activeRoleId(s);
    const lead = role ? E.ROLES[role].name : 'Fellowship';
    return `<header class="topbar">
      <div class="brand">
        <img src="/img/lotr-favicon-96.png?v=2" alt="" class="brand-logo" width="46" height="46">
        <div><h1 class="display">Journey to Mount Doom</h1><small>${esc(st.name)} · ${esc(E.DIFF[s.diff]?.name || 'Quest')}</small></div>
      </div>
      <div class="top-mid"><div class="top-chips"><span class="chip">${esc(lead)} acts</span></div></div>
      <div class="top-actions">
        <button type="button" class="btn ghost sm" data-act="home" title="Return to setup">🌋<span class="bt"> New journey</span></button>
        <a class="btn ghost sm" href="/settings" title="Ahrens Games settings">⚙️<span class="bt"> Settings</span></a>
        <a class="btn ghost sm" href="/" title="Back to the game lobby"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""><span class="bt"> Lobby</span></a>
      </div>
    </header>`;
  }

  async function askLeaveSetup() {
    return window.GamesConfirm.ask({
      title: 'Return to setup?',
      message: 'Leave this journey and go back to the setup screen?',
      okLabel: 'Leave',
      cancelLabel: 'Keep playing',
    });
  }
  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="/img/lotr/cover.webp?v=2" alt="Colorful meeples on a sunny path through the Shire toward a cartoon volcano" class="gh-hero-img" onerror="this.style.background='#3a2818'">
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
    mode: 'ai',
    diff: 'quest',
    playerCount: 2,
    seats: [
      { name: (read('ahrenslabs_username') || 'You').slice(0, 18) },
      { name: 'Player 2' },
      { name: 'Player 3' },
      { name: 'Player 4' },
    ],
  };

  function newId() {
    return Array.from({ length: 12 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join('');
  }

  const validSave = (g) => g && g.state && g.state.v === E.SAVE_V && g.mode === 'local' && g.state.phase !== 'over';
  const lastStatus = (gid) => (gid && window.BoardSaves ? window.BoardSaves.status('lotr', gid) : 'here');
  function loadSave() {
    try {
      const g = JSON.parse(read(SAVE_KEY) || 'null');
      return validSave(g) && lastStatus(g.gid) === 'here' ? g : null;
    } catch {
      return null;
    }
  }
  function keepInSaves(data) {
    const BS = window.BoardSaves;
    if (!BS || !data || data.mode !== 'local') return;
    const s = data.state;
    if (s.phase === 'over') {
      if (BS.list('lotr').some((m) => m.id === data.gid)) BS.remove('lotr', data.gid);
      return;
    }
    if (data.moved === false) return;
    const humans = (s.players || []).filter((p) => p && !p.ai).length;
    BS.put('lotr', data.gid, data, {
      mode: humans > 1 ? 'local' : 'ai',
      level: s.diff,
      names: (s.players || []).map((p) => p.name),
      round: (s.stage || 0) + 1,
      rounds: E.STAGES.length,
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
  addEventListener('boardsaves:removed', (e) => {
    if (G && G.gid && e.detail.some((m) => m.game === 'lotr' && m.id === G.gid)) {
      toast('This game was removed from Your games on another device, so it won’t be saved any more.');
    }
  });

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
    G.moved = true;
    runAiTurns();
    save();
    render();
  }

  function labelAction(a) {
    if (a.t === 'peek') return 'Peek at the next threat';
    if (a.t === 'discardThreat') return 'Turn threat aside (−1 supply)';
    if (a.t === 'marchOn') return 'Step onto the road';
    if (a.t === 'camp') return 'Make camp (−1 supply)';
    if (a.t === 'prepareFight') return 'Stand and fight';
    if (a.t === 'prepareEscape') return 'Slip away';
    if (a.t === 'warriorBoost') return 'Spend supply (+1 die)';
    if (a.t === 'castDice') return 'Cast the dice';
    if (a.t === 'cancelPrep') return 'Choose a different response';
    if (a.t === 'endure') return 'Endure the cost';
    if (a.t === 'accept') return 'Accept aid';
    if (a.t === 'phial') return 'Raise the Phial of light';
    if (a.t === 'rest') return 'Rest by the fire (+1 hope)';
    if (a.t === 'forage') return 'Forage for supplies';
    if (a.t === 'useGear' && a.gearId === 'lembas') return `Share Lembas (${E.ROLES[a.role]?.name || 'hero'})`;
    if (a.t === 'useGear' && a.gearId === 'pipeweed') return 'Smoke pipe-weed (+1 hope)';
    if (a.t === 'depart') return 'Break camp — continue';
    if (a.t === 'ritual') return 'Attempt this ritual step';
    return a.t;
  }

  function phaseBlurb() {
    const s = G.state;
    const st = E.stage(s);
    const roleId = E.activeRoleId(s);
    const lead = roleId ? E.ROLES[roleId] : null;
    const who = lead ? `<b>${esc(lead.name)}</b> acts. ` : '';
    if (s.phase === 'over') return s.result.win ? s.result.reason : s.result.reason;
    if (s.pendingRoll) {
      const shown = s.pendingRoll.revealed.filter(Boolean).length;
      return `${who}Tap each die to reveal it (${shown}/${s.pendingRoll.dice.length}). Need <b>${s.pendingRoll.need}</b> successes (4–6).`;
    }
    if (s.pendingThreat) return `${who}A threat card lies face-down — flip it to see what waits.`;
    if (s.phase === 'travel' && s.travelStep === 'guide') {
      return `${who}Scout the road, then step onto the path yourself.`;
    }
    if (s.phase === 'travel') return `${who}Choose a path out of ${esc(st.name)} — safer costs supplies, reckless risks more.`;
    if (s.phase === 'encounter' && s.rollPrep) {
      const pool = E.dicePool(s, s.rollPrep.kind, s.rollPrep.need, s.rollPrep.bonus || 0);
      return `${who}Ready — <b>${pool.dice}</b> dice, need <b>${pool.need}</b> successes. Boost if you want, then cast.`;
    }
    if (s.phase === 'encounter' && s.currentThreat) {
      return `${who}<b>${esc(s.currentThreat.name)}</b> — ${esc(s.currentThreat.text)}`;
    }
    if (s.phase === 'camp') {
      const left = s.campSpent ? 'Camp action spent. ' : 'Tend a wounded companion, rest, or forage — then depart. ';
      return `${who}${left}`;
    }
    if (s.phase === 'ritual') return `${who}Cracks of Doom — step ${s.ritualStep + 1} of 3. Cast, then reveal each die.`;
    return st.name;
  }

  function interactivePanel(acts) {
    const s = G.state;
    if (s.pendingRoll) {
      const pr = s.pendingRoll;
      const shownOk = pr.dice.reduce((n, d, i) => n + (pr.revealed[i] && d >= 4 ? 1 : 0), 0);
      const dice = pr.dice.map((d, i) => {
        const rev = pr.revealed[i];
        const ok = rev && d >= 4;
        return `<button type="button" class="die-face${rev ? (ok ? ' ok' : ' miss') : ' hidden'}" data-die="${i}" ${rev ? 'disabled' : ''} aria-label="${rev ? `Die shows ${d}` : 'Reveal die'}">${rev ? d : '?'}</button>`;
      }).join('');
      const boost = acts.find((a) => a.t === 'warriorBoost');
      return `<div class="interact dice-tray">
        <div class="tray-meta">${esc(pr.kind)} · need ${pr.need} · showing ${shownOk} success${shownOk === 1 ? '' : 'es'}</div>
        <div class="dice-row">${dice}</div>
        <p class="hint">Tap each face-down die.</p>
        ${boost ? `<button type="button" class="btn sm" data-act-key="warriorBoost">Spend supply for +1 die</button>` : ''}
      </div>`;
    }
    if (s.pendingThreat) {
      return `<div class="interact threat-flip">
        <button type="button" class="threat-card back" data-act-key="flipThreat" aria-label="Flip threat card">
          <span class="back-mark">?</span>
          <span>Tap to flip</span>
        </button>
      </div>`;
    }
    if (s.phase === 'travel' && s.travelStep === 'march') {
      const paths = [
        { level: 'safe', title: 'Safe path', blurb: 'Spend 1 supply. Fewer threats.' },
        { level: 'bold', title: 'Bold march', blurb: 'Normal road. Face the stage risk.' },
        { level: 'reckless', title: 'Reckless push', blurb: 'More cards. Extra pressure in Mordor.' },
      ].filter((p) => acts.some((a) => a.t === 'risk' && a.level === p.level));
      const camp = acts.find((a) => a.t === 'camp');
      return `<div class="interact path-picks">
        ${paths.map((p) => `<button type="button" class="path-card ${p.level}" data-risk="${p.level}"><b>${esc(p.title)}</b><span>${esc(p.blurb)}</span></button>`).join('')}
        ${camp ? `<button type="button" class="path-card camp" data-act-key="camp"><b>Make camp</b><span>Spend a supply to recover here.</span></button>` : ''}
      </div>`;
    }
    if (s.phase === 'camp' && !s.campSpent) {
      const heals = acts.filter((a) => a.t === 'heal');
      const other = acts.filter((a) => a.t !== 'heal' && a.t !== 'depart');
      const depart = acts.find((a) => a.t === 'depart');
      return `<div class="interact camp-play">
        ${heals.length ? `<p class="hint">Tap a wounded companion to tend them (−1 supply).</p>` : ''}
        <div class="actions">${other.map((a, i) => `<button type="button" class="btn" data-act-ix="${acts.indexOf(a)}">${esc(labelAction(a))}</button>`).join('')}</div>
        ${depart ? `<button type="button" class="btn big" data-act-key="depart">${esc(labelAction(depart))}</button>` : ''}
      </div>`;
    }
    const list = acts.filter((a) => a.t !== 'revealDie' && a.t !== 'finishRoll' && a.t !== 'flipThreat' && a.t !== 'risk' && a.t !== 'heal');
    return `<div class="actions">${list.map((a) => `<button type="button" class="btn" data-act-ix="${acts.indexOf(a)}">${esc(labelAction(a))}</button>`).join('')}</div>`;
  }

  function renderBoard() {
    const s = G.state;
    const pips = E.STAGES.map((st, i) => {
      const cls = i === s.stage ? 'on' : i < s.stage ? 'done' : '';
      return `<div class="stage-pip ${cls}"><span class="r">${esc(st.region)}</span>${esc(st.name)}</div>`;
    }).join('');
    const active = E.activeRoleId(s);
    const seat = playSeat();
    const p = G.state.players[seat];
    const acts = s.phase === 'over' ? [] : (p && !p.ai ? E.actionsFor(s, seat) : []);
    const healRoles = new Set(acts.filter((a) => a.t === 'heal').map((a) => a.role));
    const roles = s.roles.map((r) => {
      const meta = E.ROLES[r.role];
      const dead = r.wounds >= 3;
      const on = r.role === active ? ' active' : '';
      const healable = healRoles.has(r.role);
      const tag = healable ? 'button' : 'div';
      const attrs = healable
        ? `type="button" data-heal="${r.role}"`
        : 'role="group"';
      return `<${tag} class="role-card${on}${healable ? ' heal-target' : ''}" style="--rc:${meta.color};opacity:${dead ? 0.45 : 1}" ${attrs}>
        ${roleImg(r.role)}
        <div class="role-body">
          <div class="nm">${esc(meta.name)}${healable ? ' · tend' : ''}</div>
          <div class="meta">${esc(s.players[r.seat].name)}${s.players[r.seat].ai ? ' · AI' : ''} · wounds ${r.wounds}/3</div>
          <div class="gear">${(r.gear || []).map((g) => `<span class="chip" title="${esc(g.text)}">${esc(g.name)}</span>`).join('') || '<span class="chip">no gear</span>'}</div>
        </div>
      </${tag}>`;
    }).join('');

    const waitAi = p && p.ai && s.phase !== 'over';
    const dice = s.lastDice && !s.pendingRoll
      ? `<div class="dice-line">Last roll (${esc(s.lastDice.kind)}): [${s.lastDice.dice.join(', ')}] » ${s.lastDice.ok}/${s.lastDice.need} successes</div>`
      : '';
    const peek = s.peek ? `<p class="blurb">Guide peeks: <b>${esc(s.peek.name)}</b> — ${esc(s.peek.text)}</p>` : '';
    const playBody = s.phase === 'over'
      ? `<div class="actions"><button type="button" class="btn big" data-act="again">New journey</button><a class="btn ghost" href="/">Lobby</a></div>`
      : waitAi
        ? `<p class="blurb muted">Waiting for ${esc(E.ROLES[E.activeRoleId(s)]?.name || 'another hero')}…</p><button type="button" class="btn" data-act="ai">Continue</button>`
        : interactivePanel(acts);

    return `${playTopbar()}<div class="lotr-app">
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
        ${playBody}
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
    const byKey = (t) => acts.find((a) => a.t === t);

    app.querySelectorAll('[data-die]').forEach((btn) => {
      btn.addEventListener('click', () => act({ t: 'revealDie', i: Number(btn.dataset.die) }));
    });
    app.querySelectorAll('[data-risk]').forEach((btn) => {
      btn.addEventListener('click', () => act({ t: 'risk', level: btn.dataset.risk }));
    });
    app.querySelectorAll('[data-heal]').forEach((btn) => {
      btn.addEventListener('click', () => act({ t: 'heal', role: btn.dataset.heal }));
    });
    app.querySelectorAll('[data-act-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = byKey(btn.dataset.actKey);
        if (a) act(a);
      });
    });
    app.querySelectorAll('[data-act-ix]').forEach((btn) => {
      btn.addEventListener('click', () => act(acts[Number(btn.dataset.actIx)]));
    });
    const aiBtn = app.querySelector('[data-act="ai"]');
    if (aiBtn) aiBtn.onclick = () => { runAiTurns(); save(); render(); };
    const home = app.querySelector('[data-act="home"]');
    if (home) {
      home.onclick = async () => {
        if (await askLeaveSetup()) showSetup();
      };
    }
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
  }

  function startFrom(data) {
    G = {
      mode: 'local',
      gid: data.gid || newId(),
      state: data.state,
      moved: data.moved !== false,
    };
    save();
    runAiTurns();
    render();
  }

  function setupModeClass() {
    const m = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    return m === 'local' ? ' is-local' : m === 'online' ? ' is-online' : '';
  }

  function countSeg(id, val, min, max) {
    let btns = '';
    for (let n = min; n <= max; n++) {
      btns += `<button type="button" class="${val === n ? 'on' : ''}" data-${id}="${n}">${n}</button>`;
    }
    return `<div class="seg" role="radiogroup" aria-label="${id}">${btns}</div>`;
  }

  function buildPlayersFromSetup() {
    if (setup.mode === 'ai') {
      const me = setup.seats[0].name || 'You';
      return [
        { name: me, ai: false },
        { name: 'Computer', ai: true },
        { name: 'Computer', ai: true },
        { name: 'Computer', ai: true },
      ];
    }
    const n = Math.min(4, Math.max(1, setup.playerCount | 0));
    const players = [];
    for (let i = 0; i < 4; i++) {
      if (i < n) {
        players.push({ name: setup.seats[i].name || `Player ${i + 1}`, ai: false });
      } else {
        players.push({ name: 'Computer', ai: true });
      }
    }
    return players;
  }

  function startGame() {
    if (setup.mode === 'online') {
      toast('Online journeys are coming soon — pick Computer or Same device.');
      return;
    }
    const players = buildPlayersFromSetup();
    G = { mode: 'local', gid: newId(), state: E.newGame({ diff: setup.diff, players }), moved: false };
    runAiTurns();
    save();
    render();
  }

  function showSetup() {
    G = null;
    const saved = loadSave();
    const canResume = !!saved;
    const mode = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    const diffs = (E.DIFF_ORDER || Object.keys(E.DIFF)).map((k) => {
      const d = E.DIFF[k];
      const label = d.tierLabel || d.name;
      return `<button type="button" class="${setup.diff === k ? 'on' : ''}" data-diff="${k}">${esc(label)}</button>`;
    }).join('');
    const localNames = setup.seats.slice(0, setup.playerCount).map((s, i) => {
      const roleId = E.ROLE_ORDER[i % E.ROLE_ORDER.length];
      const meta = E.ROLES[roleId];
      return `<div class="seat-row" style="--rc:${meta.color}">
        ${roleImg(roleId, 'role-pic seat-pic')}
        <div class="seat-meta"><b>Player ${i + 1}</b><small>${esc(meta.name)} seat</small></div>
        <input type="text" maxlength="18" data-name="${i}" value="${esc(s.name)}" placeholder="Player name">
      </div>`;
    }).join('');

    app.innerHTML = `<div class="setup gh${setupModeClass()}">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New journey</h2>
        ${canResume ? `<div class="gh-resume"><div><b>Journey in progress</b><span>${esc(E.STAGES[Math.min(saved.state.stage, E.STAGES.length - 1)].name)} · hope ${saved.state.hope}</span></div><button class="btn" id="resume">Continue</button></div>` : ''}
        <div class="gh-modes" id="mode">
          <button type="button" data-v="ai" class="gh-mode${mode === 'ai' ? ' on' : ''}"><span>🤖</span><b>Computer</b><small>You and computer allies</small></button>
          <button type="button" data-v="local" class="gh-mode${mode === 'local' ? ' on' : ''}"><span>📱</span><b>Same device</b><small>1–4 players pass &amp; play</small></button>
          <button type="button" data-v="online" class="gh-mode${mode === 'online' ? ' on' : ''}"><span>🌐</span><b>Online</b><small>Invite the fellowship</small></button>
        </div>
        <div class="field ai-only">
          <span class="label">Your name</span>
          <input type="text" maxlength="18" data-name="0" value="${esc(setup.seats[0].name)}" placeholder="Your name" aria-label="Your name">
        </div>
        <div class="field local-only">
          <span class="label">Players on this device</span>
          ${countSeg('player-count', setup.playerCount, 1, 4)}
          <p class="muted">Roles are shared among players; pass the device when it is someone else’s turn.</p>
        </div>
        <div class="seats local-only">${localNames}</div>
        <div class="field offline-only">
          <span class="label">Difficulty</span>
          <div class="seg diff-row" role="group" aria-label="Difficulty">${diffs}</div>
        </div>
        <div class="online-only field"><p class="gh-online-note">Online co-op is not wired up yet. Play with the computer or share one device.</p></div>
        <button type="button" class="btn big offline-only" id="start">Begin the quest <span class="gh-arrow" aria-hidden="true">»</span></button>
        <div class="gh-links"><a class="btn ghost sm" href="/"><span class="gh-arrow" aria-hidden="true">«</span> Game lobby</a></div>
      </div>
    </div>`;

    app.querySelectorAll('#mode [data-v]').forEach((b) => {
      b.onclick = () => { setup.mode = b.dataset.v; showSetup(); };
    });
    app.querySelectorAll('[data-player-count]').forEach((b) => {
      b.onclick = () => { setup.playerCount = Number(b.dataset.playerCount); showSetup(); };
    });
    app.querySelectorAll('[data-diff]').forEach((b) => {
      b.onclick = () => { setup.diff = b.dataset.diff; showSetup(); };
    });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      const on = () => { setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 18); };
      inp.oninput = on;
      inp.onchange = on;
    });
    $('#start').onclick = startGame;
    const resume = $('#resume');
    if (resume) resume.onclick = () => startFrom(saved);
  }

  const params = new URLSearchParams(location.search);
  if (params.has('home')) {
    try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
  }
  const localId = params.get('local');
  if (localId && /^[a-z0-9]{4,40}$/i.test(localId)) {
    const here = loadSave();
    if (here && here.gid === localId) startFrom(here);
    else if (window.BoardSaves) {
      app.innerHTML = '<p class="muted" style="text-align:center;margin:3rem">Loading your journey…</p>';
      window.BoardSaves.load('lotr', localId).then((g) => {
        if (validSave(g)) startFrom(g);
        else {
          showSetup();
          toast('That game couldn’t be found — it may have finished or been removed.');
        }
      });
    } else showSetup();
  } else showSetup();
})();
