// Board game lobby: "Your games" — local saves in this browser plus online games across every board game.
(() => {
  const API_BASE = window.AHRENS_LABS_API_BASE || 'https://chess-accounts.matthewahrens.workers.dev';
  const CACHE_KEY = 'ahrensBoardGames.current';
  const GAMES = {
    dino: { name: 'Dino Dynasty', icon: '🦖', page: '/dino-board-game.html', img: '/img/dino-game/cover.webp', logo: '/img/dino-favicon-128.png?v=2' },
    hearthhold: { name: 'Oakhaven', icon: '🏰', page: '/oakhaven.html', img: '/img/hearthhold/cover.webp', logo: '/img/oakhaven-favicon-128.png?v=2' },
    atlantis: { name: 'Atlantis Expedition', icon: '🔱', page: '/atlantis.html', img: '/img/atlantis/cover.webp?v=2', logo: '/img/atlantis-favicon-128.png?v=3' },
    cauldron: { name: 'Cauldron Lane', icon: '⚗️', page: '/cauldron.html', img: '/img/cauldron/cover.webp?v=3', logo: '/img/cauldron-favicon-128.png?v=3' },
    heroes: { name: 'Hero League', icon: '🦸', page: '/heroes.html', img: '/img/heroes/cover.webp?v=2', logo: '/img/heroes-favicon-128.png?v=3' },
    masquerade: { name: 'The Masquerade Court', icon: '🎭', page: '/masquerade.html', img: '/img/masquerade/cover.webp?v=2', logo: '/img/masquerade-favicon-128.png?v=3' },
    whiteout: { name: 'Whiteout Station', icon: '❄️', page: '/whiteout.html', img: '/img/whiteout/cover.webp', logo: '/img/whiteout-favicon-96.png?v=1', adminOnly: true },
    mythvale: { name: 'Mythvale', icon: '🐉', page: '/mythvale', img: '/img/mythvale/cover.webp?v=4', logo: '/img/mythvale-favicon-128.png?v=7' },
    varsity: { name: 'Varsity Cup', icon: '🏆', page: '/varsity', img: '/img/varsity/cover.webp?v=4', logo: '/img/varsity-logo.png?v=4' },
  };
  const syncGameUrls = () => {
    const U = window.AhrensGameUrls;
    if (!U) return;
    Object.keys(GAMES).forEach((key) => {
      const p = U.play(key);
      if (p) GAMES[key].page = p;
      const r = U.rules(key);
      if (r) GAMES[key].rulesPage = r;
    });
  };
  syncGameUrls();
  const isAdmin = () => (window.AhrensGamesAdmin && window.AhrensGamesAdmin.isAdmin)
    ? window.AhrensGamesAdmin.isAdmin()
    : (() => {
      try { return (localStorage.getItem('ahrenslabs_email') || '').trim().toLowerCase() === 'calebahrens2011@gmail.com'; }
      catch { return false; }
    })();
  // "Surprise me": a random game against a random number of computer rivals (up to as many as the game seats).
  const MAX_RIVALS = { dino: 1, hearthhold: 1, atlantis: 1, cauldron: 3, heroes: 4, masquerade: 4 };
  const surprise = document.getElementById('surprise');
  if (surprise) {
    surprise.addEventListener('click', () => {
      const keys = Object.keys(MAX_RIVALS);
      const game = keys[Math.floor(Math.random() * keys.length)];
      const rivals = 1 + Math.floor(Math.random() * MAX_RIVALS[game]);
      const G = GAMES[game];
      surprise.disabled = true;
      surprise.textContent = `${G.icon} ${G.name}!`;
      const note = document.getElementById('surprise-note');
      if (note) note.textContent = `Against ${rivals} computer ${rivals === 1 ? 'rival' : 'rivals'} — here we go…`;
      setTimeout(() => location.assign(`${G.page}?home&surprise=${rivals}`), 700);
    });
    // Coming back with the browser's Back button shows the page as it was left.
    addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      surprise.disabled = false;
      surprise.textContent = '🎲 Surprise me';
      const note = document.getElementById('surprise-note');
      if (note) note.textContent = 'A random game against a random number of computers';
    });
  }
  const LEVELS = { easy: 'Easy', normal: 'Normal', medium: 'Normal', hard: 'Hard', brutal: 'Brutal' };
  const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

  const box = document.getElementById('my-games');
  if (!box) return;
  const list = box.querySelector('.mg-list');
  const note = box.querySelector('.mg-note');

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const read = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch {
      return null;
    }
  };
  const session = () => {
    try {
      return localStorage.getItem('ahrenslabs_sessionId') || '';
    } catch {
      return '';
    }
  };
  const shown = (game) => {
    const g = GAMES[game];
    if (!g) return false;
    if (g.adminOnly && !isAdmin()) return false;
    return true;
  };

  // Local games only count once a person has made a move; online games always count.
  const hhMoved = (s) => (s.round || 1) > 1 || (s.log || []).some((e) => e && e.who != null && s.players[e.who] && !s.players[e.who].ai);
  // Dino saves from before the moved flag existed keep showing.
  const dinoMoved = (d) => d.moved !== false;
  const BS = window.BoardSaves;
  const trifangxActive = (m) =>
    BS && typeof BS.isTrifangxSaveActive === 'function'
      ? BS.isTrifangxSaveActive(m)
      : (m.summary || {}).moved !== false && ((m.summary || {}).round || 0) > 0;

  function clearTrifangxPauseStorage(id) {
    if (!id) return;
    try {
      if (sessionStorage.getItem('trifangx_paused_save_id') === id) {
        sessionStorage.removeItem('trifangx_paused_save_id');
      }
      const raw = sessionStorage.getItem('trifangx_live_snapshot');
      if (raw) {
        const snap = JSON.parse(raw);
        if (snap && String(snap.pauseSaveId || '') === id) {
          sessionStorage.removeItem('trifangx_live_snapshot');
        }
      }
    } catch {
      /* ignore */
    }
  }
  const randomId = (prefix) => {
    const b = new Uint8Array(8);
    crypto.getRandomValues(b);
    return prefix + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  };

  // Games saved before the shared save list existed (one per game, in this browser only) join the list.
  function adoptOldSaves() {
    if (!BS) return;
    const hh = read('ahrensHearthhold.v1');
    if (hh && hh.state && hh.state.phase !== 'over' && Array.isArray(hh.state.players) && (hh.mode === 'ai' || hh.mode === 'local') && hhMoved(hh.state)) {
      if (!hh.gid) {
        hh.gid = randomId('hl');
        try {
          localStorage.setItem('ahrensHearthhold.v1', JSON.stringify(hh));
        } catch {
          /* ignore */
        }
      }
      if (!BS.getLocal('hearthhold', hh.gid) && !BS.list('hearthhold').some((m) => m.id === hh.gid)) {
        BS.put('hearthhold', hh.gid, hh, { mode: hh.mode, level: hh.level, names: hh.state.players.map((p) => p.name), round: hh.state.round, rounds: 12, moved: true });
      }
    }
    const dino = read('ahrensDinoBoardGame.v1');
    if (dino && dino.v === 1 && Array.isArray(dino.queue) && !dino.sim && !dino.past && !(dino.queue[0] && dino.queue[0].t === 'gameOver') && Array.isArray(dino.players) && dinoMoved(dino)) {
      if (!dino.gid) {
        dino.gid = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
        try {
          localStorage.setItem('ahrensDinoBoardGame.v1', JSON.stringify(dino));
        } catch {
          /* ignore */
        }
      }
      if (!BS.getLocal('dino', dino.gid) && !BS.list('dino').some((m) => m.id === dino.gid)) {
        BS.put('dino', dino.gid, dino, { mode: dino.ai != null ? 'ai' : 'local', level: dino.aiCfg && dino.aiCfg.level, names: dino.players.map((p) => p.name), round: dino.round || 1, rounds: dino.proto ? 15 : 18, moved: true });
      }
    }
    const atl = read('ahrensAtlantis.v1');
    const atlS = atl && atl.state;
    if (atlS && Array.isArray(atlS.map) && atl.gid && atlS.phase !== 'over' && Array.isArray(atlS.players) && Array.isArray(atlS.log) && (atl.mode === 'ai' || atl.mode === 'local')
      && (atlS.tide > 1 || atlS.log.some((l) => l && l.who != null && atlS.players[l.who] && !atlS.players[l.who].ai))
      && !BS.getLocal('atlantis', atl.gid) && !BS.list('atlantis').some((m) => m.id === atl.gid)) {
      BS.put('atlantis', atl.gid, atl, { mode: atl.mode, level: atl.level, names: atlS.players.map((p) => p.name), round: atlS.tide, rounds: 10, moved: true });
    }
    const mythvale = read('mythvale.save');
    const mvS = mythvale && mythvale.state;
    if (mvS && mvS.phase !== 'over' && mythvale.moved === true) {
      const gid = mythvale.gid || randomId('mv');
      mythvale.gid = gid;
      try { localStorage.setItem('mythvale.save', JSON.stringify(mythvale)); } catch { /* ignore */ }
      if (!BS.getLocal('mythvale', gid) && !BS.list('mythvale').some((m) => m.id === gid)) {
        const humans = (mvS.players || []).filter((p) => p && !p.ai).length;
        BS.put('mythvale', gid, mythvale, {
          mode: humans > 1 ? 'local' : 'ai',
          names: (mvS.players || []).map((p) => p.name),
          round: mvS.turn || 1,
          rounds: 30,
          moved: true,
        });
      }
    }
    const varsity = read('varsity.save');
    const varS = varsity && varsity.state;
    if (varS && varS.phase !== 'over' && varsity.moved === true) {
      const gid = varsity.gid || randomId('vc');
      varsity.gid = gid;
      try { localStorage.setItem('varsity.save', JSON.stringify(varsity)); } catch { /* ignore */ }
      if (!BS.getLocal('varsity', gid) && !BS.list('varsity').some((m) => m.id === gid)) {
        const humans = (varS.players || []).filter((p) => p && !p.ai).length;
        BS.put('varsity', gid, varsity, {
          mode: humans > 1 ? 'local' : 'ai',
          names: (varS.players || []).map((p) => p.name),
          round: varS.week || 1,
          rounds: 12,
          moved: true,
        });
      }
    }
  }

  function savedItem(m) {
    const s = m.summary || {};
    const r = s.round || 1;
    const names = (s.names || []).join(' vs ');
    return {
      game: m.game,
      id: m.id,
      href: `${GAMES[m.game].page}?local=${encodeURIComponent(m.id)}`,
      who: s.mode === 'ai' ? `vs Computer${LEVELS[s.level] ? ` · ${LEVELS[s.level]}` : ''}` : `${names || 'Two players'} · same device`,
      note: m.game === 'hearthhold'
        ? `${SEASONS[(r - 1) % 4]}, year ${Math.floor((r - 1) / 4) + 1} · round ${r} of ${s.rounds || 12}`
        : m.game === 'atlantis'
          ? `Tide ${r} of ${s.rounds || 10}`
          : m.game === 'cauldron'
            ? `Day ${r} of ${s.rounds || 28}`
            : m.game === 'heroes'
              ? `Plaza ${s.round || 0} of ${s.rounds || 12}`
              : m.game === 'masquerade'
                ? `Top Favor ⭐${s.favor || 0} of 7`
                : m.game === 'mythvale'
                  ? `Turn ${r}`
                  : m.game === 'varsity'
                    ? `Week ${r} of ${s.rounds || 12}`
                    : m.game === 'trifangx'
                  ? `${s.names && s.names[0] ? s.names[0] : 'vs TrifangX'} · move ${(s.round || 1) * 2 - 1}${s.side ? ` · ${s.side}` : ''}`
                  : `Round ${r}${s.rounds ? ` of ${s.rounds}` : ''}`,
      where: m.local === false ? 'cloud' : 'local',
      updatedAt: m.updatedAt || 0,
      removable: true,
    };
  }

  function localGames() {
    if (!BS) return [];
    return BS.list()
      .filter((m) => {
        if (!shown(m.game)) return false;
        if (m.game === 'trifangx') return trifangxActive(m);
        if (m.game === 'mythvale' || m.game === 'varsity') {
          return BS.isLaunchSaveInProgress(m);
        }
        return !m.summary || m.summary.moved !== false;
      })
      .map(savedItem);
  }

  const invitedMe = (g) => (g.needsMe != null ? g.needsMe : g.status === 'pending' && g.me === 1);
  // A game that ended while you were away stays your turn until you've opened it and seen how it ended.
  const myMove = (g) => invitedMe(g) || !!g.unseen || (g.status === 'active' && g.turn === g.me);
  function onlineItem(g) {
    const invited = invitedMe(g);
    const yours = myMove(g);
    let note;
    if (g.status === 'pending') {
      note = invited
        ? `<b>${(g.seats || 2) > 2 ? 'Invited you' : 'Challenged you'}</b> — open to Accept or Decline${g.mode === 'quick' ? ' (90s)' : ''}`
        : (g.mode === 'quick' ? 'Waiting — expires in 90s' : 'Waiting for them to accept');
    }
    else note = `${yours ? '<b>Your turn</b>' : 'Their turn'}${g.round ? ` · round ${g.round}${g.game === 'hearthhold' ? ' of 12' : ''}` : ''}`;
    return {
      game: g.game,
      href: `${GAMES[g.game].page}?game=${encodeURIComponent(g.id)}`,
      who: `vs ${g.opp || 'a player'}`,
      noteHtml: `${note} · ${g.mode === 'quick' ? '⚡ quick' : '🐢 long'}`,
      where: 'online',
      yours,
      invite: invited && g.status === 'pending',
    };
  }

  function card(it) {
    const G = GAMES[it.game];
    const tag = it.where === 'online' ? '🌐 Online' : session() ? '☁️ Saved to your account' : '💾 This device';
    const x = it.removable ? `<button class="mg-x" data-remove="${esc(it.game)}" data-id="${esc(it.id)}" title="Remove this saved game" aria-label="Remove this saved game">✕</button>` : '';
    return `<div class="mg-item"><a class="mg-card${it.yours ? ' yours' : ''}${it.invite ? ' invite' : ''}" href="${it.href}">
      <img class="mg-logo" src="${G.logo}" alt="" loading="lazy">
      <span class="mg-body">
        <span class="mg-game">${G.icon} ${G.name}<small>${tag}</small></span>
        <b class="mg-who">${esc(it.who)}</b>
        <span class="mg-state">${it.noteHtml || esc(it.note)}</span>
      </span>
      ${it.invite ? '<span class="mg-flag invite">Accept / Decline</span>' : it.yours ? '<span class="mg-flag">Your move</span>' : ''}
    </a>${x}</div>`;
  }

  let lastOnline = [];
  let lastStatus = 'done';
  let lastItems = [];
  let dialog = null;
  function confirmRemove(it) {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'mg-dialog';
      document.body.appendChild(dialog);
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close('cancel');
      });
      dialog.addEventListener('close', () => {
        const target = dialog.target;
        dialog.target = null;
        if (dialog.returnValue !== 'remove' || !target) return;
        if (target.game === 'trifangx') clearTrifangxPauseStorage(target.id);
        BS.remove(target.game, target.id);
        render(lastOnline, lastStatus);
      });
    }
    const G = GAMES[it.game];
    dialog.target = { game: it.game, id: it.id };
    dialog.returnValue = '';
    dialog.innerHTML = `<form method="dialog">
      <h2>Remove this game?</h2>
      <div class="mg-dialog-game"><img class="mg-logo" src="${G.logo}" alt=""><span><b>${G.icon} ${G.name}</b><span>${esc(it.who)}</span><small>${esc(it.note)}</small></span></div>
      <p>It will be gone from Your games${session() ? ' on all your devices' : ''}. This can’t be undone.</p>
      <div class="mg-dialog-btns"><button value="cancel" class="mg-keep" autofocus>Keep it</button><button value="remove" class="mg-remove">Remove game</button></div>
    </form>`;
    dialog.showModal();
  }
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b || !BS) return;
    e.preventDefault();
    e.stopPropagation();
    const it = lastItems.find((x) => x.game === b.dataset.remove && x.id === b.dataset.id);
    if (it) confirmRemove(it);
  });

  window.addEventListener('boardsaves:removed', () => render(lastOnline, lastStatus));
  window.addEventListener('storage', (ev) => {
    if (!ev || !ev.key || !String(ev.key).includes('ahrensBoardSaves.index')) return;
    render(lastOnline, lastStatus);
  });

  function render(online, status) {
    lastOnline = online;
    lastStatus = status;
    // One card per game: the same game can be reported by both the online list and the saved games.
    const seen = new Set();
    const items = online.map(onlineItem).concat(localGames()).filter((it) => !seen.has(it.href) && seen.add(it.href));
    lastItems = items;
    items.sort((a, b) => (b.yours ? 1 : 0) - (a.yours ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    list.innerHTML = items.map(card).join('');
    const waiting = items.filter((x) => x.yours).length;
    box.querySelector('.mg-count').textContent = waiting ? `${waiting} waiting on you` : '';
    note.textContent = status === 'loading' && !items.length
      ? 'Checking your online games…'
      : status === 'error'
        ? 'Couldn’t load your online games right now.'
        : items.length
          ? ''
          : 'No games in progress. Pick a box below to start one!';
    box.hidden = !items.length && status !== 'loading' && !session();
  }

  adoptOldSaves();
  const signedIn = !!session();
  let cached = [];
  try {
    cached = signedIn ? JSON.parse(sessionStorage.getItem(CACHE_KEY) || '[]') : [];
  } catch {
    cached = [];
  }
  render(cached, signedIn ? 'loading' : 'done');
  if (!signedIn) return;
  const alertTurns = () => window.TurnAlert && window.TurnAlert.set(cached.some(myMove));
  alertTurns();

  // Coming back to this tab picks up games removed or played on other devices (at most every 20s).
  let lastFetch = 0;
  const liveSockets = new Map();
  const liveSocketPings = new WeakMap();
  let liveRefreshTimer = null;
  const livePath = {
    dino: '/api/dino/live',
    hearthhold: '/api/oakhaven/live',
    atlantis: '/api/atlantis/live',
    cauldron: '/api/cauldron/live',
    heroes: '/api/heroes/live',
    masquerade: '/api/masquerade/live',
  };
  function syncLiveSockets(games) {
    const current = new Map((games || [])
      .filter((g) => livePath[g.game] && g.id && (g.status === 'pending' || g.status === 'active'))
      .map((g) => [`${g.game}:${g.id}`, g]));
    for (const [key, ws] of liveSockets) {
      if (current.has(key)) continue;
      liveSockets.delete(key);
      clearInterval(liveSocketPings.get(ws));
      try { ws.close(); } catch { /* already closed */ }
    }
    for (const [key, game] of current) {
      const existing = liveSockets.get(key);
      if (existing && (existing.readyState === WebSocket.CONNECTING || existing.readyState === WebSocket.OPEN)) continue;
      const path = livePath[game.game];
      const wsUrl = `${API_BASE.replace(/^http/, 'ws')}${path}?id=${encodeURIComponent(game.id)}&session=${encodeURIComponent(session())}`;
      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        continue;
      }
      liveSockets.set(key, ws);
      liveSocketPings.set(ws, setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.send('ping'); } catch { /* connection closed */ }
        }
      }, 30000));
      ws.addEventListener('message', (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (!message || message.type !== 'state') return;
        // The first frame is the current snapshot. Refreshing also catches updates that raced
        // with the initial lobby request; later frames keep the turn dot and cards current.
        clearTimeout(liveRefreshTimer);
        liveRefreshTimer = setTimeout(() => refresh(true), 150);
      });
      ws.addEventListener('close', () => {
        clearInterval(liveSocketPings.get(ws));
        if (liveSockets.get(key) !== ws) return;
        liveSockets.delete(key);
        setTimeout(() => syncLiveSockets(cached), 3000);
      });
      ws.addEventListener('error', () => {
        try { ws.close(); } catch { /* already closed */ }
      });
    }
  }
  const refresh = (afterResume = false) => {
    if (!session() || (!afterResume && Date.now() - lastFetch < 20000)) return;
    lastFetch = Date.now();
    load(false);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  addEventListener('focus', refresh);
  addEventListener('pageshow', (e) => {
    if (e.persisted) refresh(true);
  });
  // Chrome can freeze a background page while the Chromebook sleeps. Refresh as soon as the
  // page is resumed so the cached turn state and favicon are updated without opening the tab.
  document.addEventListener('resume', () => refresh(true));
  addEventListener('online', () => refresh(true));
  // Fallback polling discovers new challenges and recovers if a live socket cannot connect.
  // Check every 30 seconds while an online game is waiting on the other player, otherwise every 90 seconds.
  let quietTicks = 0;
  setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    if (cached.some((g) => !myMove(g)) || ++quietTicks >= 3) {
      quietTicks = 0;
      refresh();
    }
  }, 30000);

  const authHeaders = () => ({ Authorization: `Bearer ${session()}` });

  function applyLobbyData(data, gamesRaw) {
    const games = (gamesRaw || data.games || []).filter((g) => shown(g.game));
    const allGames = gamesRaw || data.games || [];
    if (window.AhrensChallengeAlert && typeof window.AhrensChallengeAlert.sync === 'function') {
      window.AhrensChallengeAlert.sync(allGames);
    }
    if (BS && data.saves) BS.merge(data.saves);
    if (window.AhrensGamesIntro && 'introSeen' in data) window.AhrensGamesIntro.fromServer(data.introSeen);
    if (data.settings) {
      try {
        localStorage.setItem(`ahrensGames.settings:${localStorage.getItem('ahrenslabs_userId') || ''}`, JSON.stringify(data.settings));
      } catch {
        /* storage blocked */
      }
    }
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(games));
    } catch {
      /* storage blocked */
    }
    cached = games;
    syncLiveSockets(games);
    render(games, 'done');
    alertTurns();
  }

  function fetchSavesIndex() {
    return fetch(`${API_BASE}/api/board-games/saves-index`, { headers: authHeaders() }).then((r) => {
      if (r.status === 401) return { games: [], signedOut: true };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function load(full) {
    if (session() && window.AhrensPresence) window.AhrensPresence.start();
    if (!full) {
      const ca = window.AhrensChallengeAlert;
      const snap = ca && typeof ca.getSnapshot === 'function' ? ca.getSnapshot() : null;
      if (snap && Date.now() - snap.at < 50000) {
        fetchSavesIndex()
          .then((data) => applyLobbyData(data, snap.games))
          .catch(() => render(cached, 'error'));
        return;
      }
      Promise.all([
        fetch(`${API_BASE}/api/board-games/online`, { headers: authHeaders() }),
        fetch(`${API_BASE}/api/board-games/saves-index`, { headers: authHeaders() }),
      ])
        .then(([rg, rs]) => {
          if (rg.status === 401 || rs.status === 401) return { games: [], signedOut: true };
          if (!rg.ok || !rs.ok) throw new Error('HTTP');
          return Promise.all([rg.json(), rs.json()]).then(([og, savesData]) => ({
            ...savesData,
            games: (og.games || []),
          }));
        })
        .then((data) => applyLobbyData(data))
        .catch(() => render(cached, 'error'));
      return;
    }
    fetch(`${API_BASE}/api/board-games/current`, { headers: authHeaders() })
      .then((r) => {
        if (r.status === 401) return { games: [], signedOut: true };
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then((data) => applyLobbyData(data))
      .catch(() => render(cached, 'error'));
  }

  lastFetch = Date.now();
  load(true);
})();
