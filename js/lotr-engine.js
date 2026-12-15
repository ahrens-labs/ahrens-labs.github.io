// Journey to Mount Doom — cooperative board-game rules (no DOM).
// Fellowship roles share a trek across Middle-earth stages, manage supplies & corruption,
// fight threat cards with dice, and attempt the Cracks of Doom ritual.
(function (root) {
  'use strict';

  const SAVE_V = 2;
  const MAX_CORRUPTION = 12;
  const MAX_HOPE = 10;
  const START_SUPPLIES = 8;

  const ROLES = {
    bearer: {
      name: 'Ring-bearer',
      icon: '💍',
      color: '#c9a227',
      secret: 'You feel the Ring’s pull first. Corruption hits you harder near Mordor, but you alone may attempt the Cracks.',
      power: 'Once per stage: spend 1 hope to ignore one corruption from a failed test.',
    },
    guide: {
      name: 'Guide',
      icon: '🗺️',
      color: '#3d7a4a',
      secret: 'You know safer trails. When traveling, you may peek the top threat before choosing risk.',
      power: 'Travel: may discard the top threat once per stage (costs 1 supply).',
    },
    warrior: {
      name: 'Warrior',
      icon: '⚔️',
      color: '#8b3a2a',
      secret: 'You excel in open combat. +1 die in fight tests.',
      power: 'Fight: roll one extra die. May spend 1 supply to reroll a blank once per fight.',
    },
    scout: {
      name: 'Scout',
      icon: '🏹',
      color: '#4a6fa5',
      secret: 'You find forage and shortcuts. Camp recovers +1 supply.',
      power: 'Camp: +1 supply. Escape tests: +1 die.',
    },
  };
  const ROLE_ORDER = ['bearer', 'guide', 'warrior', 'scout'];

  const STAGES = [
    { id: 'shire', name: 'The Shire', region: 'Eriador', risk: 1, corruption: 0, threat: 'patrol' },
    { id: 'bree', name: 'Bree', region: 'Eriador', risk: 1, corruption: 0, threat: 'spy' },
    { id: 'rivendell', name: 'Rivendell', region: 'Eriador', risk: 0, corruption: 0, threat: 'rest', rest: true },
    { id: 'misty', name: 'Misty Mountains', region: 'Mountains', risk: 2, corruption: 1, threat: 'weather' },
    { id: 'moria', name: 'Moria', region: 'Mountains', risk: 3, corruption: 1, threat: 'orcs' },
    { id: 'lorien', name: 'Lothlórien', region: 'Woods', risk: 0, corruption: 0, threat: 'rest', rest: true },
    { id: 'rohan', name: 'Rohan', region: 'Plains', risk: 2, corruption: 1, threat: 'raid' },
    { id: 'gondor', name: 'Gondor', region: 'South', risk: 2, corruption: 1, threat: 'siege' },
    { id: 'ithilien', name: 'Ithilien', region: 'Border', risk: 2, corruption: 2, threat: 'ambush' },
    { id: 'mordor', name: 'Approaches of Mordor', region: 'Mordor', risk: 3, corruption: 2, threat: 'nazgul' },
    { id: 'gorge', name: 'Gorgoroth', region: 'Mordor', risk: 3, corruption: 3, threat: 'orcs' },
    { id: 'doom', name: 'Mount Doom', region: 'Mordor', risk: 3, corruption: 3, threat: 'ritual', ritual: true },
  ];

  const DIFF = {
    tale: {
      name: 'A Quiet Tale',
      tier: 1,
      tierLabel: 'Easy',
      hope: 10,
      supplies: 10,
      corruptionStart: 0,
      threatExtra: 0,
      ritualBonus: 0,
      blurb: 'Forgiving start and the lightest threat deck — good for learning the roles.',
    },
    quest: {
      name: 'The Quest',
      tier: 2,
      tierLabel: 'Standard',
      hope: 8,
      supplies: 8,
      corruptionStart: 1,
      threatExtra: 1,
      ritualBonus: 0,
      blurb: 'The default journey: tighter packs, a little corruption, and extra harsh cards in the deck.',
    },
    doom: {
      name: 'Doom Approaches',
      tier: 3,
      tierLabel: 'Hard',
      hope: 7,
      supplies: 7,
      corruptionStart: 2,
      threatExtra: 2,
      ritualBonus: 1,
      blurb: 'Scarce hope and supplies, corruption already climbing, nastier threats, and a harder final ritual.',
    },
  };

  const DIFF_ORDER = ['tale', 'quest', 'doom'];

  function threatDeckNote(extra) {
    if (extra <= 0) return 'Mildest deck — fewer Orc patrols and Ambush cards.';
    if (extra === 1) return '+1 Orc patrol, Ambush, and related harsh cards in the deck.';
    return '+2 harsh cards (patrols, ambushes, Nazgûl) shuffled into the deck.';
  }

  const GEAR = [
    { id: 'lembas', name: 'Lembas', kind: 'supply', text: 'Discard: +2 supplies.', bonus: {} },
    { id: 'torch', name: 'Torch', kind: 'tool', text: '+1 die in dark places (Moria, Mordor).', bonus: { dark: 1 } },
    { id: 'blade', name: 'Elven blade', kind: 'weapon', text: '+1 die in fight tests.', bonus: { fight: 1 } },
    { id: 'cloak', name: 'Cloak', kind: 'tool', text: '+1 die in escape tests.', bonus: { escape: 1 } },
    { id: 'phial', name: 'Phial of light', kind: 'relic', text: 'Once: cancel a Nazgûl threat.', bonus: { nazgul: 1 } },
    { id: 'pipeweed', name: 'Pipe-weed', kind: 'supply', text: 'Discard at camp: +1 hope.', bonus: {} },
    { id: 'map', name: 'Worn map', kind: 'tool', text: 'Guide may peek without spending.', bonus: { peek: 1 } },
    { id: 'shield', name: 'Round shield', kind: 'weapon', text: 'Ignore 1 wound from a fight once per stage.', bonus: { armor: 1 } },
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
    for (let i = 0; i < n; i++) dice.push(1 + rint(state, 6));
    return dice;
  }
  const successes = (dice) => dice.filter((d) => d >= 4).length;

  function buildThreatDeck(state) {
    const extra = DIFF[state.diff].threatExtra;
    const cards = [];
    const push = (c, n) => {
      for (let i = 0; i < n; i++) cards.push({ ...c });
    };
    push({ t: 'orcs', name: 'Orc patrol', fight: 3, text: 'Fight 3 or take 1 corruption and flee.' }, 4 + extra);
    push({ t: 'wargs', name: 'Warg riders', fight: 2, escape: 3, text: 'Fight 2 or Escape 3.' }, 3);
    push({ t: 'nazgul', name: 'Nazgûl cry', corruption: 2, fight: 4, text: 'Corruption +2 unless Fight 4 or spend Phial.' }, 2 + Math.min(1, extra));
    push({ t: 'weather', name: 'Bitter weather', supply: 1, text: 'Lose 1 supply or Camp immediately.' }, 3);
    push({ t: 'spy', name: 'Eyes in the dark', corruption: 1, escape: 2, text: 'Corruption +1 unless Escape 2.' }, 3);
    push({ t: 'ally', name: 'Unexpected aid', hope: 1, supply: 1, text: 'Gain 1 hope and 1 supply.', good: true }, 3);
    push({ t: 'ambush', name: 'Ambush!', fight: 4, text: 'Fight 4. Fail: each hero takes a wound token (hope −1).' }, 2 + extra);
    push({ t: 'raid', name: 'Raiders', fight: 3, supply: 1, text: 'Fight 3 or lose 1 supply.' }, 2);
    return shuffle(state, cards);
  }

  function buildGearDeck(state) {
    return shuffle(state, GEAR.map((g) => ({ ...g })));
  }

  function newGame(opts) {
    const diff = DIFF[opts.diff] ? opts.diff : 'quest';
    const d = DIFF[diff];
    const players = (opts.players || []).map((p, i) => ({
      name: String(p.name || `Player ${i + 1}`).slice(0, 18),
      ai: !!p.ai,
    }));
    while (players.length < 1) players.push({ name: 'You', ai: false });
    while (players.length > 4) players.pop();

    const roles = ROLE_ORDER.map((role, i) => ({
      role,
      seat: Math.min(i, players.length - 1),
      wounds: 0,
      gear: [],
      usedPower: false,
    }));
    // Spread humans across roles when possible
    const humans = players.map((p, i) => (p.ai ? -1 : i)).filter((i) => i >= 0);
    if (humans.length) {
      roles.forEach((r, i) => {
        r.seat = humans[i % humans.length];
      });
    }

    const state = {
      v: SAVE_V,
      seed: (opts.seed >>> 0) || ((Math.random() * 0xffffffff) >>> 0) || 1,
      diff,
      phase: 'travel', // travel | encounter | resolve | camp | ritual | over
      stage: 0,
      hope: d.hope,
      supplies: d.supplies,
      corruption: d.corruptionStart,
      players,
      roles,
      threat: [],
      discard: [],
      gearDeck: [],
      log: [],
      lastDice: null,
      currentThreat: null,
      ritualStep: 0,
      peek: null,
      guideDiscardUsed: false,
      stagePowerUsed: {},
      travelStep: 'guide',
      campSpent: false,
      rollPrep: null,
      fightBoostUsed: false,
      pendingThreat: null,
      pendingRoll: null,
      result: null,
    };
    state.threat = buildThreatDeck(state);
    state.gearDeck = buildGearDeck(state);
    // Deal 1 gear to each role
    roles.forEach((r) => {
      if (state.gearDeck.length) r.gear.push(state.gearDeck.pop());
    });
    log(state, `The fellowship sets out from the Shire. (${d.name})`);
    return state;
  }

  function log(state, text) {
    state.log.unshift({ at: state.stage, text: String(text).slice(0, 160) });
    if (state.log.length > 40) state.log.length = 40;
  }

  function stage(state) {
    return STAGES[Math.min(state.stage, STAGES.length - 1)];
  }

  function livingRoles(state) {
    return state.roles.filter((r) => r.wounds < 3);
  }

  function roleRow(state, roleId) {
    return state.roles.find((r) => r.role === roleId);
  }

  function seatForRole(state, roleId) {
    const row = roleRow(state, roleId);
    return row ? row.seat : 0;
  }

  /** Which role must decide next (drives UI + waitingOn). */
  function activeRoleId(state) {
    if (state.phase === 'over') return null;
    if (state.pendingRoll) {
      if (state.pendingRoll.context === 'ritual') return 'bearer';
      return state.pendingRoll.kind === 'fight' ? 'warrior' : 'scout';
    }
    if (state.pendingThreat && !state.pendingThreat.flipped) return 'guide';
    if (state.phase === 'ritual') return 'bearer';
    if (state.phase === 'camp') return 'scout';
    if (state.phase === 'travel') return 'guide';
    if (state.phase === 'encounter') {
      if (state.rollPrep) {
        return state.rollPrep.kind === 'fight' ? 'warrior' : 'scout';
      }
      const c = state.currentThreat;
      if (c && c.good) return 'guide';
      if (c && c.fight && (!c.escape || (c.fight <= (c.escape || 99)))) return 'warrior';
      return 'scout';
    }
    return 'guide';
  }

  function startPendingRoll(state, kind, need, extraDice, context) {
    const base = 2 + roleBonus(state, kind) + (extraDice || 0);
    const dice = rollDice(state, Math.max(1, base));
    state.pendingRoll = {
      kind,
      need,
      dice,
      revealed: dice.map(() => false),
      context: context || 'encounter',
      ok: successes(dice),
    };
    state.lastDice = null;
  }

  function allDiceRevealed(state) {
    return !!(state.pendingRoll && state.pendingRoll.revealed.every(Boolean));
  }

  function dicePool(state, kind, need, extraDice = 0) {
    const base = 2 + roleBonus(state, kind) + extraDice;
    return { dice: Math.max(1, base), need };
  }

  function roleBonus(state, kind) {
    let n = 0;
    const s = stage(state);
    const dark = s.region === 'Mountains' || s.region === 'Mordor' || s.id === 'moria';
    livingRoles(state).forEach((r) => {
      if (kind === 'fight' && r.role === 'warrior') n += 1;
      if (kind === 'escape' && r.role === 'scout') n += 1;
      r.gear.forEach((g) => {
        if (g.bonus && g.bonus[kind]) n += g.bonus[kind];
        if (kind === 'fight' && dark && g.bonus && g.bonus.dark) n += g.bonus.dark;
        if (kind === 'escape' && g.bonus && g.bonus.escape) n += g.bonus.escape;
      });
    });
    return n;
  }

  function hasPhial(state) {
    return livingRoles(state).some((r) => r.gear.some((g) => g.id === 'phial'));
  }

  function spendPhial(state) {
    for (const r of livingRoles(state)) {
      const i = r.gear.findIndex((g) => g.id === 'phial');
      if (i >= 0) {
        r.gear.splice(i, 1);
        log(state, 'The Phial of light blazes — the Nazgûl threat is driven back.');
        return true;
      }
    }
    return false;
  }

  function drawThreat(state) {
    if (!state.threat.length) {
      state.threat = shuffle(state, state.discard.splice(0));
      log(state, 'The threat deck is reshuffled.');
    }
    return state.threat.pop() || { t: 'weather', name: 'Empty road', text: 'A quiet stretch.', good: true };
  }

  function checkLoss(state) {
    if (state.corruption >= MAX_CORRUPTION) {
      endGame(state, false, 'The Ring’s corruption claims the fellowship.');
      return true;
    }
    if (state.hope <= 0) {
      endGame(state, false, 'Hope fails. The quest is abandoned.');
      return true;
    }
    if (!livingRoles(state).length) {
      endGame(state, false, 'The fellowship is broken.');
      return true;
    }
    if (state.supplies < 0) {
      state.supplies = 0;
      state.hope = Math.max(0, state.hope - 1);
      log(state, 'Starvation: hope −1.');
      if (state.hope <= 0) {
        endGame(state, false, 'The fellowship starves on the road.');
        return true;
      }
    }
    return false;
  }

  function endGame(state, win, reason) {
    state.phase = 'over';
    state.result = { win, reason };
    log(state, reason);
  }

  function advanceStage(state) {
    state.stagePowerUsed = {};
    state.guideDiscardUsed = false;
    state.peek = null;
    state.travelStep = 'guide';
    state.campSpent = false;
    state.rollPrep = null;
    state.fightBoostUsed = false;
    state.pendingThreat = null;
    state.pendingRoll = null;
    state.roles.forEach((r) => {
      r.usedPower = false;
    });
    if (stage(state).ritual) {
      state.phase = 'ritual';
      state.ritualStep = 0;
      log(state, 'You stand at the Cracks of Doom. The final trial begins.');
      return;
    }
    state.stage += 1;
    const s = stage(state);
    state.corruption = Math.min(MAX_CORRUPTION, state.corruption + (s.corruption || 0));
    log(state, `The fellowship reaches ${s.name}.`);
    if (checkLoss(state)) return;
    if (s.rest) {
      state.phase = 'camp';
      state.campSpent = false;
      state.hope = Math.min(MAX_HOPE, state.hope + 1);
      state.supplies = Math.min(14, state.supplies + 2);
      log(state, `A safe haven: +1 hope, +2 supplies.`);
    } else {
      state.phase = 'travel';
      state.travelStep = 'guide';
    }
  }

  function guideAlive(state) {
    return livingRoles(state).some((r) => r.role === 'guide');
  }

  function legal(state, seat, a) {
    if (!a || state.phase === 'over') return false;
    if (seat !== seatForRole(state, activeRoleId(state))) return false;
    const s = stage(state);

    if (state.pendingRoll) {
      if (a.t === 'revealDie') {
        const i = a.i | 0;
        return i >= 0 && i < state.pendingRoll.dice.length && !state.pendingRoll.revealed[i];
      }
      if (a.t === 'finishRoll') return allDiceRevealed(state);
      if (a.t === 'warriorBoost') {
        return state.pendingRoll.kind === 'fight'
          && state.pendingRoll.context === 'encounter'
          && !state.fightBoostUsed
          && state.supplies >= 1
          && !allDiceRevealed(state);
      }
      return false;
    }

    if (state.pendingThreat) {
      if (a.t === 'flipThreat') return !state.pendingThreat.flipped;
      return false;
    }

    if (state.phase === 'travel') {
      if (state.travelStep === 'guide') {
        if (a.t === 'peek') return guideAlive(state) && !state.peek;
        if (a.t === 'discardThreat') return guideAlive(state) && !state.guideDiscardUsed && state.supplies >= 1;
        if (a.t === 'marchOn') return guideAlive(state);
        return false;
      }
      if (a.t === 'risk') return a.level === 'safe' || a.level === 'bold' || a.level === 'reckless';
      if (a.t === 'camp') return state.supplies >= 1 || s.rest;
      return false;
    }
    if (state.phase === 'encounter') {
      if (!state.currentThreat) return false;
      if (state.rollPrep) {
        if (a.t === 'castDice') return true;
        if (a.t === 'warriorBoost') {
          return state.rollPrep.kind === 'fight' && !state.fightBoostUsed && state.supplies >= 1;
        }
        if (a.t === 'cancelPrep') return true;
        return false;
      }
      if (a.t === 'prepareFight') return !!state.currentThreat.fight;
      if (a.t === 'prepareEscape') return !!state.currentThreat.escape;
      if (a.t === 'endure' || a.t === 'accept') return true;
      if (a.t === 'phial') return state.currentThreat.t === 'nazgul' && hasPhial(state);
      return false;
    }
    if (state.phase === 'camp') {
      if (a.t === 'rest' || a.t === 'forage' || a.t === 'heal' || a.t === 'useGear') {
        if (state.campSpent) return false;
      }
      if (a.t === 'rest') return true;
      if (a.t === 'forage') return true;
      if (a.t === 'heal') {
        const row = roleRow(state, a.role);
        return !!row && row.wounds > 0 && row.wounds < 3 && state.supplies >= 1;
      }
      if (a.t === 'useGear') {
        const row = roleRow(state, a.role);
        return !!row && row.gear.some((g) => g.id === a.gearId);
      }
      if (a.t === 'depart') return true;
      return false;
    }
    if (state.phase === 'ritual') {
      if (a.t === 'ritual') return a.step === state.ritualStep && seat === seatForRole(state, 'bearer');
      return false;
    }
    return false;
  }

  function actionsFor(state, seat) {
    const out = [];
    const add = (a) => {
      if (legal(state, seat, a)) out.push(a);
    };
    if (state.pendingRoll) {
      state.pendingRoll.revealed.forEach((rev, i) => {
        if (!rev) add({ t: 'revealDie', i });
      });
      add({ t: 'finishRoll' });
      add({ t: 'warriorBoost' });
      return out;
    }
    if (state.pendingThreat) {
      add({ t: 'flipThreat' });
      return out;
    }
    if (state.phase === 'travel') {
      if (state.travelStep === 'guide') {
        add({ t: 'peek' });
        add({ t: 'discardThreat' });
        add({ t: 'marchOn' });
      } else {
        add({ t: 'risk', level: 'safe' });
        add({ t: 'risk', level: 'bold' });
        add({ t: 'risk', level: 'reckless' });
        add({ t: 'camp' });
      }
    } else if (state.phase === 'encounter' && state.currentThreat) {
      const c = state.currentThreat;
      if (state.rollPrep) {
        add({ t: 'warriorBoost' });
        add({ t: 'castDice' });
        add({ t: 'cancelPrep' });
      } else if (c.good) {
        add({ t: 'accept' });
      } else {
        if (c.fight) add({ t: 'prepareFight' });
        if (c.escape) add({ t: 'prepareEscape' });
        add({ t: 'endure' });
        if (c.t === 'nazgul') add({ t: 'phial' });
      }
    } else if (state.phase === 'camp') {
      if (!state.campSpent) {
        add({ t: 'rest' });
        add({ t: 'forage' });
        livingRoles(state).forEach((r) => {
          if (r.wounds > 0) add({ t: 'heal', role: r.role });
          if (r.gear.some((g) => g.id === 'lembas')) add({ t: 'useGear', gearId: 'lembas', role: r.role });
          if (r.gear.some((g) => g.id === 'pipeweed')) add({ t: 'useGear', gearId: 'pipeweed', role: r.role });
        });
      }
      add({ t: 'depart' });
    } else if (state.phase === 'ritual') {
      add({ t: 'ritual', step: state.ritualStep });
    }
    return out;
  }

  function beginEncounter(state, threat) {
    state.currentThreat = threat;
    state.phase = 'encounter';
    state.rollPrep = null;
    state.fightBoostUsed = false;
    state.pendingThreat = null;
    state.pendingRoll = null;
    log(state, `Encounter: ${threat.name}. ${threat.text}`);
  }

  function finishPendingRoll(state) {
    const pr = state.pendingRoll;
    if (!pr || !allDiceRevealed(state)) return false;
    const ok = pr.ok >= pr.need;
    state.lastDice = { kind: pr.kind, dice: pr.dice.slice(), ok: pr.ok, need: pr.need };
    const ctx = pr.context;
    state.pendingRoll = null;

    if (ctx === 'encounter') {
      const c = state.currentThreat;
      log(state, `${pr.kind === 'fight' ? 'Fight' : 'Escape'}: ${pr.ok}/${pr.need} successes [${pr.dice.join(', ')}].`);
      if (ok) {
        log(state, `Victory against ${c.name}!`);
        clearThreat(state, true);
      } else {
        const bearer = livingRoles(state).find((r) => r.role === 'bearer');
        if (bearer && !state.stagePowerUsed.bearer && state.hope >= 1 && c.corruption) {
          state.hope -= 1;
          state.stagePowerUsed.bearer = true;
          failThreat(state, { ...c, corruption: 0 });
          log(state, 'Ring-bearer spends hope to harden their will.');
        } else {
          failThreat(state, c);
        }
        clearThreat(state, false);
      }
      return true;
    }

    if (ctx === 'ritual') {
      const steps = [
        { name: 'Climb the mountainside', kind: 'escape', need: 2 },
        { name: 'Resist the Ring', kind: 'fight', need: 3 },
        { name: 'Cast it into the fire', kind: 'escape', need: 3 },
      ];
      const step = steps[state.ritualStep];
      log(state, `Ritual — ${step.name}: ${pr.ok} successes [${pr.dice.join(', ')}].`);
      if (!ok) {
        state.corruption = Math.min(MAX_CORRUPTION, state.corruption + 2);
        state.hope = Math.max(0, state.hope - 1);
        log(state, 'The mountain shakes. Corruption +2, hope −1.');
        checkLoss(state);
        return true;
      }
      state.ritualStep += 1;
      if (state.ritualStep >= steps.length) {
        endGame(state, true, 'The Ring is unmade in the fires of Mount Doom. The quest is won!');
      } else {
        log(state, `Step complete. Next: ${steps[state.ritualStep].name}.`);
      }
      return true;
    }
    return true;
  }

  function resolveTest(state, kind, need, extraDice = 0) {
    const base = 2 + roleBonus(state, kind) + extraDice;
    const dice = rollDice(state, Math.max(1, base));
    const ok = successes(dice);
    state.lastDice = { kind, dice, ok, need };
    return ok >= need;
  }

  function failThreat(state, c) {
    if (c.corruption) state.corruption = Math.min(MAX_CORRUPTION, state.corruption + c.corruption);
    if (c.supply) state.supplies = Math.max(-1, state.supplies - c.supply);
    if (c.t === 'ambush' || c.t === 'orcs') {
      state.hope = Math.max(0, state.hope - 1);
      const victim = livingRoles(state)[rint(state, livingRoles(state).length)];
      if (victim) victim.wounds += 1;
    }
    log(state, `The fellowship falters against ${c.name}.`);
  }

  function clearThreat(state, won) {
    const c = state.currentThreat;
    if (c) state.discard.push(c);
    state.currentThreat = null;
    if (checkLoss(state)) return;
    if (won && rint(state, 3) === 0 && state.gearDeck.length) {
      const g = state.gearDeck.pop();
      const r = livingRoles(state)[rint(state, livingRoles(state).length)];
      if (r) {
        r.gear.push(g);
        log(state, `${ROLES[r.role].name} finds ${g.name}.`);
      }
    }
    state.phase = 'camp';
    state.campSpent = false;
  }

  function apply(state, seat, a) {
    if (!legal(state, seat, a)) return { ok: false, error: 'That action is not available.' };
    const s = stage(state);

    if (a.t === 'peek') {
      if (!state.threat.length) state.threat = shuffle(state, state.discard.splice(0));
      state.peek = state.threat[state.threat.length - 1] || null;
      log(state, state.peek ? `Guide peeks: “${state.peek.name}” waits on the road.` : 'The road looks empty.');
      return { ok: true };
    }

    if (a.t === 'discardThreat') {
      state.supplies -= 1;
      state.guideDiscardUsed = true;
      const top = drawThreat(state);
      state.discard.push(top);
      state.peek = null;
      log(state, `Guide spends a supply to turn aside “${top.name}”.`);
      return { ok: true };
    }

    if (a.t === 'marchOn') {
      state.travelStep = 'march';
      log(state, 'The Guide leads the fellowship onto the road.');
      return { ok: true };
    }

    if (a.t === 'camp' && state.phase === 'travel') {
      if (!s.rest) state.supplies -= 1;
      state.phase = 'camp';
      state.campSpent = false;
      log(state, 'The fellowship makes camp before pressing on.');
      return { ok: true };
    }

    if (a.t === 'risk') {
      state.peek = null;
      let draws = 1;
      let supplyCost = 0;
      if (a.level === 'safe') {
        supplyCost = 1;
        draws = Math.max(0, s.risk - 1);
      } else if (a.level === 'bold') {
        draws = Math.max(1, s.risk);
      } else {
        draws = Math.max(1, s.risk + 1);
        state.corruption = Math.min(MAX_CORRUPTION, state.corruption + (s.region === 'Mordor' ? 1 : 0));
      }
      state.supplies -= supplyCost;
      log(state, `Travel ${a.level}: ${draws} threat card${draws === 1 ? '' : 's'}${supplyCost ? `, −${supplyCost} supply` : ''}.`);
      if (checkLoss(state)) return { ok: true };
      if (s.rest || draws === 0) {
        advanceStage(state);
        return { ok: true };
      }
      const threat = drawThreat(state);
      for (let i = 1; i < draws; i++) {
        const extra = drawThreat(state);
        if (extra.good) {
          state.hope = Math.min(MAX_HOPE, state.hope + (extra.hope || 0));
          state.supplies = Math.min(14, state.supplies + (extra.supply || 0));
          log(state, `Along the way: ${extra.name}.`);
          state.discard.push(extra);
        } else {
          state.corruption = Math.min(MAX_CORRUPTION, state.corruption + 1);
          log(state, `Pressure mounts (${extra.name}). Corruption +1.`);
          state.discard.push(extra);
        }
      }
      state.pendingThreat = { card: threat, flipped: false, path: a.level };
      log(state, 'A threat card waits face-down on the road — flip it.');
      return { ok: true };
    }

    if (a.t === 'flipThreat' && state.pendingThreat) {
      const threat = state.pendingThreat.card;
      state.pendingThreat.flipped = true;
      state.pendingThreat = null;
      if (threat.good) {
        state.hope = Math.min(MAX_HOPE, state.hope + (threat.hope || 0));
        state.supplies = Math.min(14, state.supplies + (threat.supply || 0));
        state.discard.push(threat);
        log(state, `${threat.name}: fortune on the road.`);
        advanceStage(state);
      } else {
        beginEncounter(state, threat);
      }
      checkLoss(state);
      return { ok: true };
    }

    if (a.t === 'phial') {
      spendPhial(state);
      clearThreat(state, true);
      return { ok: true };
    }

    if (a.t === 'accept') {
      const c = state.currentThreat;
      state.hope = Math.min(MAX_HOPE, state.hope + (c.hope || 0));
      state.supplies = Math.min(14, state.supplies + (c.supply || 0));
      clearThreat(state, true);
      return { ok: true };
    }

    if (a.t === 'prepareFight' || a.t === 'prepareEscape') {
      const c = state.currentThreat;
      const kind = a.t === 'prepareFight' ? 'fight' : 'escape';
      const need = kind === 'fight' ? c.fight || 3 : c.escape || 3;
      state.rollPrep = { kind, need, bonus: 0 };
      state.fightBoostUsed = false;
      const pool = dicePool(state, kind, need, 0);
      log(state, `${ROLES[kind === 'fight' ? 'warrior' : 'scout'].name} prepares — ${pool.dice} dice, need ${need} successes (4–6).`);
      return { ok: true };
    }

    if (a.t === 'cancelPrep') {
      state.rollPrep = null;
      log(state, 'The fellowship hesitates and weighs another path.');
      return { ok: true };
    }

    if (a.t === 'warriorBoost') {
      if (state.pendingRoll && state.pendingRoll.kind === 'fight' && !state.fightBoostUsed) {
        state.supplies -= 1;
        state.fightBoostUsed = true;
        const die = 1 + rint(state, 6);
        state.pendingRoll.dice.push(die);
        state.pendingRoll.revealed.push(false);
        state.pendingRoll.ok = successes(state.pendingRoll.dice);
        log(state, 'Warrior spends a supply — an extra die joins the tray.');
        return { ok: true };
      }
      if (state.rollPrep) {
        state.supplies -= 1;
        state.fightBoostUsed = true;
        state.rollPrep.bonus += 1;
        log(state, 'Warrior spends a supply — an extra die joins the fight.');
        return { ok: true };
      }
    }

    if (a.t === 'castDice' && state.rollPrep) {
      const { kind, need, bonus } = state.rollPrep;
      state.rollPrep = null;
      startPendingRoll(state, kind, need, bonus || 0, 'encounter');
      log(state, `${kind === 'fight' ? 'Fight' : 'Escape'} dice are cast — reveal them one by one.`);
      return { ok: true };
    }

    if (a.t === 'revealDie' && state.pendingRoll) {
      const i = a.i | 0;
      if (i < 0 || i >= state.pendingRoll.dice.length || state.pendingRoll.revealed[i]) {
        return { ok: false, error: 'That die is already showing.' };
      }
      state.pendingRoll.revealed[i] = true;
      if (allDiceRevealed(state)) finishPendingRoll(state);
      return { ok: true };
    }

    if (a.t === 'finishRoll' && state.pendingRoll) {
      if (!allDiceRevealed(state)) return { ok: false, error: 'Reveal every die first.' };
      finishPendingRoll(state);
      return { ok: true };
    }

    if (a.t === 'endure') {
      const c = state.currentThreat;
      failThreat(state, c);
      clearThreat(state, false);
      return { ok: true };
    }

    if (state.phase === 'camp') {
      if (a.t === 'rest') {
        state.hope = Math.min(MAX_HOPE, state.hope + 1);
        state.campSpent = true;
        log(state, 'Quiet rest: +1 hope.');
        return { ok: true };
      }
      if (a.t === 'forage') {
        let gain = 1 + (livingRoles(state).some((r) => r.role === 'scout') ? 1 : 0);
        state.supplies = Math.min(14, state.supplies + gain);
        state.campSpent = true;
        log(state, `Foraging: +${gain} supply.`);
        return { ok: true };
      }
      if (a.t === 'heal') {
        const hurt = roleRow(state, a.role);
        if (!hurt || hurt.wounds <= 0) return { ok: false, error: 'That companion needs no aid.' };
        state.supplies -= 1;
        hurt.wounds -= 1;
        log(state, `${ROLES[hurt.role].name} is tended (−1 wound, −1 supply).`);
        state.campSpent = true;
        return { ok: true };
      }
      if (a.t === 'useGear') {
        const row = roleRow(state, a.role);
        if (!row) return { ok: false, error: 'No such hero.' };
        const i = row.gear.findIndex((g) => g.id === a.gearId);
        if (i < 0) return { ok: false, error: 'Gear not held.' };
        row.gear.splice(i, 1);
        state.campSpent = true;
        if (a.gearId === 'lembas') {
          state.supplies = Math.min(14, state.supplies + 2);
          log(state, `${ROLES[row.role].name} shares Lembas (+2 supplies).`);
        } else if (a.gearId === 'pipeweed') {
          state.hope = Math.min(MAX_HOPE, state.hope + 1);
          log(state, `Pipe-weed at the fire (+1 hope).`);
        }
        return { ok: true };
      }
      if (a.t === 'depart') {
        advanceStage(state);
        return { ok: true };
      }
    }

    if (a.t === 'ritual') {
      const steps = [
        { name: 'Climb the mountainside', kind: 'escape', need: 2 },
        { name: 'Resist the Ring', kind: 'fight', need: 3 },
        { name: 'Cast it into the fire', kind: 'escape', need: 3 },
      ];
      const step = steps[state.ritualStep];
      if (!step) return { ok: false, error: 'Ritual complete.' };
      const need = step.need + (DIFF[state.diff]?.ritualBonus || 0);
      startPendingRoll(state, step.kind, need, 0, 'ritual');
      log(state, `Ritual — ${step.name}: dice are cast. Reveal them.`);
      return { ok: true };
    }

    return { ok: false, error: 'Unknown action.' };
  }

  function waitingOn(state) {
    if (state.phase === 'over') return [];
    const role = activeRoleId(state);
    if (!role) return [];
    return [seatForRole(state, role)];
  }

  function aiChoose(state, seat) {
    const acts = actionsFor(state, seat);
    if (!acts.length) return null;
    const has = (pred) => acts.find(pred);
    if (state.pendingRoll) {
      const unrevealed = has((a) => a.t === 'revealDie');
      if (unrevealed) return unrevealed;
      return has((a) => a.t === 'finishRoll') || acts[0];
    }
    if (state.pendingThreat) return has((a) => a.t === 'flipThreat') || acts[0];
    if (state.phase === 'travel') {
      if (state.travelStep === 'guide') {
        if (state.peek && state.supplies >= 1 && has((a) => a.t === 'discardThreat')) {
          return has((a) => a.t === 'discardThreat');
        }
        if (!state.peek && has((a) => a.t === 'peek')) return has((a) => a.t === 'peek');
        return has((a) => a.t === 'marchOn') || acts[0];
      }
      if (state.supplies <= 2 && has((a) => a.t === 'camp')) return has((a) => a.t === 'camp');
      if (state.supplies >= 4 && stage(state).risk >= 2 && has((a) => a.t === 'risk' && a.level === 'safe')) {
        return has((a) => a.t === 'risk' && a.level === 'safe');
      }
      if (state.corruption >= 8) return has((a) => a.t === 'risk' && a.level === 'safe') || has((a) => a.t === 'risk' && a.level === 'bold');
      return has((a) => a.t === 'risk' && a.level === 'bold') || acts[0];
    }
    if (state.phase === 'encounter') {
      if (state.rollPrep) {
        if (state.rollPrep.kind === 'fight' && !state.fightBoostUsed && state.supplies >= 2 && has((a) => a.t === 'warriorBoost')) {
          return has((a) => a.t === 'warriorBoost');
        }
        return has((a) => a.t === 'castDice') || acts[0];
      }
      if (has((a) => a.t === 'accept')) return has((a) => a.t === 'accept');
      if (has((a) => a.t === 'phial')) return has((a) => a.t === 'phial');
      const c = state.currentThreat;
      if (c && c.fight && c.fight <= 3) return has((a) => a.t === 'prepareFight') || acts[0];
      if (has((a) => a.t === 'prepareEscape')) return has((a) => a.t === 'prepareEscape');
      return has((a) => a.t === 'prepareFight') || has((a) => a.t === 'endure') || acts[0];
    }
    if (state.phase === 'camp') {
      if (!state.campSpent) {
        if (state.hope <= 3 && has((a) => a.t === 'rest')) return { t: 'rest' };
        if (state.supplies <= 4 && has((a) => a.t === 'forage')) return { t: 'forage' };
        const heal = has((a) => a.t === 'heal');
        if (heal && state.supplies >= 2) return heal;
      }
      return has((a) => a.t === 'depart') || acts[0];
    }
    if (state.phase === 'ritual') return has((a) => a.t === 'ritual') || acts[0];
    return acts[0];
  }

  function runComputers(state, maxSteps = 200) {
    for (let k = 0; k < maxSteps && state.phase !== 'over'; k++) {
      const seats = waitingOn(state);
      const seat = seats.find((s) => state.players[s] && state.players[s].ai);
      if (seat == null) return;
      const a = aiChoose(state, seat);
      if (!a) return;
      apply(state, seat, a);
    }
  }

  const api = {
    SAVE_V,
    MAX_CORRUPTION,
    MAX_HOPE,
    START_SUPPLIES,
    ROLES,
    ROLE_ORDER,
    STAGES,
    DIFF,
    DIFF_ORDER,
    threatDeckNote,
    GEAR,
    newGame,
    legal,
    actionsFor,
    apply,
    waitingOn,
    aiChoose,
    runComputers,
    stage,
    livingRoles,
    log,
    activeRoleId,
    seatForRole,
    roleRow,
    dicePool,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.LotrEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
