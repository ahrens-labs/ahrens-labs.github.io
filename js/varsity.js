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
    flag_g: 'flag', wrestling_b: 'wrestling',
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

  function venueKey(sportId) {
    return SPORT_ART[sportId] || 'football';
  }

  function venueBgUrl(sportId) {
    return `/img/varsity/venue-${venueKey(sportId)}.webp?v=${VENUE_IMG_V}`;
  }

  let rollBusy = false;
  let aiRollBusy = false;

  function isHumanSeat(seat) {
    return !!(G && G.state.players[seat] && !G.state.players[seat].ai);
  }

  function humanSeats() {
    if (!G) return [];
    return G.state.players.map((p, i) => (!p.ai ? i : -1)).filter((i) => i >= 0);
  }

  const D6_SVG = (fill) =>
    `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="10" y="10" width="80" height="80" rx="14" fill="${fill}" stroke="#fff" stroke-width="4"/><rect x="20" y="20" width="60" height="60" rx="10" fill="rgba(255,255,255,0.2)"/></svg>`;

  function d6Track(rolled) {
    return `<div class="d6-track" aria-hidden="true">${[1, 2, 3, 4, 5, 6].map((n) => {
      const ok = n >= 4;
      const hit = rolled === n;
      return `<i class="${ok ? 'ok' : 'no'}${hit ? ' hit' : ''}">${n}</i>`;
    }).join('')}</div>`;
  }

  function teamRevealKey(contest, seg, seat) {
    return `g:${contest.matchupIndex}:${seg}:${seat}`;
  }

  function teamEntryFromMatchup(m, seat) {
    if (seat === m.homeSeat) {
      return { seat, school: m.homeSchool, athlete: m.homeAthlete, dice: m.homeDice, base: m.homeBase };
    }
    return { seat, school: m.awaySchool, athlete: m.awayAthlete, dice: m.awayDice, base: m.awayBase };
  }

  function nextRevealTarget(c) {
    if (!c) return null;
    if (c.team) {
      if (E.teamContestDone(c)) return null;
      const m = E.currentMatchup(c);
      if (!m) return null;
      const seg = c.segment;
      const dieIx = seg % 2;
      for (const seat of [m.homeSeat, m.awaySeat]) {
        if (!G.state.resolveRevealed[teamRevealKey(c, seg, seat)]) {
          const entry = teamEntryFromMatchup(m, seat);
          return { seat, i: dieIx, value: entry.dice[dieIx], entry, team: true };
        }
      }
      return null;
    }
    for (const e of c.entries) {
      for (let i = 0; i < (e.dice || []).length; i++) {
        if (!G.state.resolveRevealed[`${e.seat}:${i}`]) {
          return { seat: e.seat, i, value: e.dice[i], entry: e };
        }
      }
    }
    return null;
  }

  function nextManualRevealTarget(c) {
    const t = nextRevealTarget(c);
    if (!t || !isHumanSeat(t.seat)) return null;
    return t;
  }

  function bigPlayLine(sportId, value) {
    if (value < 4) return '';
    const k = venueKey(sportId);
    const big = value >= 6;
    const map = {
      football: big ? 'PICK-SIX!' : 'BIG GAIN!',
      basketball: big ? 'SLAM DUNK!' : 'AND-1!',
      soccer: big ? 'GOOOAL!' : 'Great shot!',
      volleyball: big ? 'ACE!' : 'Spike!',
      flag: big ? 'PICK-6!' : 'Long touchdown!',
      wrestling: big ? 'PIN!' : 'Takedown!',
      baseball: big ? 'HOME RUN!' : 'Extra bases!',
      softball: big ? 'HOME RUN!' : 'Rally hit!',
      track: big ? 'NEW PR!' : 'Strong leg!',
      xc: big ? 'KICK!' : 'Surge!',
      gymnastics: big ? 'STICK IT!' : 'Big routine!',
    };
    return map[k] || (big ? 'BIG PLAY!' : 'Strong play!');
  }

  function showFieldPlayCallout(sportId, value, who, good) {
    const stage = document.querySelector('.vc-venue-stage');
    if (!stage) return;
    stage.querySelectorAll('.vc-play-callout').forEach((el) => el.remove());
    if (!good) return;
    const line = bigPlayLine(sportId, value);
    if (!line) return;
    const el = document.createElement('div');
    el.className = `vc-play-callout${value >= 6 ? ' mega' : ''}`;
    el.innerHTML = `<span class="vc-play-who">${who}</span><b>${esc(line)}</b><small>Die ${value}</small>`;
    stage.appendChild(el);
    window.setTimeout(() => el.classList.add('show'), 20);
    window.setTimeout(() => {
      el.classList.remove('show');
      window.setTimeout(() => el.remove(), 400);
    }, value >= 6 ? 2200 : 1600);
  }

  function pulseFieldAthlete(seat, good, value) {
    const el = document.querySelector(`.vc-field-ath[data-seat="${seat}"]`);
    if (!el) return;
    el.classList.remove('cheer', 'miss', 'big-play', 'with-ball');
    void el.offsetWidth;
    el.classList.add(good ? 'cheer' : 'miss');
    if (good) el.classList.add('big-play', 'with-ball');
    const c = G && G.state.lastResults[G.state.resolveIndex];
    if (c) playSportMoment(seat, c.sportId, good ? (value || 4) : 2);
  }

  function revealDieOnly(seat, i) {
    const r = E.apply(G.state, mySeat(), { t: 'revealDie', seat, i });
    if (!r.ok) return false;
    G.moved = true;
    save();
    return true;
  }

  function runOpponentRollAnim(target, done) {
    const c = G.state.lastResults[G.state.resolveIndex];
    const value = target.value;
    const good = value >= 4;
    const who = `${esc(target.entry.school)}`;
    pulseFieldAthlete(target.seat, good, value);
    const floater = document.createElement('div');
    floater.className = `vc-field-die${good ? ' good' : ' bad'}`;
    floater.textContent = '?';
    const stage = document.querySelector('.vc-venue-stage');
    (stage || document.body).appendChild(floater);
    let spin = window.setInterval(() => {
      floater.textContent = String(1 + Math.floor(Math.random() * 6));
    }, 65);
    window.setTimeout(() => {
      clearInterval(spin);
      floater.textContent = String(value);
      floater.classList.add('land');
      showFieldPlayCallout(c.sportId, value, who, good);
      G.flashCheer = { seat: target.seat, i: target.i, good };
      window.setTimeout(() => {
        floater.remove();
        done();
      }, good ? 900 : 520);
    }, 750);
  }

  function drainAiRolls() {
    if (rollBusy || aiRollBusy || !G || G.state.phase !== 'resolve') return;
    const c = G.state.lastResults[G.state.resolveIndex];
    const t = nextRevealTarget(c);
    if (!t || isHumanSeat(t.seat)) return;
    aiRollBusy = true;
    runOpponentRollAnim(t, () => {
      if (revealDieOnly(t.seat, t.i)) {
        aiRollBusy = false;
        render();
        window.setTimeout(drainAiRolls, 80);
      } else {
        aiRollBusy = false;
      }
    });
  }

  const FIELD_SLOTS = [
    { x: 14, y: 58 },
    { x: 36, y: 44 },
    { x: 58, y: 52 },
    { x: 78, y: 40 },
  ];

  function slotForContestEntry(c, seat) {
    if (c && c.team) {
      const m = E.currentMatchup(c);
      if (m) {
        if (seat === m.homeSeat) return FIELD_SLOTS[0];
        if (seat === m.awaySeat) return FIELD_SLOTS[3];
      }
    }
    const i = (c.entries || []).findIndex((e) => e.seat === seat);
    return FIELD_SLOTS[Math.max(0, i)];
  }

  function playSportMoment(seat, sportId, value) {
    const stage = document.querySelector('.vc-venue-stage');
    const c = G && G.state.lastResults[G.state.resolveIndex];
    if (!stage || !c) return;
    const slot = slotForContestEntry(c, seat);
    stage.style.setProperty('--ax', `${slot.x}%`);
    stage.style.setProperty('--ay', `${slot.y}%`);
    stage.dataset.momentSeat = String(seat);
    const intense = value >= 6 ? 'big' : value >= 4 ? 'good' : 'ok';
    stage.classList.remove('vc-moment', 'vc-moment-ok', 'vc-moment-good', 'vc-moment-big');
    void stage.offsetWidth;
    stage.classList.add('vc-moment', `vc-moment-${intense}`);
    window.setTimeout(() => {
      stage.classList.remove('vc-moment', 'vc-moment-ok', 'vc-moment-good', 'vc-moment-big');
      delete stage.dataset.momentSeat;
    }, intense === 'big' ? 1400 : 1100);
  }

  function revealedDiceSum(e) {
    let s = 0;
    (e.dice || []).forEach((d, i) => {
      if (G.state.resolveRevealed[`${e.seat}:${i}`]) s += d;
    });
    return s;
  }

  /** Top-down % positions tuned to venue art (goals L/R, hoops L/R, net center, diamond middle). */
  const COURT_LAYOUT = {
    basketball: {
      ball: [50, 50],
      goalHome: [11, 50],
      goalAway: [89, 50],
      hoopAway: [89, 50],
      hoopHome: [11, 50],
      wobble: 2.4,
      home: [[24, 50], [28, 38], [28, 62], [36, 44], [36, 56]],
      away: [[76, 50], [72, 38], [72, 62], [64, 44], [64, 56]],
    },
    soccer: {
      ball: [50, 50],
      goalHome: [7, 50],
      goalAway: [93, 50],
      wobble: 2.8,
      home: [[10, 50], [20, 34], [20, 66], [30, 50], [38, 48]],
      away: [[90, 50], [80, 34], [80, 66], [70, 50], [62, 52]],
    },
    football: {
      ball: [28, 50],
      goalHome: [93, 50],
      goalAway: [7, 50],
      wobble: 2.2,
      home: [[22, 50], [26, 42], [26, 58], [30, 36], [30, 64]],
      away: [[74, 50], [70, 42], [70, 58], [78, 38], [78, 62]],
    },
    flag: {
      ball: [24, 50],
      goalHome: [92, 50],
      goalAway: [8, 50],
      wobble: 3.2,
      home: [[20, 50], [24, 40], [24, 60], [32, 45], [32, 55]],
      away: [[76, 50], [72, 40], [72, 60], [68, 46], [68, 54]],
    },
    volleyball: {
      ball: [48, 46],
      wobble: 2,
      home: [[38, 34], [38, 50], [38, 66], [26, 42], [26, 58]],
      away: [[62, 34], [62, 50], [62, 66], [74, 42], [74, 58]],
    },
    baseball: {
      ball: [50, 48],
      goalHome: [72, 40],
      goalAway: [72, 40],
      wobble: 1.4,
      home: [[50, 48], [50, 58], [58, 50], [54, 40], [42, 50]],
      away: [[48, 56], [55, 52], [44, 52], [50, 64], [40, 54]],
    },
    softball: {
      ball: [50, 48],
      goalHome: [70, 38],
      goalAway: [70, 38],
      wobble: 1.4,
      home: [[50, 48], [50, 58], [58, 50], [54, 40], [42, 50]],
      away: [[48, 56], [54, 52], [45, 52], [50, 64], [41, 54]],
    },
  };

  function courtLayout(vk) {
    return COURT_LAYOUT[vk] || COURT_LAYOUT.basketball;
  }

  let courtSimRaf = 0;
  let courtSimT0 = 0;

  function stopCourtSim() {
    if (courtSimRaf) cancelAnimationFrame(courtSimRaf);
    courtSimRaf = 0;
  }

  function startCourtSim(vk) {
    stopCourtSim();
    const layer = document.querySelector('.vc-court-sim');
    if (!layer) return;
    courtSimT0 = performance.now();
    const tick = (t) => {
      const dt = (t - courtSimT0) / 1000;
      const amp = Number(layer.dataset.wobble || 2.5);
      layer.querySelectorAll('.vc-dot').forEach((el) => {
        const bx = Number(el.dataset.bx);
        const by = Number(el.dataset.by);
        const phase = Number(el.dataset.phase || 0);
        const ox = Math.sin(dt * 1.15 + phase) * amp;
        const oy = Math.cos(dt * 1.35 + phase * 1.2) * (amp * 0.62);
        el.style.left = `${bx + ox}%`;
        el.style.top = `${by + oy}%`;
      });
      const ball = layer.querySelector('.vc-sim-ball');
      if (ball && !ball.classList.contains('vc-sim-ball--strike')) {
        const bx = Number(ball.dataset.bx || 50);
        const by = Number(ball.dataset.by || 50);
        ball.style.left = `${bx + Math.sin(dt * 2.1) * (amp * 0.75)}%`;
        ball.style.top = `${by + Math.cos(dt * 1.9) * (amp * 0.55)}%`;
      }
      courtSimRaf = requestAnimationFrame(tick);
    };
    courtSimRaf = requestAnimationFrame(tick);
  }

  function runCourtPlayAnim(play, vk) {
    const layer = document.querySelector('.vc-court-sim');
    if (!layer || !play) return;
    const ball = layer.querySelector('.vc-sim-ball');
    const atk = play.side || 'home';
    const L = courtLayout(vk);
    const pt = (xy) => ({ x: xy[0], y: xy[1] });
    const goalHome = pt(L.goalHome || [93, 50]);
    const goalAway = pt(L.goalAway || [7, 50]);
    const hoopHome = pt(L.hoopHome || L.goalHome || [11, 50]);
    const hoopAway = pt(L.hoopAway || L.goalAway || [89, 50]);
    let target = { x: L.ball[0], y: L.ball[1] };
    if (play.kind === 'goal' || play.kind === 'td' || play.kind === 'fg') {
      target = atk === 'home' ? goalAway : goalHome;
    } else if (play.kind === '3pt' || play.kind === '2pt' || play.kind === 'fastbreak') {
      target = atk === 'home' ? hoopAway : hoopHome;
    } else if (play.kind === 'homer' || play.kind === 'run') {
      target = pt(L.goalHome || [72, 40]);
    } else if (play.kind === 'rally' || play.kind === 'set') {
      target = atk === 'home' ? { x: 56, y: 38 } : { x: 44, y: 38 };
    }
    if (ball) {
      ball.classList.add('vc-sim-ball--strike');
      ball.style.left = `${target.x}%`;
      ball.style.top = `${target.y}%`;
      window.setTimeout(() => ball.classList.remove('vc-sim-ball--strike'), 900);
    }
    layer.querySelectorAll(`.vc-dot-${atk === 'home' ? 'home' : 'away'}`).forEach((el, i) => {
      el.classList.add('vc-dot-burst');
      window.setTimeout(() => el.classList.remove('vc-dot-burst'), 700);
    });
    const stage = document.querySelector('.vc-venue-stage');
    if (stage && play.text) {
      showFieldPlayCallout(G.state.lastResults[G.state.resolveIndex].sportId, play.kind === 'td' || play.kind === 'goal' ? 6 : 4, esc(play.text.split(' ')[0]), true);
    }
  }

  function maybeAnimateTeamPlay(c) {
    if (!c || !c.team || !c._lastPlayAnim) return;
    const m = E.currentMatchup(c);
    const key = `${G.state.resolveIndex}:${c.matchupIndex}:${c.segment}:${m ? m.plays.length : 0}`;
    if (G._courtAnimKey === key) return;
    G._courtAnimKey = key;
    runCourtPlayAnim(c._lastPlayAnim, venueKey(c.sportId));
  }

  function teamCourtSimHtml(m, vk) {
    if (!m) return '';
    const L = courtLayout(vk);
    const hC = G.state.players[m.homeSeat].color;
    const aC = G.state.players[m.awaySeat].color;
    const dot = (side, xy, i) => {
      const [bx, by] = xy;
      return `<span class="vc-dot vc-dot-${side}" data-side="${side}" data-bx="${bx}" data-by="${by}" data-phase="${i * 1.1}" style="left:${bx}%;top:${by}%;--dc:${side === 'home' ? hC : aC}"></span>`;
    };
    const homeDots = L.home.map((xy, i) => dot('home', xy, i)).join('');
    const awayDots = L.away.map((xy, i) => dot('away', xy, i)).join('');
    const ball = GAME_BALL[vk] || '⚽';
    const [bx, by] = L.ball;
    return `<div class="vc-court-sim vc-court-${vk}" data-wobble="${L.wobble || 2.5}" aria-hidden="true">
      <span class="vc-sim-ball" data-bx="${bx}" data-by="${by}">${ball}</span>
      ${homeDots}${awayDots}
    </div>`;
  }

  function fieldActorsHtml(c, focusSeat, vk) {
    if (!c) return '';
    if (c.team) return teamCourtSimHtml(E.currentMatchup(c), vk);
    let lineup = c.entries || [];
    let slots = FIELD_SLOTS;
    return lineup.map((e, i) => {
      const ath = athleteByName(e.athlete);
      if (!ath) return '';
      const slot = slots[i] || FIELD_SLOTS[0];
      const active = focusSeat === e.seat;
      const cheer = G.flashCheer && G.flashCheer.seat === e.seat;
      let cls = `vc-field-ath vc-ath-${vk}`;
      if (active) cls += ' active';
      else cls += ' playing';
      if (cheer) cls += cheer.good ? ' cheer' : ' miss';
      const school = esc((e.school || '').split(/\s+/)[0]);
      return `<div class="${cls}" data-seat="${e.seat}" data-slot="${i}" style="--fx:${slot.x}%;--fy:${slot.y}%;--fz:${i + 1};--slot:${i};--sc:${athleteSc(ath)}">
        <span class="vc-ath-shadow" aria-hidden="true"></span>
        <img src="${athleteArtSrc(ath)}" alt="" loading="lazy" draggable="false">
        <span class="vc-field-label">${school}</span>
      </div>`;
    }).join('');
  }

  const GAME_BALL = {
    football: '🏈', basketball: '🏀', soccer: '⚽', volleyball: '🏐', flag: '🏈',
    wrestling: '🤼', baseball: '⚾', softball: '🥎', track: '🏃', xc: '🏃', gymnastics: '🤸',
  };

  function sportPlayLayer(sportId) {
    const k = venueKey(sportId);
    const ball = GAME_BALL[k] || '⚽';
    const markers = {
      basketball: '<span class="vc-court-mark vc-hoop vc-hoop-l" aria-hidden="true"></span><span class="vc-court-mark vc-hoop vc-hoop-r" aria-hidden="true"></span>',
      volleyball: '<span class="vc-court-mark vc-net" aria-hidden="true"></span>',
      football: '<span class="vc-court-mark vc-endzone" aria-hidden="true"></span>',
      flag: '<span class="vc-court-mark vc-endzone" aria-hidden="true"></span>',
      soccer: '<span class="vc-court-mark vc-goal-l" aria-hidden="true"></span><span class="vc-court-mark vc-goal-r" aria-hidden="true"></span>',
      baseball: '<span class="vc-court-mark vc-mound" aria-hidden="true"></span>',
      softball: '<span class="vc-court-mark vc-mound" aria-hidden="true"></span>',
      track: '<span class="vc-court-mark vc-lanes" aria-hidden="true"></span>',
      xc: '<span class="vc-court-mark vc-trail" aria-hidden="true"></span>',
      gymnastics: '<span class="vc-court-mark vc-beam" aria-hidden="true"></span>',
      wrestling: '<span class="vc-court-mark vc-mat" aria-hidden="true"></span>',
    };
    return `<div class="vc-ball-play vc-ball-play-${k}">
      ${markers[k] || ''}
      <span class="vc-game-ball" aria-hidden="true">${ball}</span>
      <span class="vc-game-ball vc-ball-trail" aria-hidden="true">${ball}</span>
    </div>`;
  }

  function playD6Roll(value, heading, sub, onDone, fieldCtx) {
    rollBusy = true;
    const good = value >= 4;
    const host = document.body;
    const overlay = document.createElement('div');
    overlay.className = 'vc-roll-overlay';
    overlay.innerHTML = `<div class="vc-roll-card" role="status" aria-live="polite" aria-labelledby="vc-roll-title">
      <h2 id="vc-roll-title">${heading}</h2>
      <p class="vc-roll-sub">${sub}</p>
      <div class="d6 neutral" id="vc-d6">${D6_SVG('#78858c')}<span>?</span></div>
      <div id="vc-d6-track">${d6Track()}</div>
      <p class="vc-roll-msg" id="vc-roll-msg">Strong roll is <b>4–6</b> — tap Roll!</p>
      <div class="actions"><button type="button" class="btn" id="vc-roll-go">🎲 Roll</button></div>
    </div>`;
    host.appendChild(overlay);
    const card = overlay.querySelector('.vc-roll-card');
    const die = overlay.querySelector('#vc-d6');
    const num = die.querySelector('span');
    const go = overlay.querySelector('#vc-roll-go');
    let spin;
    let landTimer;
    let finished = false;
    const close = () => {
      if (finished) return;
      finished = true;
      clearInterval(spin);
      clearTimeout(landTimer);
      card.classList.add('out');
      window.setTimeout(() => {
        overlay.remove();
        rollBusy = false;
        onDone();
      }, 240);
    };
    const runRoll = () => {
      go.hidden = true;
      die.classList.add('spin');
      spin = setInterval(() => {
        num.textContent = String(1 + Math.floor(Math.random() * 6));
      }, 70);
      landTimer = window.setTimeout(() => {
        clearInterval(spin);
        die.classList.remove('spin');
        die.classList.add('land');
        die.classList.remove('neutral');
        die.classList.add(good ? 'success' : 'failure');
        num.textContent = String(value);
        overlay.querySelector('#vc-d6-track').innerHTML = d6Track(value);
        const c0 = G.state.lastResults[G.state.resolveIndex];
        const play = good ? bigPlayLine(c0 && c0.sportId, value) : '';
        overlay.querySelector('#vc-roll-msg').innerHTML = good
          ? (play ? `<b>${esc(play)}</b> — rolled <b>${value}</b>.` : `Big play! <b>${value}</b> adds to your total.`)
          : `Tough break — <b>${value}</b>, but every point still counts.`;
        if (good && fieldCtx) {
          pulseFieldAthlete(fieldCtx.seat, true, value);
          showFieldPlayCallout(fieldCtx.sportId, value, fieldCtx.who, true);
        }
        landTimer = window.setTimeout(close, good ? 880 : 720);
      }, 1100);
    };
    go.onclick = runRoll;
    go.focus();
  }

  function beginRevealDie(seat, i) {
    if (rollBusy || aiRollBusy || !G || G.state.phase !== 'resolve') return;
    if (!isHumanSeat(seat)) return;
    const c = G.state.lastResults[G.state.resolveIndex];
    const manual = nextManualRevealTarget(c);
    if (!manual || manual.seat !== seat || manual.i !== i) return;
    const e = manual.entry;
    if (!e) return;
    if (c.team) {
      if (G.state.resolveRevealed[teamRevealKey(c, c.segment, seat)]) return;
    } else if (G.state.resolveRevealed[`${seat}:${i}`]) return;
    const value = c.team ? manual.value : e.dice[i];
    const ath = athleteByName(e.athlete);
    const period = c.team
      ? E.segmentLabel(c.sportId, c.segment, c.segments || E.gameSegments(c.sportId))
      : '';
    const dieSub = c.team
      ? `${period} — ${ath && ath.specialty === c.sportId ? 'Specialist ★ · ' : ''}one roll runs the whole period on the court`
      : `${ath && ath.specialty === c.sportId ? 'Specialist ★ · ' : ''}Your performance die ${i + 1} of 2`;
    playD6Roll(
      value,
      `${esc(e.school)} — ${esc(e.athlete)}`,
      dieSub,
      () => {
        G.flashCheer = { seat, i, good: value >= 4 };
        revealDieOnly(seat, i);
        render();
        window.setTimeout(drainAiRolls, 80);
        window.setTimeout(() => {
          if (G.flashCheer && G.flashCheer.seat === seat && G.flashCheer.i === i) {
            G.flashCheer = null;
            if (G && G.state.phase === 'resolve') render();
          }
        }, 900);
      },
      { seat, who: esc(e.school), sportId: c.sportId }
    );
  }

  function bindResolveUi() {
    const nextBtn = document.querySelector('#vc-roll-next');
    if (nextBtn) {
      nextBtn.onclick = () => {
        const c = G.state.lastResults[G.state.resolveIndex];
        const t = nextManualRevealTarget(c);
        if (t) beginRevealDie(t.seat, t.i);
      };
    }
    app.querySelectorAll('[data-reveal-seat]').forEach((b) => {
      if (b.disabled) return;
      b.onclick = (ev) => {
        ev.preventDefault();
        beginRevealDie(Number(b.dataset.revealSeat), Number(b.dataset.revealI));
      };
    });
  }

  const ATHLETE_IMG_V = 4;
  const VENUE_IMG_V = 4;

  function athleteLook(ath) {
    if (ath.look) return Math.max(1, Math.min(E.PORTRAIT_LOOKS, ath.look));
    const n = Number(String(ath.id).replace(/\D/g, '')) || 1;
    return ((n - 1) % E.PORTRAIT_LOOKS) + 1;
  }

  function athleteSpecialtyLine(ath, sportId) {
    const sp = E.SPORTS[ath.specialty];
    if (!sp) return 'Multi-sport';
    const label = sp.name.replace(/^(Boys|Girls)\s/, '');
    const star = sportId && ath.specialty === sportId ? ' ★' : '';
    return `${sportImg(ath.specialty)} ${esc(label)}${star}`;
  }

  function sportShortMini(sportId) {
    const sp = E.SPORTS[sportId];
    return sp ? `${sp.icon} ${sp.name.replace(/^(Boys|Girls)\s/, '')}` : '';
  }

  function athleteArtSrc(ath) {
    const g = ath.gender === 'girls' ? 'girls' : 'boys';
    return `/img/varsity/athlete-${g}-${athleteLook(ath)}.webp?v=${ATHLETE_IMG_V}`;
  }

  function athleteByName(name) {
    for (const p of G.state.players) {
      const hit = p.roster.find((a) => a.name === name);
      if (hit) return hit;
    }
    return null;
  }

  function athleteTier(ath) {
    const t = ath.speed + ath.power + ath.skill + ath.stamina;
    if (t >= 22) return 'Elite';
    if (t >= 18) return 'Starter';
    return 'Prospect';
  }

  function athleteType(ath) {
    return ath.gender === 'girls' ? 'girls' : 'boys';
  }

  function athleteSc(ath) {
    return ath.gender === 'girls' ? '#c2185b' : '#1f4d8c';
  }

  function dcStat(label, value, help) {
    return `<div class="dc-stat" title="${help}"><b>${value}</b><small>${label}</small></div>`;
  }

  /** Same card chrome as Dino Dynasty (dcard / mini). */
  function athleteCardHtml(ath, opts = {}) {
    if (!ath) return '';
    const o = opts;
    const type = athleteType(ath);
    const sc = athleteSc(ath);
    const total = ath.speed + ath.power + ath.skill + ath.stamina;
    const badge = o.sport != null ? E.athleteScore(ath, o.sport) : total;
    const held = o.on ? ' held' : '';
    const pick = o.roster ? '' : ' pick';
    const nl = ath.name.length;
    const nameCls = nl > 11 && nl <= 15 ? 'long' : '';

    const specClass = o.sport && ath.specialty === o.sport ? ' specialist' : '';
    if (o.mini) {
      const sp = E.SPORTS[ath.specialty];
      const sub = o.sport != null && sp
        ? (ath.specialty === o.sport ? `${sp.icon} Specialist ★` : sportShortMini(ath.specialty))
        : (sp ? `${sp.icon} ${sp.name.replace(/^(Boys|Girls)\s/, '')}` : athStats(ath));
      return `<div class="mini t-${type}${pick}${held}${specClass}">
        <div class="ma" style="--sc:${sc}"><img src="${athleteArtSrc(ath)}" alt="" loading="lazy" draggable="false"><span class="mp">${badge}</span></div>
        <div class="mn">${esc(ath.name)}</div>
        <div class="ms">${sub}</div>
      </div>`;
    }

    const tag = o.hideTag ? '' : `<span class="dc-tag">${type === 'girls' ? 'Girls' : 'Boys'}</span>`;
    const foot = ath.fatigue
      ? `<span class="dc-why">Tired · ${ath.fatigue}/3 fatigue</span>`
      : `${athleteTier(ath)} · ready`;
    const priceLabel = o.sport != null ? 'Rating' : 'Overall';
    const priceVal = o.sport != null ? `${badge}` : `${total} pts`;
    const specRow = `<div class="dc-price specialty"><small>Specialty</small><b class="spec-line">${athleteSpecialtyLine(ath, o.sport)}</b></div>`;

    return `<div class="dcard t-${type}${pick}${held}${specClass}" title="${esc(ath.name)}">
      ${tag}
      <div class="dc-head"><div class="dc-name ${nameCls}">${esc(ath.name)}</div><div class="dc-pts" title="${o.sport != null ? 'Contest rating' : 'Total stats'}">${badge}</div></div>
      <div class="dc-art" style="--sc:${sc}"><img src="${athleteArtSrc(ath)}" alt="" loading="lazy" draggable="false"></div>
      ${specRow}
      <div class="dc-price"><small>${priceLabel}</small><b>${priceVal}</b></div>
      <div class="dc-facts">${dcStat('speed', ath.speed, 'Speed')}${dcStat('power', ath.power, 'Power')}${dcStat('skill', ath.skill, 'Skill')}${dcStat('stamina', ath.stamina, 'Stamina')}</div>
      <div class="dc-ab"><span class="dc-type" title="Bonus +3 in specialty event">+3 specialty</span>${foot}</div>
    </div>`;
  }

  const topRow = (extra = '') =>
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby">← <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${extra}</div>`;

  function playTopbar() {
    const s = G.state;
    const phase = s.phase === 'resolve' ? 'Contest night' : s.phase === 'train' ? 'Training' : s.phase;
    return `<header class="topbar">
      <div class="brand">
        <img src="/img/varsity-favicon-96.png?v=3" alt="" class="brand-logo" width="46" height="46">
        <div><h1 class="display">Varsity Cup</h1><small>Week ${s.week} · ${esc(String(phase))}</small></div>
      </div>
      <div class="top-mid"><div class="top-chips"><span class="chip">${esc(G.state.players[mySeat()].name)}</span></div></div>
      <div class="top-actions">
        <button type="button" class="btn ghost sm" data-act="home" title="Return to setup">🏆<span class="bt"> New season</span></button>
        <a class="btn ghost sm" href="/settings" title="Ahrens Games settings">⚙️<span class="bt"> Settings</span></a>
        <a class="btn ghost sm" href="/" title="Back to the game lobby"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""><span class="bt"> Lobby</span></a>
      </div>
    </header>`;
  }

  async function askLeaveSetup() {
    return window.GamesConfirm.ask({
      title: 'Return to setup?',
      message: 'Leave this season and go back to the setup screen?',
      okLabel: 'Leave',
      cancelLabel: 'Keep playing',
    });
  }
  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="/img/varsity/cover.webp?v=2" alt="Bright cartoon stadium with a golden trophy, letterman jackets, and athlete tokens" class="gh-hero-img">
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
  let trainPick = null;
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
    return g.state.v === E.SAVE_V;
  };
  const lastStatus = (gid) => (gid && window.BoardSaves ? window.BoardSaves.status('varsity', gid) : 'here');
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
  addEventListener('boardsaves:removed', (e) => {
    if (G && G.gid && e.detail.some((m) => m.game === 'varsity' && m.id === G.gid)) {
      toast('This game was removed from Your games on another device, so it won’t be saved any more.');
    }
  });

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
    G.moved = true;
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
      <div class="card-grid pool-grid">${G.state.pool.slice(0, 16).map((ath) =>
        `<button type="button" class="dcard-wrap" data-draft="${ath.id}" ${mine ? '' : 'disabled'}>${athleteCardHtml(ath)}</button>`
      ).join('')}</div>
      <h3 style="margin:1rem 0 .4rem">Your roster</h3>
      <div class="card-grid roster-grid">${G.state.players[mySeat()].roster.map((a) =>
        athleteCardHtml(a, { roster: true })
      ).join('') || '<div class="ath-empty">No athletes yet — draft from the pool above.</div>'}</div>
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
        <div class="event-venue" style="--venue:url('${venueBgUrl(sportId)}')" role="img" aria-label="${esc(sp.name)} venue"></div>
        <div class="ttl">${sportImg(sportId)} ${esc(sp.name)}</div>
        <div class="pick-grid">${picks.map((a) =>
          `<button type="button" class="dcard-wrap mini-wrap${asg[sportId] === a.id ? ' on' : ''}" data-assign="${sportId}" data-ath="${a.id}" ${locked ? 'disabled' : ''}>
            ${athleteCardHtml(a, { mini: true, sport: sportId, hideTag: true, on: asg[sportId] === a.id })}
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

  function resultPastLine(r) {
    if (r.team && r.entries && r.entries.length) {
      return r.entries.map((e) => {
        const wl = e.ties ? `${e.wins}-${e.losses}-${e.ties}` : `${e.wins}-${e.losses}`;
        return `${esc(e.school)} ${wl} (${e.pts}pts)`;
      }).join(' · ');
    }
    return (r.entries || []).map((e) => `${esc(e.school)} #${e.place} (${e.pts})`).join(' · ');
  }

  function renderTeamSideRow(c, m, seat, manualNext, done) {
    const e = teamEntryFromMatchup(m, seat);
    const seg = c.segment;
    const dieIx = seg % 2;
    const isActive = manualNext && manualNext.seat === seat;
    const isAi = G.state.players[seat].ai;
    let entryCls = 'contest-entry vc-team-side';
    if (seat === m.homeSeat) entryCls += ' home';
    else entryCls += ' away';
    if (isActive) entryCls += ' active';
    if (G.flashCheer && G.flashCheer.seat === seat) {
      entryCls += G.flashCheer.good ? ' cheer' : ' slump';
    }
    const revKey = teamRevealKey(c, seg, seat);
    const rev = !!G.state.resolveRevealed[revKey];
    const d = e.dice[dieIx];
    let dice;
    if (isAi) {
      dice = `<span class="die-face${rev ? ' show ai-done' : ' ai-auto'}" aria-label="${rev ? `Rolled ${d}` : 'Computer rolling'}">${rev ? d : '🤖'}</span>`;
    } else {
      const isNext = manualNext && manualNext.seat === seat && !rev;
      const canRoll = isNext && !rollBusy && !aiRollBusy;
      dice = `<button type="button" class="die-face${rev ? ' show' : ' hidden'}${isNext ? ' next' : ''}" data-reveal-seat="${seat}" data-reveal-i="${dieIx}" ${rev || !canRoll ? 'disabled' : ''} aria-label="${rev ? `Rolled ${d}` : 'Roll your die'}">${rev ? d : '?'}</button>`;
    }
    const scoreLine = done
      ? `<div class="score-line">Game total <b>${seat === m.homeSeat ? m.score.home : m.score.away}</b> · season pts after all games</div>`
      : `<div class="score-line">On board <b>${seat === m.homeSeat ? m.score.home : m.score.away}</b> · base ${e.base}</div>`;
    const ath = athleteByName(e.athlete);
    const portraitCls = `contest-ath ma${isActive ? ' on-field' : ''}${G.flashCheer && G.flashCheer.seat === seat ? (G.flashCheer.good ? ' celebrate' : ' slump-p') : ''}`;
    return `<div class="${entryCls}" data-entry-seat="${seat}" style="--sc:${G.state.players[seat].color}">
      ${ath ? `<span class="${portraitCls}" style="--sc:${athleteSc(ath)}"><img src="${athleteArtSrc(ath)}" alt="" loading="lazy" draggable="false"></span>` : schoolImg(seat)}
      <div>
        <b>${esc(e.school)}</b> · ${esc(e.athlete)}
        ${scoreLine}
        <div class="dice-row">${dice}</div>
      </div>
    </div>`;
  }

  function renderTeamResolve(c, ix, results) {
    const done = E.contestDiceDone(G.state);
    const m = E.currentMatchup(c);
    const upNext = nextRevealTarget(c);
    const manualNext = nextManualRevealTarget(c);
    const past = results.slice(0, ix).map((r) =>
      `<div class="res-card muted"><b>${sportImg(r.sportId)} ${esc(r.name)}</b>
        <div class="mini-rank">${resultPastLine(r)}</div>
      </div>`
    ).join('');
    const venueUrl = venueBgUrl(c.sportId);
    const vk = venueKey(c.sportId);
    const sp = E.SPORTS[c.sportId];
    const venueLine = sp ? esc(sp.name.replace(/^(Boys|Girls)\s/, '')) : 'field';
    const period = m
      ? E.segmentLabel(c.sportId, c.segment, c.segments || E.gameSegments(c.sportId))
      : 'Final';
    const watchingAi = upNext && !manualNext && !done;
    const rollHint = manualNext
      ? `<p class="hint">Your call: <b>${esc(manualNext.entry.school)}</b> — ${esc(manualNext.entry.athlete)}. One roll simulates every possession this ${esc(period.toLowerCase())}.</p>
         <div class="actions" style="margin:.35rem 0 .65rem"><button type="button" class="btn" id="vc-roll-next" ${rollBusy || aiRollBusy ? 'disabled' : ''}>🎲 Run the period</button></div>`
      : (watchingAi ? '<p class="hint">Dots are live on the court while rivals roll…</p>' : (done ? '' : '<p class="hint">Waiting for both coaches to lock in…</p>'));
    const liveCls = done ? '' : ' vc-live-play';
    const focusSeat = manualNext ? manualNext.seat : (upNext ? upNext.seat : '');
    const actors = fieldActorsHtml(c, focusSeat, vk);
    const gameN = (c.matchups || []).length > 1
      ? ` · Game ${Math.min((c.matchupIndex || 0) + (m ? 1 : 0), (c.matchups || []).length)}/${c.matchups.length}`
      : '';
    const board = m && E.teamBoardScore ? E.teamBoardScore(c.sportId, m) : { home: String(m.score.home), away: String(m.score.away), sub: '' };
    const scoreboard = m
      ? `<div class="vc-team-scoreboard">
          <div class="vc-team-score home" style="--sc:${G.state.players[m.homeSeat].color}"><span class="vc-team-name">${esc(m.homeSchool)}</span><span class="vc-team-pts">${board.home}</span></div>
          <div class="vc-team-mid"><span class="vc-team-period">${esc(period)}</span>${board.sub ? `<span class="vc-team-game">${esc(board.sub)}</span>` : ''}${gameN ? `<span class="vc-team-game">${esc(gameN.trim())}</span>` : ''}</div>
          <div class="vc-team-score away" style="--sc:${G.state.players[m.awaySeat].color}"><span class="vc-team-pts">${board.away}</span><span class="vc-team-name">${esc(m.awaySchool)}</span></div>
        </div>`
      : '';
    const playLog = (m && m.plays && m.plays.length)
      ? `<ul class="vc-play-log">${m.plays.slice(-8).map((p) =>
        `<li><span class="vc-play-period">${esc(p.label || '')}</span><em>${esc(p.text)}</em>${p.homePts || p.awayPts ? `<span class="vc-play-pts">${p.homePts ? `+${p.homePts} ${esc(m.homeSchool.split(/\s+/)[0])}` : ''}${p.awayPts ? ` +${p.awayPts} ${esc(m.awaySchool.split(/\s+/)[0])}` : ''}</span>` : ''}</li>`
      ).join('')}</ul>`
      : '<p class="hint vc-play-empty">Players take the court — each period roll opens a full burst of possessions.</p>';
    const sides = m
      ? `${renderTeamSideRow(c, m, m.homeSeat, manualNext, done)}${renderTeamSideRow(c, m, m.awaySeat, manualNext, done)}`
      : '';
    const finals = done && c.matchups
      ? `<div class="vc-game-finals">${c.matchups.map((gm) =>
        `<div class="vc-final-line"><b>Final</b> ${esc(gm.homeSchool)} <span>${gm.score.home}</span> – <span>${gm.score.away}</span> ${esc(gm.awaySchool)}</div>`
      ).join('')}</div>`
      : '';
    const focusSlot = focusSeat !== '' ? slotForContestEntry(c, focusSeat) : FIELD_SLOTS[1];
    const stageStyle = `--venue:url('${venueUrl}');--ax:${focusSlot.x}%;--ay:${focusSlot.y}%`;
    return `<div class="board-panel contest-panel vc-team-contest">
      <h2 class="display">Week ${G.state.week} — contest ${ix + 1}/${results.length}</h2>
      <p>Head-to-head ${venueLine} — colored dots are your squads; each period roll plays out real ${venueLine} possessions.</p>
      <div class="vc-contest-venue-wrap">
        <div class="vc-venue-stage venue-${vk}${liveCls}" data-active-seat="${focusSeat}" style="${stageStyle}">
          ${scoreboard}
          <div class="vc-play-layer" aria-hidden="true">${sportPlayLayer(c.sportId)}</div>
          <div class="vc-venue-shade vc-venue-shade--lite" aria-hidden="true"></div>
          <div class="vc-field-roster vc-roster-${vk}" aria-hidden="true">${actors}</div>
          <div class="contest-head venue-head vc-stage-title">${sportImg(c.sportId)} <b>${esc(c.name)}</b></div>
        </div>
        <div class="vc-venue-scoreboard">
          ${playLog}
          <div class="contest-on-field vc-team-sides">${sides}</div>
        </div>
      </div>
      ${rollHint}
      ${finals}
      ${done ? `<button type="button" class="btn big" data-act="nextContest">${ix + 1 >= results.length ? 'Finish week → training' : 'Next contest'}</button>` : ''}
      ${past ? `<h3 style="margin:1.1rem 0 .4rem">Earlier this week</h3><div class="results">${past}</div>` : ''}
    </div>`;
  }

  function renderResolve() {
    const results = G.state.lastResults || [];
    const ix = G.state.resolveIndex || 0;
    const c = results[ix];
    if (!c) return `<div class="board-panel"><p>No contest to resolve.</p></div>`;
    if (c.team) return renderTeamResolve(c, ix, results);
    const done = c.entries.every((e) => (e.dice || []).every((_, i) => G.state.resolveRevealed[`${e.seat}:${i}`]));
    const upNext = nextRevealTarget(c);
    const manualNext = nextManualRevealTarget(c);
    const rows = c.entries.map((e) => {
      const isActive = manualNext && manualNext.seat === e.seat;
      const isAi = G.state.players[e.seat].ai;
      let entryCls = 'contest-entry';
      if (isActive) entryCls += ' active';
      if (G.flashCheer && G.flashCheer.seat === e.seat) {
        entryCls += G.flashCheer.good ? ' cheer' : ' slump';
      }
      const dice = (e.dice || []).map((d, i) => {
        const rev = !!G.state.resolveRevealed[`${e.seat}:${i}`];
        const isNext = manualNext && manualNext.seat === e.seat && manualNext.i === i && !rev;
        if (isAi) {
          return `<span class="die-face${rev ? ' show ai-done' : ' ai-auto'}" aria-label="${rev ? `Rolled ${d}` : 'Computer rolling'}">${rev ? d : '🤖'}</span>`;
        }
        const canRoll = isNext && !rollBusy && !aiRollBusy;
        return `<button type="button" class="die-face${rev ? ' show' : ' hidden'}${isNext ? ' next' : ''}" data-reveal-seat="${e.seat}" data-reveal-i="${i}" ${rev || !canRoll ? 'disabled' : ''} aria-label="${rev ? `Rolled ${d}` : 'Roll your die'}">${rev ? d : '?'}</button>`;
      }).join('');
      const revSum = revealedDiceSum(e);
      const score = done
        ? `<div class="score-line">base ${e.base} + dice = <b>${e.total}</b> · ${e.pts} pts (#${e.place})</div>`
        : `<div class="score-line">base ${e.base} + dice <b>${revSum || '—'}</b> so far</div>`;
      const ath = athleteByName(e.athlete);
      const portraitCls = `contest-ath ma${isActive ? ' on-field' : ''}${G.flashCheer && G.flashCheer.seat === e.seat ? (G.flashCheer.good ? ' celebrate' : ' slump-p') : ''}`;
      return `<div class="${entryCls}" data-entry-seat="${e.seat}" style="--sc:${G.state.players[e.seat].color}">
        ${ath ? `<span class="${portraitCls}" style="--sc:${athleteSc(ath)}"><img src="${athleteArtSrc(ath)}" alt="" loading="lazy" draggable="false"></span>` : schoolImg(e.seat)}
        <div>
          <b>${esc(e.school)}</b> · ${esc(e.athlete)}
          ${score}
          <div class="dice-row">${dice}</div>
        </div>
      </div>`;
    }).join('');
    const past = results.slice(0, ix).map((r) =>
      `<div class="res-card muted"><b>${sportImg(r.sportId)} ${esc(r.name)}</b>
        <div class="mini-rank">${resultPastLine(r)}</div>
      </div>`
    ).join('');
    const venueUrl = venueBgUrl(c.sportId);
    const vk = venueKey(c.sportId);
    const sp = E.SPORTS[c.sportId];
    const venueLine = sp ? esc(sp.name.replace(/^(Boys|Girls)\s/, '')) : 'field';
    const watchingAi = upNext && !manualNext && !done;
    const rollHint = manualNext
      ? `<p class="hint">Your roll: <b>${esc(manualNext.entry.school)}</b> — ${esc(manualNext.entry.athlete)}.</p>
         <div class="actions" style="margin:.35rem 0 .65rem"><button type="button" class="btn" id="vc-roll-next" ${rollBusy || aiRollBusy ? 'disabled' : ''}>🎲 Roll your die</button></div>`
      : (watchingAi ? '<p class="hint">Rivals are playing on the field…</p>' : (done ? '' : '<p class="hint">Waiting for rolls to finish…</p>'));
    const liveCls = done ? '' : ' vc-live-play';
    const focusSeat = manualNext ? manualNext.seat : (upNext ? upNext.seat : '');
    const focusSlot = focusSeat !== '' ? slotForContestEntry(c, focusSeat) : FIELD_SLOTS[0];
    const actors = fieldActorsHtml(c, focusSeat, vk);
    const stageStyle = `--venue:url('${venueUrl}');--ax:${focusSlot.x}%;--ay:${focusSlot.y}%`;
    return `<div class="board-panel contest-panel">
      <h2 class="display">Week ${G.state.week} — contest ${ix + 1}/${results.length}</h2>
      <p>Live ${venueLine} — rivals play out automatically; you only roll for your schools.</p>
      <div class="vc-contest-venue-wrap">
        <div class="vc-venue-stage venue-${vk}${liveCls}" data-active-seat="${focusSeat}" style="${stageStyle}">
          <div class="vc-play-layer" aria-hidden="true">${sportPlayLayer(c.sportId)}</div>
          <div class="vc-venue-shade vc-venue-shade--lite" aria-hidden="true"></div>
          <div class="vc-field-roster vc-roster-${vk}" aria-hidden="true">${actors}</div>
          <div class="contest-head venue-head vc-stage-title">${sportImg(c.sportId)} <b>${esc(c.name)}</b></div>
        </div>
        <div class="vc-venue-scoreboard">
          <div class="contest-on-field">${rows}</div>
        </div>
      </div>
      ${rollHint}
      ${done ? `<button type="button" class="btn big" data-act="nextContest">${ix + 1 >= results.length ? 'Finish week → training' : 'Next contest'}</button>` : ''}
      ${past ? `<h3 style="margin:1.1rem 0 .4rem">Earlier this week</h3><div class="results">${past}</div>` : ''}
    </div>`;
  }

  function renderTrain() {
    const res = (G.state.lastResults || []).map((r) => {
      const team = !!r.team;
      const head = team
        ? '<tr><th>#</th><th>School</th><th>Athlete</th><th>W-L</th><th>PF</th><th>Pts</th></tr>'
        : '<tr><th>#</th><th>School</th><th>Athlete</th><th>Score</th><th>Pts</th></tr>';
      const rows = (r.entries || []).map((e) => {
        if (team) {
          const wl = e.ties ? `${e.wins}-${e.losses}-${e.ties}` : `${e.wins}-${e.losses}`;
          return `<tr><td>${e.place}</td><td>${esc(e.school)}</td><td>${esc(e.athlete)}</td><td>${wl}</td><td>${e.total}</td><td>${e.pts}</td></tr>`;
        }
        return `<tr><td>${e.place}</td><td>${esc(e.school)}</td><td>${esc(e.athlete)}</td><td>${e.total}</td><td>${e.pts}</td></tr>`;
      }).join('');
      const matchups = team && r.matchups
        ? `<div class="vc-train-finals">${r.matchups.map((m) =>
          `<div class="vc-final-line">${esc(m.homeSchool)} <b>${m.score.home}</b> – <b>${m.score.away}</b> ${esc(m.awaySchool)}</div>`
        ).join('')}</div>`
        : '';
      return `<div class="res-card"><b>${sportImg(r.sportId)} ${esc(r.name)}</b>${matchups}
        <table><thead>${head}</thead><tbody>${rows}</tbody></table>
      </div>`;
    }).join('');
    const seat = mySeat();
    const trained = G.state._trained && G.state._trained[seat];
    const stats = [
      { id: 'speed', label: 'Speed' },
      { id: 'power', label: 'Power' },
      { id: 'skill', label: 'Skill' },
      { id: 'stamina', label: 'Stamina' },
    ];
    const roster = G.state.players[seat].roster.map((a) => {
      const sel = trainPick === a.id ? ' on' : '';
      return `<button type="button" class="dcard-wrap${sel}" data-pick-train="${a.id}" ${trained ? 'disabled' : ''}>${athleteCardHtml(a, { on: trainPick === a.id })}</button>`;
    }).join('');
    const picked = trainPick && G.state.players[seat].roster.find((a) => a.id === trainPick);
    const statBtns = picked && !trained
      ? `<div class="stat-train"><p>Train <b>${esc(picked.name)}</b> — pick a stat to raise:</p><div class="actions">${stats.map((st) =>
          `<button type="button" class="btn sm" data-train-stat="${st.id}" ${picked[st.id] >= 6 ? 'disabled' : ''}>${st.label} (${picked[st.id]})</button>`
        ).join('')}</div></div>`
      : (!trained ? '<p class="hint">Select an athlete, then choose which stat to train.</p>' : '');
    return `<div class="board-panel">
      <h2 class="display">Week ${G.state.week} results</h2>
      <div class="results">${res}</div>
      <h3 style="margin:1rem 0 .4rem">Training</h3>
      <p>Choose who works out and which attribute they grind — or skip.</p>
      <div class="card-grid train-grid">${roster}</div>
      ${statBtns}
      <div class="actions" style="margin-top:.75rem">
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
    if (G.state.phase !== 'train') trainPick = null;
    let body = '';
    if (G.state.phase === 'draft') body = renderDraft();
    else if (G.state.phase === 'assign') body = renderAssign();
    else if (G.state.phase === 'resolve') body = renderResolve();
    else if (G.state.phase === 'train') body = renderTrain();
    else if (G.state.phase === 'over') body = renderOver();

    app.innerHTML = `${playTopbar()}<div class="vc-app">
      <div class="vc-banner" style="background-image:url('/img/varsity/map-bg.webp?v=1')" aria-hidden="true">
        <div class="vc-banner-shade"></div>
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
    if (G.state.phase === 'resolve') {
      bindResolveUi();
      const c0 = G.state.lastResults[G.state.resolveIndex];
      if (c0 && c0.team) {
        window.setTimeout(() => {
          startCourtSim(venueKey(c0.sportId));
          maybeAnimateTeamPlay(c0);
        }, 40);
      } else stopCourtSim();
      window.setTimeout(drainAiRolls, 50);
    } else stopCourtSim();
    app.querySelectorAll('[data-pick-train]').forEach((b) => {
      b.onclick = () => { trainPick = b.dataset.pickTrain; render(); };
    });
    app.querySelectorAll('[data-train-stat]').forEach((b) => {
      b.onclick = () => {
        if (!trainPick) return;
        act({ t: 'train', athlete: trainPick, stat: b.dataset.trainStat });
        trainPick = null;
      };
    });
    const clear = app.querySelector('[data-act="clear"]');
    if (clear) clear.onclick = () => act({ t: 'clear' });
    const lock = app.querySelector('[data-act="lock"]');
    if (lock) lock.onclick = () => act({ t: 'lock' });
    const next = app.querySelector('[data-act="nextContest"]');
    if (next) next.onclick = () => act({ t: 'nextContest' });
    const skip = app.querySelector('[data-act="skipTrain"]');
    if (skip) skip.onclick = () => act({ t: 'skipTrain' });
    const home = app.querySelector('[data-act="home"]');
    if (home) {
      home.onclick = async () => {
        if (await askLeaveSetup()) showSetup();
      };
    }
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
  }

  function hydrateState(st) {
    if (st && E.migrateState) E.migrateState(st);
    return st;
  }

  function startFrom(data) {
    G = {
      mode: 'local',
      gid: data.gid || newId(),
      state: hydrateState(data.state),
      moved: data.moved !== false,
    };
    save();
    tick();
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
    const count = setup.mode === 'local' ? setup.playerCount : setup.schoolCount;
    const n = Math.min(4, Math.max(2, count | 0));
    const players = [];
    for (let i = 0; i < n; i++) {
      const human = setup.mode === 'local' || (setup.mode === 'ai' && i === 0);
      players.push({
        name: (setup.seats[i] && setup.seats[i].name) || E.SCHOOL_NAMES[i],
        ai: !human,
      });
    }
    return players;
  }

  function startGame() {
    if (setup.mode === 'online') {
      toast('Online leagues are coming soon — pick Computer or Same device.');
      return;
    }
    const players = buildPlayersFromSetup();
    G = { mode: 'local', gid: newId(), state: E.newGame({ players }), moved: false };
    tick();
  }

  function showSetup() {
    G = null;
    const saved = loadSave();
    const canResume = !!saved;
    const mode = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
  const localRows = setup.playerCount;
    const seatRows = (max) => setup.seats.slice(0, max).map((s, i) =>
      `<div class="seat-row" style="--rc:${E.SCHOOL_COLORS[i]}">
        ${schoolImg(i, 'school-crest seat-crest')}
        <div class="seat-meta"><b>${esc(E.SCHOOL_NAMES[i] || `School ${i + 1}`)}</b><small>${setup.mode === 'local' ? 'Player school' : 'Rival school'}</small></div>
        <input type="text" maxlength="22" data-name="${i}" value="${esc(s.name)}" placeholder="${esc(E.SCHOOL_NAMES[i] || 'School')}">
      </div>`
    ).join('');

    app.innerHTML = `<div class="setup gh${setupModeClass()}">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New season</h2>
        ${canResume ? `<div class="gh-resume"><div><b>Season in progress</b><span>Week ${saved.state.week}</span></div><button class="btn" id="resume">Continue</button></div>` : ''}
        <div class="gh-modes" id="mode">
          <button type="button" data-v="ai" class="gh-mode${mode === 'ai' ? ' on' : ''}"><span>🤖</span><b>Computer</b><small>You vs rival schools</small></button>
          <button type="button" data-v="local" class="gh-mode${mode === 'local' ? ' on' : ''}"><span>📱</span><b>Same device</b><small>2–4 schools, pass &amp; play</small></button>
          <button type="button" data-v="online" class="gh-mode${mode === 'online' ? ' on' : ''}"><span>🌐</span><b>Online</b><small>League invitations</small></button>
        </div>
        <div class="field ai-only">
          <span class="label">Your school</span>
          <input type="text" maxlength="22" data-name="0" value="${esc(setup.seats[0].name)}" placeholder="${esc(E.SCHOOL_NAMES[0])}" aria-label="Your school name">
        </div>
        <div class="field ai-only">
          <span class="label">Schools in the league</span>
          ${countSeg('school-count', setup.schoolCount, 2, 4)}
          <p class="muted">Other schools are run by the computer.</p>
        </div>
        <div class="field local-only">
          <span class="label">Schools on this device</span>
          ${countSeg('player-count', setup.playerCount, 2, 4)}
          <p class="muted">Pass the device when each school drafts and sets lineups.</p>
        </div>
        <div class="seats local-only">${seatRows(localRows)}</div>
        <div class="online-only field"><p class="gh-online-note">Online Varsity Cup leagues are not wired up yet. Play against the computer or share one device with friends.</p></div>
        <button type="button" class="btn big offline-only" id="start">Tip off <span class="gh-arrow" aria-hidden="true">»</span></button>
        <div class="gh-links"><a class="btn ghost sm" href="/"><span class="gh-arrow" aria-hidden="true">«</span> Game lobby</a></div>
      </div>
    </div>`;

    app.querySelectorAll('#mode [data-v]').forEach((b) => {
      b.onclick = () => { setup.mode = b.dataset.v; showSetup(); };
    });
    app.querySelectorAll('[data-school-count]').forEach((b) => {
      b.onclick = () => { setup.schoolCount = Number(b.dataset.schoolCount); showSetup(); };
    });
    app.querySelectorAll('[data-player-count]').forEach((b) => {
      b.onclick = () => { setup.playerCount = Number(b.dataset.playerCount); showSetup(); };
    });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      const on = () => { setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 22); };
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
      app.innerHTML = '<p class="muted" style="text-align:center;margin:3rem">Loading your season…</p>';
      window.BoardSaves.load('varsity', localId).then((g) => {
        if (validSave(g)) startFrom(g);
        else {
          showSetup();
          toast('That game couldn’t be found — it may have finished or been removed.');
        }
      });
    } else showSetup();
  } else showSetup();
})();
