// Mythvale — hex map UI (setup, factions, hotseat, saves).
(() => {
  'use strict';
  const E = window.MythvaleEngine;
  const F = window.MythvaleFactions;
  const C = window.MythvaleCards;
  const R = window.MythvaleResources;
  const P = window.MythvalePieces;
  const app = document.querySelector('#app');
  const SAVE_KEY = 'mythvale.save';
  const ART = {
    v: 2,
    cover: '/img/mythvale/cover.webp?v=4',
    mapBg: '/img/mythvale/map-bg.webp?v=2',
    ashHex: '/img/mythvale/markers/ash-hex.webp?v=1',
    icon48: '/img/mythvale-favicon-48.png?v=7',
    icon96: '/img/mythvale-favicon-96.png?v=7',
  };
  const HEX_R = 24;
  const TERRAIN_GLYPH = {
    plains: 'mv-plains',
    forest: 'mv-forest',
    mountain: 'mv-mountain',
    water: 'mv-water',
    wild: 'mv-wild',
  };
  const GLYPH_HREF = '/img/mythvale/terrain-glyphs.svg';
  const apTag = (n, free, plus) => {
    if (free) return '(free)';
    if (plus) return `(${n}+ AP)`;
    return `(${n} AP)`;
  };
  const buildCostCue = (factionId) => {
    const c = E?.buildCostForFaction?.(factionId);
    if (!c) return '2 AP + materials';
    const mat = R ? R.formatCost({ wood: c.wood, stone: c.stone, gold: c.gold }, 'glyph') : '';
    return mat ? `${c.ap} AP + ${mat}` : `${c.ap} AP`;
  };
  const read = (k) => {
    try { return localStorage.getItem(k); } catch { return null; }
  };
  const sessionId = () => read('ahrenslabs_sessionId') || '';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, r = document) => r.querySelector(sel);
  const GAME_ID = 'mythvale';
  const nav = () => window.GameRulesNav;
  const rulesUrl = () => (nav()?.gamePaths(GAME_ID)?.rules || '/mythvale/rules');
  const playUrl = () => (nav()?.gamePaths(GAME_ID)?.play || '/mythvale');
  const topTabs = (active) => (nav() ? nav().tabs(GAME_ID, active) : '');

  /** Shareable URL for this match (reload / resume from Your games). */
  function gameShareUrl() {
    if (!G?.gid) return '';
    const q = `?local=${encodeURIComponent(G.gid)}`;
    try {
      return new URL(`${playUrl()}${q}`, location.origin).href;
    } catch {
      return `${playUrl()}${q}`;
    }
  }

  function syncGameUrl() {
    if (G?.mode === 'online' || G?.mode === 'sim' || !history.replaceState || nav()?.isRulesPath(GAME_ID)) return;
    if (G && G.gid) {
      const q = `?local=${encodeURIComponent(G.gid)}`;
      if (location.search !== q) history.replaceState(null, '', location.pathname + q);
      return;
    }
    if (new URLSearchParams(location.search).has('local')) {
      history.replaceState(null, '', location.pathname);
    }
  }

  async function copyGameLink() {
    const url = gameShareUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast('Match link copied — open it on this device to resume.');
    } catch {
      toast(`Match link: <code>${esc(url)}</code>`, 5000);
    }
  }

  const musicBtn = () => (window.GameMusic ? GameMusic.buttonHtml('btn ghost sm gh-music', 'bt') : '');
  const topRow = (extra = '') =>
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby">← <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${musicBtn()}${extra}</div>`;

  function playTopNav() {
    return `<nav class="top-tabs" aria-label="Mythvale sections">
      <button type="button" class="btn ghost sm top-tab" data-game-rules-open="${GAME_ID}">📖<span class="bt"> Rules</span></button>
      <button type="button" class="btn ghost sm top-tab${ui.recapOpen ? ' on' : ''}" data-open-recap title="Chronicle and recent battles">📋<span class="bt"> Recap</span></button>
    </nav>`;
  }

  function playTopbar() {
    const s = G.state;
  const active = s.players[s.turnSeat];
  const fac = F.byId[active?.factionId];
    return `<header class="topbar">
      <div class="brand">
        <img src="${ART.icon96}" alt="" class="brand-logo" width="46" height="46">
        <div><h1 class="display">Mythvale</h1><small>${G.mode === 'sim' ? `🧪 ${(SIM_SPEEDS[G.speed] || SIM_SPEEDS.watch).name} · computer vs computer · ` : ''}Turn ${s.turn} · ${esc(active?.name || '—')}</small></div>
      </div>
      <div class="top-mid"><div class="top-chips"><span class="chip">${fac ? `${fac.icon} ${esc(fac.name)}` : '—'} acts</span><span class="chip">${s.apLeft} AP left</span></div></div>
      <div class="top-actions">
        ${musicBtn()}
        ${playTopNav()}
        <button type="button" class="btn ghost sm" data-act="home" title="${G.mode === 'sim' ? 'Stop the simulation' : 'Return to setup'}">${G.mode === 'sim' ? '⏹<span class="bt"> Stop</span>' : '✨<span class="bt"> New game</span>'}</button>
        <a class="btn ghost sm" href="/settings" title="Ahrens Games settings">⚙️<span class="bt"> Settings</span></a>
        <a class="btn ghost sm" href="/" title="Back to the game lobby"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""><span class="bt"> Lobby</span></a>
      </div>
    </header>`;
  }

  async function askLeaveSetup() {
    return window.GamesConfirm.ask({
      title: 'Return to setup?',
      message: 'Leave this match and go back to the setup screen?',
      okLabel: 'Leave',
      cancelLabel: 'Keep playing',
    });
  }

  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="${ART.cover}" alt="Mythvale: mythical creatures around a painted fantasy valley map" class="gh-hero-img" onerror="this.style.background='#1a0f2e'">
        <div class="gh-shade"></div>
        <div class="gh-title"><h1 class="display">Mythvale</h1>${withTagline ? '<p>Two to four players, each a different mythical people on one big painted map. Long turns, unique scoring rules, and one warrior or structure per tile.</p>' : ''}</div>
      </div>`;
  }

  function gate(html) {
    app.innerHTML = `<div class="setup gh">${heroHtml(false)}<div class="setup-card gh-card panel ol-gate">${html}</div></div>`;
  }
  if (!read('ahrenslabs_sessionId')) {
    const back = encodeURIComponent(location.pathname.replace(/^\//, '') + location.search);
    gate(`<h2>🔒 Sign in to play</h2><a class="btn big" href="/account.html?return=${back}">Log in or sign up</a>`);
    return;
  }
  const isAdmin = window.AhrensGamesAdmin && window.AhrensGamesAdmin.isAdmin
    ? window.AhrensGamesAdmin.isAdmin()
    : (read('ahrenslabs_email') || '').trim().toLowerCase() === 'calebahrens2011@gmail.com';
  let G = null;
  let ui = { tool: '', fromId: null, swapA: null, cardId: null, rulesOpen: false, recapOpen: false, setupPreviewSeat: 0, rosterPeekSeat: null, aiNote: null, yourTurnFlash: false, battleModal: false, lastBattleModalKey: '', scrollToMap: false };
  let lastUiTurnKey = '';

  const ai = { timer: null, pending: false, token: 0, thinkAt: 0 };
  let lastTurnFlashKey = '';

  const gamesSettings = () => {
    try {
      const uid = localStorage.getItem('ahrenslabs_userId');
      const key = `ahrensGames.settings${localStorage.getItem('ahrenslabs_sessionId') && uid ? `:${uid}` : ''}`;
      return JSON.parse(localStorage.getItem(key) || '{}') || {};
    } catch {
      return {};
    }
  };

  const REPLAY_SPEEDS = { slow: 2200, normal: 1300, fast: 650, off: 0 };
  const SIM_SPEEDS = {
    turbo: { name: '⚡ Turbo', mul: 0 },
    fast: { name: '⏩ Fast', mul: 0.45 },
    watch: { name: '👀 Watch', mul: 1 },
  };

  function aiDelayMs(msAtNormal = 700) {
    if (G?.mode === 'sim') {
      const spec = SIM_SPEEDS[G.speed] || SIM_SPEEDS.watch;
      if (spec.mul === 0) return 0;
      msAtNormal = Math.round(msAtNormal * spec.mul);
    }
    const speed = REPLAY_SPEEDS[gamesSettings().replaySpeed] ?? REPLAY_SPEEDS.normal;
    if (!speed) return 0;
    return Math.round(msAtNormal * (speed / REPLAY_SPEEDS.normal));
  }

  function simPrefs() {
    try {
      return JSON.parse(read('mythvale.simPrefs') || '{}') || {};
    } catch {
      return {};
    }
  }
  function saveSimPrefs(p) {
    try { localStorage.setItem('mythvale.simPrefs', JSON.stringify(p)); } catch { /* ignore */ }
  }

  function publicFactionIdSet() {
    const pub = F.PUBLIC_FACTION_IDS || ['dragon', 'unicorn', 'elf', 'goblin'];
    return new Set(pub);
  }

  function selectableFactions() {
    if (isAdmin) return F.FACTIONS;
    const pub = publicFactionIdSet();
    return F.FACTIONS.filter((fac) => pub.has(fac.id));
  }

  function isFactionSelectable(factionId) {
    return selectableFactions().some((fac) => fac.id === factionId);
  }

  function sanitizeSetupFactions() {
    const pool = selectableFactions().map((fac) => fac.id);
    if (!pool.length) return;
    setup.seats.forEach((seat, i) => {
      if (!pool.includes(seat.factionId)) seat.factionId = pool[i % pool.length];
    });
  }

  function shuffleFactions(n) {
    const ids = selectableFactions().map((fac) => fac.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids.slice(0, n);
  }

  function resetMapTool() {
    ui.tool = '';
    ui.fromId = null;
    ui.swapA = null;
    ui.cardId = null;
  }

  function clearActionTargets() {
    if (ui.tool === 'playCard') ui.tool = '';
    ui.fromId = null;
    ui.swapA = null;
    ui.cardId = null;
  }

  /** Clear map tool when a new human turn begins (turn # or seat changes). */
  function maybeResetToolForNewTurn() {
    if (!G?.state || G.state.phase === 'over') return;
    const seat = activeTurnSeat();
    const key = `${G.state.turn}:${seat}`;
    if (key === lastUiTurnKey) return;
    lastUiTurnKey = key;
    const pl = G.state.players[seat];
    if (!pl || pl.ai) return;
    if (G.mode === 'online' && !isMyOnlineTurn()) return;
    resetMapTool();
  }

  /** Map mutations safe to apply locally before the server echoes (no d6 / deck RNG). */
  const ONLINE_LOCAL_APPLY = new Set([
    'muster', 'march', 'build', 'gather_wood', 'gather_stone', 'gather_gold',
    'bless_grove', 'sparkle', 'tentacle', 'kindle', 'bulwark', 'raid', 'prophesy',
    'riddle_payout', 'crown_herald', 'glamour_swap', 'mob_shift', 'flame_sweep',
    'smash', 'arrow_shot', 'soar', 'pixie_lift', 'peak_flight', 'gleam_rush', 'undertow',
    'battle_resolve', 'endTurn', 'playCard', 'reinforce',
  ]);
  let setup = {
    mode: 'ai',
    rivalCount: 3,
    playerCount: 2,
    seats: [
      { name: (read('ahrenslabs_username') || 'You').slice(0, 18), factionId: 'dragon' },
      { name: 'Player 2', factionId: 'elf' },
      { name: 'Player 3', factionId: 'goblin' },
      { name: 'Player 4', factionId: 'unicorn' },
    ],
  };

  function newId() {
    return Array.from({ length: 12 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join('');
  }

  const validSave = (g) => g && g.state && g.state.v >= 4 && g.mode === 'local' && g.state.phase !== 'over' && g.moved === true;
  const lastStatus = (gid) => (gid && window.BoardSaves ? window.BoardSaves.status('mythvale', gid) : 'here');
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
      if (BS.list('mythvale').some((m) => m.id === data.gid)) BS.remove('mythvale', data.gid);
      return;
    }
    if (data.moved !== true) return;
    const humans = (s.players || []).filter((p) => p && !p.ai).length;
    BS.put('mythvale', data.gid, data, {
      mode: humans > 1 ? 'local' : 'ai',
      names: (s.players || []).map((p) => p.name),
      round: s.turn || 1,
      moved: true,
    });
  }
  function save() {
    if (!G || G.mode !== 'local' || G.moved !== true) return;
    G.gid = G.gid || newId();
    const data = { mode: 'local', state: G.state, gid: G.gid, moved: G.moved !== false };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
    keepInSaves(data);
  }
  addEventListener('boardsaves:removed', (e) => {
    if (G && G.gid && e.detail.some((m) => m.game === 'mythvale' && m.id === G.gid)) {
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

  function activeTurnSeat() {
    return G?.state?.turnSeat ?? 0;
  }

  /** Seat whose hand, stock, and “your territory” the UI represents. */
  function viewerSeat() {
    if (!G?.state?.players) return 0;
    if (G.mode === 'sim') return G.view != null ? G.view : G.state.turnSeat;
    if (G.mode === 'online' && G.me != null) return G.me;
    const humans = G.state.players.map((p, i) => (p && !p.ai ? i : -1)).filter((i) => i >= 0);
    if (humans.length === 1) return humans[0];
    return G.state.turnSeat;
  }

  function isMyOnlineTurn() {
    return !!G && G.mode === 'online' && G.status === 'active' && G.me === activeTurnSeat();
  }

  function hasAiRivals() {
    return !!G?.state?.players?.some((p) => p?.ai);
  }

  function cancelAi() {
    ai.token += 1;
    if (ai.timer) clearTimeout(ai.timer);
    ai.timer = null;
    ai.pending = false;
    ai.thinkAt = 0;
    ui.aiNote = null;
  }

  function aiActionLabel(a) {
    if (!a) return 'Thinking';
    if (a.t === 'playCard' && C?.byId[a.cardId]) return `Playing ${C.byId[a.cardId].name}`;
    const map = {
      endTurn: 'Ending turn',
      march: 'Marching',
      battle: 'Battling',
      battle_resolve: 'After battle',
      muster: 'Mustering',
      gather_wood: 'Chopping wood',
      gather_stone: 'Quarrying stone',
      gather_gold: 'Prospecting for gold',
      build: 'Building',
      playCard: 'Playing a Vale card',
      mob_shift: 'Shifting the mob',
      prophesy: 'Prophesying',
      riddle_payout: 'Answering the riddle',
    };
    return map[a.t] || 'On the move';
  }

  function onHumanTurnAgain() {
    ui.aiNote = null;
    render();
  }

  function runAiTurnsInstant() {
    cancelAi();
    if (!G?.state) return;
    let guard = 0;
    let viewerBattle = null;
    let viewerApply = null;
    let fightPrevBattle = null;
    while (G.state.phase !== 'over' && guard < 2000) {
      guard += 1;
      const seat = G.state.turnSeat;
      const pl = G.state.players[seat];
      if (!pl?.ai) break;
      const prevBattle = G.state.lastBattle;
      const choice = E.aiChoose(G.state, seat);
      if (!choice) break;
      let r = E.apply(G.state, seat, choice);
      const modalBattle = battleForModal(prevBattle, r);
      if (modalBattle) {
        viewerBattle = modalBattle;
        viewerApply = r;
        fightPrevBattle = prevBattle;
        break;
      }
      if (!r.ok) break;
      while (G.state.pendingBattle && G.state.players[seat]?.ai) {
        r = E.apply(G.state, seat, { t: 'battle_resolve', advance: true });
        if (!r.ok) break;
      }
    }
    if (viewerBattle) {
      openBattleModalIfNeeded(fightPrevBattle, { ...viewerApply, battle: viewerBattle }, () => {
        save();
        if (G.state.phase === 'over') maybeShowVictory(false);
        else if (isAiTask()) runAiTurnsInstant();
        else onHumanTurnAgain();
      });
      return;
    }
    onHumanTurnAgain();
    if (G.state.phase === 'over') maybeShowVictory(false);
  }

  function isAiTask() {
    if (!G?.state || G.state.phase === 'over' || G.mode === 'online') return false;
    return !!G.state.players[G.state.turnSeat]?.ai;
  }

  function aiShow(note, then, msAtNormal = 700) {
    const snap = G?.state;
    const spent = ai.thinkAt ? performance.now() - ai.thinkAt : 0;
    ai.thinkAt = 0;
    ui.aiNote = note;
    ai.pending = true;
    render();
    const delay = Math.max(0, aiDelayMs(msAtNormal) - spent);
    if (!delay) {
      ai.pending = false;
      if (G?.state === snap) then();
      return;
    }
    const token = ai.token;
    setTimeout(() => {
      ai.pending = false;
      if (ai.token !== token || G?.state !== snap) return;
      then();
    }, delay);
  }

  function aiRunStep() {
    if (!G?.state || G.state.phase === 'over') return;
    const seat = G.state.turnSeat;
    const pl = G.state.players[seat];
    if (!pl?.ai) {
      onHumanTurnAgain();
      return;
    }
    const choice = E.aiChoose(G.state, seat);
    if (!choice) {
      onHumanTurnAgain();
      return;
    }
    const pause = choice.t === 'endTurn' ? 900 : 700;
    aiShow(aiActionLabel(choice), () => {
      const prevBattle = G.state.lastBattle;
      let r = E.apply(G.state, seat, choice);
      const afterAiBattle = () => {
        save();
        render();
        if (G.state.phase === 'over') {
          cancelAi();
          maybeShowVictory(false);
          return;
        }
        if (!G.state.players[G.state.turnSeat]?.ai) {
          onHumanTurnAgain();
          return;
        }
        scheduleAi();
      };
      if (openBattleModalIfNeeded(prevBattle, r, afterAiBattle)) return;
      if (!r.ok) {
        save();
        render();
        if (!G.state.players[G.state.turnSeat]?.ai) onHumanTurnAgain();
        else scheduleAi();
        return;
      }
      while (G.state.pendingBattle && G.state.players[seat]?.ai) {
        r = E.apply(G.state, seat, { t: 'battle_resolve', advance: true });
        if (!r.ok) break;
      }
      save();
      render();
      if (G.state.phase === 'over') {
        cancelAi();
        maybeShowVictory(false);
        return;
      }
      if (!G.state.players[G.state.turnSeat]?.ai) {
        onHumanTurnAgain();
        return;
      }
      scheduleAi();
    }, pause);
  }

  function scheduleAi() {
    if (G?.mode === 'online' || !G?.state || G.state.phase === 'over') return;
    if (ui.battleModal) return;
    if (ai.timer || ai.pending) return;
    if (!isAiTask()) return;
    if (!aiDelayMs(1)) {
      runAiTurnsInstant();
      save();
      render();
      return;
    }
    ai.timer = setTimeout(() => {
      ai.timer = null;
      if (ai.pending || !isAiTask()) return;
      ai.thinkAt = performance.now();
      aiRunStep();
    }, aiDelayMs(320));
  }

  function resetTurnFlash() {
    lastTurnFlashKey = '';
    document.querySelectorAll('.mv-turn-ov').forEach((x) => x.remove());
  }

  /** Dino-style sweep across the center, then gone (one flash per seat hand-off). */
  function maybeFlashTurnBanner() {
    if (!G?.state || G.state.phase === 'over') return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const s = G.state;
    const seat = activeTurnSeat();
    const gameKey = G.mode === 'online' ? G.id : G.gid || 'local';
    const key = `${gameKey}:${s.turn}:${seat}`;
    if (key === lastTurnFlashKey) return;
    lastTurnFlashKey = key;
    const tp = s.players[seat];
    if (!tp) return;
    const fac = F.byId[tp.factionId];
    const pc = fac?.color || '#6b3fa8';
    let html = '';
    if (G.mode === 'online') {
      if (isMyOnlineTurn()) {
        html = `<div class="mv-to-card mine" style="--pc:${pc}"><span class="mv-to-ico" aria-hidden="true">${fac?.icon || '⚔️'}</span><div><small>Turn ${s.turn} · ${s.apLeft} AP</small><b>Your turn!</b></div></div>`;
      } else {
        html = `<div class="mv-to-card" style="--pc:${pc}"><span class="mv-to-ico" aria-hidden="true">${fac?.icon || '…'}</span><div><small>Turn ${s.turn}</small><b>${esc(tp.name)}'s turn</b></div></div>`;
      }
    } else if (tp.ai && hasAiRivals()) {
      const sub = ui.aiNote ? esc(ui.aiNote) : 'Rival moves';
      html = `<div class="mv-to-card" style="--pc:${pc}"><span class="mv-to-ico" aria-hidden="true">${fac?.icon || '🤖'}</span><div><small>${sub}</small><b>${esc(tp.name)}</b></div></div>`;
    } else if (hasAiRivals() && seat === viewerSeat()) {
      html = `<div class="mv-to-card mine" style="--pc:${pc}"><span class="mv-to-ico" aria-hidden="true">${fac?.icon || '⚔️'}</span><div><small>Turn ${s.turn} · ${s.apLeft} AP</small><b>Your turn!</b></div></div>`;
    } else if (s.players.filter((p) => p && !p.ai).length > 1) {
      html = `<div class="mv-to-card" style="--pc:${pc}"><span class="mv-to-ico" aria-hidden="true">${fac?.icon || '👤'}</span><div><small>Turn ${s.turn} · pass the device</small><b>${esc(tp.name)}</b></div></div>`;
    } else {
      return;
    }
    document.querySelectorAll('.mv-turn-ov').forEach((x) => x.remove());
    const ov = document.createElement('div');
    ov.className = 'mv-turn-ov';
    ov.setAttribute('aria-live', 'polite');
    ov.innerHTML = html;
    document.body.appendChild(ov);
    setTimeout(() => ov.remove(), 1650);
  }

  async function confirmEndTurn() {
    const ask = window.GamesConfirm?.ask;
    if (!ask) return true;
    const rivals = G.state.players.filter((pl) => pl.ai).length;
    const msg = rivals
      ? 'End your turn? Computer rivals play their full turns before it is yours again.'
      : 'End your turn? Play passes to the next player.';
    return ask({
      title: 'End your turn?',
      message: msg,
      okLabel: 'End turn',
      cancelLabel: 'Keep playing',
    });
  }

  function playKind() {
    if (G?.mode === 'online') return 'online';
    const humans = G?.state?.players?.filter((p) => p && !p.ai).length || 0;
    return humans > 1 ? 'local' : 'ai';
  }

  function playerStatRow(s, seat) {
    const p = s.players[seat];
    const amounts = R ? R.amounts(p) : { wood: 0, stone: 0, gold: 0 };
    return {
      glory: p.glory || 0,
      tiles: s.tiles.filter((t) => t.owner === seat).length,
      warriors: s.tiles.filter((t) => t.piece && t.piece.seat === seat && (t.piece.kind === 'warrior' || t.piece.kind === 'herald')).length,
      wood: amounts.wood || 0,
      stone: amounts.stone || 0,
      gold: amounts.gold || 0,
    };
  }

  function gloryRanking(s) {
    const sc = s.players.map((_, i) => playerStatRow(s, i));
    return s.players.map((_, i) => i).sort((a, b) => sc[b].glory - sc[a].glory || sc[b].tiles - sc[a].tiles || a - b);
  }

  const MV_SCORE_ROWS = [
    ['✨ Glory', 'glory'],
    ['🗺️ Territory', 'tiles'],
    ['⚔️ Warriors', 'warriors'],
    ['🪵 Wood', 'wood'],
    ['🪨 Stone', 'stone'],
    ['🪙 Gold', 'gold'],
  ];

  const MV_SIM_ACTIVITY_ROWS = [
    ['Turns ended', 'endTurn'],
    ['Musters', 'muster'],
    ['Marches', 'march'],
    ['Battles', 'battle'],
    ['After victory — advanced', 'battleAdvance'],
    ['After victory — held', 'battleHold'],
    ['Structures built', 'build'],
    ['Wood gathered', 'gatherWood'],
    ['Stone gathered', 'gatherStone'],
    ['Gold gathered', 'gatherGold'],
    ['Cards played', 'playCard'],
    ['Free reinforcements', 'reinforce'],
  ];

  const MV_SIM_POWER_ROWS = [
    ['Bless forest', 'blessGrove'],
    ['Gleam rush', 'gleamRush'],
    ['Crown Herald', 'crownHerald'],
    ['Sparkle meadow', 'sparkle'],
    ['Tentacle / ink', 'tentacle'],
    ['Kindle', 'kindle'],
    ['Flame sweep', 'flameSweep'],
    ['Peak flight', 'peakFlight'],
    ['Smash', 'smash'],
    ['Soar', 'soar'],
    ['Pixie lift', 'pixieLift'],
    ['Glamour swap', 'glamourSwap'],
    ['Undertow', 'undertow'],
    ['Mob shift', 'mobShift'],
    ['Raid', 'raid'],
    ['Prophesy', 'prophesy'],
    ['Riddle payout', 'riddlePayout'],
    ['Bulwark', 'bulwark'],
    ['Arrow shot', 'arrowShot'],
  ];

  const MV_STRUCTURE_BUILD_LABELS = {
    hoard: 'Hoards built',
    warren: 'Warrens built',
    outpost: 'Outposts built',
    sanctum: 'Sanctums built',
    obelisk: 'Obelisks built',
    pool: 'Pools built',
    pyre: 'Pyres built',
  };

  function simStatValue(stats, seat, key) {
    return stats?.[seat]?.[key] || 0;
  }

  function simStructureBuilt(stats, seat, subtype) {
    return stats?.[seat]?.structures?.[subtype] || 0;
  }

  function simAnalysisLead(vals) {
    const best = Math.max(...vals);
    return vals.map((v) => v === best && vals.filter((x) => x === best).length === 1);
  }

  function buildSimAnalysisHtml(s) {
    if (E.ensureActionStats) E.ensureActionStats(s);
    const stats = s.actionStats;
    if (!stats) return '';
    const n = s.players.length;
    const structSubs = new Set();
    stats.forEach((st) => {
      Object.keys(st.structures || {}).forEach((sub) => structSubs.add(sub));
    });
    const structRows = [...structSubs].sort().map((sub) => ({
      label: MV_STRUCTURE_BUILD_LABELS[sub] || `${sub} built`,
      val: (seat) => simStructureBuilt(stats, seat, sub),
    }));
    const scalarRows = (pairs) => pairs.map(([label, key]) => ({
      label,
      val: (seat) => simStatValue(stats, seat, key),
    }));
    const sections = [
      { title: 'Actions', rows: scalarRows(MV_SIM_ACTIVITY_ROWS) },
      ...structRows.length ? [{ title: 'Structures by type', rows: structRows }] : [],
      { title: 'Powers & specials', rows: scalarRows(MV_SIM_POWER_ROWS) },
    ];
    if (s.players.some((p) => p.factionId === 'elf')) {
      sections.push({
        title: 'Elf archery',
        forceShow: true,
        rows: [
          {
            label: 'Arrow shots',
            val: (seat) => (s.players[seat].factionId === 'elf' ? simStatValue(stats, seat, 'elfArrowShots') : -1),
          },
          {
            label: 'Arrow hits',
            val: (seat) => (s.players[seat].factionId === 'elf' ? simStatValue(stats, seat, 'elfArrowHits') : -1),
          },
          {
            label: 'Hit rate',
            text: (seat) => {
              if (s.players[seat].factionId !== 'elf') return null;
              const a = simStatValue(stats, seat, 'elfArrowShots');
              const h = simStatValue(stats, seat, 'elfArrowHits');
              if (a <= 0) return '—';
              return `${Math.round((100 * h) / a)}%`;
            },
          },
        ],
      });
    }
    const renderSection = (sec) => {
      const visible = sec.forceShow
        ? sec.rows
        : sec.rows.filter((row) => s.players.some((_, i) => row.val(i) > 0));
      if (!visible.length) return '';
      const body = visible.map((row) => {
        if (typeof row.text === 'function') {
          const cells = s.players.map((p, i) => {
            const t = row.text(i);
            if (t == null) return '<span class="na">—</span>';
            return `<span style="--pc:${F.byId[p.factionId]?.color || '#6b3fa8'}">${esc(t)}</span>`;
          });
          return `<div class="hr-row sim"><small>${esc(row.label)}</small>${cells.join('')}</div>`;
        }
        const vals = s.players.map((_, i) => row.val(i));
        const leadVals = vals.map((v) => (v < 0 ? 0 : v));
        const leads = simAnalysisLead(leadVals);
        return `<div class="hr-row sim"><small>${esc(row.label)}</small>${vals.map((v, i) => {
          if (v < 0) return '<span class="na">—</span>';
          return `<span class="${leads[i] ? 'lead' : ''}" style="--pc:${F.byId[s.players[i].factionId]?.color || '#6b3fa8'}">${v}</span>`;
        }).join('')}</div>`;
      }).join('');
      return `<h4 class="hr-sim-h">${esc(sec.title)}</h4><div class="hr-rows hr-sim-rows" style="--n:${n}">${body}</div>`;
    };
    const inner = sections.map(renderSection).filter(Boolean).join('');
    if (!inner) return '';
    return `<h3 class="hr-sim-title">Match analysis</h3>${inner}`;
  }

  function confetti() {
    const box = document.createElement('div');
    box.className = 'confetti';
    const bits = ['✨', '🏆', '⚔️', '🐉', '🦄', '🧚', '🏰'];
    for (let i = 0; i < 40; i++) {
      const sp = document.createElement('span');
      sp.textContent = bits[i % bits.length];
      sp.style.left = `${Math.random() * 100}%`;
      sp.style.animationDelay = `${Math.random() * 0.8}s`;
      box.appendChild(sp);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 3200);
  }

  function maybeShowVictory(instant) {
    if (!G?.state || G.state.phase !== 'over') return;
    if (document.querySelector('.mv-reveal')) return;
    showGameOver(instant);
  }

  function showGameOver(instant) {
    const s = G.state;
    const n = s.players.length;
    const order = gloryRanking(s);
    const sc = s.players.map((_, i) => playerStatRow(s, i));
    const w = E.winner(s);
    const topGlory = sc[order[0]].glory;
    const tied = order.filter((i) => sc[i].glory === topGlory);
    const tie = tied.length > 1;
    const kind = playKind();
    let head;
    if (tie) head = '🤝 A tie for the vale!';
    else if (kind === 'ai' && order[0] === viewerSeat()) head = '🏆 You claim Mythvale!';
    else if (kind === 'ai') head = `🏆 ${esc(s.players[order[0]].name)} wins!`;
    else head = `🏆 ${esc(s.players[order[0]].name)} claims the vale!`;
    const second = n > 1 ? sc[order[1]].glory : topGlory;
    const margin = topGlory - second;
    let sub = tie
      ? 'Same Glory — count territory and stock for bragging rights.'
      : margin === 0 ? 'Level on Glory — won on territory!'
        : margin <= 3 ? `By just ${margin} Glory!` : `By ${margin} Glory.`;
    if (G?.mode === 'sim' && Number.isFinite(s.turnsElapsed) && s.turnsElapsed > 0) {
      sub = `${sub} Game lasted ${s.turnsElapsed} turn${s.turnsElapsed === 1 ? '' : 's'}.`;
    }
    const place = (i) => 1 + sc.filter((x) => x.glory > sc[i].glory || (x.glory === sc[i].glory && x.tiles > sc[i].tiles)).length;
    const lead = (k, i) => {
      const vals = sc.map((x) => x[k]);
      const best = Math.max(...vals);
      return vals[i] === best && vals.filter((x) => x === best).length === 1;
    };
    const side = (i) => {
      const fac = F.byId[s.players[i].factionId];
      const pc = fac?.color || '#6b3fa8';
      return `<div class="hr-side" style="--pc:${pc}"><span class="hr-crown">👑</span><span class="hr-sign">${fac?.icon || '⚔️'}</span><b class="hr-name">${esc(s.players[i].name)}</b><span class="hr-total">?</span><small class="hr-place">${esc(fac?.name || '')}</small></div>`;
    };
    document.querySelectorAll('.mv-reveal').forEach((x) => x.remove());
    const el = document.createElement('div');
    el.className = 'mv-reveal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Final results');
    el.innerHTML = `<div class="hr-rays"></div><div class="hr-stage">
        <div class="hr-title">✨ Mythvale</div>
        <div class="hr-shops n${n}">${s.players.map((_, i) => side(i)).join('')}</div>
        <div class="hr-verdict" aria-live="polite"></div>
        <div class="hr-sub"></div>
        <div class="hr-rows" style="--n:${n}"></div>
        <div class="hr-sim-report" hidden></div>
        <div class="hr-actions"><button class="btn" data-rv="close">🗺️ See the map</button>
        <button class="btn" data-rv="again">✨ New match</button>
        <a class="btn ghost" href="/"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""> Game lobby</a></div>
      </div><button class="hr-skip" type="button" data-rv="skip">Skip ▸</button>`;
    document.body.appendChild(el);
    const timers = [];
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    const sides = [...el.querySelectorAll('.hr-side')];
    let announced = false;
    let decided = false;
    const winSeat = tie ? -1 : order[0];
    const announce = () => {
      if (announced) return;
      announced = true;
      el.classList.remove('suspense');
      el.classList.add('announced');
      sides.forEach((x, i) => x.classList.add(tie ? (place(i) === 1 ? 'tie' : 'lose') : i === winSeat ? 'win' : 'lose'));
      el.querySelector('.hr-verdict').innerHTML = `<div class="hr-head">${head}</div>`;
      el.querySelectorAll('.hr-total').forEach((t, i) => (t.textContent = String(sc[i].glory)));
      el.querySelectorAll('.hr-place').forEach((t, i) => {
        const ord = ['1st', '2nd', '3rd', '4th'][place(i) - 1] || `${place(i)}th`;
        t.textContent = `${ord} · ${sc[i].tiles} hexes`;
      });
      el.querySelector('.hr-sub').textContent = sub;
      el.querySelector('.hr-rows').innerHTML = MV_SCORE_ROWS.map(([label, k]) =>
        `<div class="hr-row"><small>${label}</small>${sc.map((x, i) =>
          `<span class="${lead(k, i) ? 'lead' : ''}" style="--pc:${F.byId[s.players[i].factionId]?.color || '#6b3fa8'}">${x[k]}</span>`).join('')}</div>`).join('');
      const simRep = el.querySelector('.hr-sim-report');
      if (G?.mode === 'sim' && simRep) {
        const html = buildSimAnalysisHtml(s);
        if (html) {
          simRep.innerHTML = html;
          simRep.hidden = false;
          simRep.querySelectorAll('.hr-row').forEach((r) => r.classList.add('in'));
        }
      }
      const happy = tie || kind !== 'ai' || winSeat === viewerSeat();
      if (!instant && happy) confetti();
    };
    const finish = () => {
      if (decided) return;
      decided = true;
      timers.forEach(clearTimeout);
      announce();
      el.querySelectorAll('.hr-row').forEach((r) => r.classList.add('in'));
      el.classList.add('decided');
      if (G) G.revealed = true;
      save();
    };
    const close = () => {
      timers.forEach(clearTimeout);
      document.removeEventListener('keydown', onKey);
      el.remove();
      render();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest && e.target.closest('[data-rv], a')) return;
      e.preventDefault();
      if (decided) close();
      else finish();
    };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rv]');
      if (b && b.dataset.rv === 'close') return close();
      if (b && b.dataset.rv === 'again') {
        close();
        return showSetup();
      }
      if (!decided) finish();
    });
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    at(1300, () => {
      el.classList.add('suspense');
      el.querySelector('.hr-verdict').innerHTML = '<div class="hr-drum">The vale counts Glory<i>.</i><i>.</i><i>.</i></div>';
    });
    at(3500, announce);
    MV_SCORE_ROWS.forEach((_, i) => at(5200 + i * 450, () => el.querySelectorAll('.hr-row')[i]?.classList.add('in')));
    at(5200 + MV_SCORE_ROWS.length * 450 + 400, finish);
  }

  function finishAct() {
    G.moved = true;
    if (G.state && E.afterBoardChange) E.afterBoardChange(G.state);
    clearActionTargets();
    save();
    render();
    if (G.state.phase === 'over') {
      cancelAi();
      maybeShowVictory(false);
    } else if (G.state.pendingBattle && !ui.battleModal) {
      const pb = G.state.pendingBattle;
      const atkPl = G.state.players[pb.atk];
      if (atkPl && !atkPl.ai && pb.atk === activeTurnSeat()) {
        showAdvanceChoice(() => finishAct());
      }
    }
  }

  function closeBattleModal() {
    const root = document.getElementById('mv-modal-root');
    if (root) root.innerHTML = '';
    ui.battleModal = false;
  }

  /** Human seat that should see rolls (you defending vs AI, online you, pass-and-play defender). */
  function humanSeatInBattle(battle) {
    if (!battle || !G?.state?.players) return null;
    const players = G.state.players;
    const humans = players.map((p, i) => (p && !p.ai ? i : -1)).filter((i) => i >= 0);
    if (battle.kind === 'arrow_shot') {
      if (G.mode === 'online' && G.me != null) {
        if (battle.atk === G.me || battle.def === G.me) return G.me;
        return null;
      }
      if (humans.includes(battle.atk)) return battle.atk;
      if (humans.includes(battle.def)) return battle.def;
      return null;
    }
    if (G.mode === 'online' && G.me != null) {
      if (battle.atk === G.me || battle.def === G.me) return G.me;
      return null;
    }
    if (humans.length === 1) {
      const h = humans[0];
      return battle.atk === h || battle.def === h ? h : null;
    }
    if (humans.includes(battle.def)) return battle.def;
    if (humans.includes(battle.atk)) return battle.atk;
    return null;
  }

  function battleInvolvesViewer(battle) {
    if (!battle || !G?.state?.players) return false;
    if (battle.kind === 'arrow_shot') {
      if (G.mode === 'online' && G.me != null) return battle.atk === G.me || battle.def === G.me;
      const humans = G.state.players.map((p, i) => (p && !p.ai ? i : -1)).filter((i) => i >= 0);
      return humans.includes(battle.atk) || humans.includes(battle.def);
    }
    return humanSeatInBattle(battle) != null;
  }

  function battleModalKey(battle) {
    if (!battle) return '';
    if (battle.kind === 'arrow_shot') {
      return `arrow:${battle.fromId}:${battle.tileId}:${battle.aDie}:${battle.atk}:${battle.def}:${battle.won ? 1 : 0}`;
    }
    return `${battle.kind || 'fight'}:${battle.fromId}:${battle.tileId}:${battle.aDie}:${battle.dDie ?? ''}:${battle.atk}:${battle.def}:${battle.won ? 1 : 0}`;
  }

  function resolvePendingBattleForAi() {
    const pb = G.state?.pendingBattle;
    if (!pb || !G.state.players[pb.atk]?.ai) return;
    E.apply(G.state, pb.atk, { t: 'battle_resolve', advance: true });
  }

  function afterBattleUiDone(onDone) {
    resolvePendingBattleForAi();
    if (onDone) onDone();
  }

  function battleNeedsAdvanceChoice(battle, applyResult) {
    if (!battle || !applyResult?.ok || !applyResult.needsAdvance) return false;
    const h = humanSeatInBattle(battle);
    return h != null && battle.atk === h;
  }

  function battleRecordChanged(prevBattle, nextBattle) {
    if (!nextBattle) return false;
    if (!prevBattle) return true;
    return battleModalKey(prevBattle) !== battleModalKey(nextBattle);
  }

  /** Fight roll to show only when this apply/sync actually produced a new battle. */
  function battleForModal(prevBattle, applyResult) {
    if (applyResult?.battle && battleInvolvesViewer(applyResult.battle)) {
      return applyResult.battle;
    }
    const lb = G?.state?.lastBattle;
    if (!lb || !battleInvolvesViewer(lb)) return null;
    if (!battleRecordChanged(prevBattle, lb)) return null;
    const key = battleModalKey(lb);
    if (key === ui.lastBattleModalKey) return null;
    return lb;
  }

  function advanceChoiceForBattle(battle, applyResult) {
    if (applyResult?.needsAdvance != null) return !!applyResult.needsAdvance;
    const pb = G.state?.pendingBattle;
    const h = battle && humanSeatInBattle(battle);
    return !!(pb && h != null && pb.atk === h);
  }

  function openBattleModalIfViewer(battle, applyResult, onDone) {
    if (!battle || !battleInvolvesViewer(battle)) return false;
    ui.lastBattleModalKey = battleModalKey(battle);
    ui.battleModal = true;
    const needsAdv = battleNeedsAdvanceChoice(battle, applyResult || { ok: true });
    save();
    render();
    showBattleModal(battle, needsAdv, () => afterBattleUiDone(onDone));
    return true;
  }

  function openBattleModalIfNeeded(prevBattle, applyResult, onDone) {
    if (ui.battleModal) return false;
    const battle = battleForModal(prevBattle, applyResult);
    if (!battle) return false;
    const wrap = applyResult ? { ...applyResult } : { ok: true };
    if (wrap.ok === undefined) wrap.ok = true;
    wrap.needsAdvance = advanceChoiceForBattle(battle, applyResult);
    return openBattleModalIfViewer(battle, wrap, onDone);
  }

  function maybeShowBattleFromState(prevBattle) {
    openBattleModalIfNeeded(prevBattle, null, () => {
      save();
      render();
    });
  }

  function d6Track(die, highlight) {
    return Array.from({ length: 6 }, (_, i) => {
      const n = i + 1;
      const hit = highlight === n ? ' hit' : die === n ? ' rolled' : '';
      return `<i class="mv-d6-cell${hit}">${n}</i>`;
    }).join('');
  }

  function battleLines(battle, side) {
    const key = side === 'a' ? 'aLines' : 'dLines';
    if (Array.isArray(battle[key]) && battle[key].length) return battle[key];
    const bonus = side === 'a' ? (battle.aBonus || 0) : (battle.dBonus || 0);
    return bonus > 0 ? [{ label: 'Support & terrain', value: bonus }] : [];
  }

  function battleThresholdLines(battle) {
    if (Array.isArray(battle.thresholdLines) && battle.thresholdLines.length) return battle.thresholdLines;
    if (battle.kind === 'structure' && battle.target) {
      return [{ label: 'Defenders + shields', value: battle.target }];
    }
    return [];
  }

  function battleBonusListHtml(lines, emptyText) {
    if (!lines.length) {
      return `<p class="mv-roll-bonus-none">${esc(emptyText)}</p>`;
    }
    return `<ul class="mv-roll-breakdown">${lines.map((l) =>
      `<li><span>${esc(l.label)}</span><b>+${l.value}</b></li>`).join('')}</ul>`;
  }

  function battleThresholdListHtml(lines) {
    if (!lines.length) return '<p class="mv-roll-bonus-none">No extra defense</p>';
    return `<ul class="mv-roll-breakdown defend">${lines.map((l) =>
      `<li><span>${esc(l.label)}</span><b>${l.value}</b></li>`).join('')}</ul>`;
  }

  function bonusSubtotal(lines) {
    return lines.reduce((s, l) => s + (l.value || 0), 0);
  }

  function battleRecapLine(b) {
    if (!b) return '';
    if (b.kind === 'arrow_shot') {
      const need = b.target ?? E.ELF_ARROW_HIT_D6_MIN ?? 4;
      return `Last arrow: d6 <b>${b.aDie}</b> (need ${need}+) — ${b.won ? 'hit, warrior removed' : 'miss'}.`;
    }
    const aParts = battleLines(b, 'a').map((l) => `${l.label} +${l.value}`).join(', ');
    const aExtra = aParts ? ` (${aParts})` : (b.aBonus ? ` (+${b.aBonus} support)` : '');
    if (b.kind === 'structure') {
      const th = battleThresholdLines(b).map((l) => `${l.label} ${l.value}`).join(', ');
      const thTxt = th ? ` — defense: ${th}` : '';
      return `Last assault: ${b.aDie}${aExtra} = <b>${b.aTotal}</b> vs <b>${b.target}</b> needed${thTxt} — ${b.won ? 'structure broke' : 'repelled'}.`;
    }
    const dParts = battleLines(b, 'd').map((l) => `${l.label} +${l.value}`).join(', ');
    const dExtra = dParts ? ` (${dParts})` : (b.dBonus ? ` (+${b.dBonus} support)` : '');
    return `Last battle: ${b.aDie}${aExtra} = <b>${b.aTotal}</b> vs ${b.dDie}${dExtra} = <b>${b.dTotal}</b> — ${b.won ? 'attacker won' : b.tie ? 'tie, defender held' : 'defender won'}.`;
  }

  function showArrowShotModal(battle, onDone) {
    if (!battle || battle.kind !== 'arrow_shot' || !G?.state) {
      onDone();
      return;
    }
    ui.battleModal = true;
    const root = document.getElementById('mv-modal-root');
    if (!root) {
      onDone();
      return;
    }
    const st = G.state;
    const need = battle.target ?? E.ELF_ARROW_HIT_D6_MIN ?? 4;
    const v = humanSeatInBattle(battle) ?? viewerSeat();
    const role = battle.atk === v ? 'atk' : battle.def === v ? 'def' : 'watch';
    const atkN = esc(st.players[battle.atk]?.name || 'Elf');
    const defN = esc(st.players[battle.def]?.name || 'Defender');
    const atkFac = esc(F.byId[st.players[battle.atk]?.factionId]?.name || 'Elf');
    const won = !!battle.won;
    const lead = role === 'def'
      ? `<p class="mv-roll-lead"><b>${atkN}</b> (${atkFac}) looses an arrow at your warrior <b>${defN}</b> — two hexes away, beside their Outpost.</p>`
      : role === 'atk'
        ? `<p class="mv-roll-lead">Your archer beside an Outpost shoots at <b>${defN}</b>. Roll <b>${need}+</b> on a d6 to hit.</p>`
        : `<p class="mv-roll-lead"><b>${atkN}</b> shoots at <b>${defN}</b> (needs ${need}+ on d6).</p>`;
    root.innerHTML = `<div class="mv-battle-back" role="dialog" aria-modal="true" aria-label="Elf arrow shot">
      <div class="panel mv-battle-modal mv-arrow-modal">
        <div class="mv-battle-modal-body">
          <h2 class="display">Elf arrow shot</h2>
          ${lead}
          <div class="mv-roll-dice-row mv-arrow-roll-row">
            <div class="mv-roll-col">
              <h3 class="mv-roll-col-title">Aim die</h3>
              <div class="mv-d6" id="mv-arrow-d6-wrap"><span id="mv-arrow-d6">?</span></div>
              <div class="mv-d6-track" id="mv-arrow-d6-track">${d6Track(null)}</div>
              <p class="mv-roll-math">Need <b>${need}+</b> to hit</p>
            </div>
            <div class="mv-roll-col mv-roll-col-target">
              <h3 class="mv-roll-col-title">Result</h3>
              <p class="mv-arrow-target" id="mv-arrow-compare" aria-live="polite">Roll to see if the arrow finds its mark.</p>
            </div>
          </div>
          <p class="mv-roll-verdict" id="mv-arrow-verdict"></p>
        </div>
        <footer class="mv-battle-modal-foot">
          <div class="btn-row mv-roll-actions" id="mv-arrow-actions">
            <button type="button" class="btn" id="mv-arrow-roll">🎲 Roll to hit</button>
          </div>
        </footer>
      </div>
    </div>`;
    const rollBtn = root.querySelector('#mv-arrow-roll');
    const verdict = root.querySelector('#mv-arrow-verdict');
    const compare = root.querySelector('#mv-arrow-compare');
    const actions = root.querySelector('#mv-arrow-actions');
    const youHit = role === 'atk' ? won : role === 'def' ? !won : won;

    rollBtn.onclick = () => {
      rollBtn.disabled = true;
      const wrap = root.querySelector('#mv-arrow-d6-wrap');
      wrap?.classList.add('spin');
      let ticks = 0;
      const spin = setInterval(() => {
        root.querySelector('#mv-arrow-d6').textContent = 1 + Math.floor(Math.random() * 6);
        ticks += 1;
        if (ticks > 14) {
          clearInterval(spin);
          wrap?.classList.remove('spin');
          root.querySelector('#mv-arrow-d6').textContent = battle.aDie;
          root.querySelector('#mv-arrow-d6-track').innerHTML = d6Track(battle.aDie, battle.aDie);
          compare.textContent = `Rolled ${battle.aDie} — ${won ? `hit (${battle.aDie} ≥ ${need})` : `miss (${battle.aDie} < ${need})`}`;
          compare.className = `mv-arrow-target ${youHit ? 'ok' : 'fail'}`;
          verdict.className = `mv-roll-verdict ${youHit ? 'ok' : 'fail'}`;
          if (role === 'def') {
            verdict.textContent = won ? 'The arrow strikes your warrior!' : 'The arrow flies wide — your warrior is safe.';
          } else if (role === 'atk') {
            verdict.textContent = won ? 'Direct hit! Enemy warrior removed.' : 'Miss — the shot falls short.';
          } else {
            verdict.textContent = won ? 'Hit — defender loses the warrior.' : 'Miss.';
          }
          actions.innerHTML = '<button type="button" class="btn" id="mv-arrow-done">Continue</button>';
          root.querySelector('#mv-arrow-done').onclick = () => {
            closeBattleModal();
            onDone();
          };
        }
      }, 70);
    };
  }

  function showBattleModal(battle, needsAdvance, onDone) {
    if (!battle || !G?.state) {
      onDone();
      return;
    }
    if (battle.kind === 'arrow_shot') {
      showArrowShotModal(battle, onDone);
      return;
    }
    ui.battleModal = true;
    const root = document.getElementById('mv-modal-root');
    if (!root) {
      onDone();
      return;
    }
    const st = G.state;
    const v = humanSeatInBattle(battle) ?? viewerSeat();
    const role = battle.atk === v ? 'atk' : battle.def === v ? 'def' : 'watch';
    const atkN = esc(st.players[battle.atk]?.name || 'Attacker');
    const defN = esc(st.players[battle.def]?.name || 'Defender');
    const structure = battle.kind === 'structure';
    const won = !!battle.won;
    const aLines = battleLines(battle, 'a');
    const dLines = battleLines(battle, 'd');
    const thLines = battleThresholdLines(battle);
    const aSupport = bonusSubtotal(aLines);
    const dSupport = bonusSubtotal(dLines);
    const title = structure ? 'Assault on a structure' : 'Clash of warriors';
    const lead = role === 'def'
      ? `<p class="mv-roll-lead"><b>${atkN}</b> attacks your forces — <b>${defN}</b> defends.</p>`
      : `<p class="mv-roll-lead"><b>${atkN}</b> strikes at hex held by <b>${defN}</b>.</p>`;
    const startLabel = role === 'def' && !structure
      ? 'See attacker\'s roll'
      : role === 'def' && structure
        ? 'See assault roll'
        : '🎲 Roll dice';
    const defCol = structure
      ? `<div class="mv-roll-col mv-roll-col-target">
          <h3 class="mv-roll-col-title">Must reach</h3>
          ${battleThresholdListHtml(thLines)}
          <p class="mv-roll-math">Defense total = <b id="mv-d6-dsum">${battle.target}</b></p>
          <p class="mv-roll-hint">Attack roll + support must be <b>≥</b> this number.</p>
        </div>`
      : `<div class="mv-roll-col">
          <h3 class="mv-roll-col-title">${defN}</h3>
          <div class="mv-d6 rival" id="mv-d6-def-wrap"><span id="mv-d6-def-face">?</span></div>
          <div class="mv-d6-track" id="mv-d6-def-track">${d6Track(null)}</div>
          ${battleBonusListHtml(dLines, 'No defender support')}
          <p class="mv-roll-math"><span id="mv-def-die">?</span> + <span id="mv-def-support">${dSupport}</span> = <b id="mv-d6-dsum">?</b></p>
        </div>`;
    root.innerHTML = `<div class="mv-battle-back" role="dialog" aria-modal="true">
      <div class="panel mv-battle-modal">
        <div class="mv-battle-modal-body">
          <h2 class="display">${title}</h2>
          ${lead}
          <div class="mv-roll-dice-row">
            <div class="mv-roll-col">
              <h3 class="mv-roll-col-title">${atkN} (attack)</h3>
              <div class="mv-d6" id="mv-d6-atk-wrap"><span id="mv-d6-atk">?</span></div>
              <div class="mv-d6-track" id="mv-d6-atk-track">${d6Track(null)}</div>
              ${battleBonusListHtml(aLines, 'No attack support')}
              <p class="mv-roll-math"><span id="mv-atk-die">?</span> + <span id="mv-atk-support">${aSupport}</span> = <b id="mv-d6-asum">?</b></p>
            </div>
            <div class="mv-roll-vs">${structure ? '≥' : 'vs'}</div>
            ${defCol}
          </div>
          <p class="mv-roll-compare" id="mv-roll-compare" aria-live="polite"></p>
          <p class="mv-roll-verdict" id="mv-roll-verdict"></p>
        </div>
        <footer class="mv-battle-modal-foot">
          <div class="btn-row mv-roll-actions" id="mv-roll-actions">
            <button type="button" class="btn" id="mv-roll-start">${startLabel}</button>
          </div>
        </footer>
      </div>
    </div>`;
    const verdict = root.querySelector('#mv-roll-verdict');
    const actions = root.querySelector('#mv-roll-actions');
    const startBtn = root.querySelector('#mv-roll-start');
    const twoStepDef = role === 'def' && !structure;
    let phase = 0;

    const spinDie = (wrapSel, faceSel, onLand) => {
      const wrap = root.querySelector(wrapSel);
      const face = root.querySelector(faceSel);
      wrap?.classList.add('spin');
      let ticks = 0;
      const spin = setInterval(() => {
        if (face) face.textContent = 1 + Math.floor(Math.random() * 6);
        ticks += 1;
        if (ticks > 14) {
          clearInterval(spin);
          wrap?.classList.remove('spin');
          onLand();
        }
      }, 70);
    };

    const youWin = role === 'atk' ? won : role === 'def' ? (!won || !!battle.tie) : won;

    const updateCompare = () => {
      const el = root.querySelector('#mv-roll-compare');
      if (!el) return;
      el.className = 'mv-roll-compare';
      if (structure) {
        el.textContent = `${battle.aTotal} ${won ? '≥' : '<'} ${battle.target} — ${won ? 'breach!' : 'held'}`;
        const good = role === 'def' ? !won : won;
        el.classList.add(good ? 'ok' : 'fail');
        return;
      }
      if (battle.tie) {
        el.textContent = `${battle.aTotal} vs ${battle.dTotal} — tie, defender holds`;
        el.classList.add(role === 'def' ? 'ok' : 'fail');
        return;
      }
      el.textContent = `${battle.aTotal} vs ${battle.dTotal} — ${won ? 'attacker ahead' : 'defender ahead'}`;
      el.classList.add(youWin ? 'ok' : 'fail');
    };

    if (structure && battle.target != null) {
      const need = Math.max(0, battle.target - aSupport);
      const hint = root.querySelector('.mv-roll-col-target .mv-roll-hint');
      if (hint && need > 0) {
        hint.textContent = `With +${aSupport} support, attack d6 must be at least ${need} (≥ ${battle.target} total).`;
      } else if (hint && need === 0) {
        hint.textContent = `Any d6 roll with +${aSupport} support reaches ${battle.target}.`;
      }
    }

    const revealAttacker = () => {
      root.querySelector('#mv-d6-atk').textContent = battle.aDie;
      root.querySelector('#mv-atk-die').textContent = battle.aDie;
      root.querySelector('#mv-d6-asum').textContent = battle.aTotal;
      root.querySelector('#mv-d6-atk-track').innerHTML = d6Track(battle.aDie, battle.aDie);
      if (structure) updateCompare();
    };

    const revealDefender = () => {
      root.querySelector('#mv-d6-def-face').textContent = battle.dDie;
      root.querySelector('#mv-def-die').textContent = battle.dDie;
      root.querySelector('#mv-d6-dsum').textContent = battle.dTotal;
      root.querySelector('#mv-d6-def-track').innerHTML = d6Track(battle.dDie, battle.dDie);
      updateCompare();
    };

    const showVerdictAndDone = () => {
      updateCompare();
      verdict.className = `mv-roll-verdict ${won ? 'ok' : 'fail'}`;
      if (structure) {
        verdict.textContent = won ? 'Structure breaks!' : 'Assault repelled';
      } else if (battle.tie) verdict.textContent = 'Tie — defender holds';
      else if (role === 'def') verdict.textContent = won ? 'They break through!' : 'You hold the hex!';
      else verdict.textContent = won ? 'Attacker wins!' : 'Defender wins';
      if (needsAdvance && won && battle.atk === v) {
        actions.innerHTML = `<button type="button" class="btn" data-battle-advance="1">Advance onto the hex</button>
          <button type="button" class="btn ghost" data-battle-advance="0">Stay put</button>`;
        actions.querySelectorAll('[data-battle-advance]').forEach((btn) => {
          btn.onclick = () => {
            const advance = btn.dataset.battleAdvance === '1';
            closeBattleModal();
            const atkSeat = G.state.pendingBattle?.atk ?? viewerSeat();
            const r = E.apply(G.state, atkSeat, { t: 'battle_resolve', advance });
            if (!r.ok) toast(esc(r.error || 'Could not resolve.'));
            else if (E.afterBoardChange) E.afterBoardChange(G.state);
            onDone();
          };
        });
      } else {
        actions.innerHTML = `<button type="button" class="btn" id="mv-roll-done">Continue</button>`;
        root.querySelector('#mv-roll-done').onclick = () => {
          closeBattleModal();
          onDone();
        };
      }
    };

    const revealAll = () => {
      revealAttacker();
      if (!structure) revealDefender();
      startBtn.hidden = true;
      showVerdictAndDone();
    };

    startBtn.onclick = () => {
      startBtn.disabled = true;
      if (twoStepDef && phase === 0) {
        phase = 1;
        spinDie('#mv-d6-atk-wrap', '#mv-d6-atk', () => {
          revealAttacker();
          startBtn.disabled = false;
          startBtn.hidden = false;
          startBtn.textContent = '🎲 Roll your defense';
          phase = 2;
        });
        return;
      }
      if (twoStepDef && phase === 2) {
        startBtn.disabled = true;
        spinDie('#mv-d6-def-wrap', '#mv-d6-def-face', () => {
          revealDefender();
          revealAll();
        });
        return;
      }
      if (structure && role === 'def') {
        spinDie('#mv-d6-atk-wrap', '#mv-d6-atk', () => {
          revealAttacker();
          revealAll();
        });
        return;
      }
      root.querySelector('#mv-d6-atk-wrap')?.classList.add('spin');
      if (!structure) root.querySelector('#mv-d6-def-wrap')?.classList.add('spin');
      let ticks = 0;
      const spin = setInterval(() => {
        root.querySelector('#mv-d6-atk').textContent = 1 + Math.floor(Math.random() * 6);
        if (!structure) root.querySelector('#mv-d6-def-face').textContent = 1 + Math.floor(Math.random() * 6);
        ticks += 1;
        if (ticks > 14) {
          clearInterval(spin);
          root.querySelector('#mv-d6-atk-wrap')?.classList.remove('spin');
          root.querySelector('#mv-d6-def-wrap')?.classList.remove('spin');
          revealAll();
        }
      }, 70);
    };
  }

  function showAdvanceChoice(onDone) {
    const pb = G?.state?.pendingBattle;
    if (!pb || G.state.players[pb.atk]?.ai || ui.battleModal) return;
    const st = G.state;
    const atkN = esc(st.players[pb.atk]?.name || 'You');
    ui.battleModal = true;
    const root = document.getElementById('mv-modal-root');
    if (!root) return;
    root.innerHTML = `<div class="mv-battle-back" role="dialog" aria-modal="true">
      <div class="panel mv-battle-modal">
        <div class="mv-battle-modal-body">
          <h2 class="display">After victory</h2>
          <p>${atkN}, your warriors beat that hex. Advance or hold?</p>
        </div>
        <footer class="mv-battle-modal-foot">
          <div class="btn-row mv-roll-actions">
            <button type="button" class="btn" data-battle-advance="1">Advance</button>
            <button type="button" class="btn ghost" data-battle-advance="0">Stay</button>
          </div>
        </footer>
      </div>
    </div>`;
    root.querySelectorAll('[data-battle-advance]').forEach((btn) => {
      btn.onclick = () => {
        const advance = btn.dataset.battleAdvance === '1';
        closeBattleModal();
        const r = E.apply(G.state, pb.atk, { t: 'battle_resolve', advance });
        if (!r.ok) toast(esc(r.error || 'Could not resolve.'));
        else if (E.afterBoardChange) E.afterBoardChange(G.state);
        onDone();
      };
    });
  }

  function cardPlayEffectToast(card, seat, state, applyResult) {
    if (!card || !state) return;
    const p = state.players[seat];
    const eff = card.effect;
    const amt = card.amount || 1;
    if ((card.cost || 0) > 0 && eff !== 'gain_ap') {
      toast(`${card.name} · ${card.cost} AP spent · ${state.apLeft} left`);
    }
    if (eff === 'gain_ap') {
      toast(`+${amt} AP · ${state.apLeft} left now`);
      return;
    }
    if (eff === 'next_turn_ap') {
      toast(`+${amt} AP at your next Omen (${state.apLeft} AP now)`);
      return;
    }
    if (eff === 'gain_stock') {
      const w = R ? R.walletHtml(R.amounts(p), 14) : '+materials';
      toast(`Stock gained · ${w}`);
      return;
    }
    if (eff === 'supply_lore') {
      const w = R ? R.walletHtml(R.amounts(p), 14) : '';
      toast(`+${amt} supply${w ? ` · ${w}` : ''}`);
      return;
    }
    if (eff === 'draw' || eff === 'draw_common' || eff === 'draw_both') {
      const drew = applyResult?.drew;
      if (drew > 0) toast(`Drew ${drew} card${drew === 1 ? '' : 's'} to your hand`);
      else if ((card.cost || 0) > 0) { /* AP toast already shown */ }
      else toast('No draw — hand full or deck empty');
      return;
    }
    if (eff === 'hoard_gems') toast(`+${amt} gem${amt === 1 ? '' : 's'} on your Hoard`);
    else if (eff === 'structure_shield') toast(`+${amt} structure shield`);
    else if (eff === 'bless_forest') toast('Forest blessed');
    else if (eff === 'sparkle') toast('Meadow sparkled');
    else if (eff === 'muster_free') toast('Warrior mustered');
    else if (eff === 'place_ash') toast('Ash placed');
    else if (eff === 'kindle_ash') toast('Warrior kindled from Ash');
    else if (eff === 'riddle') toast(`+${amt} Riddle token${amt === 1 ? '' : 's'} · ${p.factionState?.riddles || 0} total`);
    else if (eff === 'battle_buff') toast('Next battle +1 to your roll');
    else if (eff === 'forest_buff') toast('+1 battle on that forest hex until your next turn');
    else if (eff === 'snare') toast('Warrior snared — no march next turn');
    else if (eff === 'glory_if_wild') toast('+1 Glory');
    else if (eff === 'glory_if_ash') toast('+1 Glory');
    else if (eff === 'glory_if_pass') toast('+1 Glory');
    else if (eff === 'burn_structure') toast('Structure destroyed');
    else if (eff === 'remove_warrior' || eff === 'arrow_shot' || eff === 'smash') toast('Enemy warrior removed');
    else if (eff === 'tentacle') toast('Tentacle spread');
    else if (eff === 'undertow') toast('Undertow resolved');
    else if (eff === 'glamour_swap') toast('Warriors swapped');
    else if (eff === 'gleam_n' || eff === 'march_wild_free') toast('Warrior moved');
    else if (eff === 'wing_gust') toast('Enemy pushed back');
    else if (eff === 'claim_pulse') toast('Border hex claimed');
    else toast(`${card.name} resolved`);
  }

  function act(a) {
    if (G.mode === 'online') {
      if (G.state.phase === 'over' || G.status !== 'active') return false;
      if (!isMyOnlineTurn()) {
        toast('Not your turn.');
        return false;
      }
      cancelAi();
      const seat = G.me;
      if (ONLINE_LOCAL_APPLY.has(a.t)) {
        const prevBattle = G.state.lastBattle;
        const r = E.apply(G.state, seat, a);
        if (!r.ok) {
          if (openBattleModalIfNeeded(prevBattle, r, () => {
            toast(esc(r.error || 'Battle lost.'));
            finishAct();
          })) {
            return false;
          }
          toast(esc(r.error || 'Not allowed.'));
          return false;
        }
        if (openBattleModalIfNeeded(prevBattle, r, () => afterBattleUiDone(() => {
          if (a.t === 'playCard') cardPlayEffectToast(C?.byId[a.cardId], seat, G.state, r);
          finishAct();
          Online.send(a);
        }))) {
          return true;
        }
        if (a.t === 'reinforce' && a.tileId != null) toast('Warrior placed — your Deeds phase begins.');
        else if (a.t === 'playCard') cardPlayEffectToast(C?.byId[a.cardId], seat, G.state, r);
        finishAct();
        Online.send(a);
        return true;
      }
      Online.send(a);
      clearActionTargets();
      render();
      return true;
    }
    const seat = activeTurnSeat();
    const pl = G.state.players[seat];
    if (G.state.phase === 'over' || !pl) return false;
    if (pl.ai) {
      scheduleAi();
      return false;
    }
    cancelAi();
    const prevBattle = G.state.lastBattle;
    const r = E.apply(G.state, seat, a);
    if (!r.ok) {
      if (openBattleModalIfNeeded(prevBattle, r, () => {
        toast(esc(r.error || 'Battle lost.'));
        finishAct();
      })) {
        return false;
      }
      toast(esc(r.error || 'Not allowed.'));
      return false;
    }
    if (openBattleModalIfNeeded(prevBattle, r, () => afterBattleUiDone(() => {
      if (a.t === 'playCard') cardPlayEffectToast(C?.byId[a.cardId], seat, G.state, r);
      finishAct();
    }))) {
      return true;
    }
    if (a.t === 'reinforce' && a.tileId != null) {
      toast('Warrior placed — your Deeds phase begins.');
    } else if (a.t === 'playCard') {
      cardPlayEffectToast(C?.byId[a.cardId], seat, G.state, r);
    } else if (a.t === 'march' && a.fromId != null && a.toId != null) {
      const c = E.marchApCost(G.state, seat, a.fromId, a.toId);
      toast(`Marched · ${c} AP spent · ${G.state.apLeft} left`);
    } else if (a.t === 'muster' && a.tileId != null) {
      const c = E.musterApCost(G.state, seat, a.tileId);
      toast(`Mustered · ${c} AP spent · ${G.state.apLeft} left`);
    } else if (a.t === 'gather_wood' || a.t === 'gather_stone' || a.t === 'gather_gold') {
      const got = E.previewGatherYield(G.state, seat, G.state.tiles[a.tileId], a.t);
      const bits = E.formatGatherYieldBrief(got);
      toast(`Gathered · ${bits || 'materials'} · 1 AP spent · ${G.state.apLeft} left`);
    }
    finishAct();
    return true;
  }

  function hexPixel(q, r) {
    const x = HEX_R * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r);
    const y = HEX_R * 1.5 * r;
    return { x, y };
  }

  function hexCorners(cx, cy, rad) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      pts.push(`${(cx + rad * Math.cos(ang)).toFixed(1)},${(cy + rad * Math.sin(ang)).toFixed(1)}`);
    }
    return pts.join(' ');
  }

  /** Slight per-seat inset so two rivals both show a full hex ring where they touch. */
  const TERRITORY_RING_INSET = [0.28, 0.4, 0.52, 0.64];

  function territoryRingRadius(seat) {
    const idx = ((seat % 4) + 4) % 4;
    return HEX_R - TERRITORY_RING_INSET[idx];
  }

  const DEFAULT_TURN_GUIDE = {
    summary: 'Vale cards at dawn. Fight for scoring ground, then bank your Ledger.',
    steps: [
      { key: 'omen', title: 'Dawn', lead: 'Powers refreshed; cards drawn.' },
      { key: 'act', title: 'On the map', lead: 'Spend 5 AP — Glory from contested fights, holdings, and people powers.' },
      { key: 'ledger', title: 'End turn', lead: 'Ledger pays for what you still hold; then play passes.' },
    ],
  };

  const TURN_GUIDE = {
    dragon: {
      summary: 'Burn rivals now; bank hoard gems on your Ledger.',
      steps: [
        { key: 'omen', title: 'Hoard gleam', lead: '+1 gem on each Hoard at dawn.' },
        { key: 'act', title: 'Burn & quarry', lead: 'Flame Sweep all adjacent structures; Peak Flight between mountains (2 AP).' },
        { key: 'ledger', title: 'End turn', lead: 'Bank hoard gems into Glory; rivals race your peaks.' },
      ],
    },
    unicorn: {
      summary: 'Bless and hold forest; crown a Herald for a burst.',
      steps: [
        { key: 'omen', title: 'Sanctum wake', lead: 'Draw Vale & Wayfarer cards.' },
        { key: 'act', title: 'Sanctums & gleam', lead: 'Sanctums bless their forest and neighbors; Bless still fills gaps; +1 Glory defending.' },
        { key: 'ledger', title: 'End turn', lead: '+1 if Herald stands on blessed forest you own (+2 Glory when each forest is blessed).' },
      ],
    },
    elf: {
      summary: 'Outposts pay escalating Glory when built; arrows and summit fights score now.',
      steps: [
        { key: 'act', title: 'Forest vigil (5 AP)', lead: 'Outposts: +N Glory when built (N = count on map after build); arrow shots; +2 summit fights.' },
        { key: 'ledger', title: 'End turn', lead: 'Bank your turn — Outposts no longer pay at end turn.' },
      ],
    },
    goblin: {
      summary: 'Swarm the map; Ledger pays for horde size, raids feed Wood and borders.',
      steps: [
        { key: 'omen', title: 'Warren churn', lead: 'Each Warren spawns a goblin on every adjacent empty land hex.' },
        { key: 'act', title: 'Mob & raid (5 AP)', lead: 'Wild Warrens pay Glory (+1, +1 more from 3rd); plains Warrens count but no Glory; muster, mob shift, raid.' },
        { key: 'ledger', title: 'End turn', lead: '+1 Glory per 7 warriors on the map.' },
      ],
    },
    phoenix: {
      summary: 'Ash on the map pays everyone — race to kindle and pair embers.',
      steps: [
        { key: 'omen', title: 'Ember breath', lead: 'Draw cards.' },
        { key: 'act', title: 'Ash & flame', lead: 'Kindle, prospect ash, raise pyres.' },
        { key: 'ledger', title: 'End turn', lead: '+1 per pair of fallen Ash from your warriors.' },
      ],
    },
    griffin: {
      summary: 'Hold lone summits for +2 each Ledger; contest every peak.',
      steps: [
        { key: 'omen', title: 'Thermals', lead: 'Warriors on summits gain +1 AP this turn.' },
        { key: 'act', title: 'Soar & strike', lead: 'Soar to peaks and fight for high ground.' },
        { key: 'ledger', title: 'End turn', lead: '+2 per summit you occupy.' },
      ],
    },
    kraken: {
      summary: 'Spread tentacles for Ledger; Undertow scores instantly.',
      steps: [
        { key: 'omen', title: 'Undertow', lead: 'Tide gifts at dawn.' },
        { key: 'act', title: 'Tentacle web', lead: 'Mark water; Undertow (+1) on shore rivals.' },
        { key: 'ledger', title: 'End turn', lead: '+1 per water hex with your tentacle.' },
      ],
    },
    fairy: {
      summary: 'Paint the map wide; Ledger pays realm size (Sparkles are for gold, not Glory).',
      steps: [
        { key: 'act', title: 'Glamour & sparkle', lead: 'Sparkle plains you own; swap to steal ground.' },
        { key: 'ledger', title: 'End turn', lead: '+1 per 8 hexes you own.' },
      ],
    },
    troll: {
      summary: 'Own passes for steady Ledger; smash and breach for bursts.',
      steps: [
        { key: 'omen', title: 'Bulwark ready', lead: 'Free Smash charged.' },
        { key: 'act', title: 'Smash & quarry (5 AP)', lead: 'Smash, bulwark, breach structures (+1).' },
        { key: 'ledger', title: 'End turn', lead: '+2 per mountain pass you own.' },
      ],
    },
    sphinx: {
      summary: 'Riddles and obelisk fights now; Obelisks pay each Ledger.',
      steps: [
        { key: 'omen', title: 'Whisper', lead: 'May gain supply from dreams.' },
        { key: 'act', title: 'Riddle & march', lead: 'Hunt hoards; cash 5 riddles for +3 Glory.' },
        { key: 'ledger', title: 'End turn', lead: '+1 per Obelisk; cash 5 riddles for +3 anytime.' },
      ],
    },
  };

  function ledgerStepNote(seat, s) {
    const fid = s.players[seat]?.factionId;
    const fac = F.byId[fid];
    const tgt = E.gloryTarget(seat, s);
    const pending = E.ledgerGloryGain ? E.ledgerGloryGain(s, seat) : 0;
    const hoard = fid === 'dragon' && E.hoardGemsReady ? E.hoardGemsReady(s, seat) : 0;
    const ledgerHint = pending + hoard > 0
      ? `Ledger ready: about +${pending + hoard} Glory if you end now.`
      : 'End turn to tally your Ledger and pass play.';
    if (!fac?.scoring) return ledgerHint;
    const rest = fac.scoring.split('. ').slice(1).join('. ') || fac.scoring;
    return `Goal: ${tgt} Glory — ${rest} ${ledgerHint}`;
  }

  function turnLaneSteps(seat, s) {
    const fid = s.players[seat]?.factionId;
    const guide = TURN_GUIDE[fid] || DEFAULT_TURN_GUIDE;
    const omen = E.refreshLines(s, seat).join(' · ');
    const ledger = ledgerStepNote(seat, s);
    const n = guide.steps.length;
    return guide.steps.map((st, i) => {
      let state = 'next';
      if (n === 2) state = i === 0 ? 'current' : 'next';
      else if (n === 1) state = 'current';
      else state = i === 0 ? 'done' : i === 1 ? 'current' : 'next';
      let detail = '';
      if (st.key === 'omen') detail = omen;
      else if (st.key === 'ledger') detail = ledger;
      else detail = st.detail || '';
      return { ...st, state, detail, n: i + 1 };
    });
  }

  function turnBoardHtml(seat, s, { blurbHtml, handSeat }) {
    const hand = handSeat == null ? seat : handSeat;
    const p = s.players[seat];
    const fac = F.byId[p?.factionId];
    const guide = TURN_GUIDE[p?.factionId] || DEFAULT_TURN_GUIDE;
    const omen = E.refreshLines(s, seat).join(' · ');
    const max = s.apMax || s.apLeft || 5;
    const apChips = Array.from({ length: max }, (_, i) =>
      `<span class="mv-ap-chip${i < s.apLeft ? ' left' : ' spent'}"></span>`).join('');
    const steps = turnLaneSteps(seat, s);
    const laneN = steps.length;
    const laneItems = [];
    steps.forEach((st, i) => {
      if (i > 0) laneItems.push('<li class="mv-turn-join" aria-hidden="true"></li>');
      laneItems.push(`<li class="mv-turn-step ${st.state}"${st.state === 'current' ? ' aria-current="step"' : ''}>
          <span class="mv-turn-peg" aria-hidden="true">${st.n}</span>
          <div class="mv-turn-step-body">
            <h3>${esc(st.title)}</h3>
            <p class="mv-turn-step-lead">${esc(st.lead)}</p>
            ${st.state === 'current' ? `<div class="mv-ap-tray" aria-label="${s.apLeft} of ${max} action points left">
              ${apChips}<span class="mv-ap-count"><b>${s.apLeft}</b> / ${max} AP</span>
            </div>` : ''}
            ${st.detail ? `<p class="mv-turn-step-detail">${esc(st.detail)}</p>` : ''}
          </div>
        </li>`);
    });

    return `<section class="mv-turn-board panel" aria-labelledby="mv-turn-board-title">
      <header class="mv-turn-board-head">
        <div>
          <p class="mv-turn-board-kicker">Round ${s.turn}</p>
          <h2 id="mv-turn-board-title" class="display">${fac?.icon || ''} Your turn — ${esc(fac?.name || p?.name || '')}</h2>
        </div>
        <p class="mv-turn-board-summary">${esc(guide.summary)}${steps.some((x) => x.key === 'omen') ? '' : omen ? ` <span class="mv-omen-inline">(${esc(omen)})</span>` : ''}</p>
      </header>
      <ol class="mv-turn-lane mv-turn-lane--${laneN}" aria-label="Turn guide">${laneItems.join('')}</ol>
      <div class="mv-turn-now blurb">${blurbHtml}</div>
      ${terrainKeyHtml()}
      ${ownershipKeyHtml(hand, s)}
      ${valeHandHtml(hand, s)}
    </section>`;
  }

  function ownershipKeyHtml(seat, state) {
    const yours = F.byId[state.players[seat]?.factionId];
    const rivals = state.players
      .map((pl, i) => ({ pl, i, fac: F.byId[pl.factionId] }))
      .filter((x) => x.i !== seat && x.fac);
    return `<div class="mv-ownership-key" aria-label="Who owns map tiles">
      <span class="mv-own-legend-label">Territory</span>
      <span class="mv-own-chip neutral" title="Dashed border — no owner">Neutral</span>
      ${yours ? `<span class="mv-own-chip mine" style="--own:${yours.color}" title="Thick border in your people’s color">Yours</span>` : ''}
      ${rivals.map(({ pl, fac }) =>
        `<span class="mv-own-chip rival" style="--own:${fac.color}" title="${esc(pl.name)}">${esc(pl.name)}</span>`).join('')}
    </div>`;
  }

  function terrainKeyHtml() {
    return `<div class="mv-terrain-key">${E.TERRAINS.map((t) => {
      const r = E.TERRAIN_RULES[t];
      let note = '';
      if (t === 'water') note = ' · no march';
      else if (r.marchExtra) note = ` · +${r.marchExtra} AP`;
      return `<span title="${esc(r.note)}">${esc(r.label)}${note}</span>`;
    }).join('')}</div>`;
  }

  function terrainFill(t) {
    const m = {
      plains: '#bdd87a',
      forest: '#3a7a48',
      mountain: '#9a9aa8',
      water: '#4a9fd4',
      wild: '#7a6a52',
    };
    return m[t] || '#8a8a8a';
  }

  const MR = () => window.MythvaleRules;

  function sharedRulesHtml() {
    const book = MR()?.RULEBOOK || [];
    return book.map((ch) => `<section class="mv-rules-chapter">
        <h2 class="mv-rules-chapter-title">${esc(ch.title)}</h2>
        ${(ch.sections || []).map((s) => `<section class="mv-rules-section"><h4>${esc(s.title)}</h4><p>${esc(s.body)}</p></section>`).join('')}
      </section>`).join('');
  }

  function factionRulebookHtml(fac) {
    if (!fac) return '';
    const ref = MR()?.FACTION_REFERENCE?.[fac.id];
    if (!ref) return factionRulesDetailHtml(fac, { gloryTarget: E.GLORY_WIN });
    const pow = (ref.powers || []).map((p) => `<li>${esc(p)}</li>`).join('');
    return `<article class="mv-rules-block mv-rules-ref" style="--fc:${fac.color}">
      <p class="mv-rules-lead">${fac.icon} <b>${esc(fac.name)}</b> — ${esc(ref.opening || fac.tagline)}</p>
      <dl class="mv-rules-dl">
        <dt>Win at</dt><dd><b>${E.GLORY_WIN} Glory</b> (same goal for all peoples).</dd>
        <dt>Structure</dt><dd>${esc(ref.structure)}</dd>
        <dt>Dawn (Omen)</dt><dd>${esc(ref.dawn)}</dd>
        <dt>Ledger (end turn)</dt><dd>${esc(ref.ledger)}</dd>
        <dt>Instant Glory</dt><dd>${esc(ref.instant)}</dd>
        <dt>Powers & tricks</dt><dd><ul class="mv-rules-ul">${pow}</ul></dd>
        <dt>Gathering</dt><dd>${esc(ref.gather)}</dd>
        <dt>Opening</dt><dd>${esc(ref.start)}</dd>
      </dl>
    </article>`;
  }

  function factionRulesDetailHtml(fac, opts = {}) {
    if (!fac) return '';
    const tgt = opts.gloryTarget != null ? opts.gloryTarget : E.GLORY_WIN;
    const now = opts.gloryNow;
    const extra = opts.extra || '';
    const buildLine = E.buildCostForFaction(fac.id) ? buildCostCue(fac.id) : '';
    return `<div class="mv-rules-block" style="--fc:${fac.color}">
      <p class="mv-rules-lead">${fac.icon} <b>${esc(fac.name)}</b> — ${esc(fac.tagline)}</p>
      <dl class="mv-rules-dl">
        <dt>Goal</dt><dd>Reach <b>${tgt} Glory</b> before anyone else.</dd>
        <dt>Each turn</dt><dd>${esc(fac.turn)}</dd>
        ${buildLine ? `<dt>Build</dt><dd>${esc(buildLine)}</dd>` : ''}
        <dt>How you score</dt><dd>${esc(fac.scoring)}</dd>
        <dt>Only your people</dt><dd><ul class="mv-rules-ul">${fac.unique.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></dd>
      </dl>
      ${now != null ? `<p class="mv-glory-now"><b>Glory now:</b> ${now} / ${tgt}</p>` : ''}
      ${extra}
    </div>`;
  }

  function chronicleListHtml(s, limit = 24) {
    return `<ul>${(s.log || []).slice(-limit).reverse().map((l) => {
      const who = s.players[l.seat];
      return `<li>${esc(who?.name || '?')}: ${esc(l.msg)}</li>`;
    }).join('') || '<li class="hint">No events yet.</li>'}</ul>`;
  }

  function recapModalHtml() {
    if (!ui.recapOpen || !G?.state) return '';
    const s = G.state;
    const battle = s.lastBattle
      ? (() => {
        const b = s.lastBattle;
        return `<p class="hint">${battleRecapLine(b)}</p>`;
      })()
      : '';
    return `<div class="mv-modal-overlay" data-close-recap>
      <div class="mv-modal panel mv-recap-modal" role="dialog" aria-modal="true" aria-labelledby="mv-recap-title">
        <div class="mv-modal-head">
          <h2 id="mv-recap-title" class="display">Match recap</h2>
          <button type="button" class="btn sm ghost" data-close-recap>Close</button>
        </div>
        <div class="mv-modal-body mv-modal-body-one">
          ${battle}
          <div class="log-box"><b>Chronicle</b>${chronicleListHtml(s)}</div>
        </div>
      </div>
    </div>`;
  }

  function rulesModalHtml(seat) {
    if (!ui.rulesOpen) return '';
    const p = G.state.players[seat];
    const fac = F.byId[p.factionId];
    return `<div class="mv-modal-overlay" data-close-rules>
      <div class="mv-modal panel" role="dialog" aria-modal="true" aria-labelledby="mv-rules-title">
        <header class="mv-modal-head">
          <h2 id="mv-rules-title" class="display">Your people — ${esc(fac?.name || '')}</h2>
          <button type="button" class="btn sm ghost" data-close-rules>Close</button>
        </header>
        <div class="mv-modal-body mv-modal-body-one">
          ${factionRulesDetailHtml(fac, { gloryNow: p.glory, gloryTarget: E.gloryTarget(seat, G.state), extra: p.factionId === 'sphinx' ? `<p class="hint">Riddle tokens: ${p.factionState.riddles || 0}</p>` : '' })}
          <p class="hint"><button type="button" class="btn sm ghost" data-game-rules-open="${GAME_ID}">Open full rules (all peoples)</button></p>
        </div>
      </div>
    </div>`;
  }

  function allPeoplesRulesHtml() {
    return F.FACTIONS.map((fac) => factionRulebookHtml(fac)).join('');
  }

  function openFullRulesModal() {
    const GR = window.AhrensGameRules;
    if (!GR) return;
    GR.openPanel({
      gameId: GAME_ID,
      title: 'How to play Mythvale',
      bodyHtml: `<div class="agr-rules-body mv-rules-doc">
        <p class="mv-rules-intro">Claim the shared map, spend 5 action points each turn, and race to <b>25 Glory</b>. Use the chapters below for core gameplay; scroll to the bottom for a full reference on each people’s structures, Ledger, and powers.</p>
        ${sharedRulesHtml()}
        <div class="mv-rules-all-factions">
          <h2 class="mv-rules-chapter-title">The ten peoples (detailed)</h2>
          <p class="mv-rules-intro hint">In-game sidebar summaries stay short — this section is the complete reference.</p>
          <div class="mv-rules-faction-grid">${allPeoplesRulesHtml()}</div>
        </div></div>`,
      footHtml: G ? '' : `<a class="btn big" href="${esc(playUrl())}">▶ Start a match</a>`,
    });
  }

  function pieceMarkup(tile, state, cx, cy, selected = false) {
    if (!tile.piece) return '';
    const p = tile.piece;
    const pl = state.players[p.seat];
    const fid = pl?.factionId;
    if (!fid) return '';
    const sz = p.kind === 'structure' ? HEX_R * 1.5 : HEX_R * 1.32;
    const x = (cx - sz / 2).toFixed(1);
    const y = (cy - sz / 2 + 2).toFixed(1);
    const sw = sz.toFixed(1);
    if (p.kind === 'warrior' || p.kind === 'herald') {
      if (!P || !fid) {
        const sym = F.byId[fid]?.icon || '⚔';
        return `<text class="mv-piece" x="${cx}" y="${cy + 5}" text-anchor="middle">${sym}</text>`;
      }
      const href = P.warriorUrl(fid);
      const crown = p.kind === 'herald'
        ? `<circle class="mv-herald-ring" cx="${cx}" cy="${cy}" r="${(HEX_R * 0.55).toFixed(1)}" fill="none" stroke="#fff8e8" stroke-width="2.5"/>`
        : '';
      const selCls = selected ? ' is-selected' : '';
      return `${crown}<image class="mv-piece-img${p.kind === 'herald' ? ' herald' : ''}${selCls}" href="${href}" xlink:href="${href}" x="${x}" y="${y}" width="${sw}" height="${sw}"/>`;
    }
    if (p.kind === 'structure') {
      if (!P || !fid) return `<text class="mv-piece" x="${cx}" y="${cy + 5}" text-anchor="middle">🏛</text>`;
      const href = P.structureUrl(fid);
      let gems = '';
      if (p.subtype === 'hoard' && p.gems) {
        const gemY = (cy + 2).toFixed(1);
        gems = `<text class="mv-gem-count" x="${cx}" y="${gemY}" text-anchor="middle" dominant-baseline="central">${p.gems}</text>`;
      }
      const sh = p.shield ? `<text class="mv-shield-count" x="${cx + 10}" y="${cy - 12}" text-anchor="middle">+${p.shield}</text>` : '';
      return `<image class="mv-piece-img structure" href="${href}" xlink:href="${href}" x="${x}" y="${y}" width="${sw}" height="${sw}"/>${gems}${sh}`;
    }
    return '';
  }

  function ashOverlayMarkup(tile, cx, cy) {
    if (!tile.markers?.ash) return '';
    const inner = HEX_R - 1;
    const sz = inner * 2.05;
    const x = (cx - sz / 2).toFixed(1);
    const y = (cy - sz / 2).toFixed(1);
    const sw = sz.toFixed(1);
    const clipId = `mv-ash-clip-${tile.id}`;
    const pts = hexCorners(cx, cy, inner);
    const href = ART.ashHex;
    return `<defs><clipPath id="${clipId}"><polygon points="${pts}"/></clipPath></defs>`
      + `<image class="mv-ash-overlay" href="${href}" xlink:href="${href}" x="${x}" y="${y}" width="${sw}" height="${sw}" clip-path="url(#${clipId})"/>`;
  }

  function markerText(tile) {
    const bits = [];
    if (tile.markers.blessing) bits.push('✦');
    if (tile.markers.sparkle) bits.push('✨');
    if (tile.markers.tentacle) bits.push('〜');
    if (tile.summit) bits.push('▲');
    if (tile.markers.pass) bits.push('⛰');
    return bits.join('');
  }

  function legalPlay(state, seat, cardId, fields) {
    return E.legal(state, seat, { t: 'playCard', cardId, ...fields });
  }

  function cardPlayHighlights(state, seat, hl) {
    if (ui.tool !== 'playCard' || !ui.cardId || !C) return;
    const card = C.byId[ui.cardId];
    if (!card) return;
    const cid = ui.cardId;
    const singleTile = [
      'own_structure', 'own_forest', 'own_empty_adj_warrior', 'own_empty', 'own_ash', 'own_plains',
      'own_forest_warrior', 'own_warrior', 'enemy_warrior', 'mountain_enemy', 'enemy_warrior_wild', 'water_empty',
    ];
    if (singleTile.includes(card.target)) {
      state.tiles.forEach((t) => {
        if (legalPlay(state, seat, cid, { tileId: t.id })) hl.add(t.id);
      });
      return;
    }
    if (card.target === 'adj_enemy_structure') {
      if (ui.fromId == null) {
        state.tiles.forEach((t) => {
          if (t.piece && t.piece.seat === seat && t.piece.kind === 'warrior') {
            const hits = E.neighbors(t).some((n) => {
              const nt = E.tileAt(state, n.q, n.r);
              return nt && legalPlay(state, seat, cid, { fromId: t.id, tileId: nt.id });
            });
            if (hits) hl.add(t.id);
          }
        });
      } else {
        hl.add(ui.fromId);
        const from = state.tiles[ui.fromId];
        if (from) {
          E.neighbors(from).forEach((n) => {
            const t = E.tileAt(state, n.q, n.r);
            if (t && legalPlay(state, seat, cid, { fromId: ui.fromId, tileId: t.id })) hl.add(t.id);
          });
        }
      }
      return;
    }
    if (card.target === 'adj_enemy_warrior') {
      if (ui.fromId == null) {
        state.tiles.forEach((t) => {
          if (t.piece && t.piece.seat === seat && t.piece.kind === 'warrior') {
            const hits = E.neighbors(t).some((n) => {
              const nt = E.tileAt(state, n.q, n.r);
              return nt && legalPlay(state, seat, cid, { fromId: t.id, tileId: nt.id });
            });
            if (hits) hl.add(t.id);
          }
        });
      } else {
        hl.add(ui.fromId);
        const from = state.tiles[ui.fromId];
        if (from) {
          E.neighbors(from).forEach((n) => {
            const t = E.tileAt(state, n.q, n.r);
            if (t && legalPlay(state, seat, cid, { fromId: ui.fromId, tileId: t.id })) hl.add(t.id);
          });
        }
      }
      return;
    }
  const twoHex = ['gleam_two', 'march_wild', 'undertow', 'smash'];
  if (twoHex.includes(card.target)) {
    if (ui.fromId == null) {
      state.tiles.forEach((t) => {
        if (t.piece && t.piece.seat === seat && t.piece.kind === 'warrior') {
          const ok = state.tiles.some((dest) => dest.id !== t.id && legalPlay(state, seat, cid, { fromId: t.id, toId: dest.id }));
          if (ok) hl.add(t.id);
        }
      });
    } else {
      hl.add(ui.fromId);
      state.tiles.forEach((t) => {
        if (legalPlay(state, seat, cid, { fromId: ui.fromId, toId: t.id })) hl.add(t.id);
      });
    }
    return;
  }
  if (card.target === 'arrow_two') {
    if (ui.fromId == null) {
      state.tiles.forEach((t) => {
        if (t.piece && t.piece.seat === seat && t.piece.kind === 'warrior') {
          const ok = state.tiles.some((dest) => E.axialDist(t, dest) === 2 && legalPlay(state, seat, cid, { fromId: t.id, toId: dest.id }));
          if (ok) hl.add(t.id);
        }
      });
    } else {
      hl.add(ui.fromId);
      const from = state.tiles[ui.fromId];
      state.tiles.forEach((t) => {
        if (from && E.axialDist(from, t) === 2 && legalPlay(state, seat, cid, { fromId: ui.fromId, toId: t.id })) hl.add(t.id);
      });
    }
    return;
  }
  if (card.target === 'glamour_swap') {
    state.tiles.forEach((t) => {
      if (!t.piece || t.piece.kind !== 'warrior') return;
      if (ui.swapA == null) hl.add(t.id);
      else if (t.id !== ui.swapA && legalPlay(state, seat, cid, { aId: ui.swapA, bId: t.id })) hl.add(t.id);
    });
    if (ui.swapA != null) hl.add(ui.swapA);
  }
  }

  function tileHighlights(state, seat) {
    const hl = new Set();
    if (state.subPhase === 'reinforce' && state.reinforceSeat === seat) {
      state.tiles.forEach((t) => {
        if (E.legalReinforcePlacement(state, seat, t.id)) hl.add(t.id);
      });
      return hl;
    }
    const sel = ui.fromId;
    if (ui.tool === 'playCard') {
      cardPlayHighlights(state, seat, hl);
      return hl;
    }
    const battleFrom = sel != null && ui.tool === 'battle';
    if (battleFrom) {
      hl.add(sel);
      const from = state.tiles[sel];
      if (from) {
        E.neighbors(from).forEach((n) => {
          const t = E.tileAt(state, n.q, n.r);
          if (t && E.canBattleTo(state, seat, sel, t.id)) hl.add(t.id);
        });
      }
    }
    const marchFrom = sel != null && ui.tool === 'march';
    if (marchFrom) {
      hl.add(sel);
      const from = state.tiles[sel];
      if (from) {
        E.neighbors(from).forEach((n) => {
          const t = E.tileAt(state, n.q, n.r);
          if (t && E.legal(state, seat, { t: 'march', fromId: sel, toId: t.id })) hl.add(t.id);
        });
      }
    }
    if (ui.tool === 'muster') {
      state.tiles.forEach((t) => {
        if (E.legalMusterPlacement(state, seat, t.id)) hl.add(t.id);
      });
    }
    if (ui.tool === 'build') {
      state.tiles.forEach((t) => {
        if (E.legalBuildPlacement(state, seat, t.id)) hl.add(t.id);
      });
    }
    if (['gather_wood', 'gather_stone', 'gather_gold'].includes(ui.tool)) {
      state.tiles.forEach((t) => {
        if (E.legal(state, seat, { t: ui.tool, tileId: t.id })) hl.add(t.id);
      });
    }
    if (ui.tool === 'crown_herald') {
      state.tiles.forEach((t) => {
        if (E.legal(state, seat, { t: 'crown_herald', tileId: t.id })) hl.add(t.id);
      });
    }
    const tileSpecials = ['bless_grove', 'sparkle', 'tentacle', 'kindle', 'bulwark', 'raid'];
    if (tileSpecials.includes(ui.tool)) {
      state.tiles.forEach((t) => {
        if (E.legal(state, seat, { t: ui.tool, tileId: t.id })) hl.add(t.id);
      });
    }
    const pickTo = ['soar', 'pixie_lift', 'gleam_rush', 'undertow'];
    if (pickTo.includes(ui.tool) && ui.fromId != null) {
      const from = state.tiles[ui.fromId];
      state.tiles.forEach((t) => {
        if (ui.tool === 'gleam_rush' && E.gleamPathExists(state, seat, ui.fromId, t.id, E.unicornGleamMaxSteps)) hl.add(t.id);
        if (ui.tool === 'soar' && E.legal(state, seat, { t: 'soar', fromId: ui.fromId, toId: t.id })) hl.add(t.id);
        if (ui.tool === 'pixie_lift' && E.legal(state, seat, { t: 'pixie_lift', fromId: ui.fromId, toId: t.id })) hl.add(t.id);
        if (ui.tool === 'undertow' && E.legal(state, seat, { t: 'undertow', fromId: ui.fromId, toId: t.id })) hl.add(t.id);
      });
      if (from) hl.add(from.id);
    }
    if (ui.tool === 'glamour_swap') {
      state.tiles.forEach((t) => {
        if (!t.piece || t.piece.kind !== 'warrior') return;
        if (ui.swapA == null) hl.add(t.id);
        else if (t.id !== ui.swapA && E.legal(state, seat, { t: 'glamour_swap', aId: ui.swapA, bId: t.id })) hl.add(t.id);
      });
      if (ui.swapA != null) hl.add(ui.swapA);
    }
    if (ui.tool === 'mob_shift' && ui.fromId != null) hl.add(ui.fromId);
    if (ui.tool === 'flame_sweep') {
      state.tiles.forEach((t) => {
        if (E.legal(state, seat, { t: 'flame_sweep', fromId: t.id })) hl.add(t.id);
      });
    }
    const pickPeakFlight = ['peak_flight'];
    if (pickPeakFlight.includes(ui.tool) && ui.fromId != null) {
      const from = state.tiles[ui.fromId];
      state.tiles.forEach((t) => {
        if (t.terrain === 'mountain' && E.legal(state, seat, { t: 'peak_flight', fromId: ui.fromId, toId: t.id })) hl.add(t.id);
      });
      if (from) hl.add(from.id);
    }
    if (ui.tool === 'smash' && sel != null) {
      E.neighbors(state.tiles[sel]).forEach((n) => {
        const t = E.tileAt(state, n.q, n.r);
        if (t && E.legal(state, seat, { t: 'smash', fromId: sel, toId: t.id })) hl.add(t.id);
      });
    }
    if (ui.tool === 'arrow_shot' && sel != null) {
      hl.add(sel);
      const from = state.tiles[sel];
      state.tiles.forEach((t) => {
        if (from && E.axialDist(from, t) === 2 && E.legal(state, seat, { t: 'arrow_shot', fromId: sel, toId: t.id })) hl.add(t.id);
      });
    }
    return hl;
  }

  function warriorCanArrowShot(state, seat, fromTileId) {
    const from = state.tiles[fromTileId];
    if (!from?.piece || from.piece.seat !== seat || from.piece.kind !== 'warrior') return false;
    return state.tiles.some(
      (dest) => dest.id !== fromTileId
        && E.axialDist(from, dest) === 2
        && E.legal(state, seat, { t: 'arrow_shot', fromId: fromTileId, toId: dest.id }),
    );
  }

  function warriorPickHighlights(state, seat) {
    const s = new Set();
    if (ui.fromId != null) return s;
    if (ui.tool === 'march') {
      state.tiles.forEach((t) => {
        if (!t.piece || !E.isMover(t.piece) || t.piece.seat !== seat) return;
        const can = state.tiles.some(
          (dest) => dest.id !== t.id && E.legal(state, seat, { t: 'march', fromId: t.id, toId: dest.id }),
        );
        if (can) s.add(t.id);
      });
    } else if (ui.tool === 'flame_sweep') {
      state.tiles.forEach((t) => {
        if (E.legal(state, seat, { t: 'flame_sweep', fromId: t.id })) s.add(t.id);
      });
    } else if (ui.tool === 'peak_flight') {
      state.tiles.forEach((t) => {
        if (t.piece?.kind === 'warrior' && t.piece.seat === seat && t.terrain === 'mountain') s.add(t.id);
      });
    } else if (ui.tool === 'battle') {
      state.tiles.forEach((t) => {
        if (!t.piece || !E.isMover(t.piece) || t.piece.seat !== seat) return;
        const can = E.neighbors(t).some((n) => {
          const dest = E.tileAt(state, n.q, n.r);
          return dest && E.legal(state, seat, { t: 'battle', fromId: t.id, toId: dest.id });
        });
        if (can) s.add(t.id);
      });
    } else if (ui.tool === 'arrow_shot') {
      state.tiles.forEach((t) => {
        if (warriorCanArrowShot(state, seat, t.id)) s.add(t.id);
      });
    }
    return s;
  }

  const GATHER_TOOLS = new Set(['gather_wood', 'gather_stone', 'gather_gold']);

  function targetOverlayKind(tool) {
    if (GATHER_TOOLS.has(tool)) return 'muster';
    if (tool === 'muster') return 'muster';
    if (tool === 'battle') return 'battle';
    if (tool === 'build') return 'build';
    if (tool === 'playCard') return 'card';
    return 'action';
  }

  function gatherYieldScore(s, seat, tile, gatherType) {
    const y = E.previewGatherYield(s, seat, tile, gatherType);
    if (!y) return 0;
    return (y.wood || 0) + (y.stone || 0) + (y.gold || 0);
  }

  function pickGatherTile(s, seat, tiles, gatherType) {
    if (!tiles.length) return null;
    return tiles.reduce((best, t) => {
      if (!best) return t;
      const sb = gatherYieldScore(s, seat, best, gatherType);
      const st = gatherYieldScore(s, seat, t, gatherType);
      if (st !== sb) return st > sb ? t : best;
      return t.id < best.id ? t : best;
    });
  }

  function activateGatherTool(gatherType) {
    const seat = activeTurnSeat();
    const s = G.state;
    const pl = s.players[seat];
    if (s.phase === 'over' || !pl || pl.ai) return;
    if (!E.anyLegalGather(s, seat, gatherType)) {
      toast('No gather sites left — march warriors onto new hexes or end turn.');
      return;
    }
    if (ui.tool === gatherType) {
      resetMapTool();
    } else {
      ui.tool = gatherType;
      ui.fromId = null;
      ui.swapA = null;
      ui.cardId = null;
      ui.scrollToMap = true;
    }
    render();
  }

  function mapActionCue(seat, s, hl, warriorPickHl) {
    if (s.phase === 'over' || !hl) return '';
    if (s.subPhase === 'reinforce' && s.reinforceSeat === seat) {
      const n = hl.size;
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot muster"></span><b>Return to the field</b> — tap a highlighted empty hex to place a warrior (free), then your Deeds phase.</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot"></span>No legal hex to return — contest territory with structures or cards.</p>';
    }
    if (!ui.tool) {
      return '<p class="mv-map-cue"><span class="mv-cue-dot"></span>Choose an action above the map — <b>March</b>, <b>Battle</b>, <b>Muster</b>, build/gather, or a people power — or play a Vale card.</p>';
    }
    const n = hl.size;
    const t = ui.tool;
    if (t === 'playCard') {
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot card"></span>Tap a <b>glowing hex</b> for this card (${n} choice${n === 1 ? '' : 's'}).</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot card"></span>No valid hex for this card right now.</p>';
    }
    if (t === 'march') {
      if (ui.fromId != null) {
        const dest = Math.max(0, n - 1);
        let apNote = '';
        if (dest > 0 && hl && hl.size) {
          const costs = [...hl].filter((id) => id !== ui.fromId).map((id) => E.marchApCost(s, seat, ui.fromId, id));
          if (costs.length) {
            const min = Math.min(...costs);
            const max = Math.max(...costs);
            apNote = min === max ? ` · <b>${min} AP</b> each` : ` · <b>${min}–${max} AP</b> (wild/mountain costs more)`;
          }
        }
        return dest
          ? `<p class="mv-map-cue"><span class="mv-cue-dot march"></span>Tap a <b>yellow dashed</b> hex to march (${dest} destination${dest === 1 ? '' : 's'})${apNote}.</p>`
          : '<p class="mv-map-cue warn"><span class="mv-cue-dot march"></span>No march from this warrior — pick another or tap it again to deselect (need enough AP; wild/mountain = 2 AP).</p>';
      }
      const w = warriorPickHl ? warriorPickHl.size : 0;
      return w
        ? `<p class="mv-map-cue"><span class="mv-cue-dot march-pick"></span>Tap a <b>purple ring</b> — your warrior${w === 1 ? '' : ` (${w})`} — then a <b>yellow dashed</b> destination.</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot march-pick"></span>No warriors can march — need AP or a legal step.</p>';
    }
    if (t === 'muster') {
      let apNote = '';
      const apLeft = s.apLeft ?? 0;
      if (n > 0 && hl && hl.size) {
        const costs = [...hl].map((id) => E.musterApCost(s, seat, id));
        const affordable = costs.filter((c) => c <= apLeft).length;
        if (costs.length) {
          const min = Math.min(...costs);
          const max = Math.max(...costs);
          apNote = min === max ? ` · <b>${min} AP</b> each` : ` · <b>${min}–${max} AP</b> (wild/mountain = 3 AP)`;
          if (affordable < n) apNote += ` · <b>${affordable}</b> affordable now (${apLeft} AP left)`;
        }
      }
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot muster"></span>Tap a <b>purple ring</b> — every legal muster hex (${n})${apNote}.</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot muster"></span>No muster sites — march a warrior onto owned ground beside an empty hex.</p>';
    }
    if (t === 'battle') {
      if (ui.fromId != null) {
        const dest = Math.max(0, n - 1);
        return dest
          ? `<p class="mv-map-cue"><span class="mv-cue-dot battle"></span>Tap a <b>red dashed</b> hex to battle (1 AP, ${dest} target${dest === 1 ? '' : 's'}).</p>`
          : '<p class="mv-map-cue warn"><span class="mv-cue-dot battle"></span>No foe beside this warrior — tap it again to deselect.</p>';
      }
      const w = warriorPickHl ? warriorPickHl.size : 0;
      return w
        ? `<p class="mv-map-cue"><span class="mv-cue-dot march-pick"></span>Tap a <b>purple ring</b> — warrior${w === 1 ? '' : ` (${w})`} that can fight — then a <b>red dashed</b> target.</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot march-pick"></span>No legal battle — need 1 AP and a foe beside a warrior.</p>';
    }
    if (t === 'build') {
      const bc = buildCostCue(s.players[seat]?.factionId);
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot build"></span>Tap an <b>amber ring</b> — valid terrain for your people (${n}) — <span class="muted">${esc(bc)} to place</span>.</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot build"></span>No build hex for your terrain rules — march onto owned ground first.</p>';
    }
    if (GATHER_TOOLS.has(t)) {
      const verb = t === 'gather_wood' ? 'Chop' : t === 'gather_stone' ? 'Quarry' : 'Prospect';
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot muster"></span><b>${verb}</b> — tap a <b>purple ring</b> where your warrior can gather (${n} hex${n === 1 ? '' : 'es'}; each hex once per turn).</p>`
        : `<p class="mv-map-cue warn"><span class="mv-cue-dot muster"></span>No ${verb.toLowerCase()} sites this turn — move warriors or pick another material.</p>`;
    }
    if (t === 'glamour_swap') {
      if (ui.swapA == null) return '<p class="mv-map-cue"><span class="mv-cue-dot action"></span>Tap the <b>first warrior</b> to swap.</p>';
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot action"></span>Tap the <b>second adjacent warrior</b> (${Math.max(0, n - 1)} target${n === 1 ? '' : 's'}).</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot action"></span>No adjacent warrior to swap with.</p>';
    }
    if (t === 'arrow_shot') {
      if (ui.fromId != null) {
        const dest = Math.max(0, n - 1);
        return dest
          ? `<p class="mv-map-cue"><span class="mv-cue-dot battle"></span>Tap a <b>red dashed</b> hex — enemy 2 away (d6, 4+ hits, 1 AP).</p>`
          : '<p class="mv-map-cue warn"><span class="mv-cue-dot battle"></span>No foe in range — tap your warrior again to deselect.</p>';
      }
      const w = warriorPickHl ? warriorPickHl.size : 0;
      return w
        ? `<p class="mv-map-cue"><span class="mv-cue-dot march-pick"></span>Tap a <b>purple ring</b> — archer${w === 1 ? '' : ` (${w})`} beside your Outpost who can shoot — then a <b>red dashed</b> target.</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot march-pick"></span>No legal shot — need 1 AP, Outpost adjacent, and an enemy two hexes away.</p>';
    }
    if (['soar', 'pixie_lift', 'peak_flight', 'gleam_rush', 'undertow', 'flame_sweep', 'smash'].includes(t)) {
      if (ui.fromId == null) return '<p class="mv-map-cue"><span class="mv-cue-dot action"></span>Tap <b>your warrior</b> for this power.</p>';
      return n
        ? `<p class="mv-map-cue"><span class="mv-cue-dot action"></span>Tap a <b>highlighted</b> destination (${Math.max(0, n - 1)}).</p>`
        : '<p class="mv-map-cue warn"><span class="mv-cue-dot action"></span>No legal target from that warrior.</p>';
    }
    if (t === 'mob_shift' && ui.fromId != null) {
      return '<p class="mv-map-cue"><span class="mv-cue-dot action"></span>Pick a <b>direction</b> for the mob (buttons above the map).</p>';
    }
    if (n && !['march', 'playCard'].includes(t)) {
      return `<p class="mv-map-cue"><span class="mv-cue-dot action"></span>Tap a <b>highlighted hex</b> (${n}).</p>`;
    }
    return '';
  }

  function renderBoardSvg(state, viewer, highlightSeat, hlPreset, warriorPickHl) {
    const seat = highlightSeat ?? viewer;
    const hl = hlPreset || tileHighlights(state, seat);
    const warriorPick = warriorPickHl || new Set();
    const coords = state.tiles.map((t) => hexPixel(t.q, t.r));
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    coords.forEach(({ x, y }) => {
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    });
    const pad = HEX_R * 2.2;
    const w = maxX - minX + pad * 2;
    const h = maxY - minY + pad * 2;
    const ox = -minX + pad;
    const oy = -minY + pad;

    const territoryRings = [];
    const marchDestOverlays = [];
    const battleDestOverlays = [];
    const warriorSelOverlays = [];
    const targetOverlays = [];
    const targetKind = targetOverlayKind(ui.tool);
    const hexes = state.tiles.map((tile, i) => {
      const { x, y } = coords[i];
      const cx = x + ox;
      const cy = y + oy;
      const claim = E.territorySeat(state, tile);
      const isOwned = claim != null;
      const isMine = isOwned && claim === viewer;
      const fac = isOwned ? F.byId[state.players[claim]?.factionId] : null;
      let terrLabel = E.TERRAIN_RULES[tile.terrain]?.label || tile.terrain;
      if (tile.summit) terrLabel += ' (summit)';
      const ownerLabel = !isOwned
        ? 'Neutral — no owner'
        : isMine
          ? `Yours (${fac?.name || 'your people'})`
          : `${state.players[claim]?.name || 'Rival'} (${fac?.name || ''})`;
      const stroke = 'rgba(28, 18, 38, 0.52)';
      const strokeW = 1.5;
      const marchMode = ui.tool === 'march';
      const battleMode = ui.tool === 'battle';
      const arrowMode = ui.tool === 'arrow_shot';
      const isMarchSource = marchMode && ui.fromId === tile.id && tile.piece && E.isMover(tile.piece);
      const isBattleSource = battleMode && ui.fromId === tile.id && tile.piece && E.isMover(tile.piece);
      const isArrowSource = arrowMode && ui.fromId === tile.id && tile.piece?.kind === 'warrior';
      const isWarriorPick = (marchMode || battleMode || arrowMode) && ui.fromId == null && warriorPick.has(tile.id);
      const isMarchDest = marchMode && ui.fromId != null && hl.has(tile.id) && ui.fromId !== tile.id;
      const isBattleDest = (battleMode || arrowMode) && ui.fromId != null && hl.has(tile.id) && ui.fromId !== tile.id;
      const hlClass = hl.has(tile.id) && !isMarchDest && !isBattleDest && !isMarchSource && !isBattleSource && !isArrowSource ? 'hl' : '';
      if (isMarchDest) {
        marchDestOverlays.push(
          `<polygon class="mv-march-outline" points="${hexCorners(cx, cy, HEX_R - 0.35)}" fill="none" pointer-events="none"/>`,
        );
      }
      if (isBattleDest) {
        battleDestOverlays.push(
          `<polygon class="mv-battle-outline" points="${hexCorners(cx, cy, HEX_R - 0.35)}" fill="none" pointer-events="none"/>`,
        );
      }
      if (isMarchSource || isBattleSource || isArrowSource) {
        const pts = hexCorners(cx, cy, HEX_R - 1);
        warriorSelOverlays.push(
          `<polygon class="mv-warrior-sel-fill" points="${pts}" pointer-events="none"/>`,
          `<polygon class="mv-warrior-sel" points="${hexCorners(cx, cy, HEX_R - 0.35)}" fill="none" pointer-events="none"/>`,
        );
      }
      if (isWarriorPick) {
        const ptsIn = hexCorners(cx, cy, HEX_R - 1.2);
        const ptsRing = hexCorners(cx, cy, HEX_R - 0.35);
        targetOverlays.push(
          `<polygon class="mv-target-fill kind-march-pick" points="${ptsIn}" pointer-events="none"/>`,
          `<polygon class="mv-target-ring kind-march-pick" points="${ptsRing}" fill="none" pointer-events="none"/>`,
        );
      }
      if (hl.has(tile.id) && !isMarchDest && !isBattleDest && !isMarchSource && !isBattleSource && !isArrowSource && !isWarriorPick) {
        const ptsIn = hexCorners(cx, cy, HEX_R - 1.2);
        const ptsRing = hexCorners(cx, cy, HEX_R - 0.35);
        targetOverlays.push(
          `<polygon class="mv-target-fill kind-${targetKind}" points="${ptsIn}" pointer-events="none"/>`,
          `<polygon class="mv-target-ring kind-${targetKind}" points="${ptsRing}" fill="none" pointer-events="none"/>`,
        );
      }
      const cls = [
        'mv-hex',
        `ter-${tile.terrain}`,
        hlClass,
        (marchMode || battleMode) && ui.fromId === tile.id ? 'sel' : '',
        isOwned ? 'owned' : 'neutral',
      ].filter(Boolean).join(' ');
      const ashImg = ashOverlayMarkup(tile, cx, cy);
      const pieceImg = pieceMarkup(tile, state, cx, cy, isMarchSource || isBattleSource);
      const mk = markerText(tile);
      const gid = TERRAIN_GLYPH[tile.terrain] || 'mv-plains';
      const gsz = HEX_R * 1.15;
      if (isOwned && fac) {
        territoryRings.push({
          cx,
          cy,
          seat: claim,
          color: fac.color,
          isMine: isMine,
          sort: isMine ? 20 : claim,
        });
      }
      return `<g class="hex-g" data-tile="${tile.id}">
        <title>${esc(terrLabel)} · ${esc(ownerLabel)}</title>
        <polygon class="${cls}" points="${hexCorners(cx, cy, HEX_R - 1)}" fill="${terrainFill(tile.terrain)}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linejoin="round"/>
        <use class="mv-terrain-glyph${tile.markers?.ash ? ' under-ash' : ''}" href="${GLYPH_HREF}#${gid}" xlink:href="${GLYPH_HREF}#${gid}" x="${(cx - gsz / 2).toFixed(1)}" y="${(cy - gsz / 2).toFixed(1)}" width="${gsz.toFixed(1)}" height="${gsz.toFixed(1)}"/>
        ${ashImg}
        ${pieceImg}
        ${mk ? `<text class="mv-marker" x="${cx}" y="${cy - 10}" text-anchor="middle">${mk}</text>` : ''}
      </g>`;
    }).join('');
    const dispW = Math.min(960, w);
    const dispH = Math.min(720, h);
    const marchLayer = marchDestOverlays.length
      ? `<g class="mv-march-layer" aria-hidden="true">${marchDestOverlays.join('')}</g>`
      : '';
    const battleLayer = battleDestOverlays.length
      ? `<g class="mv-battle-layer" aria-hidden="true">${battleDestOverlays.join('')}</g>`
      : '';
    const warriorLayer = warriorSelOverlays.length
      ? `<g class="mv-warrior-sel-layer" aria-hidden="true">${warriorSelOverlays.join('')}</g>`
      : '';
    const targetLayer = targetOverlays.length
      ? `<g class="mv-target-layer" aria-hidden="true">${targetOverlays.join('')}</g>`
      : '';
    territoryRings.sort((a, b) => a.sort - b.sort || a.seat - b.seat);
    const territoryLayer = territoryRings.length
      ? `<g class="mv-territory-layer" aria-hidden="true">${territoryRings.map((r) => {
        const sw = r.isMine ? 4 : 3.25;
        const rad = territoryRingRadius(r.seat);
        return `<polygon class="mv-territory-border${r.isMine ? ' mine' : ' rival'}" data-seat="${r.seat}" points="${hexCorners(r.cx, r.cy, rad)}" fill="none" stroke="${r.color}" stroke-width="${sw}" stroke-linejoin="round" pointer-events="none"/>`;
      }).join('')}</g>`
      : '';
    return `<svg class="mv-board" viewBox="0 0 ${w.toFixed(0)} ${h.toFixed(0)}" width="100%" style="max-width:${dispW}px;height:auto;min-height:${Math.min(dispH, 520)}px" role="img" aria-label="Mythvale map" overflow="visible">
      ${hexes}
      ${territoryLayer}
      ${targetLayer}
      ${marchLayer}
      ${battleLayer}
      ${warriorLayer}
    </svg>`;
  }

  function specialButtons(seat, s) {
    const p = s.players[seat];
    const fid = p.factionId;
    const btns = [];
    if (fid === 'unicorn') {
      btns.push({ tool: 'bless_grove', label: `Bless forest ${apTag(E.AP_COST.bless_grove)}` });
      btns.push({ tool: 'gleam_rush', label: `Gleam rush ${apTag(2)}` });
      btns.push({ tool: 'crown_herald', label: `Crown Herald ${apTag(E.AP_COST.crown_herald)} + 1W 1G` });
    }
    if (fid === 'fairy') {
      btns.push({ tool: 'sparkle', label: `Sparkle meadow ${apTag(1)}` });
      btns.push({ tool: 'pixie_lift', label: `Pixie lift ${apTag(1)}` });
      btns.push({ tool: 'glamour_swap', label: `Glamour swap ${apTag(2)}` });
    }
    if (fid === 'kraken') {
      btns.push({ tool: 'tentacle', label: `Spread tentacle ${apTag(1)}` });
      btns.push({ tool: 'undertow', label: `Undertow ${apTag(2)}` });
    }
    if (fid === 'phoenix') btns.push({ tool: 'kindle', label: `Kindle ash ${apTag(1)}` });
    if (fid === 'dragon') {
      btns.push({ tool: 'flame_sweep', label: `Flame sweep ${apTag(1)}` });
      btns.push({ tool: 'peak_flight', label: `Peak flight ${apTag(2)}` });
    }
    if (fid === 'troll') {
      btns.push({ tool: 'smash', label: `Smash ${apTag(1, s.freeSmash)}` });
      btns.push({ tool: 'bulwark', label: `Bulwark ${apTag(1)}` });
    }
    if (fid === 'elf') {
      btns.push({
        tool: 'arrow_shot',
        label: `Arrow shot ${apTag(E.AP_COST.arrow_shot)}`,
        title: 'Warrior adjacent to your Outpost; enemy 2 hexes away',
      });
    }
    if (fid === 'griffin') btns.push({ tool: 'soar', label: `Soar ${apTag(1)}` });
    if (fid === 'goblin') {
      btns.push({ tool: 'mob_shift', label: `Mob shift ${apTag(2)}` });
      if (!s.raidUsed) {
        btns.push({
          tool: 'raid',
          label: `Raid wild ${apTag(1)}`,
          title: 'Your warrior on wild you own: +1 Wood and claim one safe neighboring empty land hex (once per turn; no Glory)',
        });
      }
    }
    if (fid === 'sphinx') {
      btns.push({ act: { t: 'prophesy' }, label: `Prophesy ${apTag(1)}` });
      if ((p.factionState.riddles || 0) >= 5) btns.push({ act: { t: 'riddle_payout' }, label: `Trade 5 riddles → 3 Glory ${apTag(0, true)}` });
    }
    return btns;
  }

  function factionCard(seat) {
    const p = G.state.players[seat];
    const fac = F.byId[p.factionId];
    if (!fac) return '';
    let extra = p.factionId === 'sphinx' ? `<p class="hint">Riddle tokens: ${p.factionState.riddles || 0}</p>` : '';
    if (p.factionId === 'unicorn' && E.heraldAlive?.(G.state, seat)) {
      extra += '<p class="hint">Herald is on the map — crown and protect them in blessed forest you own.</p>';
    }
    if (R) {
      const a = R.amounts(p);
      extra += `<p class="hint">Stock: ${a.wood} Wood · ${a.stone} Stone · ${a.gold} Gold</p>`;
    }
    return factionRulesDetailHtml(fac, {
      gloryNow: p.glory,
      gloryTarget: E.gloryTarget(seat, G.state),
      extra,
    });
  }

  function rosterHtml(viewer) {
    return G.state.players.map((p, i) => {
      const fac = F.byId[p.factionId];
      const tgt = E.gloryTarget(i, G.state);
      const pct = Math.min(100, Math.round((p.glory / tgt) * 100));
      const on = i === G.state.turnSeat && G.state.phase !== 'over' ? ' on' : '';
      const peek = ui.rosterPeekSeat === i ? ' peek' : '';
      const you = i === viewer ? ' you' : '';
      const tok = fac && P ? `<img class="mv-seat-token" src="${P.warriorUrl(fac.id)}" alt="" width="22" height="22">` : (fac?.icon || '?');
      const label = i === viewer ? `${esc(p.name)} (you)` : esc(p.name);
      const hint = i === viewer ? 'Your rules are above' : `Show ${esc(fac?.name || 'people')} rules below`;
      return `<button type="button" class="mv-seat${on}${peek}${you}" style="--fc:${fac?.color || '#888'}" data-roster-seat="${i}" aria-pressed="${ui.rosterPeekSeat === i ? 'true' : 'false'}" title="${hint}">
        <span class="mv-seat-icon">${tok}</span>
        <span class="mv-seat-name">${label}</span>
        <span class="glory-bar" title="${p.glory || 0} of ${tgt} Glory"><i style="width:${pct}%"></i></span>
        <b class="mv-glory-frac">${p.glory || 0}/${tgt}</b>
      </button>`;
    }).join('');
  }

  function rosterRivalRulesHtml(viewer) {
    const seat = ui.rosterPeekSeat;
    if (seat == null || seat === viewer || !G.state.players[seat]) return '';
    const p = G.state.players[seat];
    const fac = F.byId[p.factionId];
    return `<div class="mv-faction-card mv-rival-rules" style="--fc:${fac?.color || '#888'}">
      <div class="mv-faction-card-head">
        <h3>${fac?.icon || ''} ${esc(p.name)} — ${esc(fac?.name || 'People')}</h3>
        <button type="button" class="btn sm ghost" data-roster-close aria-label="Hide rival rules">Close</button>
      </div>
      ${factionCard(seat)}
    </div>`;
  }

  function phaseBlurb(seat) {
    const s = G.state;
    if (s.subPhase === 'reinforce' && s.reinforceSeat === seat) {
      return '<b>No warriors on the map.</b> Tap a highlighted hex to place one warrior for free — then you get your normal AP and Deeds phase.';
    }
    if (s.phase === 'over') {
      const w = s.players[s.winner];
      const fac = F.byId[w.factionId];
      return `${fac?.icon || ''} <b>${esc(w.name)}</b> claims the vale with ${w.glory} Glory!`;
    }
    const p = s.players[seat];
    if (p?.ai) return 'Computer is thinking…';
    if (ui.tool === 'march' && !ui.cardId) {
      if (ui.fromId != null) return 'Dashed <b>yellow</b> rings = legal marches. Tap one (1+ AP by terrain) or drag your warrior.';
      return '<b>March</b>: <b>purple rings</b> = warriors that can move — tap one (white ring), then a <b>yellow dashed</b> hex.';
    }
    if (ui.tool === 'battle' && !ui.cardId) {
      if (ui.fromId != null) return 'Dashed <b>red</b> rings = foes you can fight (1 AP). Tap one or tap your warrior again to deselect.';
      return '<b>Battle</b>: <b>purple rings</b> = your warriors that can fight — tap one (white ring), then a <b>red dashed</b> foe.';
    }
    if (ui.tool === 'muster') return 'Muster <b>(2 AP, or 3 on mountain/wild)</b>: recruit on a highlighted <b>owned</b> empty hex beside your warrior or structure. Goblins ignore the wild +1. Safe empty neighbors claim border right away.';
    if (ui.tool === 'build') {
      const bc = buildCostCue(s.players[seat]?.factionId);
      return `Build: <b>amber rings</b> = hexes your people may build on (terrain rules). Your structure costs <b>${bc}</b>. See Rules.`;
    }
    if (ui.tool === 'crown_herald') return 'Crown Herald <b>(2 AP + 1 Wood + 1 Gold)</b>: convert your warrior on <b>blessed forest you own</b> — strong piece, no Glory for crowning.';
    if (ui.tool === 'gleam_rush') {
      return ui.fromId == null
        ? 'Gleam rush <b>(2 AP)</b>: tap your warrior in forest, then destination up to 2 forest steps away.'
        : 'Tap the destination hex through the wildwood.';
    }
    if (ui.tool === 'glamour_swap') {
      return ui.swapA == null
        ? 'Glamour swap <b>(2 AP)</b>: tap the first warrior.'
        : 'Tap the adjacent warrior to swap with.';
    }
    if (ui.tool === 'mob_shift') {
      return ui.fromId == null
        ? 'Mob shift <b>(2 AP)</b>: tap a hex with your goblin, then pick a direction.'
        : 'Pick a direction for the mob to shift.';
    }
    if (ui.tool === 'arrow_shot') {
      return ui.fromId == null
        ? '<b>Arrow shot</b> (1 AP): <b>purple rings</b> = warriors beside your Outpost who can hit someone — tap one (white ring), then a <b>red dashed</b> foe two hexes away.'
        : 'Tap a <b>red dashed</b> enemy two hexes away (d6, need 4+ to hit).';
    }
    if (['soar', 'pixie_lift', 'peak_flight', 'undertow', 'flame_sweep', 'smash'].includes(ui.tool)) {
      return ui.fromId == null
        ? `Select your warrior for <b>${esc(ui.tool.replace(/_/g, ' '))}</b>.`
        : 'Tap a highlighted target.';
    }
    if (ui.tool === 'playCard' && ui.cardId && C) {
      const card = C.byId[ui.cardId];
      if (!card) return 'Select a Vale card below.';
      if (card.target === 'none') return `Play <b>${esc(card.name)}</b> ${apTag(card.cost || 0, !card.cost)} — press <b>Play card</b> on the card.`;
      if (card.target === 'glamour_swap') {
        return ui.swapA == null
          ? `<b>${esc(card.name)}</b>: tap the first warrior.`
          : 'Tap the adjacent warrior to swap.';
      }
      const needsFrom = ['gleam_two', 'march_wild', 'undertow', 'smash', 'arrow_two', 'adj_enemy_warrior', 'adj_enemy_structure'].includes(card.target);
      if (needsFrom && ui.fromId == null) return `<b>${esc(card.name)}</b> ${apTag(card.cost || 0, !card.cost)}: tap one of your highlighted warriors.`;
      return `<b>${esc(card.name)}</b> — tap a highlighted hex.`;
    }
    if (ui.tool) return `Using <b>${esc(ui.tool.replace(/_/g, ' '))}</b> — tap a highlighted hex.`;
    return 'Pick an action above the map (March, Battle, Muster, …) or play a Vale card. <b>End turn</b> when you are done.';
  }

  function stockLabel(seat, s) {
    const p = s.players[seat];
    if (!p || !R) return '';
    return `${R.PLURAL}: ${R.amount(p)}`;
  }

  function valeCostBanner(card, seat, s) {
    const ap = `<span class="mv-vale-ap">${card.cost ? apTag(card.cost) : apTag(0, true)}</span>`;
    const wallet = R?.amounts(s.players[seat]);
    const res = C?.resourceCost && R ? R.costHtml(C.resourceCost(card), wallet) : '';
    return `${ap}${res}`;
  }

  function valeHandHtml(seat, s) {
    if (!C || s.phase === 'over') return '';
    const pile = s.players[seat]?.cards;
    if (!pile) return '';
    const hand = pile.hand || [];
    const deckN = (pile.factionDeck?.length || 0) + (pile.commonDeck?.length || 0);
    const discN = (pile.factionDiscard?.length || 0) + (pile.commonDiscard?.length || 0);
    const walletBar = R ? `<div class="mv-wallet-strip" aria-label="Materials you hold"><span class="mv-wallet-label">You have</span>${R.walletHtml(R.amounts(s.players[seat]), 18)}</div>` : '';
    if (!hand.length) {
      return `<section class="mv-hand panel" aria-label="Vale cards"><p class="mv-hand-kicker">Vale cards</p>${walletBar}<p class="hint">Hand empty · ${deckN} in deck · ${discN} discarded</p></section>`;
    }
    const cards = hand.map((cid) => {
      const card = C.byId[cid];
      if (!card) return '';
      const on = ui.tool === 'playCard' && ui.cardId === cid;
      const affordAp = s.apLeft >= (card.cost || 0);
      const affordRes = !C?.resourceCost || !R || R.canAfford(s.players[seat], C.resourceCost(card));
      const afford = affordAp && affordRes;
      const playable = afford && E.cardCanPlay(s, seat, cid);
      const tag = card.factionId === 'common' ? 'Wayfarer' : 'Vale';
      return `<button type="button" class="mv-vale-card${on ? ' on' : ''}${playable ? '' : ' broke'}" data-vale-card="${esc(cid)}" ${playable ? '' : 'disabled'} title="${playable ? '' : afford ? 'No legal target right now' : 'Cannot afford'}">
        <div class="mv-vale-art-wrap">
          <img class="mv-vale-art" src="${C.artUrl(card)}" alt="" loading="lazy" width="132" height="184">
          <div class="mv-vale-cost-banner">${valeCostBanner(card, seat, s)}</div>
        </div>
        <span class="mv-vale-meta"><b>${esc(card.name)}</b><span class="mv-vale-tag">${tag}</span></span>
        <span class="mv-vale-text">${esc(card.text)}</span>
        ${card.target === 'none' ? `<span class="mv-vale-play-cta">Play card</span>` : ''}
      </button>`;
    }).join('');
    return `<section class="mv-hand panel" aria-label="Vale cards">
      <p class="mv-hand-kicker">Your hand <span class="hint">· Omen: +1 Vale & +1 Wayfarer · max ${C.HAND_MAX} · ${deckN} in decks</span></p>
      ${walletBar}
      <div class="mv-hand-row">${cards}</div>
    </section>`;
  }

  function onHexClick(tileId) {
    const seat = G.mode === 'online' ? G.me : activeTurnSeat();
    const p = G.state.players[seat];
    if (G.state.phase === 'over' || !p) return;
    if (G.mode === 'online') {
      if (!isMyOnlineTurn()) return;
    } else if (p.ai) return;
    const tile = G.state.tiles[tileId];

    if (G.state.subPhase === 'reinforce' && G.state.reinforceSeat === seat) {
      if (E.legal(G.state, seat, { t: 'reinforce', tileId })) {
        act({ t: 'reinforce', tileId });
      } else {
        toast('Tap a highlighted hex — your land, neutral ground, or beside your structure (Kraken: tentacle water).');
      }
      return;
    }

    if (ui.tool === 'playCard' && ui.cardId && C) {
      const card = C.byId[ui.cardId];
      const cid = ui.cardId;
      if (!card) return;
      if (card.target === 'glamour_swap') {
        if (ui.swapA == null) {
          if (tile.piece && tile.piece.kind === 'warrior') ui.swapA = tileId;
          else toast('Pick a warrior.');
          render();
          return;
        }
        act({ t: 'playCard', cardId: cid, aId: ui.swapA, bId: tileId });
        return;
      }
      const two = ['gleam_two', 'march_wild', 'undertow', 'smash', 'arrow_two'];
      const fromPick = ['adj_enemy_warrior', 'adj_enemy_structure', ...two];
      if (fromPick.includes(card.target)) {
        if (ui.fromId == null) {
          if (tile.piece && tile.piece.seat === seat && tile.piece.kind === 'warrior') ui.fromId = tileId;
          else toast('Select one of your warriors.');
          render();
          return;
        }
        const payload = { t: 'playCard', cardId: cid, fromId: ui.fromId };
        if (two.includes(card.target)) payload.toId = tileId;
        else payload.tileId = tileId;
        act(payload);
        return;
      }
      act({ t: 'playCard', cardId: cid, tileId });
      return;
    }

    if (ui.tool === 'battle') {
      if (ui.fromId != null && tileId !== ui.fromId) {
        if (E.legal(G.state, seat, { t: 'battle', fromId: ui.fromId, toId: tileId })) {
          act({ t: 'battle', fromId: ui.fromId, toId: tileId });
        } else {
          toast('Cannot battle that hex from here.');
        }
        return;
      }
      if (tile.piece && E.isMover(tile.piece) && tile.piece.seat === seat) {
        ui.fromId = tileId;
        render();
        return;
      }
      if (ui.fromId != null && tileId === ui.fromId) {
        ui.fromId = null;
        render();
        return;
      }
      toast('Tap a warrior with a purple ring — then pick a red dashed foe.');
      return;
    }

    if (ui.tool === 'march') {
      if (ui.fromId != null && tileId !== ui.fromId) {
        if (E.legal(G.state, seat, { t: 'march', fromId: ui.fromId, toId: tileId })) {
          act({ t: 'march', fromId: ui.fromId, toId: tileId });
        } else {
          toast('That hex is not a legal march from here.');
        }
        return;
      }
      if (tile.piece && E.isMover(tile.piece) && tile.piece.seat === seat) {
        ui.fromId = tileId;
        render();
        return;
      }
      if (ui.fromId != null && tileId === ui.fromId) {
        ui.fromId = null;
        render();
        return;
      }
      toast('Tap a warrior with a purple ring — then pick a yellow dashed destination.');
      return;
    }

    if (ui.tool === 'glamour_swap') {
      if (ui.swapA == null) {
        if (tile.piece && tile.piece.kind === 'warrior') ui.swapA = tileId;
        else toast('Pick a warrior.');
        render();
        return;
      }
      act({ t: 'glamour_swap', aId: ui.swapA, bId: tileId });
      return;
    }

    if (ui.tool === 'mob_shift') {
      if (ui.fromId == null) {
        if (tile.piece && tile.piece.seat === seat) ui.fromId = tileId;
        render();
        return;
      }
      return;
    }

    if (['gather_wood', 'gather_stone', 'gather_gold'].includes(ui.tool)) {
      const gatherType = ui.tool;
      if (E.hexGatherUsedThisTurn(G.state, seat, tile)) {
        toast('Already gathered from that hex this turn.');
        render();
        return;
      }
      if (!E.legal(G.state, seat, { t: gatherType, tileId })) {
        toast('Cannot gather here — warrior must stand on the right terrain with 1 AP.');
        render();
        return;
      }
      act({ t: gatherType, tileId });
      return;
    }
    if (ui.tool === 'crown_herald') {
      act({ t: 'crown_herald', tileId });
      return;
    }

    if (ui.tool === 'muster') {
      if (!E.legal(G.state, seat, { t: 'muster', tileId })) {
        toast('Tap a highlighted empty owned hex beside your warriors.');
        render();
        return;
      }
      act({ t: 'muster', tileId });
      return;
    }
    if (ui.tool === 'build') {
      act({ t: 'build', tileId });
      return;
    }
    if (['bless_grove', 'sparkle', 'tentacle', 'kindle'].includes(ui.tool)) {
      act({ t: ui.tool, tileId });
      return;
    }
    if (ui.tool === 'flame_sweep') {
      if (!E.legal(G.state, seat, { t: 'flame_sweep', fromId: tileId })) {
        toast('Select your warrior with structures on adjacent hexes.');
        render();
        return;
      }
      act({ t: 'flame_sweep', fromId: tileId });
      return;
    }
    if (ui.tool === 'smash') {
      if (ui.fromId == null) {
        if (tile.piece && tile.piece.seat === seat) ui.fromId = tileId;
        render();
        return;
      }
      act({ t: 'smash', fromId: ui.fromId, toId: tileId });
      return;
    }
    if (ui.tool === 'arrow_shot') {
      if (ui.fromId != null && tileId !== ui.fromId) {
        if (E.legal(G.state, seat, { t: 'arrow_shot', fromId: ui.fromId, toId: tileId })) {
          act({ t: 'arrow_shot', fromId: ui.fromId, toId: tileId });
        } else {
          toast('No legal shot — enemy warrior must be exactly two hexes away.');
        }
        return;
      }
      if (warriorCanArrowShot(G.state, seat, tileId)) {
        ui.fromId = tileId;
        render();
        return;
      }
      if (ui.fromId != null && tileId === ui.fromId) {
        ui.fromId = null;
        render();
        return;
      }
      toast('Tap a warrior with a purple ring beside your Outpost.');
      return;
    }
    if (['soar', 'pixie_lift', 'peak_flight', 'gleam_rush', 'undertow'].includes(ui.tool)) {
      if (ui.fromId == null) {
        if (tile.piece && tile.piece.seat === seat && tile.piece.kind === 'warrior') {
          if (ui.tool === 'peak_flight' && tile.terrain !== 'mountain') {
            toast('Peak flight starts on a mountain hex.');
            render();
            return;
          }
          ui.fromId = tileId;
        } else toast('Select one of your warriors.');
        render();
        return;
      }
      const payload = { t: ui.tool, fromId: ui.fromId, toId: tileId };
      act(payload);
      return;
    }
    if (['bulwark', 'raid'].includes(ui.tool)) {
      act({ t: ui.tool, tileId });
      return;
    }
    toast('Choose March, Battle, Muster, or another action above the map.');
  }

  function gatherToolbarHtml(seat, s) {
    if (!R || s.phase === 'over') return '';
    const defs = [
      { t: 'gather_wood', res: 'wood', verb: 'Chop', hint: 'Wood — warrior on forest you own (Goblins: wild)' },
      { t: 'gather_stone', res: 'stone', verb: 'Quarry', hint: 'Stone — warrior on mountain you own' },
      { t: 'gather_gold', res: 'gold', verb: 'Prospect', hint: 'Gold — sparkle, coast, pass, summit, ash (Phoenix), beside Hoard' },
    ];
    const btns = defs.filter((d) => E.anyLegalGather(s, seat, d.t)).map((d) => {
      const legalTiles = s.tiles.filter((tile) => E.legal(s, seat, { t: d.t, tileId: tile.id }));
      const sample = pickGatherTile(s, seat, legalTiles, d.t);
      const yieldTxt = sample ? E.formatGatherYieldBrief(E.previewGatherYield(s, seat, sample, d.t)) : '';
      const on = ui.tool === d.t ? ' on' : '';
      return `<button type="button" class="btn sm mv-gather-btn${on}" data-gather="${d.t}" title="${esc(d.hint)}${yieldTxt ? ` · ${yieldTxt}` : ''} · ${apTag(1)} — tap then pick a purple hex">
        ${R.glyphUseHtml(d.res, 17)}<span class="mv-gather-label">${d.verb} ${apTag(1)}</span><span class="mv-gather-yield">${esc(yieldTxt)}</span>
      </button>`;
    });
    if (!btns.length) return '';
    return `<div class="mv-gather-bar">
      <p class="mv-gather-legend"><span>Materials:</span> ${R.glyphUseHtml('wood', 15)} forest · ${R.glyphUseHtml('stone', 15)} mountain · ${R.glyphUseHtml('gold', 15)} special sites — <b>tap Chop / Quarry / Prospect</b>, then a <b>purple</b> hex (once per hex per turn)</p>
      <div class="mv-gather-actions">${btns.join('')}</div>
    </div>`;
  }

  function renderPlay() {
    const s = G.state;
    const turn = activeTurnSeat();
    const viewer = viewerSeat();
    const tp = s.players[turn];
    const vp = s.players[viewer];
    const turnFac = F.byId[tp?.factionId];
    const viewFac = F.byId[vp?.factionId];
    const myTurn = G.mode !== 'online' || isMyOnlineTurn();
    const waitAi = s.phase !== 'over' && ((tp && tp.ai && G.mode !== 'online') || (G.mode === 'online' && !myTurn));
    const reinforce = s.subPhase === 'reinforce' && s.reinforceSeat === turn && (G.mode !== 'online' || myTurn);
    const specials = s.phase === 'over' ? [] : specialButtons(turn, s);
    const mobDirs = (ui.tool === 'mob_shift' && ui.fromId != null && s.phase !== 'over' && !waitAi)
      ? `<div class="mv-mob-dirs"><span class="hint">Mob direction:</span>${[0, 1, 2, 3, 4, 5].map((d) =>
        `<button type="button" class="btn sm" data-mob-dir="${d}">→${d + 1}</button>`).join('')}</div>`
      : '';

    const gatherBar = (s.phase === 'over' || waitAi || reinforce) ? '' : gatherToolbarHtml(turn, s);
    const mapToolbar = (s.phase === 'over' || waitAi) ? (reinforce ? `<div class="mv-map-toolbar panel"><p class="hint mv-reinforce-banner"><b>Return</b> — tap the map to place your warrior before Deeds.</p></div>` : '') : reinforce ? `<div class="mv-map-toolbar panel"><p class="hint mv-reinforce-banner"><b>Return</b> — tap the map to place your warrior before Deeds.</p></div>` : `<div class="mv-map-toolbar panel">
      <p class="mv-map-toolbar-hint"><b>March</b> / <b>Battle</b> / <b>Muster</b> on the map · <b>Chop / Quarry / Prospect</b> then tap a purple gather hex</p>
      ${gatherBar}
      <div class="mv-map-toolbar-row">
        <div class="mv-actions">
          <button type="button" class="btn sm${ui.tool === 'march' ? ' on' : ''}" data-tool="march" title="Select warrior, then a destination ${apTag(1, false, true)} (more on mountain/wild)">March ${apTag(1, false, true)}</button>
          <button type="button" class="btn sm${ui.tool === 'battle' ? ' on' : ''}" data-tool="battle" title="Fight adjacent enemy warrior or assault structure ${apTag(E.AP_COST.battle)}">Battle ${apTag(E.AP_COST.battle)}</button>
          <button type="button" class="btn sm${ui.tool === 'muster' ? ' on' : ''}" data-tool="muster" title="Recruit on owned hex ${apTag(E.AP_COST.muster, false, true)}; safe neighbors claim border right away">Muster ${apTag(E.AP_COST.muster, false, true)}</button>
          ${E.STRUCTURE_BY_FACTION[tp?.factionId] ? (() => {
        const bc = E.buildCostForFaction(tp.factionId);
        const res = bc ? { wood: bc.wood, stone: bc.stone, gold: bc.gold } : (R ? R.buildCost() : null);
        const br = res && R ? R.costHtml(res, R.amounts(tp)) : '';
        const ap = bc?.ap ?? E.AP_COST.build;
        return `<button type="button" class="btn sm mv-build-btn${ui.tool === 'build' ? ' on' : ''}" data-tool="build" title="Empty owned hex ${apTag(ap)}${res && R.formatCost(res, 'glyph') ? ` + ${R.formatCost(res, 'glyph')}` : ' + materials'}">Build ${apTag(ap)}${br ? ` ${br}` : ''}</button>`;
      })() : ''}
          ${specials.map((b) => (b.tool
        ? `<button type="button" class="btn sm${ui.tool === b.tool ? ' on' : ''}" data-tool="${b.tool}"${b.title ? ` title="${esc(b.title)}"` : ''}>${esc(b.label)}</button>`
        : `<button type="button" class="btn sm" data-act-key="${b.act?.t === 'prophesy' ? 'prophesy' : 'riddle'}">${esc(b.label)}</button>`
      )).join('')}
          <button type="button" class="btn sm ghost${ui.tool ? '' : ' on'}" data-tool="" title="Deselect map tool ${apTag(0, true)}">Clear ${apTag(0, true)}</button>
        </div>
        <button type="button" class="btn mv-end-turn" data-act-key="end" title="Finish Deeds ${apTag(0, true)}">End turn ${apTag(0, true)}</button>
      </div>
      ${mobDirs}
    </div>`;

    const body = s.phase === 'over'
      ? `<div class="mv-actions">${G.revealed ? '<button type="button" class="btn ghost sm" data-act="scorecard">🏆 See who won</button>' : ''}<button type="button" class="btn big" data-act="again">New match</button><a class="btn ghost" href="/">Lobby</a></div>`
      : waitAi
        ? `<p class="blurb muted">Watch the map — rivals move one step at a time.</p><button type="button" class="btn ghost sm" data-act="ai">Skip ahead</button>`
        : '';

    const turnBoard = (s.phase !== 'over' && !waitAi)
      ? turnBoardHtml(turn, s, { blurbHtml: phaseBlurb(turn), handSeat: reinforce ? turn : viewer })
      : '';
    const sideBody = s.phase === 'over' || waitAi ? body : '';

    const yourTiles = s.tiles.filter((t) => E.territorySeat(s, t) === viewer).length;
    const showMapPlay = s.phase !== 'over' && !waitAi;
    const actionHl = showMapPlay ? tileHighlights(s, turn) : new Set();
    const warriorPickHl = (showMapPlay && !reinforce) ? warriorPickHighlights(s, turn) : new Set();
    const mapCue = showMapPlay ? mapActionCue(turn, s, actionHl, warriorPickHl) : '';

    return `${playTopbar()}<div class="mv-app"><div class="mv-meters">
      <div class="meter"><b>Players</b><span>${s.players.length}</span></div>
      <div class="meter"><b>Your people</b><span>${viewFac ? `${viewFac.icon} ${esc(viewFac.name)}` : '—'}</span></div>
      <div class="meter" title="Hexes with your colored border"><b>Your territory</b><span>${yourTiles}</span></div>
      <div class="meter"><b>Action points</b><span>${waitAi || reinforce ? (reinforce ? 'after placement' : '—') : s.apLeft}</span></div>
      ${R ? `<div class="meter mv-res-meter" title="Wood, Stone, and Gold"><b>Stock</b><span class="mv-res-meter-items">${R.walletHtml(R.amounts(vp), 16)}</span></div>` : ''}
      <div class="meter"><b>Glory</b><span>${vp.glory} / ${E.gloryTarget(viewer, s)}</span></div>
    </div>
    <div class="mv-play">
      <div class="mv-map-stack">
        <div class="mv-board-wrap" style="--mv-map-bg:url('${ART.mapBg}')">
          ${mapToolbar}
          ${mapCue}
          <p class="mv-map-caption">Colored borders = ownership. Highlighted rings show where the selected tool can go.</p>
          ${renderBoardSvg(s, viewer, turn, actionHl, warriorPickHl)}
        </div>
        ${turnBoard}
      </div>
      <div class="mv-side">
        <div class="mv-play-panel">
          ${s.phase === 'over' ? '<h2 class="display">Victory!</h2>' : waitAi ? `<h2 class="display">${turnFac?.icon || ''} ${esc(tp?.name || turnFac?.name || 'Rival')}</h2>` : ''}
          ${sideBody}
          ${s.phase !== 'over' && !waitAi ? `<p class="hint">Tools sit <b>above the map</b>. Turn guide and cards sit below the map. <b>Recap</b> and <b>Rules</b> are in the top bar.</p>` : ''}
          ${s.phase !== 'over' && waitAi ? `<p class="hint">Use <b>Recap</b>, <b>Rules</b>, or <b>Your powers</b> while you wait.</p>` : ''}
        </div>
        <div class="mv-faction-card">
          <div class="mv-faction-card-head"><h3>Your people</h3><button type="button" class="btn sm ghost" data-open-rules>Your powers</button></div>
          ${factionCard(viewer)}
        </div>
        <div class="mv-faction-card mv-standings-card">
          <h3>Standings</h3>
          <p class="hint mv-roster-hint">Tap a rival to see their scoring rules below.</p>
          <div class="mv-roster">${rosterHtml(viewer)}</div>
        </div>
        ${rosterRivalRulesHtml(viewer)}
      </div>
    </div></div>${rulesModalHtml(viewer)}${recapModalHtml()}`;
  }

  function scrollHexMapIntoView() {
    const el = app.querySelector('.mv-map-stack') || app.querySelector('.mv-board-wrap');
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      el.scrollIntoView(true);
    }
    const wrap = app.querySelector('.mv-board-wrap');
    if (wrap && wrap.scrollHeight > wrap.clientHeight) wrap.scrollTop = 0;
  }

  let suppressHexClick = false;

  function bindBoardDrag() {
    const board = app.querySelector('.mv-board');
    if (!board) return;
    let ptr = null;
    const tileFromEvent = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-tile]');
      return el ? Number(el.dataset.tile) : null;
    };
    board.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || ui.tool === 'playCard' || ui.tool !== 'march') return;
      const tileId = tileFromEvent(e);
      if (tileId == null) return;
      const tile = G.state.tiles[tileId];
      const seat = activeTurnSeat();
      if (G.state.players[seat]?.ai) return;
      if (!tile?.piece || !E.isMover(tile.piece) || tile.piece.seat !== seat) return;
      ptr = { x: e.clientX, y: e.clientY, fromId: tileId, moved: false };
      board.setPointerCapture(e.pointerId);
    });
    board.addEventListener('pointermove', (e) => {
      if (!ptr) return;
      const dx = e.clientX - ptr.x;
      const dy = e.clientY - ptr.y;
      if (dx * dx + dy * dy > 64) ptr.moved = true;
    });
    board.addEventListener('pointerup', (e) => {
      if (!ptr) return;
      const seat = activeTurnSeat();
      const fromId = ptr.fromId;
      const moved = ptr.moved;
      ptr = null;
      try { board.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (!moved) {
        suppressHexClick = true;
        ui.fromId = ui.fromId === fromId ? null : fromId;
        render();
        setTimeout(() => { suppressHexClick = false; }, 0);
        return;
      }
      suppressHexClick = true;
      const toId = tileFromEvent(e);
      if (toId != null && toId !== fromId && E.legal(G.state, seat, { t: 'march', fromId, toId })) {
        act({ t: 'march', fromId, toId });
      } else {
        ui.fromId = fromId;
        render();
      }
      setTimeout(() => { suppressHexClick = false; }, 0);
    });
    board.addEventListener('pointercancel', () => { ptr = null; });
  }

  function bindPlay() {
    bindBoardDrag();
    const board = app.querySelector('.mv-board');
    if (board && !board.dataset.mvBound) {
      board.dataset.mvBound = '1';
      board.addEventListener('click', (e) => {
        if (suppressHexClick) return;
        const el = e.target.closest('[data-tile]');
        if (!el) return;
        onHexClick(Number(el.dataset.tile));
      });
    }
    app.querySelectorAll('[data-gather]').forEach((btn) => {
      btn.addEventListener('click', () => activateGatherTool(btn.dataset.gather));
    });
    app.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.tool;
        ui.tool = t === '' || t == null ? '' : t;
        ui.fromId = null;
        ui.swapA = null;
        ui.cardId = null;
        render();
      });
    });
    app.querySelectorAll('[data-vale-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.valeCard;
        const card = C?.byId[cid];
        if (!card) return;
        const seat = G.mode === 'online' ? G.me : activeTurnSeat();
        if (card.target === 'none') {
          if (!E.cardCanPlay(G.state, seat, cid)) {
            toast('No legal play for that card right now.');
            return;
          }
          act({ t: 'playCard', cardId: cid });
          return;
        }
        if (!E.cardCanPlay(G.state, seat, cid)) {
          toast('No legal target for that card right now.');
          return;
        }
        ui.tool = 'playCard';
        ui.cardId = cid;
        ui.fromId = null;
        ui.swapA = null;
        ui.scrollToMap = true;
        render();
      });
    });
    app.querySelectorAll('[data-act-key="end"]').forEach((end) => {
      end.onclick = async () => {
        if (await confirmEndTurn()) act({ t: 'endTurn' });
      };
    });
    const rid = app.querySelector('[data-act-key="riddle"]');
    if (rid) rid.onclick = () => act({ t: 'riddle_payout' });
    const proph = app.querySelector('[data-act-key="prophesy"]');
    if (proph) proph.onclick = () => act({ t: 'prophesy' });
    app.querySelectorAll('[data-mob-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (ui.fromId == null) return;
        act({ t: 'mob_shift', tileId: ui.fromId, dir: Number(btn.dataset.mobDir) });
      });
    });
    const aiBtn = app.querySelector('[data-act="ai"]');
    if (aiBtn) aiBtn.onclick = () => { runAiTurnsInstant(); save(); render(); };
    const scoreBtn = app.querySelector('[data-act="scorecard"]');
    if (scoreBtn) scoreBtn.onclick = () => showGameOver(true);
    const home = app.querySelector('[data-act="home"]');
    if (home) {
      home.onclick = async () => {
        if (G.mode === 'sim') {
          stopSim();
          return;
        }
        if (!(await askLeaveSetup())) return;
        if (G.mode === 'online' && Online) {
          Online.forgetOnline();
          try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
        }
        showSetup();
      };
    }
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
    const openRules = app.querySelector('[data-open-rules]');
    if (openRules) openRules.onclick = () => { ui.rulesOpen = true; render(); };
    const openRecap = app.querySelector('[data-open-recap]');
    if (openRecap) openRecap.onclick = () => { ui.recapOpen = true; render(); };
    app.querySelectorAll('[data-roster-seat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const seat = Number(btn.dataset.rosterSeat);
        const viewer = viewerSeat();
        if (seat === viewer) ui.rosterPeekSeat = null;
        else ui.rosterPeekSeat = ui.rosterPeekSeat === seat ? null : seat;
        render();
        if (ui.rosterPeekSeat != null) {
          requestAnimationFrame(() => app.querySelector('.mv-rival-rules')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
        }
      });
    });
    app.querySelectorAll('[data-roster-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.rosterPeekSeat = null;
        render();
      });
    });
    app.querySelectorAll('.mv-modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target !== overlay) return;
        if (overlay.hasAttribute('data-close-rules')) ui.rulesOpen = false;
        if (overlay.hasAttribute('data-close-recap')) ui.recapOpen = false;
        render();
      });
    });
    app.querySelectorAll('[data-close-rules]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.rulesOpen = false;
        render();
      });
    });
    app.querySelectorAll('[data-close-recap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.recapOpen = false;
        render();
      });
    });
  }

  function render() {
    if (G?.mode === 'sim' && !isAdmin) {
      G = null;
      return showSetup();
    }
    if (!G) return showSetup();
    if (G.state && E.afterBoardChange) E.afterBoardChange(G.state);
    syncGameUrl();
    app.innerHTML = renderPlay();
    bindPlay();
    if (G.mode === 'online') Online?.rememberOnline();
    else if (G.mode !== 'sim') save();
    if (G.mode === 'sim') G.view = G.state.turnSeat;
    scheduleAi();
    maybeResetToolForNewTurn();
    maybeFlashTurnBanner();
    if (ui.scrollToMap) {
      ui.scrollToMap = false;
      requestAnimationFrame(() => requestAnimationFrame(scrollHexMapIntoView));
    }
  }

  function activeSeatCount() {
    return setup.mode === 'ai' ? 1 + (setup.rivalCount | 0) : (setup.playerCount | 0);
  }

  function factionsTaken(exceptSeat) {
    const n = activeSeatCount();
    const used = new Set();
    for (let i = 0; i < n; i++) {
      if (i !== exceptSeat && setup.seats[i].factionId) used.add(setup.seats[i].factionId);
    }
    return used;
  }

  function seatPickerLabel(seatIndex) {
    if (setup.mode === 'ai' && seatIndex === 0) return 'You';
    return `Player ${seatIndex + 1}`;
  }

  /** Pick a people for a seat; if another seat already has it, they swap assignments. */
  function assignSeatFaction(seatIndex, factionId) {
    if (!isFactionSelectable(factionId)) {
      toast('That people is still in admin testing.');
      return false;
    }
    const prev = setup.seats[seatIndex].factionId;
    if (factionId === prev) {
      ui.setupPreviewSeat = seatIndex;
      return false;
    }
    const n = activeSeatCount();
    let swappedSeat = null;
    for (let i = 0; i < n; i++) {
      if (i !== seatIndex && setup.seats[i].factionId === factionId) {
        setup.seats[i].factionId = prev;
        swappedSeat = i;
        break;
      }
    }
    setup.seats[seatIndex].factionId = factionId;
    ui.setupPreviewSeat = seatIndex;
    if (swappedSeat != null) {
      const fac = F.byId[prev];
      toast(`${seatPickerLabel(swappedSeat)} now plays ${fac ? fac.name : prev}.`);
    }
    return true;
  }

  function factionPickGrid(seatIndex) {
    const taken = factionsTaken(seatIndex);
    const cur = setup.seats[seatIndex].factionId;
    return selectableFactions().map((fac) => {
      const heldElsewhere = taken.has(fac.id) && fac.id !== cur;
      return `<button type="button" class="faction-pick${cur === fac.id ? ' on' : ''}${heldElsewhere ? ' taken' : ''}" data-fseat="${seatIndex}" data-fid="${fac.id}" title="${heldElsewhere ? 'Taken — tap to swap' : ''}">
        <span class="ico">${fac.icon}</span><b>${esc(fac.name)}</b><small>${esc(fac.tagline)}</small>
      </button>`;
    }).join('');
  }

  function buildPlayersFromSetup() {
    const n = Math.min(4, Math.max(2, activeSeatCount()));
    const players = [];
    if (setup.mode === 'ai') {
      players.push({ name: setup.seats[0].name || 'You', ai: false, factionId: setup.seats[0].factionId });
      for (let i = 1; i < n; i++) {
        players.push({ name: `Computer ${i}`, ai: true, factionId: setup.seats[i].factionId });
      }
      return players;
    }
    for (let i = 0; i < n; i++) {
      players.push({
        name: setup.seats[i].name || `Player ${i + 1}`,
        ai: false,
        factionId: setup.seats[i].factionId,
      });
    }
    return players;
  }

  function startGame() {
    if (setup.mode === 'online') return;
    const players = buildPlayersFromSetup();
    const ids = players.map((p) => p.factionId);
    if (ids.some((id) => !isFactionSelectable(id))) {
      toast('Pick a launched people for every seat (Dragon, Unicorn, Elf, or Goblin).');
      return;
    }
    if (new Set(ids).size !== ids.length) {
      toast('Each player needs a different people.');
      return;
    }
    lastUiTurnKey = '';
    ui = { tool: '', fromId: null, swapA: null, cardId: null, rulesOpen: false, recapOpen: false, setupPreviewSeat: ui.setupPreviewSeat || 0, rosterPeekSeat: null, aiNote: null, yourTurnFlash: false };
    cancelAi();
    G = { mode: 'local', gid: newId(), state: E.newGame({ players }), moved: false };
    syncGameUrl();
    render();
  }

  function startFrom(data) {
    if (data.mode === 'sim' && !isAdmin) {
      toast('Computer vs computer is admin only.');
      showSetup();
      return;
    }
    E.normalizeState(data.state);
    const sim = data.mode === 'sim';
    G = {
      mode: sim ? 'sim' : 'local',
      gid: sim ? null : (data.gid || newId()),
      state: data.state,
      moved: sim ? false : data.moved !== false,
      speed: sim ? (data.speed || 'fast') : undefined,
      view: sim ? (data.view ?? 0) : undefined,
      simOpts: sim ? (data.simOpts || null) : undefined,
    };
    lastUiTurnKey = '';
    ui = { tool: '', fromId: null, swapA: null, cardId: null, rulesOpen: false, recapOpen: false, setupPreviewSeat: 0, rosterPeekSeat: null, aiNote: null, yourTurnFlash: false };
    cancelAi();
    if (!sim) save();
    syncGameUrl();
    render();
  }

  let simModalState = null;

  function closeSimModal() {
    simModalState = null;
    const root = document.getElementById('mv-modal-root');
    if (root) root.innerHTML = '';
  }

  function segOptionOn(sim, k, v) {
    if (k === 'players') return Number(sim[k]) === Number(v);
    return sim[k] === v;
  }

  function ensureSimFactions(sim) {
    const n = sim.players;
    if (!Array.isArray(sim.factionIds)) sim.factionIds = shuffleFactions(n);
    if (sim.factionIds.length !== n || new Set(sim.factionIds).size !== n) {
      sim.factionIds = shuffleFactions(n);
    }
  }

  function simFactionsTaken(sim, exceptSeat) {
    const used = new Set();
    for (let i = 0; i < sim.players; i++) {
      if (i !== exceptSeat && sim.factionIds[i]) used.add(sim.factionIds[i]);
    }
    return used;
  }

  function assignSimFaction(sim, seatIndex, factionId) {
    const ids = sim.factionIds;
    const prev = ids[seatIndex];
    if (factionId === prev) return;
    const n = sim.players | 0;
    for (let i = 0; i < n; i++) {
      if (i !== seatIndex && ids[i] === factionId) {
        ids[i] = prev;
        break;
      }
    }
    ids[seatIndex] = factionId;
  }

  function simFactionPickGrid(seatIndex, sim) {
    const taken = simFactionsTaken(sim, seatIndex);
    const cur = sim.factionIds[seatIndex];
    return F.FACTIONS.map((fac) => {
      const heldElsewhere = taken.has(fac.id) && fac.id !== cur;
      return `<button type="button" class="faction-pick${cur === fac.id ? ' on' : ''}${heldElsewhere ? ' taken' : ''}" data-sim-fseat="${seatIndex}" data-fid="${fac.id}" title="${heldElsewhere ? 'Taken — tap to swap' : ''}">
        <span class="ico">${fac.icon}</span><b>${esc(fac.name)}</b><small>${esc(fac.tagline)}</small>
      </button>`;
    }).join('');
  }

  function paintSimModal() {
    const sim = simModalState;
    if (!sim || !isAdmin) return;
    ensureSimFactions(sim);
    const speeds = Object.fromEntries(Object.keys(SIM_SPEEDS).map((k) => [k, SIM_SPEEDS[k].name]));
    const seg = (k, opts) => `<div class="seg" data-k="${k}">${Object.keys(opts).map((v) => `<button type="button" data-v="${v}" class="${segOptionOn(sim, k, v) ? 'on' : ''}">${opts[v]}</button>`).join('')}</div>`;
    const seatBlocks = [];
    for (let i = 0; i < sim.players; i++) {
      const fac = F.byId[sim.factionIds[i]];
      seatBlocks.push(`<div class="mv-sim-seat">
        <span class="label">Computer ${i + 1}${fac ? ` · ${fac.icon} ${esc(fac.name)}` : ''}</span>
        <div class="faction-pick-grid">${simFactionPickGrid(i, sim)}</div>
      </div>`);
    }
    const root = document.getElementById('mv-modal-root');
    root.innerHTML = `<div class="mv-modal-overlay mv-sim-overlay">
      <div class="mv-modal panel" role="dialog" aria-modal="true" aria-labelledby="mv-sim-title">
        <header class="mv-modal-head"><h2 id="mv-sim-title">🧪 Computer vs computer</h2><button type="button" class="btn ghost sm" id="mv-sim-close" aria-label="Close">✕</button></header>
        <div class="mv-modal-body mv-modal-body-one">
          <p class="muted">Admin only. Pick each computer’s people, then watch a full match. Nothing is saved or added to game history.</p>
          <div class="field"><span class="label">Players</span>${seg('players', { 2: '2', 3: '3', 4: '4' })}</div>
          <div class="field mv-sim-peoples"><span class="label">Mythic peoples (one per seat)</span>${seatBlocks.join('')}</div>
          <div class="field"><span class="label">Speed</span>${seg('speed', speeds)}</div>
          <button type="button" class="btn big" id="mv-sim-go">▶ Start</button>
        </div>
      </div></div>`;
    const overlay = root.querySelector('.mv-modal-overlay');
    const panel = overlay.querySelector('.mv-modal');
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeSimModal();
    });
    panel.addEventListener('click', (e) => e.stopPropagation());
    panel.querySelector('#mv-sim-close').onclick = () => closeSimModal();
    panel.querySelector('#mv-sim-go').onclick = () => {
      if (!isAdmin) return;
      saveSimPrefs({ players: sim.players, speed: sim.speed, factionIds: sim.factionIds.slice() });
      startSim(sim);
    };
    panel.querySelectorAll('.seg button').forEach((b) => {
      b.onclick = () => {
        const k = b.parentNode.dataset.k;
        if (k === 'players') {
          const next = Number(b.dataset.v);
          if (next !== sim.players) {
            sim.players = next;
            ensureSimFactions(sim);
            paintSimModal();
          }
          return;
        }
        if (k === 'speed') sim.speed = b.dataset.v;
        paintSimModal();
      };
    });
    panel.querySelectorAll('[data-sim-fseat]').forEach((btn) => {
      btn.onclick = () => {
        assignSimFaction(sim, Number(btn.dataset.simFseat), btn.dataset.fid);
        paintSimModal();
      };
    });
  }

  function openSimSetup() {
    if (!isAdmin) return;
    const sim = Object.assign({ players: 4, speed: 'fast', factionIds: null }, simPrefs());
    sim.players = Math.min(4, Math.max(2, Number(sim.players) || 4));
    ensureSimFactions(sim);
    simModalState = sim;
    paintSimModal();
  }

  function startSim(sim) {
    if (!isAdmin) return;
    closeSimModal();
    const n = Math.min(4, Math.max(2, sim.players | 0));
    const factionIds = (sim.factionIds || shuffleFactions(n)).slice(0, n);
    if (factionIds.length !== n || new Set(factionIds).size !== n) {
      toast('Each computer needs a different people.');
      return;
    }
    const players = factionIds.map((factionId, i) => ({
      name: `Computer ${i + 1}`,
      ai: true,
      factionId,
    }));
    startFrom({
      mode: 'sim',
      state: E.newGame({ players }),
      speed: sim.speed || 'fast',
      view: 0,
      simOpts: { players: n, factionIds },
    });
  }

  function stopSim() {
    cancelAi();
    closeSimModal();
    document.querySelectorAll('.mv-reveal').forEach((x) => x.remove());
    G = null;
    syncGameUrl();
    showSetup();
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
    return `<div class="seg" role="radiogroup">${btns}</div>`;
  }

  function showSetup() {
    cancelAi();
    resetTurnFlash();
    G = null;
    sanitizeSetupFactions();
    syncGameUrl();
    const prevPreview = ui.setupPreviewSeat || 0;
    lastUiTurnKey = '';
    ui = { tool: '', fromId: null, swapA: null, cardId: null, rulesOpen: false, recapOpen: false, setupPreviewSeat: prevPreview, rosterPeekSeat: null, aiNote: null, yourTurnFlash: false };
    const saved = loadSave();
    const canResume = !!saved;
    const mode = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    const nActive = activeSeatCount();
    const localBlocks = [];
    for (let i = 0; i < (mode === 'local' ? setup.playerCount : nActive); i++) {
      localBlocks.push(`<div class="seat-faction-row">
        <b>${mode === 'ai' && i === 0 ? 'You' : `Player ${i + 1}`}</b>
        <input type="text" maxlength="18" data-name="${i}" value="${esc(setup.seats[i].name)}" placeholder="Name" style="width:100%;margin-bottom:0.35rem;padding:0.4rem;border-radius:8px;border:1px solid #ccc">
        <span class="label">Choose your people</span>
        <div class="faction-pick-grid">${factionPickGrid(i)}</div>
      </div>`);
    }

    const seatCountForMap = mode === 'local' ? setup.playerCount : nActive;
    const mapTiles = E.tileCountForPlayers(seatCountForMap);
    const previewIx = Math.min(Math.max(0, ui.setupPreviewSeat), Math.max(0, seatCountForMap - 1));
    const previewFac = F.byId[setup.seats[previewIx].factionId];
    const previewLabel = mode === 'ai' && previewIx === 0 ? 'You' : `Player ${previewIx + 1}`;

    app.innerHTML = `<div class="setup gh${setupModeClass()}">${heroHtml(true)}
      <div class="setup-card gh-card panel setup-wide">
        <h2>New match</h2>
        <p class="muted mv-setup-lead">Painted valley map — <b>${mapTiles} tiles</b> for <b>${seatCountForMap} players</b> (smaller boards at 2–3, full valley at 4) · each player a different mythical people.${isAdmin ? '' : ' Launch peoples: <b>Dragon, Unicorn, Elf, Goblin</b>.'}</p>
        ${canResume ? `<div class="gh-resume"><div><b>Match in progress</b><span>Turn ${saved.state.turn}</span></div><button class="btn" id="resume">Continue</button></div>` : ''}
        <div class="gh-modes" id="mode">
          <button type="button" data-v="ai" class="gh-mode${mode === 'ai' ? ' on' : ''}"><span>🤖</span><b>Computer</b><small>You vs mythic rivals</small></button>
          <button type="button" data-v="local" class="gh-mode${mode === 'local' ? ' on' : ''}"><span>📱</span><b>Same device</b><small>2–4 players pass &amp; play</small></button>
          <button type="button" data-v="online" class="gh-mode${mode === 'online' ? ' on' : ''}"><span>🌐</span><b>Online</b><small>Invite rivals</small></button>
        </div>
        <div class="field ai-only">
          <span class="label">Computer rivals</span>
          ${countSeg('rivals', setup.rivalCount, 1, 3)}
          <p class="muted"><b>2–4 players total:</b> you plus ${setup.rivalCount} computer rival${setup.rivalCount === 1 ? '' : 's'} (pick a people for each seat).</p>
        </div>
        <div class="field local-only">
          <span class="label">Players on this device</span>
          ${countSeg('player-count', setup.playerCount, 2, 4)}
        </div>
        <div class="seats">${localBlocks.join('')}</div>
        <div class="mv-setup-preview panel">
        <h3>People’s rules — ${esc(previewLabel)}</h3>
        ${factionRulesDetailHtml(previewFac)}
        </div>
        <div class="online-only field" id="online-box"></div>
        <button type="button" class="btn big offline-only" id="start">Enter Mythvale <span class="gh-arrow" aria-hidden="true">»</span></button>
        <div class="gh-links"><button type="button" class="btn ghost sm" data-game-rules-open="${GAME_ID}">📖 Rules</button>${isAdmin ? '<button type="button" class="btn ghost sm" id="sim">🧪 Computer vs computer</button>' : ''}<a class="btn ghost sm" href="/"><span class="gh-arrow" aria-hidden="true">«</span> Game lobby</a></div>
      </div>
    </div>`;

    app.querySelectorAll('#mode [data-v]').forEach((b) => {
      b.onclick = () => { setup.mode = b.dataset.v; showSetup(); };
    });
    app.querySelectorAll('[data-rivals]').forEach((b) => {
      b.onclick = () => { setup.rivalCount = Number(b.dataset.rivals); showSetup(); };
    });
    app.querySelectorAll('[data-player-count]').forEach((b) => {
      b.onclick = () => { setup.playerCount = Number(b.dataset.playerCount); showSetup(); };
    });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      const on = () => { setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 18); };
      inp.oninput = on;
      inp.onchange = on;
    });
    app.querySelectorAll('[data-fid]').forEach((btn) => {
      btn.onclick = () => {
        assignSeatFaction(Number(btn.dataset.fseat), btn.dataset.fid);
        showSetup();
      };
    });
    $('#start').onclick = startGame;
    const simBtn = $('#sim');
    if (simBtn) simBtn.onclick = () => openSimSetup();
    const resume = $('#resume');
    if (resume) resume.onclick = () => startFrom(saved);
    if (Online && mode === 'online') Online.showLobby();
    else if (Online) Online.disconnect();
  }

  let olPrefs = {};
  try { olPrefs = JSON.parse(read('mythvale.olprefs') || '{}') || {}; } catch { olPrefs = {}; }
  const Online = window.BoardOnline ? window.BoardOnline.attach({
    apiPrefix: '/api/mythvale',
    title: 'Mythvale',
    onlineKey: 'mythvale.online',
    maxPlayers: 4,
    esc,
    toast: (m) => toast(m),
    sessionId,
    prefs: () => olPrefs,
    savePrefs: (p) => {
      olPrefs = p;
      try { localStorage.setItem('mythvale.olprefs', JSON.stringify(p)); } catch { /* ignore */ }
    },
    blurb: 'Invite up to three rivals for Mythvale — pick quick turns (2 minutes) or play long. Empty seats can be computer mythical peoples.',
    roundText: (g) => (g.round ? `turn ${g.round}` : ''),
    getG: () => G,
    isMyTurn: isMyOnlineTurn,
    showSetup: () => showSetup(),
    challengeExtra: () => ({ opts: { factions: setup.seats.map((s) => s.factionId) } }),
    enterOnline: (v) => {
      G = {
        mode: 'online',
        id: v.id,
        me: v.me,
        version: v.version,
        status: v.status,
        result: v.result,
        deadline: v.deadline || null,
        gmode: v.mode,
        skew: v.now ? v.now - Date.now() : 0,
        state: v.state,
        moved: true,
      };
      lastUiTurnKey = '';
      ui = { tool: '', fromId: null, swapA: null, cardId: null, rulesOpen: false, recapOpen: false, setupPreviewSeat: 0, rosterPeekSeat: null };
      render();
      if (G.state?.phase === 'over') maybeShowVictory(true);
      if (G.status === 'active' && G.gmode === 'quick') Online.tickClock();
    },
    applyView: (v) => {
      if (!G || G.mode !== 'online') return;
      Object.assign(G, {
        version: v.version,
        status: v.status,
        result: v.result,
        deadline: v.deadline || null,
      });
      if (v.now) G.skew = v.now - Date.now();
      const prevOver = G.state?.phase === 'over';
      const prevBattle = G.state?.lastBattle;
      if (v.state) G.state = v.state;
      clearActionTargets();
      render();
      maybeShowBattleFromState(prevBattle);
      if (G.state.phase === 'over') maybeShowVictory(prevOver);
      if (G.gmode === 'quick' && G.status === 'active') Online.tickClock();
    },
  }) : null;

  function boot() {
    const params = new URLSearchParams(location.search);
    if (params.has('home')) {
      try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
    }
    const gameId = params.get('game');
    if (gameId && Online) {
      showSetup();
      Online.openOnline(gameId);
      return;
    }
    const localId = params.get('local');
    if (localId && /^[a-z0-9]{4,40}$/i.test(localId)) {
      const fromShelf = window.BoardSaves?.getLocal('mythvale', localId);
      if (validSave(fromShelf)) {
        startFrom(fromShelf);
        return;
      }
      const here = loadSave();
      if (here && here.gid === localId) {
        startFrom(here);
        return;
      }
      if (window.BoardSaves) {
        app.innerHTML = '<p class="muted" style="text-align:center;margin:3rem;color:#f0e6d0">Loading your match…</p>';
        window.BoardSaves.load('mythvale', localId).then((g) => {
          if (validSave(g)) startFrom(g);
          else {
            showSetup();
            toast('That game couldn’t be found — it may have finished or been removed.');
          }
        });
      } else showSetup();
    } else showSetup();
  }

  addEventListener('popstate', () => {
    if (!G) showSetup();
    else render();
  });

  window.AhrensGameRules?.register(GAME_ID, openFullRulesModal);
  window.AhrensGameRules?.maybeOpenFromQuery();

  function myTurnNow() {
    if (!G?.state || G.state.phase === 'over') return false;
    if (ai.pending) return false;
    if (G.mode === 'online') return isMyOnlineTurn();
    const seat = activeTurnSeat();
    const pl = G.state.players[seat];
    return !!pl && !pl.ai && seat === viewerSeat();
  }
  if (window.TurnAlert) window.TurnAlert.watch(myTurnNow);

  boot();
})();