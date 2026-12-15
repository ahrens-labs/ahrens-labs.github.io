// Varsity Cup — competitive high-school athletics board game (no DOM).
// Schools draft athletes, assign them to a 12-week calendar of boys/girls sports,
// resolve contests with dice + stats, and race for season points.
(function (root) {
  'use strict';

  const SAVE_V = 6;
  const PORTRAIT_LOOKS = 24;
  const WEEKS = 12;
  const ROSTER_SIZE = 8;
  const DRAFT_ROUNDS = 8;

  const SPORTS = {
    football_b: { name: 'Boys Football', gender: 'boys', team: true, icon: '🏈', primary: 'power', secondary: 'skill' },
    basketball_b: { name: 'Boys Basketball', gender: 'boys', team: true, icon: '🏀', primary: 'skill', secondary: 'speed' },
    basketball_g: { name: 'Girls Basketball', gender: 'girls', team: true, icon: '🏀', primary: 'skill', secondary: 'speed' },
    soccer_b: { name: 'Boys Soccer', gender: 'boys', team: true, icon: '⚽', primary: 'stamina', secondary: 'skill' },
    soccer_g: { name: 'Girls Soccer', gender: 'girls', team: true, icon: '⚽', primary: 'stamina', secondary: 'skill' },
    volleyball_g: { name: 'Girls Volleyball', gender: 'girls', team: true, icon: '🏐', primary: 'skill', secondary: 'power' },
    flag_g: { name: 'Girls Flag Football', gender: 'girls', team: true, icon: '🚩', primary: 'speed', secondary: 'skill' },
    wrestling_b: { name: 'Boys Wrestling', gender: 'boys', team: false, icon: '🤼', primary: 'power', secondary: 'stamina' },
    baseball_b: { name: 'Boys Baseball', gender: 'boys', team: true, icon: '⚾', primary: 'skill', secondary: 'power' },
    softball_g: { name: 'Girls Softball', gender: 'girls', team: true, icon: '🥎', primary: 'skill', secondary: 'power' },
    track_b: { name: 'Boys Track & Field', gender: 'boys', team: false, icon: '🏃', primary: 'speed', secondary: 'stamina' },
    track_g: { name: 'Girls Track & Field', gender: 'girls', team: false, icon: '🏃', primary: 'speed', secondary: 'stamina' },
    xc_b: { name: 'Boys Cross Country', gender: 'boys', team: false, icon: '🌲', primary: 'stamina', secondary: 'speed' },
    xc_g: { name: 'Girls Cross Country', gender: 'girls', team: false, icon: '🌲', primary: 'stamina', secondary: 'speed' },
    gymnastics_g: { name: 'Girls Gymnastics', gender: 'girls', team: false, icon: '🤸', primary: 'skill', secondary: 'speed' },
  };

  const SCHOOL_COLORS = ['#1f4d8c', '#8b1e1e', '#1a6b3c', '#6b3a8c'];
  const SCHOOL_NAMES = ['Northridge High', 'Cedar Valley', 'Riverbend Prep', 'Summit Academy'];

  const SPORTS_BY_GENDER = {
    boys: Object.keys(SPORTS).filter((k) => SPORTS[k].gender === 'boys'),
    girls: Object.keys(SPORTS).filter((k) => SPORTS[k].gender === 'girls'),
  };

  // Portrait look index (1–24) → specialty sport; matches generated athlete art in img/varsity/.
  const LOOK_SPECIALTY = {
    boys: {
      1: 'football_b', 2: 'basketball_b', 3: 'football_b', 4: 'soccer_b', 5: 'wrestling_b',
      6: 'baseball_b', 7: 'track_b', 8: 'xc_b', 9: 'basketball_b', 10: 'football_b',
      11: 'baseball_b', 12: 'basketball_b', 13: 'football_b', 14: 'track_b', 15: 'wrestling_b',
      16: 'soccer_b', 17: 'basketball_b', 18: 'baseball_b', 19: 'track_b', 20: 'soccer_b',
      21: 'basketball_b', 22: 'soccer_b', 23: 'basketball_b', 24: 'xc_b',
    },
    girls: {
      1: 'basketball_g', 2: 'basketball_g', 3: 'volleyball_g', 4: 'soccer_g', 5: 'gymnastics_g',
      6: 'softball_g', 7: 'track_g', 8: 'xc_g', 9: 'basketball_g', 10: 'flag_g',
      11: 'volleyball_g', 12: 'softball_g', 13: 'soccer_g', 14: 'gymnastics_g', 15: 'track_g',
      16: 'track_g', 17: 'soccer_g', 18: 'basketball_g', 19: 'softball_g', 20: 'xc_g',
      21: 'volleyball_g', 22: 'track_g', 23: 'basketball_g', 24: 'gymnastics_g',
    },
  };

  function specialtyForLook(gender, look) {
    const g = gender === 'girls' ? 'girls' : 'boys';
    const id = LOOK_SPECIALTY[g][look];
    return id && SPORTS[id] ? id : null;
  }

  const FIRST = {
    boys: [
      'Jake', 'Marcus', 'Tyler', 'Diego', 'Owen', 'Caleb', 'Noah', 'Eli', 'Kai', 'Ben',
      'Luis', 'Aaron', 'Cole', 'Ryan', 'Ethan', 'Malik', 'Jordan', 'Andre', 'Lucas', 'Hugo',
      'Mateo', 'Isaiah', 'Dylan', 'Grant', 'Sebastian', 'Vincent', 'Tariq', 'Jamal', 'Nolan', 'Oscar',
      'Parker', 'Ruben', 'Santiago', 'Zach', 'Declan', 'Finn', 'Greg', 'Hector', 'Ivan', 'Joel',
      'Adrian', 'Aiden', 'Alex', 'Amir', 'Antonio', 'Asher', 'Axel', 'Blake', 'Brandon', 'Brayden',
      'Brett', 'Brody', 'Bryce', 'Cameron', 'Carlos', 'Carson', 'Carter', 'Charles', 'Christian', 'Christopher',
      'Connor', 'Cooper', 'Damian', 'Dante', 'Darius', 'David', 'DeShawn', 'Devin', 'Dominic', 'Donovan',
      'Drew', 'Eduardo', 'Elijah', 'Emilio', 'Emmett', 'Enrique', 'Evan', 'Felix', 'Francisco', 'Gavin',
      'George', 'Giovanni', 'Grayson', 'Holden', 'Hunter', 'Ian', 'Jerome', 'Josiah', 'Julian', 'Kareem',
      'Keith', 'Landon', 'Leo', 'Lionel', 'Lorenzo', 'Miles', 'Mitchell', 'Mohamed', 'Nathan', 'Nicolas',
    ],
    girls: [
      'Maya', 'Ava', 'Zoe', 'Nina', 'Grace', 'Lila', 'Emma', 'Sofia', 'Jade', 'Chloe',
      'Riley', 'Harper', 'Quinn', 'Nora', 'Ivy', 'Aaliyah', 'Brianna', 'Camila', 'Daniela', 'Elena',
      'Fatima', 'Giselle', 'Hannah', 'Isla', 'Jasmine', 'Keira', 'Leah', 'Morgan', 'Naomi', 'Olivia',
      'Priya', 'Rosa', 'Talia', 'Uma', 'Violet', 'Wren', 'Yasmin', 'Anika', 'Brooklyn', 'Carmen',
      'Adeline', 'Ainsley', 'Alana', 'Alicia', 'Allison', 'Amara', 'Amelia', 'Anaya', 'Andrea', 'Angelina',
      'Ashlyn', 'Audrey', 'Autumn', 'Beatriz', 'Bianca', 'Callie', 'Caitlin', 'Celeste', 'Clara', 'Cora',
      'Delilah', 'Eden', 'Elise', 'Emilia', 'Esther', 'Eva', 'Evangeline', 'Francesca', 'Gabriela', 'Gemma',
      'Hadley', 'Heidi', 'Ingrid', 'Joanna', 'Juliet', 'Kelsey', 'Kiara', 'Layla', 'Lillian', 'Lucia',
      'Lydia', 'Maddison', 'Marisol', 'Melina', 'Nadia', 'Paige', 'Penelope', 'Renee', 'Sabrina', 'Serena',
      'Simone', 'Skylar', 'Stella', 'Tabitha', 'Valeria', 'Whitney', 'Zara', 'Luna', 'Sienna', 'Ximena',
    ],
  };
  const LAST = [
    'Brooks', 'Patel', 'Nguyen', 'Garcia', 'Kim', 'Walsh', 'Reed', 'Torres', 'Chen', 'Bailey',
    'Hughes', 'Diaz', 'Foster', 'Price', 'Singh', 'Anderson', 'Bennett', 'Campbell', 'Davis', 'Edwards',
    'Flores', 'Gonzalez', 'Hayes', 'Ibrahim', 'Johnson', 'Khan', 'Lopez', 'Mitchell', 'Nakamura', 'Okafor',
    'Perry', 'Quintero', 'Ramos', 'Stewart', 'Turner', 'Upton', 'Vargas', 'Williams', 'Youssef', 'Zhang',
    'Abbott', 'Adams', 'Ali', 'Alvarez', 'Baker', 'Barnes', 'Bell', 'Boyd', 'Burke', 'Butler',
    'Calderon', 'Carlson', 'Carter', 'Castillo', 'Chapman', 'Clarke', 'Collins', 'Cook', 'Cooper', 'Cox',
    'Cruz', 'Dalton', 'Dawson', 'Dixon', 'Dunn', 'Ellis', 'Evans', 'Fisher', 'Fleming', 'Freeman',
    'Fuller', 'Gardner', 'Graham', 'Greene', 'Griffin', 'Hall', 'Hamilton', 'Hansen', 'Hart', 'Henderson',
    'Hill', 'Howard', 'Jackson', 'Jensen', 'Jimenez', 'Kelley', 'Kennedy', 'King', 'Klein', 'Lawson',
    'Lee', 'Long', 'Marshall', 'Martin', 'Mason', 'McCoy', 'Medina', 'Miller', 'Moore', 'Morris',
  ];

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
  function rollDice(state, n) {
    const dice = [];
    for (let i = 0; i < Math.max(1, n); i++) dice.push(1 + rint(state, 6));
    return dice;
  }
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  function initLookDeck(state) {
    if (state._lookDeck) return;
    state._lookDeck = {
      boys: shuffle(state, Array.from({ length: PORTRAIT_LOOKS }, (_, i) => i + 1)),
      girls: shuffle(state, Array.from({ length: PORTRAIT_LOOKS }, (_, i) => i + 1)),
    };
  }

  function takePortraitLook(state, gender) {
    const g = gender === 'girls' ? 'girls' : 'boys';
    initLookDeck(state);
    const deck = state._lookDeck[g];
    if (deck.length) return deck.pop();
    return 1 + rint(state, PORTRAIT_LOOKS);
  }

  function buildNameDeck(state, gender) {
    const g = gender === 'girls' ? 'girls' : 'boys';
    const pairs = [];
    for (const f of FIRST[g]) {
      for (const l of LAST) pairs.push(`${f} ${l}`);
    }
    return shuffle(state, pairs);
  }

  function initNameDecks(state) {
    if (state._nameDeck) return;
    state._nameDeck = {
      boys: buildNameDeck(state, 'boys'),
      girls: buildNameDeck(state, 'girls'),
    };
  }

  function usedNames(state) {
    const set = new Set();
    const add = (ath) => {
      if (ath && ath.name) set.add(ath.name);
    };
    (state.pool || []).forEach(add);
    (state.players || []).forEach((p) => (p.roster || []).forEach(add));
    return set;
  }

  function takeName(state, gender) {
    const g = gender === 'girls' ? 'girls' : 'boys';
    initNameDecks(state);
    const deck = state._nameDeck[g];
    const taken = usedNames(state);
    while (deck.length) {
      const candidate = deck.pop();
      if (!taken.has(candidate)) return candidate;
    }
    // Pool larger than name deck — suffix initial
    let n = 0;
    let name;
    do {
      const f = FIRST[g][rint(state, FIRST[g].length)];
      const l = LAST[rint(state, LAST.length)];
      name = n ? `${f} ${l} ${String.fromCharCode(65 + (n % 26))}` : `${f} ${l}`;
      n += 1;
    } while (taken.has(name) && n < 40);
    return name;
  }

  function makeAthlete(state, gender) {
    const g = gender === 'girls' ? 'girls' : 'boys';
    const name = takeName(state, g);
    const look = takePortraitLook(state, g);
    const specialty = specialtyForLook(g, look) || SPORTS_BY_GENDER[g][0];
    const sp = SPORTS[specialty];
    const stat = () => 2 + rint(state, 4); // 2–5
    const stats = { speed: stat(), power: stat(), skill: stat(), stamina: stat() };
    if (sp) {
      stats[sp.primary] = Math.min(6, stats[sp.primary] + 1 + rint(state, 2));
      if (sp.secondary !== sp.primary) stats[sp.secondary] = Math.min(6, stats[sp.secondary] + rint(state, 2));
    }
    return {
      id: `a${state._aid++}`,
      name,
      gender: g,
      specialty,
      look,
      speed: stats.speed,
      power: stats.power,
      skill: stats.skill,
      stamina: stats.stamina,
      fatigue: 0,
      xp: 0,
    };
  }

  function patchAthlete(ath) {
    if (!ath) return;
    const g = ath.gender === 'girls' ? 'girls' : 'boys';
    const n = Number(String(ath.id).replace(/\D/g, '')) || 1;
    if (!ath.look) ath.look = ((n - 1) % PORTRAIT_LOOKS) + 1;
    const fromLook = specialtyForLook(g, ath.look);
    if (fromLook) ath.specialty = fromLook;
    else if (!ath.specialty || ath.specialty === 'flag_b') {
      ath.specialty = g === 'boys' ? 'football_b' : (SPORTS_BY_GENDER[g][0] || 'basketball_g');
    }
    if (ath.specialty === 'flag_b') ath.specialty = 'football_b';
  }

  function migrateCalendar(state) {
    if (!state.calendar) return;
    state.calendar.forEach((w) => {
      if (!w.events) return;
      w.events = w.events.map((id) => {
        if (id === 'flag_b') return 'football_b';
        return id;
      });
    });
  }

  function migrateState(state) {
    if (!state || state.v >= SAVE_V) return;
    migrateCalendar(state);
    (state.pool || []).forEach(patchAthlete);
    (state.players || []).forEach((p) => (p.roster || []).forEach(patchAthlete));
    state.v = SAVE_V;
  }

  function buildPool(state, n) {
    initNameDecks(state);
    initLookDeck(state);
    const pool = [];
    for (let i = 0; i < n; i++) pool.push(makeAthlete(state, i % 2 === 0 ? 'boys' : 'girls'));
    return shuffle(state, pool);
  }

  function buildCalendar(state) {
    const keys = Object.keys(SPORTS);
    const cal = [];
    for (let w = 1; w <= WEEKS; w++) {
      const events = [];
      const a = keys[rint(state, keys.length)];
      let b = keys[rint(state, keys.length)];
      let guard = 0;
      while (b === a && guard++ < 20) b = keys[rint(state, keys.length)];
      events.push(a);
      if (w % 2 === 0 || rint(state, 2) === 0) events.push(b);
      // Late season: keep track/xc together-ish
      if (w >= 10 && !events.includes('xc_b') && rint(state, 3) === 0) events[0] = w % 2 ? 'xc_b' : 'xc_g';
      cal.push({ week: w, events: events.slice(0, 2) });
    }
    return cal;
  }

  function newGame(opts) {
    const players = (opts.players || []).slice(0, 4).map((p, i) => ({
      name: String(p.name || SCHOOL_NAMES[i]).slice(0, 22),
      ai: !!p.ai,
      color: SCHOOL_COLORS[i],
      roster: [],
      points: 0,
      weekPoints: [],
      assignments: {}, // week -> { sportId: athleteId }
    }));
    while (players.length < 2) {
      players.push({
        name: SCHOOL_NAMES[players.length],
        ai: true,
        color: SCHOOL_COLORS[players.length],
        roster: [],
        points: 0,
        weekPoints: [],
        assignments: {},
      });
    }
    const state = {
      v: SAVE_V,
      seed: (opts.seed >>> 0) || ((Math.random() * 0xffffffff) >>> 0) || 1,
      _aid: 1,
      phase: 'draft', // draft | assign | resolve | train | over
      week: 1,
      draftRound: 0,
      draftPick: 0,
      players,
      pool: [],
      calendar: [],
      lastResults: null,
      log: [],
      result: null,
    };
    state.pool = buildPool(state, players.length * DRAFT_ROUNDS + 6);
    state.calendar = buildCalendar(state);
    log(state, `Varsity Cup season begins — ${players.length} schools, ${WEEKS} weeks.`);
    return state;
  }

  function log(state, text) {
    state.log.unshift({ week: state.week, text: String(text).slice(0, 160) });
    if (state.log.length > 50) state.log.length = 50;
  }

  function draftOrder(state) {
    // Snake draft
    const n = state.players.length;
    const round = state.draftRound;
    const order = state.players.map((_, i) => i);
    return round % 2 === 0 ? order : order.slice().reverse();
  }

  function currentDraftSeat(state) {
    if (state.phase !== 'draft') return null;
    const order = draftOrder(state);
    return order[state.draftPick % order.length];
  }

  function eligible(athlete, sportId) {
    const sp = SPORTS[sportId];
    if (!sp || !athlete) return false;
    return athlete.gender === sp.gender;
  }

  function athleteScore(athlete, sportId) {
    const sp = SPORTS[sportId];
    if (!sp || !athlete) return 0;
    const primary = athlete[sp.primary] || 0;
    const secondary = athlete[sp.secondary] || 0;
    const spec = athlete.specialty === sportId ? 3 : 0;
    return primary * 2 + secondary + Math.max(0, 3 - (athlete.fatigue || 0)) + spec;
  }

  function legal(state, seat, a) {
    if (!a || state.phase === 'over') return false;
    if (state.phase === 'draft') {
      if (a.t !== 'draft') return false;
      if (currentDraftSeat(state) !== seat) return false;
      return state.pool.some((x) => x.id === a.id);
    }
    if (state.phase === 'assign') {
      if (a.t === 'assign') {
        const p = state.players[seat];
        const week = state.calendar[state.week - 1];
        if (!week || !week.events.includes(a.sport)) return false;
        const ath = p.roster.find((x) => x.id === a.athlete);
        if (!eligible(ath, a.sport)) return false;
        const used = Object.values((p.assignments[state.week] || {})).filter(Boolean);
        if (used.includes(a.athlete) && (p.assignments[state.week] || {})[a.sport] !== a.athlete) return false;
        return true;
      }
      if (a.t === 'clear') return true;
      if (a.t === 'lock') {
        const week = state.calendar[state.week - 1];
        const asg = state.players[seat].assignments[state.week] || {};
        return week.events.every((sp) => asg[sp]);
      }
      return false;
    }
    if (state.phase === 'resolve') {
      const c = currentContest(state);
      if (!c) return false;
      if (a.t === 'revealDie') {
        if (c.team) {
          const m = currentMatchup(c);
          if (!m) return false;
          if (a.seat !== m.homeSeat && a.seat !== m.awaySeat) return false;
          const seg = c.segment;
          const dieIx = seg % 2;
          if (a.i !== dieIx) return false;
          return !state.resolveRevealed[teamRevealKey(c, seg, a.seat)];
        }
        const entry = c.entries.find((e) => e.seat === a.seat);
        if (!entry || a.i == null || a.i < 0 || a.i >= (entry.dice || []).length) return false;
        return !state.resolveRevealed[`${a.seat}:${a.i}`];
      }
      if (a.t === 'nextContest') return contestDiceDone(state);
      return false;
    }
    if (state.phase === 'train') {
      if (a.t === 'train') {
        const p = state.players[seat];
        if (state._trained && state._trained[seat]) return false;
        const ath = p.roster.find((x) => x.id === a.athlete);
        if (!ath) return false;
        const stats = ['speed', 'power', 'skill', 'stamina'];
        return stats.includes(a.stat) && ath[a.stat] < 6;
      }
      if (a.t === 'skipTrain') return !(state._trained && state._trained[seat]);
      return false;
    }
    return false;
  }

  function actionsFor(state, seat) {
    const out = [];
    if (state.phase === 'draft' && currentDraftSeat(state) === seat) {
      state.pool.slice(0, 12).forEach((ath) => out.push({ t: 'draft', id: ath.id }));
    }
    if (state.phase === 'assign') {
      const week = state.calendar[state.week - 1];
      const p = state.players[seat];
      week.events.forEach((sport) => {
        p.roster.filter((ath) => eligible(ath, sport)).forEach((ath) => {
          out.push({ t: 'assign', sport, athlete: ath.id });
        });
      });
      out.push({ t: 'clear' });
      out.push({ t: 'lock' });
    }
    if (state.phase === 'resolve') {
      // Any waiting seat can flip dice / advance — use seat 0 as canonical for AI loop,
      // but legal() does not seat-gate resolve actions.
      const c = currentContest(state);
      if (c) {
        if (c.team) {
          const m = currentMatchup(c);
          if (m) {
            const dieIx = c.segment % 2;
            [m.homeSeat, m.awaySeat].forEach((seat) => {
              if (!state.resolveRevealed[teamRevealKey(c, c.segment, seat)]) {
                out.push({ t: 'revealDie', seat, i: dieIx });
              }
            });
          } else if (teamContestDone(c) && !c.entriesFinalized) {
            out.push({ t: 'finalizeContest' });
          }
        } else {
          c.entries.forEach((e) => {
            (e.dice || []).forEach((_, i) => out.push({ t: 'revealDie', seat: e.seat, i }));
          });
        }
        out.push({ t: 'nextContest' });
      }
    }
    if (state.phase === 'train') {
      const stats = ['speed', 'power', 'skill', 'stamina'];
      state.players[seat].roster.forEach((ath) => {
        stats.forEach((stat) => out.push({ t: 'train', athlete: ath.id, stat }));
      });
      out.push({ t: 'skipTrain' });
    }
    return out.filter((a) => legal(state, seat, a));
  }

  function advanceDraft(state) {
    state.draftPick += 1;
    const n = state.players.length;
    if (state.draftPick >= n) {
      state.draftPick = 0;
      state.draftRound += 1;
    }
    if (state.draftRound >= DRAFT_ROUNDS) {
      state.phase = 'assign';
      state.players.forEach((p) => {
        p.assignments[state.week] = {};
      });
      log(state, 'Draft complete. Week 1 lineups.');
    }
  }

  const SPORT_ART_KEY = {
    football_b: 'football', basketball_b: 'basketball', basketball_g: 'basketball',
    soccer_b: 'soccer', soccer_g: 'soccer', volleyball_g: 'volleyball',
    flag_g: 'flag', wrestling_b: 'wrestling', baseball_b: 'baseball', softball_g: 'softball',
    track_b: 'track', track_g: 'track', xc_b: 'xc', xc_g: 'xc', gymnastics_g: 'gymnastics',
  };

  function sportArtKey(sportId) {
    return SPORT_ART_KEY[sportId] || 'football';
  }

  function gameSegments(sportId) {
    const k = sportArtKey(sportId);
    if (k === 'soccer') return 2;
    if (k === 'volleyball') return 5;
    if (k === 'baseball' || k === 'softball') return 6;
    return 4;
  }

  function segmentLabel(sportId, seg, total) {
    const k = sportArtKey(sportId);
    if (k === 'soccer') return seg === 0 ? '1st half' : '2nd half';
    if (k === 'volleyball') return `Set ${seg + 1}`;
    if (k === 'baseball' || k === 'softball') return `Inning ${seg + 1}`;
    return `Q${seg + 1}`;
  }

  function pushPlay(out, label, text, homePts, awayPts, side, kind) {
    out.push({
      label,
      text,
      homePts: homePts || 0,
      awayPts: awayPts || 0,
      side: side || null,
      kind: kind || 'play',
    });
  }

  function simFootballPeriod(state, label, home, away, hPow, aPow, flag) {
    const plays = [];
    let homePts = 0;
    let awayPts = 0;
    let ball = hPow >= aPow ? 'home' : 'away';
    const drives = 3 + rint(state, 3);
    for (let d = 0; d < drives; d++) {
      const offPow = ball === 'home' ? hPow : aPow;
      const defPow = ball === 'home' ? aPow : hPow;
      const offName = ball === 'home' ? home : away;
      const defName = ball === 'home' ? away : home;
      const margin = offPow + rint(state, 6) - (defPow + rint(state, 6));
      if (margin >= 9) {
        const td = flag ? 6 : 6;
        const pat = rint(state, 6) >= 3 ? 1 : 0;
        const pts = td + pat;
        if (ball === 'home') homePts += pts;
        else awayPts += pts;
        pushPlay(plays, label, `${offName} ${flag ? 'flag pull TD' : 'touchdown'}${pat ? ' + extra point' : ' — PAT missed'}.`, ball === 'home' ? pts : 0, ball === 'away' ? pts : 0, ball, 'td');
      } else if (margin >= 4) {
        if (ball === 'home') homePts += 3;
        else awayPts += 3;
        pushPlay(plays, label, `${offName} splits the uprights — field goal.`, ball === 'home' ? 3 : 0, ball === 'away' ? 3 : 0, ball, 'fg');
      } else if (margin <= -3) {
        pushPlay(plays, label, `${defName} picks it off — drive dies.`, 0, 0, ball === 'home' ? 'away' : 'home', 'turnover');
        ball = ball === 'home' ? 'away' : 'home';
        continue;
      } else {
        pushPlay(plays, label, `${offName} stalls — punt away.`, 0, 0, null, 'punt');
      }
      ball = ball === 'home' ? 'away' : 'home';
    }
    return { homePts, awayPts, plays };
  }

  function simBasketballPeriod(state, label, home, away, hPow, aPow) {
    const plays = [];
    let homePts = 0;
    let awayPts = 0;
    const possessions = 5 + rint(state, 4) + Math.floor((hPow + aPow) / 8);
    let ball = 'home';
    for (let p = 0; p < possessions; p++) {
      const offPow = ball === 'home' ? hPow : aPow;
      const defPow = ball === 'home' ? aPow : hPow;
      const offName = ball === 'home' ? home : away;
      const margin = offPow + rint(state, 6) - (defPow + rint(state, 4));
      let pts = 0;
      let kind = 'miss';
      if (margin >= 7 && rint(state, 6) >= 4) {
        pts = 3;
        kind = '3pt';
        pushPlay(plays, label, `${offName} drains a three!`, ball === 'home' ? 3 : 0, ball === 'away' ? 3 : 0, ball, kind);
      } else if (margin >= 3) {
        pts = 2;
        kind = '2pt';
        pushPlay(plays, label, `${offName} finishes at the rim for two.`, ball === 'home' ? 2 : 0, ball === 'away' ? 2 : 0, ball, kind);
      } else if (margin <= -4 && rint(state, 6) >= 5) {
        const defName = ball === 'home' ? away : home;
        pts = 2;
        kind = 'fastbreak';
        if (ball === 'home') awayPts += 2;
        else homePts += 2;
        pushPlay(plays, label, `${defName} steals and scores on the break!`, ball === 'home' ? 0 : 2, ball === 'away' ? 0 : 2, ball === 'home' ? 'away' : 'home', kind);
        continue;
      } else if (p === possessions - 1) {
        pushPlay(plays, label, `${offName} bricks a jumper — defensive board.`, 0, 0, null, 'miss');
      }
      if (ball === 'home') homePts += pts;
      else awayPts += pts;
      ball = ball === 'home' ? 'away' : 'home';
    }
    return { homePts, awayPts, plays };
  }

  function simSoccerPeriod(state, label, home, away, hPow, aPow) {
    const plays = [];
    let homePts = 0;
    let awayPts = 0;
    const chances = 2 + rint(state, 3);
    for (let c = 0; c < chances; c++) {
      const atk = c % 2 === 0 ? 'home' : 'away';
      const offPow = atk === 'home' ? hPow : aPow;
      const defPow = atk === 'home' ? aPow : hPow;
      const offName = atk === 'home' ? home : away;
      const shot = offPow + rint(state, 6) - (defPow + rint(state, 4));
      if (shot >= 7) {
        if (atk === 'home') homePts += 1;
        else awayPts += 1;
        pushPlay(plays, label, `GOAL! ${offName} buries it top shelf!`, atk === 'home' ? 1 : 0, atk === 'away' ? 1 : 0, atk, 'goal');
      } else if (shot >= 4) {
        pushPlay(plays, label, `${offName} forces a save — corner cleared.`, 0, 0, null, 'save');
      } else {
        pushPlay(plays, label, `${offName} loses the ball in midfield.`, 0, 0, null, 'possession');
      }
    }
    return { homePts, awayPts, plays };
  }

  function simVolleyballSet(state, label, home, away, hPow, aPow, hDie, aDie) {
    const plays = [];
    let h = 0;
    let a = 0;
    let rallies = 0;
    while (rallies < 48 && ((h < 25 && a < 25) || Math.abs(h - a) < 2)) {
      rallies++;
      const hR = hPow + rint(state, 6) + (hDie >= 4 ? 1 : 0);
      const aR = aPow + rint(state, 6) + (aDie >= 4 ? 1 : 0);
      if (hR >= aR) h++;
      else a++;
      if (h === 25 || a === 25 || rallies % 8 === 0) {
        const leader = h > a ? home : a > h ? away : 'Rally';
        pushPlay(plays, label, `${leader} edges a long rally (${h}-${a}).`, 0, 0, h > a ? 'home' : 'away', 'rally');
      }
    }
    const setWinner = h > a ? 'home' : 'away';
    pushPlay(plays, label, `Set goes to ${setWinner === 'home' ? home : away} ${h}-${a}.`, 0, 0, setWinner, 'set');
    return { homePts: h, awayPts: a, setWinner, plays };
  }

  function simDiamondInning(state, label, home, away, hPow, aPow, hDie, aDie) {
    const plays = [];
    let homePts = 0;
    let awayPts = 0;
    const topRuns = Math.max(0, Math.min(4, Math.floor((hPow + hDie) / 5) + (rint(state, 6) >= 6 ? 2 : rint(state, 3) >= 5 ? 1 : 0)));
    const botRuns = Math.max(0, Math.min(4, Math.floor((aPow + aDie) / 5) + (rint(state, 6) >= 6 ? 2 : rint(state, 3) >= 5 ? 1 : 0)));
    if (topRuns) {
      homePts += topRuns;
      pushPlay(plays, label, `${home} bats: ${topRuns === 4 ? 'barrage' : topRuns === 1 ? 'single plates a run' : `${topRuns} runs score`}.`, topRuns, 0, 'home', topRuns >= 3 ? 'homer' : 'run');
    } else pushPlay(plays, label, `${home} goes down in order.`, 0, 0, null, 'out');
    if (botRuns) {
      awayPts += botRuns;
      pushPlay(plays, label, `${away} answers with ${botRuns} run${botRuns === 1 ? '' : 's'}.`, 0, botRuns, 'away', botRuns >= 3 ? 'homer' : 'run');
    } else pushPlay(plays, label, `${away} stranded — inning over.`, 0, 0, null, 'out');
    return { homePts, awayPts, plays };
  }

  function simulateGamePeriod(state, sportId, seg, hDie, aDie, m) {
    const k = sportArtKey(sportId);
    const label = segmentLabel(sportId, seg, gameSegments(sportId));
    const home = m.homeSchool.split(/\s+/)[0];
    const away = m.awaySchool.split(/\s+/)[0];
    const hPow = m.homeBase + hDie * 2;
    const aPow = m.awayBase + aDie * 2;

    if (k === 'football') return simFootballPeriod(state, label, home, away, hPow, aPow, false);
    if (k === 'flag') return simFootballPeriod(state, label, home, away, hPow, aPow, true);
    if (k === 'basketball') return simBasketballPeriod(state, label, home, away, hPow, aPow);
    if (k === 'soccer') return simSoccerPeriod(state, label, home, away, hPow, aPow);
    if (k === 'volleyball') return simVolleyballSet(state, label, home, away, hPow, aPow, hDie, aDie);
    if (k === 'baseball' || k === 'softball') return simDiamondInning(state, label, home, away, hPow, aPow, hDie, aDie);
    return simBasketballPeriod(state, label, home, away, hPow, aPow);
  }

  function teamBoardScore(sportId, m) {
    const k = sportArtKey(sportId);
    if (k === 'volleyball' && m.setsWon) {
      return {
        home: `${m.setsWon.home}`,
        away: `${m.setsWon.away}`,
        sub: m.setPts ? `${m.setPts.home}-${m.setPts.away} this set` : '',
      };
    }
    return { home: String(m.score.home), away: String(m.score.away), sub: '' };
  }

  function buildMatchups(state, entries) {
    const seats = shuffle(state, entries.map((e) => e.seat));
    const out = [];
    for (let i = 0; i < seats.length; i += 2) {
      if (i + 1 >= seats.length) break;
      const home = entries.find((e) => e.seat === seats[i]);
      const away = entries.find((e) => e.seat === seats[i + 1]);
      if (!home || !away) continue;
      out.push({
        homeSeat: home.seat,
        awaySeat: away.seat,
        homeSchool: home.school,
        awaySchool: away.school,
        homeAthlete: home.athlete,
        awayAthlete: away.athlete,
        homeBase: home.base,
        awayBase: away.base,
        homeDice: home.dice.slice(),
        awayDice: away.dice.slice(),
        score: { home: 0, away: 0 },
        setsWon: { home: 0, away: 0 },
        setPts: { home: 0, away: 0 },
        plays: [],
        finished: false,
      });
    }
    return out;
  }

  function currentMatchup(contest) {
    if (!contest || !contest.team || !contest.matchups) return null;
    return contest.matchups[contest.matchupIndex] || null;
  }

  function teamRevealKey(contest, seg, seat) {
    return `g:${contest.matchupIndex}:${seg}:${seat}`;
  }

  function teamSegmentReady(state, contest) {
    const m = currentMatchup(contest);
    if (!m) return false;
    const seg = contest.segment;
    const dieIx = seg % 2;
    return !!state.resolveRevealed[teamRevealKey(contest, seg, m.homeSeat)]
      && !!state.resolveRevealed[teamRevealKey(contest, seg, m.awaySeat)]
      && m.homeDice[dieIx] != null
      && m.awayDice[dieIx] != null;
  }

  function scoreTeamSegment(state, contest, m) {
    const sportId = contest.sportId;
    const seg = contest.segment;
    const dieIx = seg % 2;
    const hDie = m.homeDice[dieIx];
    const aDie = m.awayDice[dieIx];
    const k = sportArtKey(sportId);
    const label = segmentLabel(sportId, seg, gameSegments(sportId));
    const result = simulateGamePeriod(state, sportId, seg, hDie, aDie, m);
    result.plays.forEach((pl) => {
      m.plays.push({ seg, ...pl });
    });

    if (k === 'volleyball') {
      m.setPts = { home: result.homePts, away: result.awayPts };
      if (result.setWinner === 'home') m.setsWon.home += 1;
      else if (result.setWinner === 'away') m.setsWon.away += 1;
      m.score.home = m.setsWon.home;
      m.score.away = m.setsWon.away;
      log(state, `${contest.icon} ${label}: set ${result.homePts}-${result.awayPts} · sets ${m.setsWon.home}-${m.setsWon.away}`);
    } else {
      m.score.home += result.homePts;
      m.score.away += result.awayPts;
      log(state, `${contest.icon} ${label}: ${m.homeSchool} ${m.score.home}, ${m.awaySchool} ${m.score.away}`);
    }

    contest._lastPlayAnim = result.plays.filter((p) => p.kind && p.kind !== 'possession' && p.kind !== 'out' && p.kind !== 'miss').slice(-1)[0] || result.plays[result.plays.length - 1];

    contest.segment += 1;
    const volleyDone = k === 'volleyball' && (m.setsWon.home >= 3 || m.setsWon.away >= 3);
    if (volleyDone || contest.segment >= gameSegments(sportId)) {
      m.finished = true;
      if (k !== 'volleyball') {
        const win = m.score.home > m.score.away ? m.homeSeat : m.score.away > m.score.home ? m.awaySeat : null;
        m.winnerSeat = win;
      } else {
        m.winnerSeat = m.setsWon.home > m.setsWon.away ? m.homeSeat : m.awaySeat;
      }
      log(state, `${contest.icon} Final — ${m.homeSchool} ${m.score.home}, ${m.awaySchool} ${m.score.away}`);
      contest.matchupIndex += 1;
      contest.segment = 0;
    }
  }

  function finalizeTeamContest(state, contest) {
    if (contest.entriesFinalized) return;
    const POINTS = [5, 3, 2, 1];
    const records = state.players.map((p, seat) => ({
      seat,
      school: p.name,
      wins: 0,
      losses: 0,
      ties: 0,
      pf: 0,
      pa: 0,
      athlete: '—',
      base: 0,
      dice: [],
      total: 0,
    }));
    const rec = (seat) => records.find((r) => r.seat === seat);

    contest.matchups.forEach((m) => {
      const h = rec(m.homeSeat);
      const a = rec(m.awaySeat);
      if (!h || !a) return;
      h.athlete = m.homeAthlete;
      a.athlete = m.awayAthlete;
      h.base = m.homeBase;
      a.base = m.awayBase;
      h.dice = m.homeDice;
      a.dice = m.awayDice;
      h.total += m.score.home;
      a.total += m.score.away;
      h.pf += m.score.home;
      h.pa += m.score.away;
      a.pf += m.score.away;
      a.pa += m.score.home;
      if (m.score.home > m.score.away) {
        h.wins += 1;
        a.losses += 1;
      } else if (m.score.away > m.score.home) {
        a.wins += 1;
        h.losses += 1;
      } else {
        h.ties += 1;
        a.ties += 1;
      }
    });

    records.sort((x, y) => {
      if (y.wins !== x.wins) return y.wins - x.wins;
      if (y.ties !== x.ties) return y.ties - x.ties;
      const diffY = y.pf - y.pa;
      const diffX = x.pf - x.pa;
      if (diffY !== diffX) return diffY - diffX;
      return y.pf - x.pf;
    });

    records.forEach((e, place) => {
      const pts = POINTS[place] || 0;
      e.place = place + 1;
      e.pts = pts;
      e.sportId = contest.sportId;
      state.players[e.seat].points += pts;
      const athId = (state.players[e.seat].assignments[state.week] || {})[contest.sportId];
      const ath = state.players[e.seat].roster.find((x) => x.id === athId);
      if (ath) {
        ath.fatigue = Math.min(3, (ath.fatigue || 0) + 1);
        ath.xp += 1;
      }
    });

    contest.entries = records;
    contest.entriesFinalized = true;
    log(state, `${contest.icon} ${contest.name}: ${records.map((e) => `${e.school} ${e.pts}pts`).join(', ')}`);
  }

  function teamContestDone(contest) {
    if (!contest || !contest.team) return true;
    return (contest.matchupIndex || 0) >= (contest.matchups || []).length;
  }

  function allLocked(state) {
    return state.players.every((p) => {
      const week = state.calendar[state.week - 1];
      const asg = p.assignments[state.week] || {};
      return week.events.every((sp) => asg[sp]);
    });
  }

  function resolveWeek(state) {
    const week = state.calendar[state.week - 1];
    const results = [];
    const POINTS = [5, 3, 2, 1];

    week.events.forEach((sportId) => {
      const sp = SPORTS[sportId];
      const entries = state.players.map((p, seat) => {
        const athId = (p.assignments[state.week] || {})[sportId];
        const ath = p.roster.find((x) => x.id === athId);
        const base = athleteScore(ath, sportId);
        const dice = rollDice(state, 2);
        const total = base + sum(dice);
        return { seat, school: p.name, athlete: ath ? ath.name : '—', total, dice, base, sportId };
      });
      if (sp.team) {
        const matchups = buildMatchups(state, entries);
        results.push({
          sportId,
          name: sp.name,
          icon: sp.icon,
          team: true,
          matchups,
          matchupIndex: 0,
          segment: 0,
          segments: gameSegments(sportId),
          entries: [],
          entriesFinalized: false,
        });
        log(state, `${sp.icon} ${sp.name}: ${matchups.length} head-to-head game${matchups.length === 1 ? '' : 's'} — play it out on the field.`);
      } else {
        entries.sort((a, b) => b.total - a.total);
        entries.forEach((e, place) => {
          const pts = POINTS[place] || 0;
          e.place = place + 1;
          e.pts = pts;
          state.players[e.seat].points += pts;
          const athId = (state.players[e.seat].assignments[state.week] || {})[sportId];
          const ath = state.players[e.seat].roster.find((x) => x.id === athId);
          if (ath) {
            ath.fatigue = Math.min(3, (ath.fatigue || 0) + 1);
            ath.xp += 1;
          }
        });
        results.push({ sportId, name: sp.name, icon: sp.icon, team: false, entries });
        log(state, `${sp.icon} ${sp.name}: ${entries.map((e) => `${e.school} ${e.pts}pts`).join(', ')}`);
      }
    });

    state.players.forEach((p) => {
      const gained = results.reduce((n, r) => {
        const e = r.entries.find((x) => x.seat === state.players.indexOf(p));
        return n + (e ? e.pts : 0);
      }, 0);
      // Fix seat index properly
    });
    state.players.forEach((p, seat) => {
      let gained = 0;
      results.forEach((r) => {
        const e = r.entries.find((x) => x.seat === seat);
        if (e) gained += e.pts;
      });
      p.weekPoints[state.week - 1] = gained;
      // Rest unused athletes
      const used = Object.values(p.assignments[state.week] || {});
      p.roster.forEach((ath) => {
        if (!used.includes(ath.id)) ath.fatigue = Math.max(0, (ath.fatigue || 0) - 1);
      });
    });

    state.lastResults = results;
    state.phase = 'resolve';
    state.resolveIndex = 0;
    state.resolveRevealed = {}; // `${seat}:${die}` -> true for current contest
    state._trained = null;
    log(state, 'Contests are set — play team games and roll for your school.');
  }

  function currentContest(state) {
    if (state.phase !== 'resolve' || !state.lastResults) return null;
    return state.lastResults[state.resolveIndex] || null;
  }

  function contestDiceDone(state) {
    const c = currentContest(state);
    if (!c) return true;
    if (c.team) return teamContestDone(c) && !!c.entriesFinalized;
    return c.entries.every((e) => (e.dice || []).every((_, i) => state.resolveRevealed[`${e.seat}:${i}`]));
  }

  function finishResolve(state) {
    state.phase = 'train';
    state.resolveIndex = 0;
    state.resolveRevealed = {};
    state._trained = state.players.map(() => false);
    log(state, 'Week complete. Optional training.');
  }

  function nextWeekOrEnd(state) {
    if (state.week >= WEEKS) {
      const ranked = state.players.map((p, seat) => ({ seat, name: p.name, points: p.points })).sort((a, b) => b.points - a.points);
      state.phase = 'over';
      state.result = { ranked, winner: ranked[0] };
      log(state, `${ranked[0].name} wins the Varsity Cup with ${ranked[0].points} points!`);
      return;
    }
    state.week += 1;
    state.phase = 'assign';
    state.players.forEach((p) => {
      p.assignments[state.week] = {};
    });
    state._trained = null;
    log(state, `Week ${state.week} lineups.`);
  }

  function apply(state, seat, a) {
    if (!legal(state, seat, a)) return { ok: false, error: 'That play is not available.' };

    if (a.t === 'draft') {
      const ix = state.pool.findIndex((x) => x.id === a.id);
      const ath = state.pool.splice(ix, 1)[0];
      state.players[seat].roster.push(ath);
      log(state, `${state.players[seat].name} drafts ${ath.name} (${ath.gender}).`);
      advanceDraft(state);
      return { ok: true };
    }

    if (a.t === 'assign') {
      const p = state.players[seat];
      if (!p.assignments[state.week]) p.assignments[state.week] = {};
      p.assignments[state.week][a.sport] = a.athlete;
      return { ok: true };
    }

    if (a.t === 'clear') {
      state.players[seat].assignments[state.week] = {};
      return { ok: true };
    }

    if (a.t === 'lock') {
      state.players[seat]._locked = state.week;
      // Mark via assignments completeness; use _lockFlags
      if (!state._locks) state._locks = {};
      state._locks[`${state.week}:${seat}`] = true;
      log(state, `${state.players[seat].name} locks Week ${state.week} lineup.`);
      if (Object.keys(state._locks).filter((k) => k.startsWith(`${state.week}:`)).length >= state.players.length) {
        state._locks = {};
        resolveWeek(state);
      }
      return { ok: true };
    }

    if (a.t === 'finalizeContest' && state.phase === 'resolve') {
      const c = currentContest(state);
      if (!c || !c.team || !teamContestDone(c)) return { ok: false, error: 'Finish the game first.' };
      finalizeTeamContest(state, c);
      return { ok: true };
    }

    if (a.t === 'revealDie' && state.phase === 'resolve') {
      const c = currentContest(state);
      if (c && c.team) {
        const m = currentMatchup(c);
        if (!m) return { ok: false, error: 'No active game.' };
        if (a.seat !== m.homeSeat && a.seat !== m.awaySeat) return { ok: false, error: 'Not in this game.' };
        const seg = c.segment;
        state.resolveRevealed[teamRevealKey(c, seg, a.seat)] = true;
        if (teamSegmentReady(state, c)) {
          scoreTeamSegment(state, c, m);
          if (teamContestDone(c) && !c.entriesFinalized) finalizeTeamContest(state, c);
        }
        return { ok: true };
      }
      state.resolveRevealed[`${a.seat}:${a.i}`] = true;
      return { ok: true };
    }

    if (a.t === 'nextContest' && state.phase === 'resolve') {
      const c = currentContest(state);
      if (c && c.team && teamContestDone(c) && !c.entriesFinalized) finalizeTeamContest(state, c);
      if (!contestDiceDone(state)) return { ok: false, error: c && c.team ? 'Finish every game first.' : 'Reveal every die first.' };
      if (c) log(state, `${c.icon} ${c.name} ranked.`);
      state.resolveIndex += 1;
      state.resolveRevealed = {};
      if (state.resolveIndex >= (state.lastResults || []).length) {
        finishResolve(state);
      }
      return { ok: true };
    }

    if (a.t === 'train' || a.t === 'skipTrain') {
      if (!state._trained) state._trained = state.players.map(() => false);
      if (a.t === 'train') {
        const ath = state.players[seat].roster.find((x) => x.id === a.athlete);
        if (ath && a.stat && ath[a.stat] < 6) {
          ath[a.stat] += 1;
          ath.fatigue = Math.min(3, ath.fatigue + 1);
          log(state, `${ath.name} trains ${a.stat}.`);
        }
      }
      state._trained[seat] = true;
      if (state._trained.every(Boolean)) nextWeekOrEnd(state);
      return { ok: true };
    }

    return { ok: false, error: 'Unknown action.' };
  }

  function waitingOn(state) {
    if (state.phase === 'over') return [];
    if (state.phase === 'draft') return [currentDraftSeat(state)].filter((x) => x != null);
    if (state.phase === 'assign') {
      return state.players.map((_, i) => i).filter((i) => !(state._locks && state._locks[`${state.week}:${i}`]));
    }
    if (state.phase === 'resolve') {
      // Humans drive the reveal; AI seats also listed so runComputers can advance when no human.
      const humans = state.players.map((p, i) => (!p.ai ? i : -1)).filter((i) => i >= 0);
      if (humans.length) return [humans[0]];
      return [0];
    }
    if (state.phase === 'train') {
      return state.players.map((_, i) => i).filter((i) => !(state._trained && state._trained[i]));
    }
    return [];
  }

  function aiChoose(state, seat) {
    const acts = actionsFor(state, seat);
    if (!acts.length) return null;
    if (state.phase === 'draft') {
      const scored = acts.map((a) => {
        const ath = state.pool.find((x) => x.id === a.id);
        const tot = ath ? ath.speed + ath.power + ath.skill + ath.stamina : 0;
        const spec = ath && ath.specialty ? athleteScore(ath, ath.specialty) : 0;
        const boys = state.players[seat].roster.filter((x) => x.gender === 'boys').length;
        const girls = state.players[seat].roster.filter((x) => x.gender === 'girls').length;
        const bal = ath && ((ath.gender === 'boys' && boys <= girls) || (ath.gender === 'girls' && girls <= boys)) ? 2 : 0;
        return { a, tot: tot + bal + Math.floor(spec / 2) };
      });
      scored.sort((x, y) => y.tot - x.tot);
      return scored[0].a;
    }
    if (state.phase === 'assign') {
      const week = state.calendar[state.week - 1];
      const p = state.players[seat];
      const asg = p.assignments[state.week] || {};
      for (const sport of week.events) {
        if (asg[sport]) continue;
        const opts = acts.filter((a) => a.t === 'assign' && a.sport === sport);
        opts.sort((a, b) => {
          const aa = p.roster.find((x) => x.id === a.athlete);
          const bb = p.roster.find((x) => x.id === b.athlete);
          return athleteScore(bb, sport) - athleteScore(aa, sport);
        });
        if (opts[0]) return opts[0];
      }
      return acts.find((a) => a.t === 'lock') || acts[0];
    }
    if (state.phase === 'resolve') {
      const die = acts.find((a) => a.t === 'revealDie');
      if (die) return die;
      const fin = acts.find((a) => a.t === 'finalizeContest');
      if (fin) return fin;
      return acts.find((a) => a.t === 'nextContest') || acts[0];
    }
    if (state.phase === 'train') {
      const p = state.players[seat];
      const fresh = p.roster
        .filter((x) => (x.fatigue || 0) < 2)
        .sort((a, b) => (a.speed + a.power + a.skill + a.stamina) - (b.speed + b.power + b.skill + b.stamina));
      if (fresh[0]) {
        const stats = ['speed', 'power', 'skill', 'stamina'];
        const sp = fresh[0].specialty && SPORTS[fresh[0].specialty];
        const fav = sp ? [sp.primary, sp.secondary] : [];
        const best = stats
          .filter((st) => fresh[0][st] < 6)
          .sort((a, b) => {
            const fa = fav.includes(a) ? -1 : 0;
            const fb = fav.includes(b) ? -1 : 0;
            if (fa !== fb) return fa - fb;
            return fresh[0][a] - fresh[0][b];
          })[0];
        const pick = acts.find((a) => a.t === 'train' && a.athlete === fresh[0].id && a.stat === best);
        if (pick) return pick;
      }
      return acts.find((a) => a.t === 'skipTrain') || acts[0];
    }
    return acts[0];
  }

  function runComputers(state, maxSteps = 300) {
    for (let k = 0; k < maxSteps && state.phase !== 'over'; k++) {
      const seat = waitingOn(state).find((s) => state.players[s] && state.players[s].ai);
      if (seat == null) return;
      const a = aiChoose(state, seat);
      if (!a) return;
      apply(state, seat, a);
    }
  }

  const api = {
    SAVE_V,
    WEEKS,
    ROSTER_SIZE,
    DRAFT_ROUNDS,
    SPORTS,
    PORTRAIT_LOOKS,
    LOOK_SPECIALTY,
    specialtyForLook,
    migrateState,
    SCHOOL_NAMES,
    SCHOOL_COLORS,
    newGame,
    legal,
    actionsFor,
    apply,
    waitingOn,
    aiChoose,
    runComputers,
    eligible,
    athleteScore,
    currentDraftSeat,
    draftOrder,
    currentContest,
    contestDiceDone,
    currentMatchup,
    teamContestDone,
    gameSegments,
    segmentLabel,
    sportArtKey,
    teamBoardScore,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.VarsityEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
