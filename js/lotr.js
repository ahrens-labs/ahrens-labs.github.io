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
  /** Color-emoji fonts often tofu on Linux; Twemoji PNGs always paint. */
  const em = (emoji) => {
    const cps = [...String(emoji || '')]
      .map((c) => c.codePointAt(0))
      .filter((cp) => cp && cp !== 0xfe0f)
      .map((cp) => cp.toString(16))
      .join('-');
    if (!cps) return '';
    return `<img class="em-img" alt="" width="20" height="20" src="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/${cps}.png">`;
  };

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

  function act(a) {
    const seat = humanSeat() >= 0 ? humanSeat() : 0;
    const r = E.apply(G.state, seat, a);
    if (!r.ok) {
      toast(esc(r.error || 'Not allowed.'));
      return;
    }
    E.runComputers(G.state);
    save();
    render();
  }

  function labelAction(a) {
    if (a.t === 'peek') return 'Peek threat (Guide)';
    if (a.t === 'discardThreat') return 'Turn aside threat (−1 supply)';
    if (a.t === 'risk' && a.level === 'safe') return 'Travel safe (−1 supply, fewer threats)';
    if (a.t === 'risk' && a.level === 'bold') return 'Travel bold';
    if (a.t === 'risk' && a.level === 'reckless') return 'Travel reckless (faster, riskier)';
    if (a.t === 'camp') return 'Make camp (−1 supply)';
    if (a.t === 'fight') return 'Fight';
    if (a.t === 'escape') return 'Escape';
    if (a.t === 'endure') return 'Endure the cost';
    if (a.t === 'accept') return 'Accept aid';
    if (a.t === 'phial') return 'Use Phial of light';
    if (a.t === 'rest') return 'Rest (+1 hope)';
    if (a.t === 'forage') return 'Forage (supplies)';
    if (a.t === 'heal') return 'Heal a wound (−1 supply)';
    if (a.t === 'depart') return 'Break camp — next stage';
    if (a.t === 'ritual') return 'Attempt ritual step';
    return a.t;
  }

  function phaseBlurb() {
    const s = G.state;
    const st = E.stage(s);
    if (s.phase === 'over') return s.result.win ? s.result.reason : s.result.reason;
    if (s.phase === 'travel') return `At ${st.name}. Choose how the fellowship travels.`;
    if (s.phase === 'encounter' && s.currentThreat) {
      return `<b>${esc(s.currentThreat.name)}</b> — ${esc(s.currentThreat.text)}`;
    }
    if (s.phase === 'camp') return 'Camp phase: recover, then depart when ready.';
    if (s.phase === 'ritual') return `Cracks of Doom — ritual step ${s.ritualStep + 1} of 3.`;
    return st.name;
  }

  function renderBoard() {
    const s = G.state;
    const pips = E.STAGES.map((st, i) => {
      const cls = i === s.stage ? 'on' : i < s.stage ? 'done' : '';
      return `<div class="stage-pip ${cls}"><span class="r">${esc(st.region)}</span>${esc(st.name)}</div>`;
    }).join('');
    const roles = s.roles.map((r) => {
      const meta = E.ROLES[r.role];
      const dead = r.wounds >= 3;
      return `<div class="role-card" style="border-top:4px solid ${meta.color};opacity:${dead ? 0.45 : 1}">
        <div class="nm">${em(meta.icon)} ${esc(meta.name)}</div>
        <div class="meta">${esc(s.players[r.seat].name)}${s.players[r.seat].ai ? ' · AI' : ''} · wounds ${r.wounds}/3</div>
        <div class="gear">${(r.gear || []).map((g) => `<span class="chip" title="${esc(g.text)}">${esc(g.name)}</span>`).join('') || '<span class="chip">no gear</span>'}</div>
      </div>`;
    }).join('');

    const seat = humanSeat() >= 0 ? humanSeat() : 0;
    const acts = s.phase === 'over' ? [] : E.actionsFor(s, seat);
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
        <p class="blurb">${phaseBlurb()}</p>
        ${peek}
        ${dice}
        <div class="actions">
          ${s.phase === 'over'
            ? `<button type="button" class="btn big" data-act="again">New journey</button><a class="btn ghost" href="/">Lobby</a>`
            : acts.map((a, i) => `<button type="button" class="btn" data-i="${i}">${esc(labelAction(a))}</button>`).join('')}
        </div>
      </div>
      <div class="log-box"><b>Quest log</b><ul>${s.log.slice(0, 12).map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul></div>
    </div>`;
  }

  function render() {
    if (!G) return showSetup();
    app.innerHTML = renderBoard();
    const seat = humanSeat() >= 0 ? humanSeat() : 0;
    const acts = G.state.phase === 'over' ? [] : E.actionsFor(G.state, seat);
    app.querySelectorAll('[data-i]').forEach((btn) => {
      btn.addEventListener('click', () => act(acts[Number(btn.dataset.i)]));
    });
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
    E.runComputers(G.state);
    save();
    render();
  }

  function showSetup() {
    G = null;
    const saved = (() => {
      try { return JSON.parse(read(SAVE_KEY) || 'null'); } catch { return null; }
    })();
    const canResume = saved && saved.state && saved.state.v === E.SAVE_V && saved.state.phase !== 'over';
    const tierStars = (tier) => {
      const t = Math.max(1, Math.min(3, tier || 2));
      return '★'.repeat(t) + '☆'.repeat(3 - t);
    };
    const diffCards = (E.DIFF_ORDER || Object.keys(E.DIFF)).map((k) => {
      const d = E.DIFF[k];
      const on = setup.diff === k ? ' on' : '';
      const ritual =
        d.ritualBonus > 0
          ? `<li>Mount Doom ritual: <b>+${d.ritualBonus}</b> success needed on each step</li>`
          : '';
      return `<button type="button" class="diff-card${on}" data-diff="${k}">
        <span class="diff-card-top">
          <span class="diff-card-tier">${esc(d.tierLabel || '')}</span>
          <span class="diff-card-stars" aria-hidden="true">${tierStars(d.tier)}</span>
        </span>
        <span class="diff-card-name">${esc(d.name)}</span>
        <span class="diff-card-stats">
          <span>Hope <b>${d.hope}</b></span>
          <span>Supplies <b>${d.supplies}</b></span>
          <span>Corruption <b>${d.corruptionStart}</b></span>
        </span>
        <span class="diff-card-blurb">${esc(d.blurb || '')}</span>
        <ul class="diff-card-notes">
          <li>${esc(E.threatDeckNote ? E.threatDeckNote(d.threatExtra) : '')}</li>
          ${ritual}
        </ul>
      </button>`;
    }).join('');
    const seats = setup.seats.map((s, i) =>
      `<div class="seat-row">
        <b>${em(E.ROLES[E.ROLE_ORDER[i]].icon)} ${esc(E.ROLES[E.ROLE_ORDER[i]].name)}</b>
        <label><input type="checkbox" data-human="${i}" ${s.human ? 'checked' : ''}> Human</label>
        <input type="text" maxlength="18" data-name="${i}" value="${esc(s.name)}" placeholder="Name">
      </div>`
    ).join('');

    app.innerHTML = `<div class="setup gh">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New journey</h2>
        ${canResume ? `<div class="gh-resume"><div><b>Journey in progress</b><span>${esc(E.STAGES[Math.min(saved.state.stage, E.STAGES.length - 1)].name)} · hope ${saved.state.hope}</span></div><button class="btn" id="resume">Continue</button></div>` : ''}
        <p>Cooperative board game for 1–4 players (share the fellowship). Computer seats play unused roles.</p>
        <p class="diff-heading"><b>How hard is the journey?</b> <span class="diff-hint">Pick a tier — higher stars mean fewer resources and meaner threat cards.</span></p>
        <div class="diff-pick" role="group" aria-label="Difficulty">${diffCards}</div>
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
