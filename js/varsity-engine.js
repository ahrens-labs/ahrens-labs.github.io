// Varsity Cup — card-driven season (hand build + 4-round weekly contests).
(function (root) {
  'use strict';

  const Cards = root.VarsityCards;
  const SAVE_V = 24;
  const HAND_SIZE = 5;
  const ROUNDS_PER_WEEK = 4;
  const MARKET_SIZE = 3;
  const STASH_MAX = 2;

  const SPORTS = {
    football_b: { name: 'Boys Football', icon: '🏈', art: 'football' },
    basketball_b: { name: 'Boys Basketball', icon: '🏀', art: 'basketball' },
    basketball_g: { name: 'Girls Basketball', icon: '⛹️', art: 'basketball' },
    soccer_b: { name: 'Boys Soccer', icon: '⚽', art: 'soccer' },
    soccer_g: { name: 'Girls Soccer', icon: '🥅', art: 'soccer' },
    volleyball_g: { name: 'Girls Volleyball', icon: '🏐', art: 'volleyball' },
    flag_g: { name: 'Girls Flag Football', icon: '🚩', art: 'flag' },
    wrestling_b: { name: 'Boys Wrestling', icon: '🤼', art: 'wrestling' },
    baseball_b: { name: 'Boys Baseball', icon: '⚾', art: 'baseball' },
    softball_g: { name: 'Girls Softball', icon: '🥎', art: 'softball' },
    track_b: { name: 'Boys Track', icon: '🏃', art: 'track' },
    track_g: { name: 'Girls Track', icon: '🎽', art: 'track' },
    xc_b: { name: 'Boys Cross Country', icon: '🌲', art: 'xc' },
    xc_g: { name: 'Girls Cross Country', icon: '🥾', art: 'xc' },
    gymnastics_g: { name: 'Girls Gymnastics', icon: '🤸', art: 'gymnastics' },
    cheer_g: { name: 'Girls Cheerleading', icon: '📣', art: 'cheer' },
  };

  const SCHOOL_COLORS = ['#1f4d8c', '#8b1e1e', '#1a6b3c', '#6b3a8c'];
  const SCHOOL_NAMES = ['Northridge High', 'Cedar Valley', 'Riverbend Prep', 'Summit Academy'];
  const SPORT_KEYS = Object.keys(SPORTS);
  const WEEKS = SPORT_KEYS.length;

  function seasonWeeks(state) {
    const n = state && state.calendar && state.calendar.length;
    return n > 0 ? n : WEEKS;
  }

  function rnd(state) {
    let t = (state.seed = (state.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const rint = (state, n) => Math.floor(rnd(state) * n);
  function shuffle(state, a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = rint(state, i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const rollD6 = (state) => 1 + rint(state, 6);
  const rollD10 = (state) => 1 + rint(state, 10);

  function sportArt(sportId) {
    return (SPORTS[sportId] && SPORTS[sportId].art) || 'football';
  }

  function normalizeBuildFlags(state) {
    if (!state || state.phase !== 'build') return;
    (state.players || []).forEach((p, i) => {
      if (state._buildLocks && state._buildLocks[i]) {
        p._buildStashDone = true;
        p._buildDiscardUsed = true;
        return;
      }
      if (p._buildStashDone == null) p._buildStashDone = false;
      if (p._buildDiscardUsed == null) p._buildDiscardUsed = false;
    });
  }

  function competeSub(state) {
    if (!state || state.phase !== 'compete') return null;
    return state.competeSub || 'play';
  }

  function ensureRecord(p) {
    if (!p) return;
    if (p.wins == null) p.wins = 0;
    if (p.losses == null) p.losses = 0;
    if (p.ties == null) p.ties = 0;
    if (p.weekWins == null) p.weekWins = 0;
    if (p.weekLosses == null) p.weekLosses = 0;
    if (p.weekTies == null) p.weekTies = 0;
  }

  function recordLabel(p) {
    ensureRecord(p);
    return `${p.wins}–${p.losses}–${p.ties}`;
  }

  function weekRecordLabel(p) {
    ensureRecord(p);
    if (p.weekTies) return `${p.weekWins}–${p.weekLosses}–${p.weekTies}`;
    return `${p.weekWins}–${p.weekLosses}`;
  }

  function rankBySeasonRecord(players) {
    return players.map((p, seat) => ({
      seat,
      name: p.name,
      wins: p.wins || 0,
      losses: p.losses || 0,
      ties: p.ties || 0,
    })).sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.ties - a.ties || a.seat - b.seat);
  }

  function recordWeeklyFinalHistory(state) {
    const sportId = weekSport(state);
    const week = state.week;
    const n = state.players.length;
    const ranked = state.players.map((p, seat) => ({
      seat,
      weekScore: p.weekScore || 0,
    })).sort((a, b) => b.weekScore - a.weekScore || a.seat - b.seat);
    state.players.forEach((p, seat) => {
      p.gameLog = p.gameLog || [];
      const placement = ranked.findIndex((r) => r.seat === seat) + 1;
      const entry = {
        kind: 'week',
        week,
        sportId,
        weekPoints: p.weekScore || 0,
        weekResult: p.weekWins ? 'W' : p.weekLosses ? 'L' : p.weekTies ? 'T' : '—',
        placement,
        playerCount: n,
      };
      const oppSeat = roundOpponent(state, seat);
      if (oppSeat >= 0) {
        entry.oppSeat = oppSeat;
        entry.oppPoints = state.players[oppSeat].weekScore || 0;
      } else {
        entry.bye = true;
      }
      p.gameLog.push(entry);
    });
  }

  function applyWeeklySeasonRecord(state) {
    const n = state.players.length;
    const winSeats = new Set();
    const loseSeats = new Set();
    const tieSeats = new Set();

    state.players.forEach((p) => {
      ensureRecord(p);
      p.weekWins = 0;
      p.weekLosses = 0;
      p.weekTies = 0;
    });

    const matchupLogs = [];
    pairings(n, state.week).forEach(([a, b]) => {
      const scoreA = state.players[a].weekScore || 0;
      const scoreB = state.players[b].weekScore || 0;
      const na = state.players[a].name.split(/\s+/)[0];
      const nb = state.players[b].name.split(/\s+/)[0];
      if (scoreA > scoreB) {
        winSeats.add(a);
        loseSeats.add(b);
        matchupLogs.push(`${na} ${scoreA} def. ${nb} ${scoreB}`);
      } else if (scoreB > scoreA) {
        winSeats.add(b);
        loseSeats.add(a);
        matchupLogs.push(`${nb} ${scoreB} def. ${na} ${scoreA}`);
      } else {
        tieSeats.add(a);
        tieSeats.add(b);
        matchupLogs.push(`${na} ${scoreA}–${scoreB} ${nb} (tie)`);
      }
    });

    state.players.forEach((p, seat) => {
      if (winSeats.has(seat)) {
        p.wins += 1;
        p.weekWins = 1;
      } else if (loseSeats.has(seat)) {
        p.losses += 1;
        p.weekLosses = 1;
      } else if (tieSeats.has(seat)) {
        p.ties += 1;
        p.weekTies = 1;
      }
    });

    if (matchupLogs.length) {
      log(state, `Week ${state.week} matchups: ${matchupLogs.join('; ')}.`);
    }
    recordWeeklyFinalHistory(state);
  }

  function healCompeteState(state) {
    if (!state || state.phase !== 'compete') return;
    if (!state.competeSub) state.competeSub = 'play';
    const sub = competeSub(state);
    autoSkipWeeklyByes(state);
    if (sub === 'play') {
      state.players.forEach((p, i) => {
        if (p._ready || !p.ai) return;
        const plays = actionsFor(state, i).filter((a) => a.t === 'play' && legal(state, i, a));
        if (!plays.length && legal(state, i, { t: 'skipPlay' })) apply(state, i, { t: 'skipPlay' });
      });
    }
    if (sub === 'play' && state.players.every((p) => p._ready)) {
      state.competeSub = 'roll';
      tryFinishRollPhase(state);
      return;
    }
    if (state.competeSub === 'roll') {
      tryFinishRollPhase(state);
    }
    if (state.competeSub === 'boutResult') tryFinishBoutResultPhase(state);
    if (state.competeSub === 'score' && allScoreRollsDone(state)) tryFinishScorePhase(state);
    if (state.competeSub === 'weekResult') {
      state.players.forEach((p, i) => {
        if (p.ai && state._weekResultAck && !state._weekResultAck[i]) {
          apply(state, i, { t: 'ackWeekResult' });
        }
      });
    }
    tryFinishRevealPhase(state);
    tryFinishWeekResultPhase(state);
  }

  function tryFinishRevealPhase(state) {
    if (!state || state.phase !== 'compete' || state.competeSub !== 'reveal') return;
    if (!state._revealAck || !state._revealAck.every(Boolean)) return;
    finishRoundReveal(state);
  }

  function remapLegacyCard(card) {
    if (!card || !card.defId) return card;
    const d = Cards.cardDef(card.defId);
    if (d && d.type !== 'event') return card;
    const map = Cards.EVENT_TO_GEAR || {};
    const nid = map[card.defId];
    return nid ? { ...card, defId: nid } : null;
  }

  function purgeLegacyEventCards(state) {
    const fixList = (list) => {
      const out = [];
      (list || []).forEach((c) => {
        const m = remapLegacyCard(c);
        if (m) out.push(m);
        else if (c) state.discard.push(c);
      });
      return out;
    };
    state.deck = fixList(state.deck);
    state.discard = fixList(state.discard);
    state.market = (state.market || []).map((c) => (c ? remapLegacyCard(c) : null));
    (state.players || []).forEach((p) => {
      p.hand = fixList(p.hand);
      p.stash = fixList(p.stash);
      p._buildStash = fixList(p._buildStash);
    });
  }

  function migrateState(state) {
    if (!state || state.v >= SAVE_V) return;
    purgeLegacyEventCards(state);
    normalizeBuildFlags(state);
    (state.players || []).forEach((p) => {
      ensureRecord(p);
      if (p.weekScore == null) p.weekScore = 0;
      if (!p.gameLog) p.gameLog = [];
      p.gameLog = (p.gameLog || []).filter((e) => e && e.kind === 'week');
      (p.gameLog || []).forEach((e, _i, _log) => {
        if (!e || e.kind !== 'week' || e.oppSeat != null) return;
        if (e.oppPoints != null && state.players.length === 2) {
          e.oppSeat = seat === 0 ? 1 : 0;
        }
      });
    });
    if (state.phase === 'compete' && state.competeSub === 'score' && state.lastRoundReveal) {
      state._boutResultAck = (state.players || []).map(() => true);
    }
    if (state.phase === 'compete' && !state.competeSub) state.competeSub = 'play';
    if (!state._revealAck) state._revealAck = (state.players || []).map(() => false);
    const rev = state.lastRoundReveal;
    const sportId0 = weekSport(state);
    if (rev && rev.bouts) {
      rev.bouts.forEach((bout) => {
        if (bout.scored && bout.scored.recorded && bout.scored.add == null) bout.scored = null;
        if (bout.scored && bout.scored.add != null) return;
        if (!bout.scoreRollsNeeded) bout.scoreRollsNeeded = scoreRollsNeeded(sportId0);
        if (!bout.scoreRolls) bout.scoreRolls = [];
        if (bout.scored == null && bout.scoreRolls.length >= bout.scoreRollsNeeded) {
          bout.scored = scoreFromWin(state, sportId0, bout.winSeat, bout.stepBonus || 0, bout.scoreRolls);
          state.players[bout.winSeat].weekScore = (state.players[bout.winSeat].weekScore || 0) + bout.scored.add;
        }
      });
      if (state.competeSub === 'reveal' && rev.bouts.some((b) => !b.scored)) {
        state.competeSub = 'score';
      }
    }
    if (state.result && state.result.ranked && state.result.ranked[0] && state.result.ranked[0].points != null) {
      state.result = { ranked: rankBySeasonRecord(state.players) };
    }
    ensureFullSportCalendar(state);
    state.v = SAVE_V;
  }

  function snapCard(c) {
    return c ? { defId: c.defId } : null;
  }

  function snapPlay(play) {
    if (!play || play.forfeited) return { forfeited: true };
    return { main: snapCard(play.main), gear: snapCard(play.gear), d6: play.d6 };
  }

  function needsD6Roll(state, seat) {
    const pl = state._plays && state._plays[seat];
    if (!(state.players[seat] && state.players[seat]._ready && pl)) return false;
    return pl.d6 == null || pl.d6 < 1 || pl.d6 > 6;
  }

  function allContestDiceRolled(state) {
    return state.players.every((p, i) => {
      if (!p._ready) return false;
      const pl = state._plays[i];
      if (!pl) return true;
      return pl.d6 != null && pl.d6 >= 1 && pl.d6 <= 6;
    });
  }

  function scoreRollsNeeded(sportId) {
    const art = sportArt(sportId);
    return art === 'basketball' ? 4 : 1;
  }

  function seatsInRoundBouts(state) {
    const set = new Set();
    ((state.lastRoundReveal && state.lastRoundReveal.bouts) || []).forEach((b) => {
      set.add(b.a);
      set.add(b.b);
    });
    return set;
  }

  function ensureBoutResultAck(state) {
    if (!state._boutResultAck || state._boutResultAck.length !== state.players.length) {
      state._boutResultAck = state.players.map(() => false);
    }
    return state;
  }

  function boutResultWaiting(state) {
    if (state.competeSub !== 'boutResult') return [];
    ensureBoutResultAck(state);
    const inBout = seatsInRoundBouts(state);
    return state.players.map((_, i) => i).filter((i) => inBout.has(i) && !state._boutResultAck[i]);
  }

  function tryFinishBoutResultPhase(state) {
    if (state.competeSub !== 'boutResult') return;
    if (boutResultWaiting(state).length) return;
    const bouts = (state.lastRoundReveal && state.lastRoundReveal.bouts) || [];
    if (bouts.some((b) => boutNeedsScoring(b) && !b.scored)) state.competeSub = 'score';
    else {
      state.competeSub = 'reveal';
      state._revealAck = state.players.map(() => false);
    }
  }

  function pendingScoreBout(state, seat) {
    const bouts = (state.lastRoundReveal && state.lastRoundReveal.bouts) || [];
    return bouts.find((b) => b.winSeat === seat && !b.scored
      && (b.scoreRolls || []).length < (b.scoreRollsNeeded || 1));
  }

  function needsScoreRoll(state, seat) {
    if (state.phase !== 'compete' || state.competeSub !== 'score') return false;
    return !!pendingScoreBout(state, seat);
  }

  function boutNeedsScoring(bout) {
    return bout && !bout.skipped && bout.winSeat != null;
  }

  function allScoreRollsDone(state) {
    const bouts = (state.lastRoundReveal && state.lastRoundReveal.bouts) || [];
    return bouts.length > 0 && bouts.every((b) => b.skipped || !!b.scored);
  }

  function tryFinishScorePhase(state) {
    if (state.competeSub === 'score' && allScoreRollsDone(state)) {
      (state.lastRoundReveal.bouts || []).forEach((bout) => {
        if (!bout.scored || bout.winSeat == null) return;
        const winName = state.players[bout.winSeat].name.split(/\s+/)[0];
        log(state, `R${(bout.round ?? 0) + 1} points: ${winName} +${bout.scored.add} (${bout.scored.detail}).`);
      });
      state.competeSub = 'reveal';
      state._revealAck = state.players.map(() => false);
    }
  }

  function tryFinishRollPhase(state) {
    if (state.competeSub === 'roll' && allContestDiceRolled(state)) {
      resolveRound(state);
    }
  }

  function finishRoundReveal(state) {
    state.competeSub = 'play';
    state._revealAck = state.players.map(() => false);
    state.lastRoundReveal = null;
    autoSkipWeeklyByes(state);
    if (state._pendingEndWeek) {
      state._pendingEndWeek = false;
      openWeekResultPhase(state);
    }
  }

  function buildWeekResultSnapshot(state) {
    const sportId = weekSport(state);
    const n = state.players.length;
    const matchups = pairings(n, state.week).map(([a, b]) => {
      const scoreA = state.players[a].weekScore || 0;
      const scoreB = state.players[b].weekScore || 0;
      let winnerSeat = -1;
      if (scoreA > scoreB) winnerSeat = a;
      else if (scoreB > scoreA) winnerSeat = b;
      return { a, b, scoreA, scoreB, winnerSeat };
    });
    const ranked = state.players.map((p, seat) => ({
      seat,
      name: p.name,
      color: p.color,
      weekScore: p.weekScore || 0,
      weekResult: p.weekWins ? 'W' : p.weekLosses ? 'L' : p.weekTies ? 'T' : '—',
      seasonRecord: recordLabel(p),
    })).sort((x, y) => y.weekScore - x.weekScore || x.seat - y.seat);
    return {
      week: state.week,
      sportId,
      matchups,
      ranked,
      seasonFinale: state.week >= seasonWeeks(state),
    };
  }

  function openWeekResultPhase(state) {
    const weekRanked = state.players.map((p, i) => ({
      seat: i,
      name: p.name,
      weekScore: p.weekScore || 0,
    })).sort((x, y) => y.weekScore - x.weekScore || x.seat - y.seat);
    log(state, `Week ${state.week} final: ${weekRanked.map((r) => `${r.name} ${r.weekScore}`).join(', ')}`);
    applyWeeklySeasonRecord(state);
    state.weekResultReveal = buildWeekResultSnapshot(state);
    state.competeSub = 'weekResult';
    state._weekResultAck = state.players.map(() => false);
  }

  function tryFinishWeekResultPhase(state) {
    if (state.competeSub !== 'weekResult') return;
    if (!state._weekResultAck || !state._weekResultAck.every(Boolean)) return;
    const finale = state.week >= seasonWeeks(state);
    state.weekResultReveal = null;
    state._weekResultAck = null;
    state.week += 1;
    state.round = 0;
    if (finale) {
      const final = rankBySeasonRecord(state.players);
      state.result = { ranked: final };
      state.phase = 'over';
      log(state, `${final[0].name} wins the Varsity Cup (${recordLabel(final[0])})!`);
      return;
    }
    startBuildPhase(state);
  }

  function nextUid(state) {
    return `c${state._uid++}`;
  }

  function makeInstance(state, defId) {
    return { uid: nextUid(state), defId };
  }

  function def(card) {
    return card && Cards ? Cards.cardDef(card.defId) : null;
  }

  function playerEligibleForSport(def, sportId) {
    return Cards ? Cards.playerEligibleForSport(def, sportId) : true;
  }

  function ensureFullSportCalendar(state) {
    if (!state || state.phase === 'over' || !state.calendar) return;
    const cal = state.calendar;
    const played = new Set(cal.map((r) => r.sportId));
    const missing = SPORT_KEYS.filter((id) => !played.has(id));
    if (!missing.length) return;
    shuffle(state, missing);
    let w = cal.length + 1;
    missing.forEach((sportId) => {
      cal.push({ week: w++, sportId });
    });
  }

  function buildCalendar(state) {
    const order = SPORT_KEYS.slice();
    shuffle(state, order);
    return order.map((sportId, i) => ({ week: i + 1, sportId }));
  }

  function initDeck(state) {
    const ids = shuffle(state, Cards.buildDeckList().slice());
    state.deck = ids.map((defId) => makeInstance(state, defId));
    state.discard = [];
    state.market = [];
  }

  function refillMarket(state) {
    while (state.market.length < MARKET_SIZE && state.deck.length) {
      state.market.push(state.deck.pop());
    }
  }

  function drawFromDeck(state) {
    if (!state.deck.length && state.discard.length) {
      state.deck = shuffle(state, state.discard.splice(0));
    }
    if (!state.deck.length) return null;
    const c = state.deck.pop();
    refillMarket(state);
    return c;
  }

  function findInHand(p, uid) {
    return (p.hand || []).find((c) => c.uid === uid);
  }

  function removeFromHand(p, uid) {
    const i = (p.hand || []).findIndex((c) => c.uid === uid);
    if (i < 0) return null;
    return p.hand.splice(i, 1)[0];
  }

  function log(state, text) {
    state.log.unshift({ week: state.week, text: String(text).slice(0, 180) });
    if (state.log.length > 60) state.log.length = 60;
  }

  function weekSport(state) {
    const row = state.calendar[state.week - 1];
    return row ? row.sportId : SPORT_KEYS[0];
  }

  function inWeeklyMatchup(state, seat) {
    return pairings(state.players.length, state.week).some(([a, b]) => a === seat || b === seat);
  }

  function inRoundMatchup(state, seat) {
    return inWeeklyMatchup(state, seat);
  }

  function roundOpponent(state, seat) {
    const pairs = pairings(state.players.length, state.week);
    for (let i = 0; i < pairs.length; i++) {
      const [a, b] = pairs[i];
      if (a === seat) return b;
      if (b === seat) return a;
    }
    return -1;
  }

  function autoSkipWeeklyByes(state) {
    if (!state || state.phase !== 'compete' || competeSub(state) !== 'play') return;
    state.players.forEach((p, i) => {
      if (p._ready || inWeeklyMatchup(state, i)) return;
      if (legal(state, i, { t: 'skipPlay' })) apply(state, i, { t: 'skipPlay' });
    });
  }

  function logWeeklyMatchups(state) {
    const pairs = pairings(state.players.length, state.week);
    if (!pairs.length) return;
    const labels = pairs.map(([a, b]) => {
      const na = state.players[a].name.split(/\s+/)[0];
      const nb = state.players[b].name.split(/\s+/)[0];
      return `${na} vs ${nb}`;
    });
    const inPair = new Set();
    pairs.forEach(([a, b]) => { inPair.add(a); inPair.add(b); });
    const bye = state.players
      .map((p, i) => (!inPair.has(i) ? p.name.split(/\s+/)[0] : null))
      .filter(Boolean);
    let msg = `Week ${state.week} weekly matchup${labels.length > 1 ? 's' : ''}: ${labels.join('; ')}`;
    if (bye.length) msg += ` (${bye.join(', ')} bye)`;
    msg += '. Four rounds vs the same opponent.';
    log(state, msg);
  }

  function emptyContestTotal() {
    return { total: 0, str: 0, d6: 0, tieWin: false, mainType: null, notes: [], mods: {} };
  }

  function pushResolvedBout(state, sportId, round, a, b, winSeat, totA, totB, playA, playB, logExtra) {
    let stepBonus = 0;
    const winPlay = winSeat === a ? playA : playB;
    const winMain = def(winPlay.main);
    const winGear = gearDef(winPlay);
    if (winMain && winMain.type === 'player' && winMain.ability && winMain.ability.k === 'win_bonus') stepBonus += 1;
    if (winGear && winGear.ability && winGear.ability.k === 'score_chart') stepBonus += winGear.ability.v || 1;
    const nameA = state.players[a].name.split(/\s+/)[0];
    const nameB = state.players[b].name.split(/\s+/)[0];
    const winName = state.players[winSeat].name.split(/\s+/)[0];
    const extra = logExtra ? ` (${logExtra})` : '';
    const bout = {
      round,
      a,
      b,
      winSeat,
      loseSeat: winSeat === a ? b : a,
      totA,
      totB,
      scored: null,
      stepBonus,
      scoreRollsNeeded: scoreRollsNeeded(sportId),
      scoreRolls: [],
      playA: snapPlay(playA),
      playB: snapPlay(playB),
    };
    log(state, `R${round + 1}: ${nameA} ${totA.total} vs ${nameB} ${totB.total} — ${winName} rolls to score${extra}.`);
    state.weekResults.push(bout);
    return bout;
  }

  function pushSkippedMatchupBout(state, round, a, b, playA, playB) {
    const nameA = state.players[a].name.split(/\s+/)[0];
    const nameB = state.players[b].name.split(/\s+/)[0];
    const bout = {
      round,
      a,
      b,
      winSeat: null,
      skipped: true,
      totA: emptyContestTotal(),
      totB: emptyContestTotal(),
      scored: null,
      stepBonus: 0,
      scoreRollsNeeded: 0,
      scoreRolls: [],
      playA: snapPlay(playA),
      playB: snapPlay(playB),
    };
    log(state, `R${round + 1}: ${nameA} vs ${nameB} — both sat out; no points this round.`);
    state.weekResults.push(bout);
    return bout;
  }

  /** Same head-to-head pairings for all four rounds in a week; rotates by week number. */
  function pairings(n, week) {
    const pairs = [];
    const w = Math.max(0, ((week | 0) - 1));
    if (n === 2) pairs.push([0, 1]);
    else if (n === 3) {
      const cycle = [[0, 1], [0, 2], [1, 2]];
      pairs.push(cycle[w % cycle.length]);
    } else if (n >= 4) {
      const cycle = [
        [[0, 1], [2, 3]],
        [[0, 2], [1, 3]],
        [[0, 3], [1, 2]],
      ];
      pairs.push(...cycle[w % cycle.length]);
    }
    return pairs;
  }

  function coachMods(state, seat, sportId, round) {
    let str = 0;
    let d6 = 0;
    let scoreStep = 0;
    let spirit = 0;
    let stashExtra = 0;
    let weakBuff = false;
    const rndIx = round != null ? round : (state.round || 0);
    (state.players[seat].coaches || []).forEach((co) => {
      const d = Cards.cardDef(co.defId);
      if (!d || !d.ability) return;
      const ok = !d.sports || d.sports.includes(sportId);
      const k = d.ability.k;
      if (k === 'all_str') str += d.ability.v || 1;
      if (ok && k === 'sport_str') str += d.ability.v || 2;
      if (ok && k === 'sport_d6') d6 += d.ability.v || 1;
      if (k === 'team_d6') d6 += d.ability.v || 1;
      if (rndIx >= 2 && k === 'round3') str += d.ability.v || 2;
      if (ok && k === 'score_step') scoreStep += d.ability.v || 1;
      if (ok && k === 'spirit_boost') spirit += d.ability.v || 5;
      if (k === 'rival_weak') str -= 0;
      if (k === 'stash') stashExtra += 1;
      if (k === 'weak_buff') weakBuff = true;
      if (d.id === 'co_cheer' && ok) spirit += 5;
    });
    (state.players || []).forEach((p, i) => {
      if (i === seat) return;
      (p.coaches || []).forEach((co) => {
        const d = Cards.cardDef(co.defId);
        if (d && d.ability && d.ability.k === 'rival_weak') str -= d.ability.v || 1;
      });
    });
    return { str, d6, scoreStep, spirit, stashExtra, weakBuff };
  }

  function sportBonus(def, sportId) {
    if (!def || !def.sports) return true;
    return def.sports.includes(sportId);
  }

  function resolveContestTotal(state, seat, sportId, play, round) {
    const sportId0 = sportId;
    const mods = coachMods(state, seat, sportId0, round);
    let str = 0;
    let d6Bonus = mods.d6;
    let tieWin = false;
    let notes = [];

    const main = play.main ? def(play.main) : null;
    const gear = play.gear ? def(play.gear) : null;
    const mainType = main ? main.type : null;

    if (mainType === 'player') {
      str = main.strength || 0;
      if (mods.weakBuff && str <= 5) str = 7;
      if (main.ability) applyPlayerAbility(main, sportId0, round, play, state, seat, (d) => {
        str += d.str || 0;
        d6Bonus += d.d6 || 0;
        if (d.tieWin) tieWin = true;
        if (d.note) notes.push(d.note);
      }, mods);
      if (gear && gear.type === 'gear') {
        str += gearBonus(gear, sportId0, play, mods, state);
        const ga = gear.ability;
        if (ga && ga.k === 'd6') d6Bonus += ga.v || 1;
        if (ga && ga.k === 'd6_high' && play.d6 >= 4) str += ga.v || 1;
        if (ga && ga.k === 'boost_self') str += ga.v || 2;
        if (ga && ga.k === 'win_tie') {
          str += ga.v || 1;
          tieWin = true;
        }
        if (ga && ga.k === 'tie_win') tieWin = true;
        if (ga && ga.k === 'home' && seat === play._homeSeat) str += ga.v || 1;
        if (ga && ga.k === 'random') str += rint(state, (ga.v || 1) + 1);
        if (ga && ga.k === 'ground' && play._oppStr <= 6) str += ga.v || 1;
        str += gearSituationalStr(ga, state, seat, round, play);
      }
      str += mods.str;
    } else if (mainType === 'coach') {
      str = 0;
    } else {
      str = 0;
    }

    let d6 = play.d6 != null ? play.d6 : rollD6(state);
    d6 = Math.max(1, Math.min(6, d6 + d6Bonus));
    const total = str + d6;
    return { total, str, d6, tieWin, mainType, notes, mods };
  }

  function gearBonus(gear, sportId, play, mods, state) {
    const a = gear.ability;
    if (!a) return 0;
    if (a.k === 'str') return a.v || 1;
    return 0;
  }

  function gearSituationalStr(ga, state, seat, round, play) {
    if (!ga) return 0;
    const p = state.players[seat];
    let add = 0;
    if (ga.k === 'wall' && !play._oppHasGear) add += ga.v || 2;
    if (ga.k === 'dig' && p._lostLastRound) add += ga.v || 1;
    if (ga.k === 'upset' && play._oppStr >= 8) add += ga.v || 3;
    if (ga.k === 'power_run' && (p.weekScore || 0) > (play._oppWeek || 0)) add += ga.v || 1;
    if (ga.k === 'save' && play._oppMainType === 'coach') add += ga.v || 2;
    if (ga.k === 'round_even' && round % 2 === 1) add += ga.v || 1;
    if (ga.k === 'paint' && play._oppStr <= 6) add += ga.v || 2;
    if (ga.k === 'hot_hand' && play.d6 != null && play.d6 >= 5) add += ga.v || 1;
    return add;
  }

  function applyPlayerAbility(card, sportId, round, play, state, seat, add) {
    const a = card.ability;
    if (!a) return;
    const p = state.players[seat];
    if (a.k === 'clutch' && round >= 3) add({ str: a.v || 2 });
    if (a.k === 'grit') add({ str: a.v || 1 });
    if (a.k === 'late' && round >= 2) add({ str: a.v || 1 });
    if (a.k === 'upset' && play._oppStr >= 8) add({ str: a.v || 3 });
    if (a.k === 'round_even' && round % 2 === 1) add({ str: a.v || 1 });
    if (a.k === 'with_gear' && play.gear) add({ str: a.v || 2 });
    if (a.k === 'random') add({ str: rint(state, (a.v || 2) + 1) });
    if (a.k === 'perfect' && card.strength >= 8) add({ str: a.v || 2 });
    if (a.k === 'd6_high' && play.d6 >= 5) add({ str: a.v || 1 });
    if (a.k === 'hot_hand' && play.d6 >= 5) add({ str: a.v || 1 });
    if (a.k === 'tie') add({ tieWin: true });
    if (a.k === 'power_run' && (p.weekScore || 0) > (play._oppWeek || 0)) add({ str: a.v || 1 });
    if (a.k === 'paint' && play._oppStr <= 6) add({ str: a.v || 2 });
    if (a.k === 'ground' && play._oppStr <= 5) add({ str: a.v || 1 });
    if (a.k === 'wall' && !play._oppHasGear) add({ str: a.v || 2 });
    if (a.k === 'save' && play._oppMainType === 'coach') add({ str: a.v || 2 });
    if (a.k === 'anti_event' && play._oppMainType === 'coach') add({ str: a.v || 2 });
    if (a.k === 'dig' && p._lostLastRound) add({ str: a.v || 1 });
  }

  function gearDef(play) {
    return play.gear ? def(play.gear) : null;
  }

  function applyGearMatchMods(gear, oppTot, oppPlay, sportId, round, state, oppSeat) {
    const a = gear && gear.ability;
    if (!a) return oppTot;
    let t = { ...oppTot };
    if (a.k === 'weaken') {
      t.str = Math.max(0, t.str - (a.v || 2));
      t.total = t.str + t.d6;
    }
    if (a.k === 'intel') {
      t.d6 = Math.max(1, t.d6 - (a.v || 1));
      t.total = t.str + t.d6;
    }
    if (a.k === 'cap' && oppPlay.main && def(oppPlay.main)?.type === 'player') {
      const cap = a.v != null ? a.v : 7;
      t.str = Math.min(t.str, cap);
      t.total = t.str + t.d6;
    }
    if (a.k === 'low_roll') {
      t.d6 = Math.max(1, t.d6 - (a.v || 1));
      t.total = t.str + t.d6;
    }
    if (a.k === 'foe_weak' && state.players[oppSeat]?._lostLastRound) {
      t.str = Math.max(0, t.str - (a.v || 2));
      t.total = t.str + t.d6;
    }
    if (a.k === 'floor') {
      t.d6 = Math.max(t.d6, 3);
      t.total = t.str + t.d6;
    }
    if (a.k === 'steal_gear') oppPlay.gear = null;
    return t;
  }

  function applyMatchMods(state, sportId, round, aSeat, bSeat, playA, playB, totA, totB) {
    const dA = playA.main ? def(playA.main) : null;
    const dB = playB.main ? def(playB.main) : null;
    const gA = gearDef(playA);
    const gB = gearDef(playB);
    let a = { ...totA };
    let b = { ...totB };

    if (gA?.ability?.k === 'skip_gear' || gB?.ability?.k === 'skip_gear') {
      playA.gear = null;
      playB.gear = null;
    }

    if (dA?.type === 'player' && dA.ability?.k === 'low_roll') {
      b.d6 = Math.max(1, b.d6 - 1);
      b.total = b.str + b.d6;
    }
    if (dB?.type === 'player' && dB.ability?.k === 'low_roll') {
      a.d6 = Math.max(1, a.d6 - 1);
      a.total = a.str + a.d6;
    }

    b = applyGearMatchMods(gA, b, playB, sportId, round, state, bSeat);
    a = applyGearMatchMods(gB, a, playA, sportId, round, state, aSeat);

    if (gA?.ability?.k === 'steal_gear') {
      a.str += 1;
      a.total = a.str + a.d6;
    }
    if (gB?.ability?.k === 'steal_gear') {
      b.str += 1;
      b.total = b.str + b.d6;
    }

    if (gA?.ability?.k === 'focus' && b.total > a.total) {
      b.str = Math.max(0, b.str - (gA.ability.v || 2));
      b.total = b.str + b.d6;
    }
    if (gB?.ability?.k === 'focus' && a.total > b.total) {
      a.str = Math.max(0, a.str - (gB.ability.v || 2));
      a.total = a.str + a.d6;
    }

    playA._oppWeek = state.players[bSeat].weekScore || 0;
    playB._oppWeek = state.players[aSeat].weekScore || 0;
    return { a, b };
  }

  function winnerOf(a, b, tieA, tieB) {
    if (a.total > b.total) return 0;
    if (b.total > a.total) return 1;
    if (tieA && !tieB) return 0;
    if (tieB && !tieA) return 1;
    return a.d6 >= b.d6 ? 0 : 1;
  }

  function scoreFromWin(state, sportId, seat, stepBonus, forcedRolls) {
    const art = sportArt(sportId);
    const cm = coachMods(state, seat, sportId);
    let step = stepBonus || 0;
    step += cm.scoreStep;
    const rolls = forcedRolls || [];
    let ri = 0;
    const nextD10 = () => (rolls[ri] != null ? rolls[ri++] : rollD10(state));
    if (art === 'soccer') {
      const r = nextD10();
      let g = 0;
      if (r <= 2) g = 0;
      else if (r <= 7) g = 1;
      else if (r <= 9) g = 2;
      else g = 3;
      return { add: g, detail: `d10=${r} → ${g} goal${g === 1 ? '' : 's'}` };
    }
    if (art === 'basketball') {
      const d = [nextD10(), nextD10(), nextD10(), nextD10()];
      const sum = d[0] + d[1] + d[2] + d[3];
      return { add: sum, detail: `4d10 → ${d.join(' + ')} = ${sum} pts` };
    }
    if (art === 'baseball' || art === 'softball') {
      const r = nextD10();
      let runs = 0;
      if (r === 1) runs = 0;
      else if (r <= 6) runs = 1;
      else if (r <= 8) runs = 2;
      else if (r === 9) runs = 3;
      else runs = 4;
      runs = Math.min(4, runs + step);
      return { add: runs, detail: `d10=${r} → ${runs} run${runs === 1 ? '' : 's'}` };
    }
    if (art === 'football' || art === 'flag') {
      const r = nextD10();
      let pts = 0;
      if (r <= 3) pts = 0;
      else if (r <= 7) pts = 3;
      else if (r <= 9) pts = 7;
      else pts = 10;
      return { add: pts, detail: `d10=${r} → ${pts} pts` };
    }
    if (art === 'volleyball') {
      const r = nextD10();
      const pts = r <= 4 ? 0 : r <= 8 ? 4 : 8;
      return { add: pts, detail: `rally d10=${r} → ${pts} pts` };
    }
    if (art === 'wrestling') {
      const r = nextD10();
      const pts = r <= 3 ? 0 : r <= 7 ? 3 : r <= 9 ? 6 : 9;
      return { add: pts, detail: `bout d10=${r} → ${pts} pts` };
    }
    if (art === 'track' || art === 'xc') {
      const r = nextD10();
      const pts = Math.max(0, Math.floor(r / 2) - 1 + step);
      return { add: pts, detail: `finish d10=${r} → ${pts} pts` };
    }
    if (art === 'gymnastics') {
      const r = nextD10();
      const tenths = r + rint(state, 4);
      return { add: tenths, detail: `routine ${r}.${rint(state, 9)} → ${tenths} tenths` };
    }
    if (art === 'cheer') {
      const r = nextD10();
      let spirit = 0;
      if (r <= 3) spirit = 5;
      else if (r <= 7) spirit = 10;
      else if (r <= 9) spirit = 15;
      else spirit = 25;
      spirit += cm.spirit;
      return { add: spirit, detail: `spirit d10=${r} → ${spirit}` };
    }
    const r = nextD10();
    return { add: Math.floor(r / 2), detail: `d10=${r}` };
  }

  function tuckHandOverflow(state, seat) {
    const p = state.players[seat];
    if (!p || (p.hand || []).length <= HAND_SIZE) return;
    p.stash = p.stash || [];
    const cap = buildStashCap(state, seat);
    while (p.hand.length > HAND_SIZE && p.stash.length < cap) {
      p.stash.push(p.hand.pop());
    }
    while (p.hand.length > HAND_SIZE) {
      state.discard.push(p.hand.pop());
    }
  }

  function startBuildPhase(state) {
    state.phase = 'build';
    state._buildLocks = state.players.map(() => false);
    state.players.forEach((p, seat) => {
      const incoming = (p.stash || []).splice(0);
      p.hand = p.hand || [];
      incoming.forEach((c) => p.hand.push(c));
      while (p.hand.length < HAND_SIZE) {
        const c = drawFromDeck(state);
        if (!c) break;
        p.hand.push(c);
      }
      tuckHandOverflow(state, seat);
      p._buildStash = [];
      p._buildDiscard = [];
      p._buildStashDone = false;
      p._buildDiscardUsed = false;
    });
    refillMarket(state);
    log(state, `Week ${state.week} — ${SPORTS[weekSport(state)].icon} ${SPORTS[weekSport(state)].name}: build your hand.`);
  }

  function allBuildDone(state) {
    return state._buildLocks.every(Boolean);
  }

  function startCompetePhase(state) {
    state.phase = 'compete';
    state.competeSub = 'play';
    state.lastRoundReveal = null;
    state._revealAck = state.players.map(() => false);
    state._pendingEndWeek = false;
    state.round = 0;
    state.weekResults = [];
    state.players.forEach((p) => {
      ensureRecord(p);
      p.weekScore = 0;
      p.weekWins = 0;
      p.weekLosses = 0;
      p.weekTies = 0;
      p._played = [];
      p._ready = false;
    });
    state._plays = state.players.map(() => null);
    logWeeklyMatchups(state);
    log(state, `Competition — ${ROUNDS_PER_WEEK} rounds vs your weekly opponent; play a Player (optional Gear) or hire a Coach.`);
    autoSkipWeeklyByes(state);
  }

  function resolveRound(state) {
    const sportId = weekSport(state);
    const round = state.round;
    const pairs = pairings(state.players.length, state.week);
    const revealBouts = [];
    state.players.forEach((p) => { p._lostLastRound = false; });
    const plays = state._plays.map((pl, seat) => {
      if (!pl) return { seat, forfeited: true };
      const base = pl.d6 != null ? pl.d6 : rollD6(state);
      const p = { ...pl, d6: base };
      if (pl.main) {
        const d = def(pl.main);
        if (d && d.type === 'coach') {
          state.players[seat].coaches = state.players[seat].coaches || [];
          state.players[seat].coaches.push({ defId: pl.main.defId, uid: pl.main.uid });
        }
      }
      p._oppWeek = 0;
      return { seat, ...p };
    });

    pairs.forEach(([a, b]) => {
      const playA = plays[a];
      const playB = plays[b];
      if (playA.forfeited && playB.forfeited) {
        revealBouts.push(pushSkippedMatchupBout(state, round, a, b, playA, playB));
        return;
      }
      if (playA.forfeited || playB.forfeited) {
        const winSeat = playA.forfeited ? b : a;
        const loseSeat = playA.forfeited ? a : b;
        const playWin = plays[winSeat];
        const playLose = plays[loseSeat];
        if (playWin.forfeited) return;
        playWin._oppStr = 0;
        let totWin = resolveContestTotal(state, winSeat, sportId, playWin, round);
        const totLose = emptyContestTotal();
        const totA = a === winSeat ? totWin : totLose;
        const totB = b === winSeat ? totWin : totLose;
        const loseName = state.players[loseSeat].name.split(/\s+/)[0];
        revealBouts.push(pushResolvedBout(state, sportId, round, a, b, winSeat, totA, totB, playA, playB, `${loseName} had no card`));
        return;
      }
      const oppStr = (play) => {
        const main = play.main ? def(play.main) : null;
        return main && main.type === 'player' ? (main.strength || 0) : 0;
      };
      const oppMeta = (play) => {
        const main = play.main ? def(play.main) : null;
        return {
          str: main && main.type === 'player' ? (main.strength || 0) : 0,
          mainType: main ? main.type : null,
          hasGear: !!play.gear,
        };
      };
      const metaB = oppMeta(playB);
      const metaA = oppMeta(playA);
      playA._oppStr = metaB.str;
      playB._oppStr = metaA.str;
      playA._oppMainType = metaB.mainType;
      playB._oppMainType = metaA.mainType;
      playA._oppHasGear = metaB.hasGear;
      playB._oppHasGear = metaA.hasGear;
      playA._homeSeat = Math.min(a, b);
      playB._homeSeat = Math.min(a, b);
      let totA = resolveContestTotal(state, a, sportId, playA, round);
      let totB = resolveContestTotal(state, b, sportId, playB, round);
      const mod = applyMatchMods(state, sportId, round, a, b, playA, playB, totA, totB);
      totA = mod.a;
      totB = mod.b;
      const w = winnerOf(totA, totB, totA.tieWin, totB.tieWin);
      const winSeat = w === 0 ? a : b;
      const loseSeat = winSeat === a ? b : a;
      state.players[loseSeat]._lostLastRound = true;
      revealBouts.push(pushResolvedBout(state, sportId, round, a, b, winSeat, totA, totB, playA, playB, null));
    });

    state.players.forEach((p, seat) => {
      const pl = state._plays[seat];
      if (!pl) return;
      [pl.main, pl.gear].filter(Boolean).forEach((c) => {
        if (def(c)?.type === 'coach') return;
        state.discard.push(c);
      });
      p._played = (p._played || []).concat([pl]);
    });
    state._plays = state.players.map(() => null);
    state.players.forEach((p) => { p._ready = false; });
    state.round += 1;
    state.lastRoundReveal = { round, bouts: revealBouts };
    state._boutResultAck = state.players.map(() => false);
    state.competeSub = revealBouts.length ? 'boutResult' : 'play';
    state._revealAck = state.players.map(() => false);
    state._pendingEndWeek = state.round >= ROUNDS_PER_WEEK;
    if (state.competeSub === 'score' && allScoreRollsDone(state)) tryFinishScorePhase(state);
    if (state._pendingEndWeek && state.competeSub === 'play') finishRoundReveal(state);
  }

  function normalizeLeagueSize(n) {
    const c = (n || 0) | 0;
    return c === 4 ? 4 : 2;
  }

  function newGame(opts) {
    if (!Cards) throw new Error('VarsityCards missing');
    let roster = (opts.players || []).slice();
    if (!roster.length && opts && opts.names && opts.names.length) {
      roster = opts.names.map((name, i) => ({
        name: String(name || '').slice(0, 22),
        ai: Array.isArray(opts.ai) ? !!opts.ai[i] : false,
      }));
    }
    const n = normalizeLeagueSize(roster.length);
    roster = roster.slice(0, n);
    while (roster.length < n) {
      roster.push({ name: SCHOOL_NAMES[roster.length], ai: true });
    }
    const players = roster.map((p, i) => ({
      name: String(p.name || SCHOOL_NAMES[i]).slice(0, 22),
      ai: !!p.ai,
      color: SCHOOL_COLORS[i],
      hand: [],
      stash: [],
      coaches: [],
      wins: 0,
      losses: 0,
      ties: 0,
      weekScore: 0,
      weekWins: 0,
      weekLosses: 0,
      weekTies: 0,
      gameLog: [],
    }));
    if (players.length !== 2 && players.length !== 4) {
      throw new Error('Varsity Cup requires exactly 2 or 4 schools.');
    }
    const state = {
      v: SAVE_V,
      seed: (opts.seed >>> 0) || ((Math.random() * 0xffffffff) >>> 0) || 1,
      _uid: 1,
      phase: 'build',
      week: 1,
      players,
      deck: [],
      discard: [],
      market: [],
      calendar: [],
      log: [],
      result: null,
      round: 0,
      _buildLocks: players.map(() => false),
    };
    state.calendar = buildCalendar(state);
    initDeck(state);
    refillMarket(state);
    log(state, `Varsity Cup card season — ${players.length} schools, ${WEEKS} sports (${WEEKS} weeks), shared deck.`);
    startBuildPhase(state);
    return state;
  }

  function legal(state, seat, a) {
    if (!a || state.phase === 'over') return false;
    const p = state.players[seat];
    if (state.phase === 'build') {
      if (state._buildLocks[seat]) return false;
      if (a.t === 'stash') {
        if (!p._buildDiscardUsed || p._buildStashDone) return false;
        const uids = a.uids || [];
        const draws = a.draws || [];
        if (p.hand.length !== HAND_SIZE) return false;
        if (!uids.length) return !draws.length;
        const room = buildStashRoom(state, seat);
        if (uids.length > room || uids.length > STASH_MAX) return false;
        if (draws.length !== uids.length) return false;
        if (p.hand.length - uids.length + draws.length > HAND_SIZE) return false;
        if (drawableCount(state) < uids.length) return false;
        if (!legalDraws(state, draws)) return false;
        return uids.every((u) => findInHand(p, u)) && uids.length === new Set(uids).size;
      }
      if (a.t === 'discardDraw') {
        if (p._buildDiscardUsed) return false;
        const disc = a.discardUids || [];
        const draws = a.draws || [];
        if (!disc.length) return !draws.length && p.hand.length === HAND_SIZE;
        const maxDisc = 2 + (p._buildDiscardExtra || 0);
        if (disc.length > maxDisc || draws.length !== disc.length) return false;
        if (p.hand.length - disc.length + draws.length > HAND_SIZE) return false;
        if (!disc.every((u) => findInHand(p, u))) return false;
        if (drawableCount(state) < disc.length) return false;
        return legalDraws(state, draws);
      }
      if (a.t === 'reopenDiscard') {
        return !state._buildLocks[seat] && p._buildDiscardUsed && !p._buildStashDone;
      }
      if (a.t === 'reopenStash') {
        return !state._buildLocks[seat] && p._buildDiscardUsed && p._buildStashDone;
      }
      if (a.t === 'confirmBuild') {
        return p.hand.length === HAND_SIZE && p._buildStashDone && p._buildDiscardUsed;
      }
      return false;
    }
    if (state.phase === 'compete' && state.competeSub === 'boutResult' && a.t === 'ackBoutResult') {
      ensureBoutResultAck(state);
      return seatsInRoundBouts(state).has(seat) && !state._boutResultAck[seat];
    }
    if (state.phase === 'compete' && state.competeSub === 'reveal' && a.t === 'ackReveal') {
      return !state._revealAck[seat];
    }
    if (state.phase === 'compete' && state.competeSub === 'weekResult' && a.t === 'ackWeekResult') {
      return state._weekResultAck && !state._weekResultAck[seat];
    }
    if (state.phase === 'compete' && state.competeSub === 'roll' && a.t === 'rollD6') {
      if (a.value != null) {
        const v = a.value | 0;
        if (v < 1 || v > 6) return false;
      }
      return needsD6Roll(state, seat);
    }
    if (state.phase === 'compete' && state.competeSub === 'score' && a.t === 'rollScore') {
      return needsScoreRoll(state, seat);
    }
    if (state.phase === 'compete') {
      if (competeSub(state) !== 'play') return false;
      if (p._ready) return false;
      const inMatch = inWeeklyMatchup(state, seat);
      if (a.t === 'skipPlay') return true;
      if (a.t === 'play') {
        if (!inMatch) return false;
        if (!a.mainUid || !findInHand(p, a.mainUid)) return false;
        if (a.gearUid && !findInHand(p, a.gearUid)) return false;
        const mainD = def(findInHand(p, a.mainUid));
        const sportId = weekSport(state);
        if (mainD && mainD.type === 'player' && !playerEligibleForSport(mainD, sportId)) return false;
        if (a.gearUid && mainD && mainD.type !== 'player') return false;
        if (!a.gearUid && mainD && mainD.type === 'player') return true;
        if (a.gearUid && mainD && mainD.type === 'player') return true;
        return mainD && mainD.type === 'coach' && !a.gearUid;
      }
      return false;
    }
    return false;
  }

  function stashCapBonus(state, seat) {
    return coachMods(state, seat, weekSport(state)).stashExtra || 0;
  }

  function buildStashCap(state, seat) {
    const p = state.players[seat];
    const gearStash = p && p._stashBonusNextBuild ? p._stashBonusNextBuild : 0;
    return STASH_MAX + stashCapBonus(state, seat) + gearStash;
  }

  function buildStashRoom(state, seat) {
    const p = state.players[seat];
    return buildStashCap(state, seat) - (p._buildStash || []).length;
  }

  function drawableCount(state) {
    return state.deck.length + state.market.filter(Boolean).length + state.discard.length;
  }

  function legalDraws(state, draws) {
    const usedMarket = new Set();
    for (const dr of draws) {
      if (!dr || dr.source === 'deck') continue;
      if (dr.source !== 'market') return false;
      const slot = dr.slot;
      if (slot == null || slot < 0 || slot >= MARKET_SIZE) return false;
      if (usedMarket.has(slot)) return false;
      if (!state.market[slot]) return false;
      usedMarket.add(slot);
    }
    return true;
  }

  function drawFromPick(state, dr) {
    if (dr && dr.source === 'market' && dr.slot != null && state.market[dr.slot]) {
      const card = state.market.splice(dr.slot, 1)[0];
      refillMarket(state);
      return card;
    }
    return drawFromDeck(state);
  }

  function aiDrawPicks(state, count) {
    const sportId = weekSport(state);
    const draws = [];
    const used = new Set();
    for (let i = 0; i < count; i++) {
      let pickSlot = -1;
      let pickV = -99;
      state.market.forEach((c, si) => {
        if (!c || used.has(si)) return;
        const v = cardValueForSport(c, sportId);
        if (v > pickV) { pickV = v; pickSlot = si; }
      });
      if (pickSlot >= 0 && pickV >= 5) {
        used.add(pickSlot);
        draws.push({ source: 'market', slot: pickSlot });
      } else {
        draws.push({ source: 'deck' });
      }
    }
    return draws;
  }

  function aiScorePlay(state, seat, action, sportId, round) {
    const p = state.players[seat];
    const main = findInHand(p, action.mainUid);
    const md = def(main);
    if (!md) return -999;
    let v = cardValueForSport(main, sportId);
    if (action.gearUid) {
      const gd = def(findInHand(p, action.gearUid));
      if (gd) v += (sportBonus(gd, sportId) ? 3.5 : 2) + 1;
    }
    if (md.type === 'player') {
      v += 3.2;
      const ab = md.ability;
      if (ab?.k === 'clutch' && round >= 3) v += 2.2;
      if (ab?.k === 'late' && round >= 2) v += 1.5;
      if (ab?.k === 'round_even' && round % 2 === 1) v += 1;
      if (md.strength >= 8 && round < 2) v -= 0.75;
    } else if (md.type === 'coach') {
      const coachCount = (p.coaches || []).length;
      v = 4 + (round <= 1 ? 2.5 : round <= 3 ? 1 : -0.5);
      if (coachCount >= 2) v -= 5;
      if (coachCount === 0) v += 1;
      v += 2.5;
    }
    return v;
  }

  function aiPickPlay(state, seat) {
    if (!(state.players[seat].hand || []).length) return { t: 'skipPlay' };
    const sportId = weekSport(state);
    const round = state.round || 0;
    const acts = actionsFor(state, seat).filter((a) => legal(state, seat, a) && a.t === 'play');
    if (!acts.length) return { t: 'skipPlay' };
    let best = acts[0];
    let bestV = -Infinity;
    acts.forEach((a) => {
      const sc = aiScorePlay(state, seat, a, sportId, round);
      if (sc > bestV) { bestV = sc; best = a; }
    });
    return best;
  }

  function finishBuildLock(state, seat) {
    const p = state.players[seat];
    if (state._buildLocks[seat]) return { ok: true };
    if (!p._buildDiscardUsed || !p._buildStashDone) {
      return { ok: false, error: 'Finish discard and stash first.' };
    }
    if (p.hand.length !== HAND_SIZE) return { ok: false, error: 'Need exactly 5 cards.' };
    p.stash = (p._buildStash || []).slice(0, buildStashCap(state, seat));
    tuckHandOverflow(state, seat);
    p._stashBonusNextBuild = 0;
    state._buildLocks[seat] = true;
    if (allBuildDone(state)) startCompetePhase(state);
    return { ok: true };
  }

  function applyBuildAction(state, seat, a) {
    const p = state.players[seat];
    if (a.t === 'stash') {
      const uids = a.uids || [];
      if (!uids.length) {
        p._buildStashDone = true;
        return finishBuildLock(state, seat);
      }
      const room = buildStashRoom(state, seat);
      if (uids.length > room) return { ok: false, error: `You can stash up to ${room} more this week.` };
      if (drawableCount(state) < uids.length) return { ok: false, error: 'Not enough cards in deck or market to refill your hand.' };
      const removed = [];
      for (const u of uids) {
        const c = removeFromHand(p, u);
        if (!c) return { ok: false, error: 'Card not in hand.' };
        removed.push(c);
      }
      p._buildStash = (p._buildStash || []).concat(removed);
      for (const dr of a.draws || []) {
        const card = drawFromPick(state, dr);
        if (!card) return { ok: false, error: 'Could not draw a replacement card.' };
        p.hand.push(card);
      }
      if (p.hand.length !== HAND_SIZE) return { ok: false, error: 'Hand size error after stash.' };
      p._buildStashDone = true;
      return finishBuildLock(state, seat);
    }
    if (a.t === 'discardDraw') {
      const disc = (a.discardUids || []).map((u) => removeFromHand(p, u)).filter(Boolean);
      if (!disc.length) {
        p._buildDiscardUsed = true;
        return { ok: true };
      }
      disc.forEach((c) => state.discard.push(c));
      if ((p.coaches || []).some((co) => Cards.cardDef(co.defId)?.ability?.k === 'market')) refillMarket(state);
      (a.draws || []).forEach((dr) => {
        const card = drawFromPick(state, dr);
        if (card) p.hand.push(card);
      });
      if (p.hand.length !== HAND_SIZE) {
        return { ok: false, error: 'Hand size error after discard — pick another draw source or fewer discards.' };
      }
      p._buildDiscardUsed = true;
      return { ok: true };
    }
    if (a.t === 'reopenDiscard') {
      p._buildDiscardUsed = false;
      return { ok: true };
    }
    if (a.t === 'reopenStash') {
      if (state._buildLocks[seat]) return { ok: false, error: 'Already ready for competition.' };
      p._buildStashDone = false;
      return { ok: true };
    }
    if (a.t === 'confirmBuild') {
      return finishBuildLock(state, seat);
    }
    return { ok: false };
  }

  function apply(state, seat, a) {
    if (!legal(state, seat, a)) return { ok: false, error: 'Illegal move.' };
    if (state.phase === 'build') return applyBuildAction(state, seat, a);
    if (state.phase === 'compete' && state.competeSub === 'boutResult' && a.t === 'ackBoutResult') {
      if (!seatsInRoundBouts(state).has(seat)) return { ok: false, error: 'You were not in this matchup.' };
      ensureBoutResultAck(state);
      state._boutResultAck[seat] = true;
      tryFinishBoutResultPhase(state);
      return { ok: true };
    }
    if (state.phase === 'compete' && state.competeSub === 'reveal' && a.t === 'ackReveal') {
      state._revealAck[seat] = true;
      if (state._revealAck.every(Boolean)) finishRoundReveal(state);
      return { ok: true };
    }
    if (state.phase === 'compete' && state.competeSub === 'weekResult' && a.t === 'ackWeekResult') {
      if (!state._weekResultAck) state._weekResultAck = state.players.map(() => false);
      if (state._weekResultAck[seat]) return { ok: false, error: 'Already continued.' };
      state._weekResultAck[seat] = true;
      tryFinishWeekResultPhase(state);
      return { ok: true };
    }
    if (state.phase === 'compete' && a.t === 'rollD6') {
      const pl = state._plays[seat];
      if (!pl) return { ok: false, error: 'No play for this round.' };
      if (pl.d6 != null && pl.d6 >= 1 && pl.d6 <= 6) return { ok: false, error: 'You already rolled for this round.' };
      pl.d6 = a.value != null ? (a.value | 0) : rollD6(state);
      tryFinishRollPhase(state);
      return { ok: true, value: pl.d6 };
    }
    if (state.phase === 'compete' && a.t === 'rollScore') {
      const bout = pendingScoreBout(state, seat);
      if (!bout) return { ok: false, error: 'No scoring roll due.' };
      const need = bout.scoreRollsNeeded || 1;
      const have = (bout.scoreRolls || []).length;
      if (have >= need || bout.scored) return { ok: false, error: 'Scoring roll already done.' };
      const v = rollD10(state);
      bout.scoreRolls = bout.scoreRolls || [];
      bout.scoreRolls.push(v);
      if (bout.scoreRolls.length >= (bout.scoreRollsNeeded || 1)) {
        const sportId = weekSport(state);
        bout.scored = scoreFromWin(state, sportId, seat, bout.stepBonus || 0, bout.scoreRolls);
        state.players[seat].weekScore = (state.players[seat].weekScore || 0) + bout.scored.add;
      }
      tryFinishScorePhase(state);
      return { ok: true, value: v, scoreRolls: bout.scoreRolls.length, scoreRollsNeeded: bout.scoreRollsNeeded };
    }
    if (state.phase === 'compete' && a.t === 'skipPlay') {
      const p = state.players[seat];
      const held = (p.hand || []).length;
      state._plays[seat] = null;
      p._ready = true;
      const who = p.name.split(/\s+/)[0];
      const rnd = (state.round || 0) + 1;
      log(state, held
        ? `${who} sat out round ${rnd} and kept ${held} card${held === 1 ? '' : 's'} for later.`
        : `${who} sat out round ${rnd} with no cards left.`);
      if (state.players.every((x) => x._ready)) {
        state.competeSub = 'roll';
        tryFinishRollPhase(state);
      }
      return { ok: true };
    }
    if (state.phase === 'compete' && a.t === 'play') {
      const p = state.players[seat];
      const main = removeFromHand(p, a.mainUid);
      let gear = null;
      if (a.gearUid) gear = removeFromHand(p, a.gearUid);
      state._plays[seat] = { main, gear, d6: null };
      if (gear) {
        const gd = def(gear);
        if (gd && gd.ability && gd.ability.k === 'heal') {
          p._stashBonusNextBuild = (p._stashBonusNextBuild || 0) + (gd.ability.v || 1);
        }
      }
      p._ready = true;
      if (state.players.every((x) => x._ready)) {
        state.competeSub = 'roll';
        tryFinishRollPhase(state);
      }
      return { ok: true };
    }
    return { ok: false };
  }

  function winner(state) {
    if (!state || state.phase !== 'over' || !state.result?.ranked?.length) return -1;
    const top = state.result.ranked[0];
    return Number.isInteger(top.seat) ? top.seat : 0;
  }

  function waitingOn(state) {
    if (state.phase === 'over') return [];
    if (state.phase === 'build') {
      return state.players.map((_, i) => i).filter((i) => !state._buildLocks[i]);
    }
    if (state.phase === 'compete') {
      if (state.competeSub === 'reveal') {
        return state.players.map((_, i) => i).filter((i) => !state._revealAck[i]);
      }
      if (state.competeSub === 'boutResult') {
        return boutResultWaiting(state);
      }
      if (state.competeSub === 'roll') {
        return state.players.map((_, i) => i).filter((i) => needsD6Roll(state, i));
      }
      if (state.competeSub === 'score') {
        return state.players.map((_, i) => i).filter((i) => needsScoreRoll(state, i));
      }
      if (state.competeSub === 'weekResult') {
        return state.players.map((_, i) => i).filter((i) => state._weekResultAck && !state._weekResultAck[i]);
      }
      return state.players.map((_, i) => i).filter((i) => !state.players[i]._ready);
    }
    return [];
  }

  function actionsFor(state, seat) {
    const out = [];
    if (state.phase === 'build' && !state._buildLocks[seat]) {
      out.push({ t: 'confirmBuild' });
      out.push({ t: 'stash', uids: [] });
      out.push({ t: 'discardDraw', discardUids: [], draws: [] });
    }
    if (state.phase === 'compete' && state.competeSub === 'reveal') {
      out.push({ t: 'ackReveal' });
    }
    if (state.phase === 'compete' && state.competeSub === 'weekResult') {
      out.push({ t: 'ackWeekResult' });
    }
    if (state.phase === 'compete' && state.competeSub === 'boutResult') {
      out.push({ t: 'ackBoutResult' });
    }
    if (state.phase === 'compete' && state.competeSub === 'roll' && needsD6Roll(state, seat)) {
      out.push({ t: 'rollD6' });
    }
    if (state.phase === 'compete' && state.competeSub === 'score' && needsScoreRoll(state, seat)) {
      out.push({ t: 'rollScore' });
    }
    if (state.phase === 'compete' && competeSub(state) === 'play' && !state.players[seat]._ready) {
      out.push({ t: 'skipPlay' });
      const p = state.players[seat];
      const sportId = weekSport(state);
      p.hand.forEach((c) => {
        const d = def(c);
        if (!d) return;
        if (d.type === 'player') {
          if (!playerEligibleForSport(d, sportId)) return;
          out.push({ t: 'play', mainUid: c.uid });
          p.hand.forEach((g) => {
            if (g.uid !== c.uid && def(g)?.type === 'gear') out.push({ t: 'play', mainUid: c.uid, gearUid: g.uid });
          });
        } else if (d.type === 'coach') {
          out.push({ t: 'play', mainUid: c.uid });
        }
      });
    }
    return out;
  }

  function cardValueForSport(card, sportId) {
    const d = def(card);
    if (!d) return 0;
    if (d.type === 'player') {
      if (!playerEligibleForSport(d, sportId)) return -99;
      let v = d.strength || 0;
      if (d.sports && d.sports.includes(sportId)) v += 2;
      return v;
    }
    if (d.type === 'coach') return 2;
    if (d.type === 'gear') return sportBonus(d, sportId) ? 4 : 2;
    return 3;
  }

  function aiChoose(state, seat) {
    const acts = actionsFor(state, seat).filter((a) => legal(state, seat, a));
    if (!acts.length) return null;
    const sportId = weekSport(state);

    if (state.phase === 'build') {
      const p = state.players[seat];
      const pick = (a) => (legal(state, seat, a) ? a : null);
      if (!p._buildDiscardUsed) {
        const weak = p.hand.slice().sort((a, b) => cardValueForSport(a, sportId) - cardValueForSport(b, sportId));
        const dropCandidates = weak.filter((c) => cardValueForSport(c, sportId) < 6);
        const toDrop = dropCandidates.slice(0, Math.min(2, dropCandidates.length));
        if (toDrop.length && drawableCount(state) >= toDrop.length) {
          const a = pick({
            t: 'discardDraw',
            discardUids: toDrop.map((c) => c.uid),
            draws: aiDrawPicks(state, toDrop.length),
          });
          if (a) return a;
        }
        const skip = pick({ t: 'discardDraw', discardUids: [], draws: [] });
        if (skip) return skip;
      }
      if (!p._buildStashDone) {
        const room = buildStashRoom(state, seat);
        const sportCards = p.hand.filter((c) => {
          const d = def(c);
          return d && d.sports && d.sports.includes(sportId);
        }).slice(0, Math.min(room, STASH_MAX));
        if (room > 0 && sportCards.length && drawableCount(state) >= sportCards.length) {
          const uids = sportCards.map((c) => c.uid);
          const a = pick({ t: 'stash', uids, draws: aiDrawPicks(state, uids.length) });
          if (a) return a;
        }
        const skip = pick({ t: 'stash', uids: [], draws: [] });
        if (skip) return skip;
      }
    }

    if (state.phase === 'compete' && state.competeSub === 'weekResult') {
      return { t: 'ackWeekResult' };
    }
    if (state.phase === 'compete' && state.competeSub === 'reveal') {
      return { t: 'ackReveal' };
    }
    if (state.phase === 'compete' && state.competeSub === 'boutResult') {
      return { t: 'ackBoutResult' };
    }
    if (state.phase === 'compete' && state.competeSub === 'roll') {
      return { t: 'rollD6' };
    }
    if (state.phase === 'compete' && state.competeSub === 'score') {
      return { t: 'rollScore' };
    }
    if (state.phase === 'compete' && competeSub(state) === 'play') {
      return aiPickPlay(state, seat);
    }
    return acts[0];
  }

  function advanceAiCompete(state, seat) {
    if (state.phase !== 'compete') return false;
    const sub = competeSub(state);
    if (sub === 'roll' || sub === 'score') {
      return false;
    }
    if (sub === 'weekResult') {
      const a = { t: 'ackWeekResult' };
      return legal(state, seat, a) ? apply(state, seat, a).ok : false;
    }
    if (sub === 'reveal') {
      const a = { t: 'ackReveal' };
      return legal(state, seat, a) ? apply(state, seat, a).ok : false;
    }
    if (sub === 'boutResult') {
      const a = { t: 'ackBoutResult' };
      return legal(state, seat, a) ? apply(state, seat, a).ok : false;
    }
    if (sub === 'play' && !state.players[seat]._ready) {
      const a = aiPickPlay(state, seat);
      if (!a) return false;
      return legal(state, seat, a) ? apply(state, seat, a).ok : false;
    }
    return false;
  }

  function topUpPlayerHand(state, seat) {
    const p = state.players[seat];
    if (!p) return;
    while (p.hand.length < HAND_SIZE) {
      let card = drawFromDeck(state);
      if (!card) {
        const slot = state.market.findIndex(Boolean);
        if (slot >= 0) {
          card = state.market.splice(slot, 1)[0];
          refillMarket(state);
        }
      }
      if (!card) break;
      p.hand.push(card);
    }
  }

  function advanceAiBuild(state, seat) {
    const p = state.players[seat];
    if (!p || !p.ai || state._buildLocks[seat] || state.phase !== 'build') return false;
    const step = (a) => {
      if (!legal(state, seat, a)) return false;
      return apply(state, seat, a).ok;
    };
    if (!p._buildDiscardUsed) step({ t: 'discardDraw', discardUids: [], draws: [] });
    if (!p._buildDiscardUsed) return false;
    if (!p._buildStashDone) step({ t: 'stash', uids: [], draws: [] });
    return !!state._buildLocks[seat];
  }

  function playerGameLog(state, seat) {
    const p = state.players[seat];
    if (!p) return [];
    const n = state.players.length;
    const out = (p.gameLog || []).filter((e) => e && e.kind === 'week').slice();
    const sportId = weekSport(state);
    const weekClosed = out.some((e) => e.week === state.week && !e.inProgress);
    const inSeason = state.phase === 'compete' || state.phase === 'build';
    if (inSeason && !weekClosed) {
      const weekPoints = p.weekScore || 0;
      const ranked = state.players.map((pl, s) => ({
        seat: s,
        weekScore: pl.weekScore || 0,
      })).sort((a, b) => b.weekScore - a.weekScore || a.seat - b.seat);
      const oppSeat = roundOpponent(state, seat);
      const entry = {
        kind: 'week',
        week: state.week,
        sportId,
        weekPoints,
        weekResult: '…',
        inProgress: true,
        playerCount: n,
      };
      if (oppSeat >= 0) {
        entry.oppSeat = oppSeat;
        entry.oppPoints = state.players[oppSeat].weekScore || 0;
      } else entry.bye = true;
      if (state.phase === 'compete') out.push(entry);
    }
    return out.sort((a, b) => b.week - a.week);
  }

  function runComputers(state, maxSteps = 400) {
    healCompeteState(state);
    for (let k = 0; k < maxSteps && state.phase !== 'over'; k++) {
      const seat = waitingOn(state).find((s) => state.players[s] && state.players[s].ai);
      if (seat == null) break;
      const a = aiChoose(state, seat);
      let progressed = false;
      if (a) {
        const r = apply(state, seat, a);
        progressed = r.ok;
        if (!r.ok && state.phase === 'build') progressed = advanceAiBuild(state, seat);
        if (!r.ok && state.phase === 'compete') progressed = advanceAiCompete(state, seat);
      } else if (state.phase === 'build') {
        progressed = advanceAiBuild(state, seat);
      } else if (state.phase === 'compete') {
        progressed = advanceAiCompete(state, seat);
      }
      if (!progressed) break;
      if (state.phase === 'compete') healCompeteState(state);
    }
    healCompeteState(state);
    if (state.phase === 'build') {
      state.players.forEach((p, i) => {
        if (p.ai && !state._buildLocks[i]) advanceAiBuild(state, i);
      });
    }
  }

  const api = {
    SAVE_V,
    WEEKS,
    seasonWeeks,
    HAND_SIZE,
    ROUNDS_PER_WEEK,
    MARKET_SIZE,
    STASH_MAX,
    buildStashCap,
    buildStashRoom,
    SPORTS,
    SCHOOL_NAMES,
    SCHOOL_COLORS,
    newGame,
    winner,
    migrateState,
    normalizeBuildFlags,
    healCompeteState,
    needsD6Roll,
    needsScoreRoll,
    scoreRollsNeeded,
    recordLabel,
    weekRecordLabel,
    rankBySeasonRecord,
    playerGameLog,
    legal,
    apply,
    waitingOn,
    actionsFor,
    aiChoose,
    runComputers,
    weekSport,
    inRoundMatchup,
    inWeeklyMatchup,
    roundOpponent,
    weekOpponent: roundOpponent,
    cardDef: (card) => def(card),
    playerEligibleForSport,
    Cards,
  };
  root.VarsityEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);