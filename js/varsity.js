// Varsity Cup — card season UI (hand build + weekly contests).
(() => {
  'use strict';
  const E = window.VarsityEngine;
  const Cards = window.VarsityCards;
  const VR = window.VarsityRules;
  const app = document.querySelector('#app');
  const GAME_ID = 'varsity';
  const nav = () => window.GameRulesNav;
  const rulesUrl = () => (nav()?.gamePaths(GAME_ID)?.rules || '/varsity/rules');
  const playUrl = () => (nav()?.gamePaths(GAME_ID)?.play || '/varsity');
  const topTabs = (active) => (nav() ? nav().tabs(GAME_ID, active) : '');
  const SAVE_KEY = 'varsity.save';
  const SCHOOL_NAME_KEY = 'varsity.schoolName';
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
  const session = () => read('ahrenslabs_sessionId') || '';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = (sel, r = document) => r.querySelector(sel);

  const SCHOOL_ART = ['northridge', 'cedar', 'riverbend', 'summit'];
  const SPORT_ICON_V = 2;
  const schoolImg = (i, cls = 'school-crest') => {
    const key = SCHOOL_ART[i] || SCHOOL_ART[i % SCHOOL_ART.length];
    return `<img class="${cls}" src="/img/varsity/school-${key}.webp?v=1" alt="" width="48" height="48" loading="lazy">`;
  };

  const sportIconHtml = (sportId, size = 'md') => {
    const sp = E.SPORTS[sportId];
    if (!sp) return '';
    const cls = size === 'sm' ? 'sport-ico sm' : size === 'lg' ? 'sport-ico lg' : 'sport-ico';
    return `<img class="${cls}" src="/img/varsity/sport-${sportId}.webp?v=${SPORT_ICON_V}" alt="" width="28" height="28" loading="lazy" title="${esc(sp.name)}">`;
  };

  const sportLabelHtml = (sportId) => {
    const sp = E.SPORTS[sportId];
    if (!sp) return '';
    return `<span class="vc-sport-line">${sportIconHtml(sportId, 'md')}<span class="vc-sport-name">${esc(sp.name)}</span></span>`;
  };

  const TYPE_STYLE = {
    player: { label: 'Player', cls: 't-player' },
    gear: { label: 'Gear', cls: 't-gear' },
    coach: { label: 'Coach', cls: 't-coach' },
  };

  let buildUi = {
    week: 0,
    step: 'discard',
    stash: new Set(),
    discard: new Set(),
    drawPicks: [],
    choosingDraws: false,
    drawCount: 0,
  };

  function resetBuildUiWeek(week) {
    buildUi = {
      week,
      step: 'discard',
      stash: new Set(),
      discard: new Set(),
      drawPicks: [],
      choosingDraws: false,
      drawCount: 0,
    };
  }

  function beginDrawChoice(count) {
    buildUi.choosingDraws = true;
    buildUi.drawCount = count;
    buildUi.drawPicks = Array.from({ length: count }, () => ({ source: null, slot: null }));
  }

  function cancelDrawChoice() {
    buildUi.choosingDraws = false;
    buildUi.drawCount = 0;
    buildUi.drawPicks = [];
  }

  function drawsPayload() {
    return buildUi.drawPicks.map((p) => {
      if (p && p.source === 'market' && p.slot != null) return { source: 'market', slot: p.slot };
      return { source: 'deck' };
    });
  }

  function nextDrawPickIndex() {
    return buildUi.drawPicks.findIndex((p) => !p || !p.source);
  }

  function assignDrawPick(source, slot) {
    if (!buildUi.choosingDraws) return false;
    const idx = nextDrawPickIndex();
    if (idx < 0) return false;
    if (source === 'market') {
      if (slot == null || !G.state.market[slot]) return false;
      const taken = buildUi.drawPicks.some((p, j) => j !== idx && p && p.source === 'market' && p.slot === slot);
      if (taken) {
        toast('That market card is already chosen for another draw.');
        return false;
      }
      buildUi.drawPicks[idx] = { source: 'market', slot };
    } else {
      buildUi.drawPicks[idx] = { source: 'deck' };
    }
    if (nextDrawPickIndex() < 0) finishPendingBuildDraws();
    else render();
    return true;
  }

  function finishPendingBuildDraws() {
    if (!buildUi.choosingDraws) return;
    const draws = drawsPayload();
    if (buildUi.step === 'discard') {
      act({ t: 'discardDraw', discardUids: [...buildUi.discard], draws });
    } else if (buildUi.step === 'stash') {
      act({ t: 'stash', uids: [...buildUi.stash], draws });
    }
    cancelDrawChoice();
  }

  let playUi = { main: null, gear: null };
  let cardModalUid = null;
  let seasonLogOpen = false;
  let seasonScoresOpen = false;
  let diceOverlayOpen = false;
  let boutResultOverlayOpen = false;

  function ensureBuildUiWeek() {
    if (!G || G.state.phase !== 'build') return;
    if (buildUi.week !== G.state.week) {
      resetBuildUiWeek(G.state.week);
    }
  }

  function syncBuildStepFromEngine(seat) {
    if (!G || G.state.phase !== 'build') return;
    const p = G.state.players[seat];
    if (G.state._buildLocks[seat]) return;
    ensureBuildUiWeek();
    if (!p._buildDiscardUsed) buildUi.step = 'discard';
    else if (!p._buildStashDone) buildUi.step = 'stash';
  }

  function findCardInstance(uid) {
    if (!G) return null;
    for (const pl of G.state.players) {
      const co = (pl.coaches || []).find((c) => c.uid === uid);
      if (co) return { card: { uid: co.uid, defId: co.defId }, where: 'coach' };
    }
    const seat = uiSeat();
    const p = G.state.players[seat];
    let card = (p.hand || []).find((c) => c.uid === uid);
    if (card) return { card, where: 'hand' };
    card = (G.state.market || []).find((c) => c && c.uid === uid);
    if (card) return { card, where: 'market' };
    card = (p._buildStash || []).find((c) => c.uid === uid);
    if (card) return { card, where: 'stash' };
    return null;
  }

  function coachActiveThisWeek(def) {
    if (!def || !G?.state) return true;
    const week = E.weekSport(G.state);
    if (!def.sports || !def.sports.length) return true;
    return def.sports.includes(week);
  }

  function weekResultsListHtml(max = 5) {
    const rows = (G.state.weekResults || []).slice(-max).map((r) => {
      const a = G.state.players[r.a].name.split(/\s+/)[0];
      const b = G.state.players[r.b].name.split(/\s+/)[0];
      const pts = r.scored ? `+${r.scored.add}` : '…';
      return `<li><span class="vc-log-rnd">R${r.round + 1}</span> ${esc(a)} ${r.totA.total} vs ${esc(b)} ${r.totB.total} <span class="vc-log-pts">${pts}</span></li>`;
    }).join('');
    return rows || '<li class="hint">No matchups yet this week.</li>';
  }

  function activeCoachesPanel(seat) {
    const p = G.state.players[seat];
    const list = p.coaches || [];
    if (!list.length) {
      return `<p class="hint vc-coach-empty">No coaches on your sideline yet. Play a <b>Coach</b> card in a round to hire one.</p>`;
    }
    return `<ul class="vc-coach-list">${list.map((co) => {
      const d = Cards.cardDef(co.defId);
      if (!d) return '';
      const on = coachActiveThisWeek(d);
      const ability = abilityShort(d);
      const sports = d.sports && d.sports.length
        ? `<div class="vc-coach-sports">${sportScopeHtml(d)}</div>`
        : '<span class="vc-coach-sports vc-all-sports">All sports</span>';
      return `<li class="vc-coach-row${on ? ' on-week' : ''}">
        <button type="button" class="vc-coach-row-btn" data-card-info="${esc(co.uid)}" aria-label="Details for coach ${esc(d.name)}">
          <span class="vc-coach-row-head"><b>${esc(d.name)}</b>${d.title ? `<span class="vc-coach-title">${esc(d.title)}</span>` : ''}</span>
          ${sports}
          <span class="vc-coach-fx">${esc(ability)}</span>
          <span class="vc-coach-week-tag">${on ? 'Bonus active this week' : 'Waiting for tagged sport week'}</span>
        </button>
      </li>`;
    }).join('')}</ul>`;
  }

  function vcSidebar(seat, opts = {}) {
    const title = opts.coachesTitle || 'Your coaches';
    return `<aside class="vc-side-panel" aria-label="Sideline and week log">
      <section class="vc-side-block">
        <h3 class="vc-panel-title">${title}</h3>
        ${activeCoachesPanel(seat)}
      </section>
      <section class="vc-side-block">
        <h3 class="vc-panel-title">Week matchups</h3>
        <ul class="vc-week-log">${weekResultsListHtml()}</ul>
      </section>
    </aside>`;
  }

  function weeklyDuelTeamsHtml(aSeat, bSeat, scoreA, scoreB, viewSeat, opts = {}) {
    const showSeason = !!opts.showSeason;
    const team = (s, pts, role) => {
      const pl = G.state.players[s];
      const readyTag = opts.readyTag && pl._ready ? ' locked' : '';
      const readyBadge = opts.readyTag && pl._ready ? '<span class="vc-sb-tag">Card in</span>' : '';
      return `<div class="vc-sb-team ${role}${readyTag}">
        ${schoolImg(s, 'vc-sb-crest')}
        <b class="vc-sb-name">${esc(pl.name.split(/\s+/)[0])}</b>
        <span class="vc-sb-week">${pts}</span>
        <span class="vc-sb-lbl">pts this week</span>
        ${showSeason ? `<span class="vc-sb-season">${E.recordLabel(pl)} season</span>` : ''}
        ${readyBadge}
      </div>`;
    };
    const roleA = viewSeat === aSeat ? 'you' : 'them';
    const roleB = viewSeat === bSeat ? 'you' : 'them';
    return `<div class="vc-sb-duel">
      ${team(aSeat, scoreA, roleA)}
      <span class="vc-sb-vs">VS</span>
      ${team(bSeat, scoreB, roleB)}
    </div>`;
  }

  function weeklyScoreboardPanel(aSeat, bSeat, scoreA, scoreB, viewSeat, opts = {}) {
    const title = opts.title || 'Matchup board';
    const sportLine = opts.sportId != null ? `<p class="vc-sb-meta">${sportLabelHtml(opts.sportId)}</p>` : '';
    let roundBlock = '';
    if (opts.final) {
      const pips = Array.from({ length: E.ROUNDS_PER_WEEK }, (_, i) =>
        `<span class="vc-sb-pip done" aria-hidden="true">${i + 1}</span>`).join('');
      roundBlock = `<div class="vc-sb-rounds" aria-label="Four rounds complete">${pips}</div>
        <p class="vc-sb-round-lbl">Final — weekly matchup</p>`;
    } else if (opts.round != null) {
      const round = opts.round;
      const pips = Array.from({ length: E.ROUNDS_PER_WEEK }, (_, i) => {
        const cls = i < round ? 'done' : i === round ? 'on' : '';
        return `<span class="vc-sb-pip ${cls}" aria-hidden="true">${i + 1}</span>`;
      }).join('');
      const opp = viewSeat === aSeat ? bSeat : aSeat;
      const oppName = esc(G.state.players[opp].name.split(/\s+/)[0]);
      roundBlock = `<div class="vc-sb-rounds" aria-label="Round ${round + 1} of ${E.ROUNDS_PER_WEEK}">${pips}</div>
        <p class="vc-sb-round-lbl">Round <b>${round + 1}</b> of ${E.ROUNDS_PER_WEEK} vs <b>${oppName}</b></p>`;
    }
    const outcome = opts.outcome ? `<p class="vc-sb-outcome">${opts.outcome}</p>` : '';
    return `<section class="vc-scoreboard${opts.compact ? ' compact' : ''}" aria-label="${esc(title)}">
      <h3 class="vc-panel-title">${title}</h3>
      ${sportLine}
      ${roundBlock}
      ${weeklyDuelTeamsHtml(aSeat, bSeat, scoreA, scoreB, viewSeat, opts)}
      ${outcome}
    </section>`;
  }

  function matchupScoreboardHtml(seat) {
    const sportId = E.weekSport(G.state);
    const round = G.state.round || 0;
    const me = G.state.players[seat];
    const oppSeat = E.roundOpponent(G.state, seat);
    const inMatch = oppSeat >= 0;
    const ladder = G.state.players.map((pl, i) => {
      const tag = i === seat ? 'you' : i === oppSeat ? 'rival' : '';
      return `<li class="vc-sb-row ${tag}"><span>${esc(pl.name.split(/\s+/)[0])}</span><span class="vc-sb-row-pts">${pl.weekScore || 0}</span></li>`;
    }).join('');
    const handN = (me.hand || []).length;
    const ladderBlock = `<div class="vc-sb-ladder-wrap">
        <div class="vc-sb-ladder-head"><span>School</span><span>Week</span></div>
        <ol class="vc-sb-ladder">${ladder}</ol>
      </div>
      <p class="vc-sb-hand hint">Cards in hand: <b>${handN}</b></p>`;
    if (inMatch) {
      const opp = G.state.players[oppSeat];
      const panel = weeklyScoreboardPanel(
        seat,
        oppSeat,
        me.weekScore || 0,
        opp.weekScore || 0,
        seat,
        { title: 'Matchup board', sportId, round, showSeason: true, readyTag: true },
      );
      return panel.replace('</section>', `${ladderBlock}</section>`);
    }
    return `<section class="vc-scoreboard" aria-label="Matchup scoreboard">
      <h3 class="vc-panel-title">Matchup board</h3>
      <p class="vc-sb-meta">${sportLabelHtml(sportId)}</p>
      <p class="vc-sb-bye">Bye this week — you do not have a weekly opponent. The schedule moves on next week.</p>
      ${ladderBlock}
    </section>`;
  }

  function vcCompeteSidebar(seat) {
    return `<aside class="vc-side-panel vc-compete-rail" aria-label="Scoreboard and sideline">
      ${matchupScoreboardHtml(seat)}
      <section class="vc-side-block vc-coaches-compact">
        <h3 class="vc-panel-title">Your coaches</h3>
        ${activeCoachesPanel(seat)}
      </section>
      <section class="vc-side-block vc-log-compact">
        <h3 class="vc-panel-title">This week</h3>
        <ul class="vc-week-log">${weekResultsListHtml(4)}</ul>
      </section>
    </aside>`;
  }

  function vcPageGrid(mainHtml, sideHtml) {
    return `<div class="vc-page-grid">${mainHtml}${sideHtml}</div>`;
  }

  function cardTypeHelp(type) {
    const m = {
      player: 'Contest card — played in a round. Boys players only in boys sports; girls only in girls sports. Your strength plus a d6 is compared to your rival.',
      gear: 'Equipment — attach to a player you play this round (tap the player, then tap one gear). Gear is never played alone.',
      coach: 'Sideline hire — played to your bench. Coaches stay active and boost your team while they remain in play.',
    };
    return m[type] || '';
  }

  function sportNamesList(d) {
    if (!d.sports || !d.sports.length) return null;
    return d.sports.map((id) => E.SPORTS[id]?.name || id);
  }

  function sportNamesPhrase(d) {
    const names = sportNamesList(d);
    if (!names) return '';
    if (names.length === 1) return names[0];
    return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
  }

  function whenWeekIs(d) {
    const phrase = sportNamesPhrase(d);
    return phrase ? `when this week's sport is ${phrase}` : '';
  }

  function abilityShort(d) {
    const a = d.ability;
    if (!a) return d.type === 'player' ? 'No special ability' : '';
    if (a.text && a.text.length <= 52) return a.text;
    const long = explainAbility(d);
    let line = long.split(/\s*\(/)[0].trim();
    const dot = line.indexOf('. ');
    if (dot > 0 && dot < 48) line = line.slice(0, dot + 1);
    if (line.length > 52) line = `${line.slice(0, 49)}…`;
    return line;
  }

  function explainAbility(d) {
    const a = d.ability;
    if (!a) {
      if (d.type === 'player') return 'No special ability — uses printed strength only.';
      return 'No special ability.';
    }
    const v = a.v;
    const w = whenWeekIs(d);
    const k = a.k;

    if (k === 'sport') {
      return `Adds ${v || 2} to this player's contest strength ${w}. (Meaning +${v || 2} on top of printed STR during that week's matchups — not a separate sport score.)`;
    }
    if (k === 'boost_self') {
      const amt = v || 2;
      return `Adds ${amt} to your contest strength this round.`;
    }
    if (k === 'str') {
      if (d.type === 'gear') {
        if (w) return `Attached player gains +${v || 1} contest strength ${w}.`;
        return `Attached player gains +${v || 1} contest strength.`;
      }
      return `Adds ${v || 1} to contest strength.`;
    }
    if (k === 'sport_str') {
      return `While this coach is hired, your players gain +${v || 2} contest strength ${w}.`;
    }
    if (k === 'sport_d6') {
      return `While hired, ${w}, your team's d6 roll gains +${v || 1} for contests.`;
    }
    if (k === 'd6') {
      if (w) return `Adds +${v || 1} to your d6 roll ${w}.`;
      return `Adds +${v || 1} to your d6 roll.`;
    }
    if (k === 'd6_high') {
      return `If your d6 roll is high enough, adds +${v || 1} contest strength (see card text for the threshold).`;
    }
    if (k === 'weaken') {
      return `Lowers the opponent's contest strength by ${v || 2} this round (only if they played a player).`;
    }
    if (k === 'clutch') return `Adds +${v || 2} contest strength in round 4.`;
    if (k === 'late') return `Adds +${v || 1} contest strength in rounds 3–4.`;
    if (k === 'round_even') return `On even-numbered rounds, adds +${v || 1} contest strength.`;
    if (k === 'round3') return `In rounds 3–4, adds +${v || 2} contest strength (coach effect).`;
    if (k === 'grit') return `Always adds +${v || 1} contest strength.`;
    if (k === 'hot_hand') return `If your d6 is 5 or 6, adds +${v || 1} contest strength.`;
    if (k === 'paint') return `Adds +${v || 2} contest strength vs opponents whose player strength is 6 or less.`;
    if (k === 'tie') return 'If contest totals tie, you win the tie.';
    if (k === 'tie_win') return 'If contest totals tie, you win the tie.';
    if (k === 'save') return `If your opponent played a coach, adds +${v || 2} contest strength.`;
    if (k === 'anti_event') return `Adds +${v || 2} contest strength when facing an opponent coach.`;
    if (k === 'with_gear') return `If you also attach gear to this player, adds +${v || 2} contest strength.`;
    if (k === 'power_run') return `+${v || 1} contest strength if you lead on weekly points.`;
    if (k === 'upset') return `Adds +${v || 3} contest strength if the opposing player strength is 8+.`;
    if (k === 'random') return `Adds a random +0–${v || 2} contest strength before the roll.`;
    if (k === 'perfect') return `If this player's printed strength is 8+, adds +${v || 2} contest strength.`;
    if (k === 'low_roll') return 'Your opponent\'s d6 counts as 1 lower (minimum 1).';
    if (k === 'stop_gear') return 'If you win the contest, cancel the opponent\'s gear bonus.';
    if (k === 'win_bonus') return '+1 scoring chart step if you win the matchup.';
    if (k === 'wall') return `Adds +${v || 2} contest strength if the opponent did not attach gear.`;
    if (k === 'ground') return `Adds +${v || 1} contest strength vs opponents with low printed strength.`;
    if (k === 'dig') return `Adds +${v || 1} contest strength if you lost the previous round.`;
    if (k === 'spirit') return 'Win tied contests; if you win, cheer spirit scoring gets +5.';
    if (k === 'reroll_lose') return 'The loser of the contest must reroll their d6 and keep the lower result.';
    if (k === 'reroll_win') return 'If you lose the contest, you may reroll your d6 once.';
    if (k === 'steal_gear') return 'Ignore opponent gear; you also gain +1 contest strength.';
    if (k === 'draw') return 'After this round, draw one card toward next build (hand still capped at 5).';
    if (k === 'cap') return 'Opponent player contest strength cannot exceed 7 this round.';
    if (k === 'win_tie') return 'Adds bonus strength and you win tied contests (wrestling-themed).';
    if (k === 'home') return `Adds +${v || 1} contest strength for lower seat order (home side).`;
    if (k === 'both_reroll') return 'Both players reroll d6; higher strength side is favored.';
    if (k === 'peek') return 'After the round, peek at the deck and may swap one market card.';
    if (k === 'dismiss_coach') return 'Remove one rival coach effect.';
    if (k === 'focus') return 'If your opponent\'s total is higher, they lose 2 contest strength.';
    if (k === 'score_bonus') return `+${v || 1} contest strength in matchups for this sport.`;
    if (k === 'foe_weak') return `Opponent loses ${v || 2} contest strength if they won last round.`;
    if (k === 'copy') return 'You use the opponent player\'s printed strength (not their bonuses).';
    if (k === 'neutral') return 'Cancels sport-only bonuses this round for both sides.';
    if (k === 'intel') return 'Opponent\'s d6 is 1 lower (minimum 1).';
    if (k === 'skip_gear') return 'Neither player\'s gear applies this round.';
    if (k === 'floor') return 'Opponent\'s d6 result is treated as at least 3.';
    if (k === 'save_loss') return 'Legacy rule — no effect in record seasons.';
    if (k === 'heal') return 'Flags one extra stash slot on the next build phase.';
    if (k === 'school') return 'Adds +1 contest strength if you have a coach in play.';
    if (k === 'coach_boost') return 'Adds +1 contest strength if you have a coach in play.';
    if (k === 'all_str') return `Your players gain +${v || 1} contest strength every week.`;
    if (k === 'score_step') return `+${v || 1} scoring chart step when you win in ${w || 'tagged sport'} weeks.`;
    if (k === 'rival_weak') return `Rival schools' players lose ${v || 1} contest strength.`;
    if (k === 'market') return 'Refills the market when you discard during build.';
    if (k === 'stash') return 'Increases your stash limit by 1 during build (3 cards max).';
    if (k === 'peek_market') return 'See one extra face-up market card each build.';
    if (k === 'util') return 'Untagged utility players get stronger bonus values.';
    if (k === 'season') return 'Legacy rule — season champion is best win–loss record.';
    if (k === 'score_chart') return `+${v || 1} scoring chart step if you win the matchup.`;
    if (k === 'weak_buff') return 'Players with strength 5 or less count as strength 7.';
    if (k === 'spirit_boost') return 'Bonus spirit scoring for cheer.';

    return a.text ? `${a.text} (See rules above for how contest strength and d6 work.)` : 'Special effect.';
  }

  function abilityCardLine(d) {
    return abilityShort(d);
  }

  function cardDetailBullets(d) {
    const out = [];
    if (d.type === 'player' && d.strength != null) {
      out.push(`Printed contest strength (STR): ${d.strength}. Bonuses and your d6 die roll are added to this for the round total.`);
    }
    if (d.type === 'coach') {
      out.push('Playing this hires the coach to your sideline. You still roll a contest d6 this round (0 player strength + d6 vs your rival).');
    }
    if (d.type === 'player') {
      const g = d.gender === 'g' ? 'Girls' : 'Boys';
      out.push(`${g} athlete — can only be played in ${g.toLowerCase()} sports this week.`);
    }
    if (d.sports && d.sports.length && d.type === 'player') {
      out.push(`Specialist bonus when this week's sport is: ${sportNamesPhrase(d)}.`);
    } else if (d.type === 'player') out.push('No sport tags — can play in any boys or girls week that matches athlete gender. Stashing is always allowed.');
    if (d.person && d.type !== 'player') out.push(`Card identity: ${d.person}.`);
    if (d.type === 'gear' && d.sports && d.sports.length) {
      out.push(`Gear bonus is full ${whenWeekIs(d)} (otherwise reduced or zero depending on gear).`);
    }
    out.push(explainAbility(d));
    return out;
  }

  function cardModalSportsExtra(d) {
    if (d.type === 'player' || d.type === 'gear' || d.type === 'coach') {
      if (!d.sports || !d.sports.length) return '';
      return `<p class="vc-card-modal-sportlbl"><b>Sport tags</b></p><div class="vc-card-modal-sports">${sportScopeHtml(d)}</div>`;
    }
    return '';
  }

  function weekResultLabel(e) {
    if (e.inProgress) return 'In progress';
    if (e.weekResult === 'W') return 'Weekly win';
    if (e.weekResult === 'L') return 'Weekly loss';
    if (e.bye) return 'Bye week';
    return 'Tie — no W/L';
  }

  function seasonScoresModalHtml() {
    if (!seasonScoresOpen || !G) return '';
    const seat = uiSeat();
    const school = esc(G.state.players[seat].name.split(/\s+/)[0]);
    const entries = E.playerGameLog(G.state, seat);
    const rows = entries.map((e) => {
      const res = weekResultLabel(e);
      const resHtml = `<p class="vc-scores-week-outcome"><b>${esc(res)}</b></p>`;
      if (e.bye || e.oppSeat == null) {
        return `<li class="vc-scores-week-card">
          <p class="vc-scores-week-head">Week ${e.week} · ${sportLabelHtml(e.sportId)}</p>
          <p class="hint">Bye — no head-to-head matchup this week.</p>
          ${resHtml}
        </li>`;
      }
      const a = seat;
      const b = e.oppSeat;
      const scoreA = e.weekPoints || 0;
      const scoreB = e.oppPoints || 0;
      const board = weeklyScoreboardPanel(a, b, scoreA, scoreB, seat, {
        title: `Week ${e.week}`,
        sportId: e.sportId,
        final: !e.inProgress,
        showSeason: !e.inProgress,
        compact: true,
        outcome: resHtml,
      });
      return `<li class="vc-scores-week-card">${board}</li>`;
    }).join('');
    return `<div class="vc-season-log-modal vc-scores-modal" role="dialog" aria-modal="true" aria-labelledby="vc-scores-title">
      <button type="button" class="vc-card-modal-backdrop" data-close-scores aria-label="Close scores"></button>
      <div class="vc-card-modal-panel vc-log-panel">
        <button type="button" class="vc-card-modal-close btn ghost sm" data-close-scores>Close</button>
        <h2 id="vc-scores-title" class="display">Weekly matchups</h2>
        <p class="vc-log-modal-lead"><b>${school}</b> — weekly matchup scoreboards vs your opponent. Season record: <b>${E.recordLabel(G.state.players[seat])}</b>.</p>
        <ul class="vc-season-scores-list">${rows || '<li class="vc-log-empty">No completed weeks yet — finish a week to see matchup scores here.</li>'}</ul>
      </div>
    </div>`;
  }

  function seasonLogModalHtml() {
    if (!seasonLogOpen || !G) return '';
    const rows = (G.state.log || []).map((l) =>
      `<li><span class="vc-log-wk">Wk ${l.week || '?'}</span><span class="vc-log-txt">${esc(l.text)}</span></li>`
    ).join('');
    return `<div class="vc-season-log-modal" role="dialog" aria-modal="true" aria-labelledby="vc-season-log-title">
      <button type="button" class="vc-card-modal-backdrop" data-close-log aria-label="Close season log"></button>
      <div class="vc-card-modal-panel vc-log-panel">
        <button type="button" class="vc-card-modal-close btn ghost sm" data-close-log>Close</button>
        <h2 id="vc-season-log-title" class="display">Season log</h2>
        <p class="vc-log-modal-lead">Full history for this season (newest first).</p>
        <ul class="vc-season-log-list">${rows || '<li class="vc-log-empty">No matchups yet — build your hand and start competing.</li>'}</ul>
      </div>
    </div>`;
  }

  function cardModalHtml() {
    if (!cardModalUid) return '';
    const hit = findCardInstance(cardModalUid);
    if (!hit) return '';
    const d = E.cardDef(hit.card);
    if (!d) return '';
    const ts = TYPE_STYLE[d.type] || TYPE_STYLE.player;
    const art = Cards.cardArtUrl(d.id);
    const bullets = cardDetailBullets(d).map((b) => `<li>${esc(b)}</li>`).join('');
    return `<div class="vc-card-modal" role="dialog" aria-modal="true" aria-labelledby="vc-card-modal-title">
      <button type="button" class="vc-card-modal-backdrop" data-close-modal aria-label="Close"></button>
      <div class="vc-card-modal-panel">
        <button type="button" class="vc-card-modal-close btn ghost sm" data-close-modal>Close</button>
        <div class="vc-card-modal-inner">
          <div class="vc-card-modal-art"><img src="${art}" alt=""></div>
          <div class="vc-card-modal-copy">
            <p class="vc-card-modal-type ${ts.cls}">${esc(ts.label)}</p>
            <h2 id="vc-card-modal-title" class="display">${esc(d.name)}</h2>
            <p class="vc-card-modal-lead">${esc(cardTypeHelp(d.type))}</p>
            <ul class="vc-card-modal-list">${bullets}</ul>
            ${cardModalSportsExtra(d)}
          </div>
        </div>
      </div>
    </div>`;
  }

  function cardAccent(d) {
    const map = { player: '#1f4d8c', gear: '#2e7d32', coach: '#6a1b9a' };
    return map[d.type] || '#1f4d8c';
  }

  function sportScopeHtml(d) {
    if (!d.sports || !d.sports.length) return '<span class="vc-all-sports">Any sport</span>';
    const week = G && G.state ? E.weekSport(G.state) : null;
    return d.sports.slice(0, 4).map((sid) => {
      const sp = E.SPORTS[sid];
      const hit = week && sid === week;
      return `<span class="vc-sport-chip${hit ? ' spec' : ''}" title="${esc(sp?.name || sid)}">${sportIconHtml(sid, 'sm')}</span>`;
    }).join('');
  }

  function playerWeekEligible(d) {
    if (!d || d.type !== 'player' || !G) return true;
    return E.playerEligibleForSport(d, E.weekSport(G.state));
  }

  function cardHtml(card, opts = {}) {
    const d = E.cardDef(card);
    if (!d) return '';
    const ts = TYPE_STYLE[d.type] || TYPE_STYLE.player;
    const sel = opts.selected ? ' on' : '';
    const dis = opts.disabled;
    const nl = d.name.length;
    const nameCls = nl > 11 && nl <= 15 ? 'long' : '';
    const art = Cards.cardArtUrl(d.id);
    const sc = cardAccent(d);
    const weekSport = G && G.state ? E.weekSport(G.state) : null;
    const specialist = d.sports && weekSport && d.sports.includes(weekSport);
    const weekOk = d.type !== 'player' || playerWeekEligible(d);
    const competePlay = G && G.state.phase === 'compete' && G.state.competeSub === 'play';
    const ineligible = competePlay && d.type === 'player' && !weekOk;
    const genderCls = d.type === 'player' && d.gender ? ` g-${d.gender}` : '';
    const pts = d.type === 'player' && d.strength != null
      ? `<div class="dc-pts" title="Contest strength"><small>STR</small><b>${d.strength}</b></div>`
      : '';
    const sub = (d.type === 'player' || d.type === 'coach') && d.title
      ? d.title
      : (d.person ? d.person : null);
    const roleLine = sub ? `<div class="dc-role">${esc(sub)}</div>` : '';
    const heldExtra = opts.heldRole === 'stash' ? ' held-stash' : opts.heldRole === 'discard' ? ' held-discard' : '';
    const ab = esc(abilityCardLine(d));
    const showSportsRow = d.type === 'player' || (d.sports && d.sports.length);
    const sportsRow = showSportsRow
      ? `<div class="dc-sports"><span class="dc-sports-lbl">Sport</span><span class="spec-line">${sportScopeHtml(d)}</span></div>`
      : '';
    const inner = `<div class="dcard ${ts.cls}${genderCls} pick${sel ? ' held' : ''}${heldExtra}${specialist ? ' specialist' : ''}${ineligible ? ' ineligible-week' : ''}" title="${esc(d.name)}">
      <span class="dc-tag">${ts.label}</span>
      <div class="dc-head"><div class="dc-name-block"><div class="dc-name ${nameCls}">${esc(d.name)}</div>${roleLine}</div>${pts}</div>
      <div class="dc-art" style="--sc:${sc}"><img class="${d.type === 'player' ? 'pl-portrait' : ''}" src="${art}" alt="" loading="lazy" draggable="false"></div>
      ${sportsRow}
      <div class="dc-ab">${ab}</div>
    </div>`;
    if (opts.noBtn) return inner;
    const infoBtn = opts.noInfo ? '' : `<button type="button" class="dcard-info" data-card-info="${card.uid}" aria-label="Details for ${esc(d.name)}">?</button>`;
    const wrapDis = dis || ineligible;
    const roleCls = opts.heldRole === 'stash' ? ' sel-stash' : opts.heldRole === 'discard' ? ' sel-discard' : '';
    return `<div class="dcard-slot${sel ? ' on' : ''}${roleCls}${ineligible ? ' ineligible' : ''}">${infoBtn}<button type="button" class="dcard-wrap${sel}" data-card="${card.uid}" ${wrapDis ? 'disabled' : ''} aria-pressed="${opts.selected ? 'true' : 'false'}">${inner}</button></div>`;
  }

  const topRow = (extra = '') =>
    `<div class="gh-top"><a class="gh-lobby" href="/" title="Back to the game lobby">← <img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt="" width="20" height="20"> Game lobby</a>${extra}</div>`;

  function playTopbar() {
    const s = G.state;
    let phaseLabel = s.phase;
    if (s.phase === 'build') phaseLabel = 'Hand building';
    else if (s.phase === 'compete' && s.competeSub === 'reveal') {
      const rr = s.lastRoundReveal;
      phaseLabel = rr ? `Round ${rr.round + 1} results` : 'Round results';
    }     else if (s.phase === 'compete' && s.competeSub === 'roll') {
      phaseLabel = `Roll d6 · R${(s.round || 0) + 1}`;
    } else if (s.phase === 'compete' && s.competeSub === 'boutResult') {
      const rr = s.lastRoundReveal;
      phaseLabel = rr ? `Contest · R${rr.round + 1}` : 'Contest totals';
    } else if (s.phase === 'compete' && s.competeSub === 'score') {
      const rr = s.lastRoundReveal;
      phaseLabel = rr ? `Score roll · R${rr.round + 1}` : 'Score roll';
    } else if (s.phase === 'compete' && s.competeSub === 'weekResult') {
      phaseLabel = 'Weekly results';
    } else if (s.phase === 'compete') {
      phaseLabel = `Competing · R${(s.round || 0) + 1}/${E.ROUNDS_PER_WEEK}`;
    }
    return `<header class="topbar">
      <div class="brand">
        <img src="/img/varsity-logo.png?v=4" alt="" class="brand-logo" width="46" height="46">
        <div><h1 class="display">Varsity Cup</h1><small>${G.mode === 'sim' ? `🧪 ${(SIM_SPEEDS[G.speed] || SIM_SPEEDS.fast).name} · computer vs computer · ` : ''}Week ${s.week} · ${esc(phaseLabel)}</small></div>
      </div>
      <div class="top-mid"><div class="top-chips"><span class="chip">${esc(G.state.players[uiSeat()].name)}</span></div></div>
      <div class="top-actions">
        ${topTabs('play')}
        <button type="button" class="btn ghost sm vc-top-scores" data-open-scores title="Your game scores" aria-label="Your game scores this season">📊<span class="bt"> Scores</span></button>
        <button type="button" class="btn ghost sm vc-top-log" data-open-log title="Season log" aria-label="Open season log">📜<span class="bt"> Log</span></button>
        <button type="button" class="btn ghost sm" data-act="home" title="${G.mode === 'sim' ? 'Stop the simulation' : 'Return to setup'}">${G.mode === 'sim' ? '⏹<span class="bt"> Stop</span>' : '🏆<span class="bt"> New season</span>'}</button>
        <a class="btn ghost sm" href="/" title="Lobby"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""><span class="bt"> Lobby</span></a>
      </div>
    </header>`;
  }

  async function askLeaveSetup() {
    return window.GamesConfirm.ask({
      title: 'Return to setup?',
      message: 'Leave this season?',
      okLabel: 'Leave',
      cancelLabel: 'Keep playing',
    });
  }

  function sharedRulesHtml() {
    return (VR?.SHARED_RULES || []).map((s) => `<section class="mv-rules-section"><h4>${esc(s.title)}</h4><p>${esc(s.body)}</p></section>`).join('');
  }

  function openFullRulesModal() {
    const GR = window.AhrensGameRules;
    if (!GR) return;
    GR.openPanel({
      gameId: GAME_ID,
      title: 'How to play Varsity Cup',
      bodyHtml: `<div class="agr-rules-body">${sharedRulesHtml()}</div>`,
      footHtml: G ? '' : `<a class="btn big" href="${esc(playUrl())}">▶ Start a season</a>`,
    });
  }

  function heroHtml(withTagline) {
    return `${topRow()}
      <div class="gh-hero">
        <img src="/img/varsity/cover.webp?v=4" alt="" class="gh-hero-img">
        <div class="gh-shade"></div>
        <div class="gh-title"><h1 class="display">Varsity Cup</h1>${withTagline ? '<p>Build a five-card hand each week and score points across four rounds. Only the weekly matchup counts on your season record; best record wins the cup. Every season hits all 16 varsity sports once.</p>' : ''}</div>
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
  const storedSchoolName = () => {
    const s = read(SCHOOL_NAME_KEY);
    return s && String(s).trim() ? String(s).trim().slice(0, 22) : '';
  };
  const defaultName = () => storedSchoolName() || E.SCHOOL_NAMES[0] || 'Northridge High';
  const persistSchoolName = (name) => {
    const n = String(name || '').trim().slice(0, 22);
    if (!n) return;
    try { localStorage.setItem(SCHOOL_NAME_KEY, n); } catch { /* ignore */ }
  };
  const applyStoredSchoolName = (state) => {
    if (!state?.players?.length) return;
    const stored = storedSchoolName();
    if (!stored) return;
    const hs = state.players.findIndex((p) => p && !p.ai);
    if (hs >= 0) state.players[hs].name = stored;
  };
  const LEAGUE_SIZES = [2, 4];
  const SIM_SPEEDS = {
    turbo: { name: '⚡ Turbo' },
    fast: { name: '⏩ Fast' },
    watch: { name: '👀 Watch' },
  };

  function simPrefs() {
    try {
      return JSON.parse(read('varsity.simPrefs') || '{}') || {};
    } catch {
      return {};
    }
  }
  function saveSimPrefs(p) {
    try { localStorage.setItem('varsity.simPrefs', JSON.stringify(p)); } catch { /* ignore */ }
  }

  function normalizeLeagueSize(n) {
    return n === 4 ? 4 : 2;
  }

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
    if (E.normalizeBuildFlags) E.normalizeBuildFlags(g.state);
    if (E.healCompeteState) E.healCompeteState(g.state);
    applyStoredSchoolName(g.state);
    return g.state.v === E.SAVE_V && Array.isArray(g.state.deck);
  };
  const lastStatus = (gid) => (gid && window.BoardSaves ? window.BoardSaves.status('varsity', gid) : 'here');
  function loadSave() {
    try {
      const g = JSON.parse(read(SAVE_KEY) || 'null');
      return validSave(g) && lastStatus(g.gid) === 'here' ? g : null;
    } catch { return null; }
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
      rounds: E.seasonWeeks(s),
      moved: true,
    });
  }
  function save() {
    if (!G || G.mode === 'online') {
      if (G?.mode === 'online') Online?.rememberOnline();
      return;
    }
    if (G.mode !== 'local') return; // sim seasons are never persisted
    G.gid = G.gid || newId();
    const data = { mode: 'local', state: G.state, gid: G.gid, moved: G.moved !== false };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
    keepInSaves(data);
  }

  function toast(html, ms = 2800) {
    let box = $('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = html;
    box.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  const D6_SVG = (fill) =>
    `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="8" y="8" width="84" height="84" rx="14" fill="${fill}" stroke="#fff" stroke-width="3"/></svg>`;
  const D10_SVG = (fill) =>
    `<svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="50,4 90,24 90,68 72,94 28,94 10,68 10,24" fill="${fill}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>`;

  function d6TrackHtml(hit) {
    return `<div class="d6-track" aria-hidden="true">${[1, 2, 3, 4, 5, 6].map((n) =>
      `<i class="${hit === n ? 'hit' : 'ok'}">${n}</i>`).join('')}</div>`;
  }

  function d10TrackHtml(hit) {
    return `<div class="d6-track d10-track" aria-hidden="true">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
      `<i class="${hit === n ? 'hit' : 'ok'}">${n}</i>`).join('')}</div>`;
  }

  function closeDiceOverlay(el) {
    if (!el) return;
    const card = el.querySelector('.vc-roll-card');
    if (card) card.classList.add('out');
    setTimeout(() => el.remove(), 240);
    diceOverlayOpen = false;
  }

  function showVcDiceRoll(opts) {
    const sides = opts.sides === 10 ? 10 : 6;
    const dieCls = sides === 10 ? 'd10' : 'd6';
    const svg = sides === 10 ? D10_SVG('#78858c') : D6_SVG('#78858c');
    diceOverlayOpen = true;
    const wrap = document.createElement('div');
    wrap.className = 'vc-roll-overlay';
    wrap.innerHTML = `<div class="vc-roll-card" role="dialog" aria-modal="true">
      <h2>${opts.title || 'Roll dice'}</h2>
      <p class="vc-roll-sub">${opts.subtitle || ''}</p>
      <div class="${dieCls} neutral" id="vc-die">${svg}<span>?</span></div>
      <div id="vc-die-track"></div>
      <p class="vc-roll-msg" id="vc-roll-msg">${opts.prompt || 'Tap Roll when you are ready.'}</p>
      <div class="actions"><button type="button" class="btn big" id="vc-roll-go">🎲 Roll</button>
      <button type="button" class="btn" id="vc-roll-ok" hidden>Continue</button></div>
    </div>`;
    document.body.appendChild(wrap);
    const die = wrap.querySelector('#vc-die');
    const num = die.querySelector('span');
    const go = wrap.querySelector('#vc-roll-go');
    const ok = wrap.querySelector('#vc-roll-ok');
    const msg = wrap.querySelector('#vc-roll-msg');
    const track = wrap.querySelector('#vc-die-track');
    let spinIv;
    let finished = false;
    let rolling = false;
    let resultCommitted = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(spinIv);
      closeDiceOverlay(wrap);
      if (opts.onDone) opts.onDone();
    };

    const land = (value, detail) => {
      rolling = false;
      clearInterval(spinIv);
      die.classList.remove('spin');
      die.classList.add('land');
      die.classList.remove('neutral');
      num.textContent = value;
      track.innerHTML = sides === 10 ? d10TrackHtml(value) : d6TrackHtml(value);
      msg.innerHTML = detail || `You rolled <b>${value}</b>.`;
      go.hidden = true;
      go.disabled = true;
      ok.hidden = false;
      ok.focus();
      ok.onclick = finish;
    };

    const startRoll = () => {
      if (finished || rolling || resultCommitted) return;
      rolling = true;
      go.disabled = true;
      const r = opts.onRoll();
      if (!r || !r.ok) {
        rolling = false;
        go.disabled = false;
        if (r && r.error) toast(esc(r.error));
        else toast('Roll failed.');
        return;
      }
      resultCommitted = true;
      go.hidden = true;
      die.classList.add('spin');
      const tick = sides === 10 ? 55 : 65;
      spinIv = setInterval(() => {
        num.textContent = String(1 + Math.floor(Math.random() * sides));
      }, tick);
      const wait = opts.fast ? 700 : 1150;
      setTimeout(() => land(r.value, r.detail), wait);
    };

    go.onclick = startRoll;
    if (opts.autoStart) startRoll();
  }

  function humanSeat() {
    if (G?.mode === 'online' && G.me != null) return G.me;
    const i = G.state.players.findIndex((p) => !p.ai);
    return i >= 0 ? i : 0;
  }

  /** Same-device pass-and-play (every seat is human). Vs-computer saves always have `ai` opponents. */
  function isPassAndPlay() {
    if (G?.state?.players?.length) return G.state.players.every((p) => !p.ai);
    return setup.mode === 'local';
  }

  /** Whose hand and controls to show — human only when vs computers. */
  function uiSeat() {
    if (!G) return 0;
    if (G.mode === 'sim') {
      const wait = E.waitingOn(G.state);
      if (G.view != null && wait.includes(G.view)) return G.view;
      return wait[0] != null ? wait[0] : 0;
    }
    return isPassAndPlay() ? activeSeat() : humanSeat();
  }

  function activeSeat() {
    const wait = E.waitingOn(G.state);
    if (wait.includes(humanSeat()) && !G.state.players[humanSeat()].ai) return humanSeat();
    if (setup.mode === 'local' && wait.length) return wait[0];
    return wait[0] != null ? wait[0] : humanSeat();
  }

  function contestRollQueue() {
    if (!G || G.state.competeSub !== 'roll') return [];
    return E.waitingOn(G.state).filter((i) => E.needsD6Roll(G.state, i));
  }

  function uiContestRollSeat() {
    const q = contestRollQueue();
    if (!q.length) return -1;
    if (isPassAndPlay()) {
      const seat = q[0];
      return G.state.players[seat].ai ? -1 : seat;
    }
    return q[0];
  }

  function humanNeedingRoll() {
    return uiContestRollSeat();
  }

  function boutForSeat(seat) {
    const bouts = G.state.lastRoundReveal?.bouts || [];
    return bouts.find((b) => b.a === seat || b.b === seat);
  }

  function uiBoutResultSeat() {
    if (!G || G.state.competeSub !== 'boutResult') return -1;
    const q = E.waitingOn(G.state);
    if (!q.length) return -1;
    if (isPassAndPlay()) {
      const seat = q[0];
      return G.state.players[seat].ai ? -1 : seat;
    }
    const hs = humanSeat();
    return q.includes(hs) ? hs : -1;
  }

  function closeMatchupOverlay(el) {
    if (!el) return;
    const card = el.querySelector('.vc-match-card');
    if (card) card.classList.add('out');
    setTimeout(() => el.remove(), 240);
    boutResultOverlayOpen = false;
  }

  function showMatchupOutcomeOverlay(seat, bout, onContinue) {
    const rolls = bout.winSeat === seat;
    const oppSeat = bout.a === seat ? bout.b : bout.a;
    const meTot = bout.a === seat ? bout.totA : bout.totB;
    const oppTot = bout.a === seat ? bout.totB : bout.totA;
    const meName = esc(G.state.players[seat].name.split(/\s+/)[0]);
    const oppName = esc(G.state.players[oppSeat].name.split(/\s+/)[0]);
    const sportId = E.weekSport(G.state);
    const rnd = (G.state.lastRoundReveal?.round ?? 0) + 1;
    const satOut = bout.playA?.forfeited && seat === bout.a || bout.playB?.forfeited && seat === bout.b;
    const headline = satOut
      ? 'You sat out this round'
      : (rolls ? 'Higher total — you roll for points' : 'Lower total this round');
    const lead = satOut
      ? 'You will still see round results after scoring — <b>+0</b> points this round unless your rival scores from the contest.'
      : (rolls
        ? 'Roll on the scoring chart next. Rounds only add points; your season record comes from the full weekly matchup.'
        : 'No scoring roll this round. You will see <b>+0</b> for this round on the results screen.');
    boutResultOverlayOpen = true;
    const wrap = document.createElement('div');
    wrap.className = 'vc-roll-overlay vc-match-overlay';
    wrap.innerHTML = `<div class="vc-roll-card vc-match-card ${rolls ? 'won' : 'lost'}" role="dialog" aria-modal="true">
      <p class="vc-match-badge">${rolls ? 'ROLL' : 'PTS'}</p>
      <h2>${headline}</h2>
      <p class="vc-roll-sub">${sportLabelHtml(sportId)} · Round ${rnd}</p>
      <div class="vc-match-scoreboard">
        <div class="vc-match-side you"><span class="vc-match-who">${meName}</span>
          <span class="vc-match-total">${meTot.total}</span>
          <span class="vc-match-breakdown">${meTot.str} strength + d6 ${meTot.d6}</span></div>
        <span class="vc-match-vs">vs</span>
        <div class="vc-match-side them"><span class="vc-match-who">${oppName}</span>
          <span class="vc-match-total">${oppTot.total}</span>
          <span class="vc-match-breakdown">${oppTot.str} strength + d6 ${oppTot.d6}</span></div>
      </div>
      <p class="vc-roll-msg">${lead}</p>
      <div class="actions"><button type="button" class="btn big" id="vc-match-ok">Continue</button></div>
    </div>`;
    document.body.appendChild(wrap);
    wrap.querySelector('#vc-match-ok').onclick = () => {
      closeMatchupOverlay(wrap);
      if (onContinue) onContinue();
    };
  }

  function queueBoutResultPrompt() {
    if (!G || boutResultOverlayOpen || diceOverlayOpen) return;
    if (G.state.competeSub !== 'boutResult') return;
    const seat = uiBoutResultSeat();
    if (seat < 0) return;
    const bout = boutForSeat(seat);
    if (!bout) {
      E.apply(G.state, seat, { t: 'ackBoutResult' });
      G.moved = true;
      save();
      if (!isPassAndPlay()) E.runComputers(G.state);
      render();
      return;
    }
    showMatchupOutcomeOverlay(seat, bout, () => {
      E.apply(G.state, seat, { t: 'ackBoutResult' });
      G.moved = true;
      save();
      if (!isPassAndPlay()) E.runComputers(G.state);
      render();
    });
  }

  function queueDicePrompt() {
    if (!G || diceOverlayOpen || boutResultOverlayOpen) return;
    if (G.state.phase !== 'compete') return;
    if (G.state.competeSub === 'boutResult') {
      queueBoutResultPrompt();
      return;
    }
    if (G.state.competeSub === 'roll') {
      const seat = uiContestRollSeat();
      if (seat < 0) return;
      const pl = G.state.players[seat];
      const play = G.state._plays[seat];
      const mainD = play?.main ? Cards.cardDef(play.main.defId) : null;
      const coachRoll = mainD?.type === 'coach';
      const isOppRoll = !isPassAndPlay() && !!pl.ai;
      const who = esc(pl.name.split(/\s+/)[0]);
      const rnd = (G.state.round || 0) + 1;
      showVcDiceRoll({
        title: isOppRoll ? `${who} rolls the contest die` : 'Contest d6',
        subtitle: isOppRoll
          ? `${sportLabelHtml(E.weekSport(G.state))} · Round ${rnd}`
          : `${who} — round ${rnd}`,
        prompt: isOppRoll
          ? `Watch ${who} roll — strength plus this die sets the matchup total.`
          : coachRoll
            ? 'You played a coach — roll the d6 for this contest (0 strength + die vs your rival).'
            : 'Roll for this matchup (strength + d6 vs your rival).',
        autoStart: isOppRoll,
        fast: isOppRoll,
        onRoll: () => {
          const res = E.apply(G.state, seat, { t: 'rollD6' });
          if (!res.ok) return res;
          G.moved = true;
          const detail = isOppRoll
            ? `${who} rolled <b>${res.value}</b> on the contest die.`
            : `Contest d6: <b>${res.value}</b>. Coach bonuses may adjust your final total.`;
          return { ok: true, value: res.value, detail };
        },
        onDone: () => {
          save();
          if (!isPassAndPlay()) E.runComputers(G.state);
          render();
        },
      });
      return;
    }
    if (G.state.competeSub === 'score') {
      const seat = uiScoreRollSeat();
      if (seat < 0) return;
      const pl = G.state.players[seat];
      const sportId = E.weekSport(G.state);
      const bout = (G.state.lastRoundReveal?.bouts || []).find((b) => b.winSeat === seat && !b.scored);
      const need = bout?.scoreRollsNeeded || E.scoreRollsNeeded(sportId);
      const already = bout?.scoreRolls?.length || 0;
      const isOppRoll = !isPassAndPlay() && !!pl.ai;
      const who = esc(pl.name.split(/\s+/)[0]);
      showVcDiceRoll({
        title: isOppRoll ? `${who} rolls for points` : (need > 1 ? `Scoring d10 (${already + 1}/${need})` : 'Scoring d10'),
        subtitle: `${sportLabelHtml(sportId)} — ${who} rolls on the scoring chart`,
        prompt: isOppRoll
          ? `Watch ${who} roll on the scoring chart.`
          : 'Roll on the scoring chart for this week\'s sport.',
        sides: 10,
        autoStart: isOppRoll,
        fast: isOppRoll,
        onRoll: () => {
          const res = E.apply(G.state, seat, { t: 'rollScore' });
          if (!res.ok) return res;
          G.moved = true;
          return { ok: true, value: res.value, detail: scoreRollDetail(seat, res) };
        },
        onDone: () => {
          save();
          if (!isPassAndPlay()) E.runComputers(G.state);
          render();
        },
      });
    }
  }

  function scoreRollQueue() {
    if (!G || G.state.competeSub !== 'score') return [];
    return E.waitingOn(G.state);
  }

  function uiScoreRollSeat() {
    const q = scoreRollQueue();
    if (!q.length) return -1;
    if (isPassAndPlay()) {
      const seat = q[0];
      return G.state.players[seat].ai ? -1 : seat;
    }
    return q[0];
  }

  function scoreRollDetail(seat, r) {
    const bout = (G.state.lastRoundReveal?.bouts || []).find((b) => b.winSeat === seat);
    if (!bout) return `Rolled <b>${r.value}</b>.`;
    const need = bout.scoreRollsNeeded || 1;
    const n = r.scoreRolls || bout.scoreRolls?.length || 1;
    const who = esc(G.state.players[seat].name.split(/\s+/)[0]);
    if (bout.scored) {
      return G.state.players[seat].ai
        ? `${who} scored <b>+${bout.scored.add}</b> this week (${bout.scored.detail}).`
        : `${bout.scored.detail} → <b>+${bout.scored.add}</b> this week.`;
    }
    if (need > 1 && n < need) return `Shot ${n} of ${need}: rolled <b>${r.value}</b>. Press <b>Continue</b> for the next scoring roll.`;
    return `Rolled <b>${r.value}</b> — finishing score…`;
  }

  function canHumanAct() {
    if (G.state.phase === 'compete' && G.state.competeSub === 'roll') {
      return humanNeedingRoll() >= 0;
    }
    if (G.state.phase === 'compete' && G.state.competeSub === 'score') {
      return uiScoreRollSeat() >= 0 && !G.state.players[uiScoreRollSeat()]?.ai;
    }
    if (G.state.phase === 'compete' && G.state.competeSub === 'boutResult') {
      return uiBoutResultSeat() >= 0;
    }
    if (isPassAndPlay()) {
      const seat = activeSeat();
      return E.waitingOn(G.state).includes(seat);
    }
    return E.waitingOn(G.state).includes(humanSeat());
  }

  function playKind() {
    if (G?.mode === 'online') return 'online';
    return isPassAndPlay() ? 'local' : 'ai';
  }

  function confetti() {
    const box = document.createElement('div');
    box.className = 'confetti';
    const bits = ['🏆', '🏈', '🏀', '⚽', '📣', '✨', '🥇'];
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
    if (document.querySelector('.vc-finals-reveal')) return;
    showGameOver(instant);
  }

  const VC_SCORE_ROWS = [
    ['🏆 Wins', 'wins'],
    ['📉 Losses', 'losses'],
    ['🤝 Ties', 'ties'],
  ];

  function showGameOver(instant) {
    const ranked = G.state.result?.ranked || E.rankBySeasonRecord(G.state.players);
    const n = ranked.length;
    const tie = n > 1 && ranked[1].wins === ranked[0].wins && ranked[1].losses === ranked[0].losses
      && ranked[1].ties === ranked[0].ties;
    const champSeat = tie ? -1 : ranked[0].seat;
    const kind = playKind();
    let head;
    if (tie) head = '🤝 Tie for the Varsity Cup!';
    else if (kind === 'ai' && ranked[0].seat === humanSeat()) head = '🏆 You win the Varsity Cup!';
    else head = `🏆 ${esc(ranked[0].name)} wins the cup!`;
    const rec = (r) => `${r.wins}–${r.losses}–${r.ties || 0}`;
    const margin = n > 1 ? ranked[0].wins - ranked[1].wins : 0;
    const sub = tie
      ? 'Same season record — what a rivalry.'
      : margin === 0 ? 'Same wins — fewer losses, then fewer ties, takes the cup.'
        : margin === 1 ? 'By one win in the standings!' : `${rec(ranked[0])} beats the field.`;
    const lead = (k, idx) => {
      const vals = ranked.map((r) => r[k] || 0);
      const best = k === 'losses' ? Math.min(...vals) : Math.max(...vals);
      const pick = k === 'losses' ? (v) => v === best : (v) => v === best;
      return pick(vals[idx]) && vals.filter(pick).length === 1;
    };
    const side = (r) => {
      const seat = r.seat;
      const pc = G.state.players[seat]?.color || E.SCHOOL_COLORS[seat];
      return `<div class="hr-side" style="--pc:${pc}"><span class="hr-crown">👑</span><span class="hr-sign hr-sign-img">${schoolImg(seat, 'school-crest hr-crest')}</span><b class="hr-name">${esc(r.name)}</b><span class="hr-total">?</span><small class="hr-place">Season record</small></div>`;
    };
    document.querySelectorAll('.vc-finals-reveal').forEach((x) => x.remove());
    const el = document.createElement('div');
    el.className = 'vc-finals-reveal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Final standings');
    el.innerHTML = `<div class="hr-rays"></div><div class="hr-stage">
        <div class="hr-title">🏟️ Varsity Cup</div>
        <div class="hr-shops n${n}">${ranked.map((r) => side(r)).join('')}</div>
        <div class="hr-verdict" aria-live="polite"></div>
        <div class="hr-sub"></div>
        <div class="hr-rows" style="--n:${n}"></div>
        <div class="hr-actions"><button class="btn" data-rv="close">📋 See standings</button>
        <button class="btn" data-rv="again">🏈 New season</button>
        <a class="btn ghost" href="/"><img class="gh-dice" src="/img/board-games-favicon-48.png?v=10" alt=""> Game lobby</a></div>
      </div><button class="hr-skip" type="button" data-rv="skip">Skip ▸</button>`;
    document.body.appendChild(el);
    const timers = [];
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    const sides = [...el.querySelectorAll('.hr-side')];
    let announced = false;
    let decided = false;
    const announce = () => {
      if (announced) return;
      announced = true;
      el.classList.remove('suspense');
      el.classList.add('announced');
      sides.forEach((x, i) => {
        const seat = ranked[i].seat;
        x.classList.add(tie ? 'tie' : seat === champSeat ? 'win' : 'lose');
      });
      el.querySelector('.hr-verdict').innerHTML = `<div class="hr-head">${head}</div>`;
      el.querySelectorAll('.hr-total').forEach((t, i) => (t.textContent = rec(ranked[i])));
      el.querySelectorAll('.hr-place').forEach((t, i) => {
        const ord = ['1st', '2nd', '3rd', '4th'][i] || `${i + 1}th`;
        t.textContent = `${ord} in the cup`;
      });
      el.querySelector('.hr-sub').textContent = sub;
      el.querySelector('.hr-rows').innerHTML = VC_SCORE_ROWS.map(([label, k]) =>
        `<div class="hr-row"><small>${label}</small>${ranked.map((r, i) =>
          `<span class="${lead(k, i) ? 'lead' : ''}" style="--pc:${G.state.players[r.seat]?.color || E.SCHOOL_COLORS[r.seat]}">${r[k]}</span>`).join('')}</div>`).join('');
      const happy = tie || kind !== 'ai' || ranked[0].seat === humanSeat();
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
      el.querySelector('.hr-verdict').innerHTML = '<div class="hr-drum">And the cup goes to<i>.</i><i>.</i><i>.</i></div>';
    });
    at(3500, announce);
    VC_SCORE_ROWS.forEach((_, i) => at(5200 + i * 500, () => el.querySelectorAll('.hr-row')[i]?.classList.add('in')));
    at(5200 + VC_SCORE_ROWS.length * 500 + 400, finish);
  }

  function tick() {
    const prevOver = G.state?.phase === 'over';
    if (G.mode !== 'online') E.runComputers(G.state);
    if (G.mode !== 'sim') save();
    render();
    if (G.state.phase === 'over') maybeShowVictory(prevOver);
  }

  function buildUiAfterAction(week, step) {
    buildUi = {
      week,
      step,
      stash: new Set(),
      discard: new Set(),
      drawPicks: [],
      choosingDraws: false,
      drawCount: 0,
    };
  }

  function act(a, seat) {
  if (G.mode === 'online') {
    if (G.status !== 'active') return;
    const wait = E.waitingOn(G.state);
    if (!wait.includes(G.me)) {
      toast('Not your turn.');
      return;
    }
    Online.send(a);
    playUi = { main: null, gear: null };
    return;
  }
    const who = seat != null ? seat : uiSeat();
    const r = E.apply(G.state, who, a);
    if (!r.ok) { toast(esc(r.error || 'Not allowed.')); return; }
    G.moved = true;
    const step = buildUi.step;
    const week = buildUi.week;
    if (G.state.phase === 'build' && a.t === 'discardDraw') {
      buildUiAfterAction(week, 'stash');
    } else if (G.state.phase === 'build' && a.t === 'stash') {
      if (G.state._buildLocks[who]) resetBuildUiWeek(G.state.week);
      else buildUiAfterAction(week, 'stash');
    } else if (G.state.phase === 'build' && a.t === 'reopenDiscard') {
      buildUiAfterAction(week, 'discard');
    } else if (G.state.phase === 'build' && a.t === 'reopenStash') {
      buildUiAfterAction(week, 'stash');
    } else if (a.t === 'confirmBuild') {
      resetBuildUiWeek(G.state.week);
    } else {
      buildUiAfterAction(week, step);
    }
    playUi = { main: null, gear: null };
    tick();
  }

  function standingsHtml() {
    const ranked = E.rankBySeasonRecord(G.state.players).map((r) => ({
      p: G.state.players[r.seat],
      seat: r.seat,
    }));
    return `<div class="standings">${ranked.map(({ p, seat }) =>
      `<div class="school-card" style="background:${p.color}">${schoolImg(seat)}<div><b>${esc(p.name)}</b><div class="pts">${E.recordLabel(p)} season</div><div class="pts muted-sm">${p.weekScore || 0} pts this week</div></div></div>`
    ).join('')}</div>`;
  }

  function calendarHtml() {
    const sportId = E.weekSport(G.state);
    return `<div class="calendar vc-cal">${G.state.calendar.map((w) => {
      const cls = w.week === G.state.week ? 'on' : w.week < G.state.week ? 'done' : '';
      const sp = E.SPORTS[w.sportId];
      const ico = sp ? sportIconHtml(w.sportId, 'sm') : '';
      return `<div class="week-pip ${cls}" title="${esc(sp?.name || '')}"><span class="wp-num">Wk ${w.week}</span><span class="wp-ico">${ico}</span></div>`;
    }).join('')}<div class="vc-now-sport">${sportLabelHtml(sportId)}</div></div>`;
  }

  function drawPickLabel(pick) {
    if (!pick || !pick.source) return '—';
    if (pick.source === 'deck') return 'Deck top';
    const c = G.state.market?.[pick.slot];
    const d = c ? Cards.cardDef(c.defId) : null;
    return d?.name ? esc(d.name) : `Market ${pick.slot + 1}`;
  }

  function marketDrawPicksHtml() {
    if (!buildUi.choosingDraws || !buildUi.drawCount) return '';
    const next = nextDrawPickIndex();
    const rows = buildUi.drawPicks.map((pick, idx) => {
      const cls = !pick?.source ? (idx === next ? ' next' : '') : ' done';
      return `<div class="vc-draw-pick-row${cls}"><span class="vc-draw-pick-lbl">Replacement ${idx + 1}</span><span class="vc-draw-pick-val">${drawPickLabel(pick)}</span></div>`;
    }).join('');
    const lead = next >= 0
      ? `<b>Replacement ${next + 1} of ${buildUi.drawCount}:</b> tap the <b>deck</b> or one of the <b>three market cards</b> (<span class="hint">?</span> still opens details).`
      : 'All replacements chosen — applying…';
    return `<div class="vc-draw-picks"><p class="vc-draw-picks-lead">${lead}</p>${rows}</div>`;
  }

  function marketHtml() {
    const choosing = buildUi.choosingDraws;
    const slots = (G.state.market || []).map((c, i) => {
      const picked = choosing && buildUi.drawPicks.some((p) => p && p.source === 'market' && p.slot === i);
      if (!c) return `<div class="vc-market-slot empty">Open slot</div>`;
      const slotCls = `vc-market-slot${picked ? ' picked' : ''}${choosing ? ' draw-choose' : ''}`;
      const slotTap = choosing
        ? ` data-draw-market-slot="${i}" role="button" tabindex="0" aria-label="Draw replacement from market card ${i + 1}"`
        : '';
      const cd = E.cardDef(c);
      const nm = cd ? cd.name : 'card';
      return `<div class="${slotCls}"${slotTap}>
        <div class="dcard-slot vc-market-card">
          <button type="button" class="dcard-info" data-card-info="${c.uid}" aria-label="Details for ${esc(nm)}">?</button>
          <div class="dcard-wrap view vc-market-view">${cardHtml(c, { noBtn: true, noInfo: true })}</div>
        </div>
        <small class="vc-slot-lbl">Market ${i + 1}${picked ? ' · chosen' : choosing ? ' · tap to draw' : ''}</small>
      </div>`;
    }).join('');
    const deckPick = choosing && buildUi.drawPicks.some((p) => p && p.source === 'deck');
    const deckCls = `deck-back${deckPick ? ' picked' : ''}${choosing ? ' deck-pick-btn' : ''}`;
  const deckInner = `<span class="deck-lbl">Deck</span><small>${G.state.deck.length} left</small>`;
  const deckEl = choosing
    ? `<button type="button" class="${deckCls}" data-draw-deck="1" style="--stack:${Math.min(6, G.state.deck.length)}" title="Tap to draw your next replacement from the deck top">${deckInner}</button>`
    : `<div class="${deckCls}" style="--stack:${Math.min(6, G.state.deck.length)}" title="${G.state.deck.length} cards in deck">${deckInner}</div>`;
    const deckSlot = `<div class="vc-market-slot vc-deck-slot">${deckEl}<small class="vc-slot-lbl">Draw pile</small></div>`;
    return `<div class="market vc-market-dino"><div class="vc-market-head"><div class="m-title">Build market</div><span class="hint vc-market-hint">? = full card details</span></div>
      <div class="vc-card-strip vc-m-row" role="group" aria-label="Deck and market cards">
        ${deckSlot}
        ${slots}
      </div>
      ${marketDrawPicksHtml()}
      <p class="hint">Recycle pile: ${G.state.discard.length} cards <span class="hint">(played athletes &amp; gear, plus build swaps)</span></p></div>`;
  }

  function renderBuild() {
    if (!isPassAndPlay() && G.state.phase === 'build') {
      for (let i = 0; i < 24 && G.state.phase === 'build'; i++) {
        const lockedBefore = G.state._buildLocks.slice();
        E.runComputers(G.state);
        if (G.state.phase !== 'build') break;
        if (G.state._buildLocks.every(Boolean)) break;
        if (lockedBefore.join() === G.state._buildLocks.join()) break;
      }
    }
    const seat = uiSeat();
    syncBuildStepFromEngine(seat);
    const p = G.state.players[seat];
    const locked = G.state._buildLocks[seat];
    const stashCap = E.buildStashCap(G.state, seat);
    const stashedNow = (p._buildStash || []).length;
    const stashLeft = E.buildStashRoom(G.state, seat);
    const step = buildUi.step;
    const hand = (p.hand || []).map((c) => {
      let heldRole = null;
      if (step === 'stash' && buildUi.stash.has(c.uid)) heldRole = 'stash';
      else if (step === 'discard' && buildUi.discard.has(c.uid)) heldRole = 'discard';
      return cardHtml(c, { selected: !!heldRole, heldRole });
    }).join('');
    const stashNote = p.stash && p.stash.length ? `<p class="hint">Carried from prior weeks: ${p.stash.length} in stash pile.</p>` : '';
    const discardDone = p._buildDiscardUsed;
    const stepsBar = `<ol class="vc-build-steps">
      <li class="${step === 'discard' ? 'on' : discardDone ? 'done' : ''}"><span>1</span> Discard</li>
      <li class="${step === 'stash' ? 'on' : stashedNow || locked ? 'done' : ''}"><span>2</span> Stash</li>
    </ol>`;
    if (locked) {
      const main = `<section class="vc-main-panel vc-status-panel"><p class="vc-status-msg">Hand ready — waiting for other schools…</p>${stashNote}</section>`;
      return `<div class="board-panel vc-build-board">
        <header class="vc-board-head"><h2 class="display">Build hand</h2><p class="vc-board-sub">${esc(p.name)}</p></header>
        ${vcPageGrid(main, vcSidebar(seat))}
      </div>`;
    }
    let stepCopy = '';
    let stepActions = '';
    if (buildUi.choosingDraws) {
      stepCopy = `<p class="vc-build-step-lead vc-build-choosing">Choose where each replacement comes from — deck or market — using the row below.</p>`;
    } else if (step === 'discard') {
      const discN = buildUi.discard.size;
      stepCopy = `<p class="vc-build-step-lead"><b>Step 1 — Discard (optional, 0–2).</b> Tap hand cards to mark discards, then press <b>Discard &amp; draw</b>. You will pick deck vs market for each replacement next.</p>`;
      stepActions = `<button type="button" class="btn" data-build="discard">${discN ? `Discard ${discN} &amp; draw` : 'Continue (discard 0)'}</button>`;
    } else if (step === 'stash') {
      const stashN = buildUi.stash.size;
      stepCopy = `<p class="vc-build-step-lead"><b>Step 2 — Stash (optional, 0–${stashLeft}).</b> Tap cards to stash (${stashCap} max per week), then continue. You'll pick deck vs market for replacements — then this week’s competition starts.</p>`;
      stepActions = `<button type="button" class="btn" data-build="stash">${stashN ? `Stash ${stashN} &amp; draw` : 'Continue without stashing'}</button>
        <button type="button" class="btn outline sm" data-build="back-discard">Back to discard step</button>`;
    }
    const main = `<section class="vc-main-panel">
      ${stepsBar}
      ${stepCopy}
      ${stashNote}
      ${marketHtml()}
      <div class="vc-hand-head"><h3>Your hand (${p.hand.length}/5)</h3><span class="hint">? = card details</span></div>
      <div class="card-grid vc-hand">${hand}</div>
      <div class="actions vc-build-actions">${buildUi.choosingDraws ? '<button type="button" class="btn outline" data-build="cancel-draws">Cancel draw choices</button>' : stepActions}</div>
    </section>`;
    return `<div class="board-panel vc-build-board">
      <header class="vc-board-head"><h2 class="display">Build hand</h2><p class="vc-board-sub">${esc(p.name)}</p></header>
      ${vcPageGrid(main, vcSidebar(seat))}
    </div>`;
  }

  function revealCardInst(defId, tag) {
    return { uid: `reveal-${tag}-${defId}`, defId };
  }

  function revealPlayCardsHtml(play) {
    if (!play || play.forfeited) return '<p class="hint">No card played</p>';
    const chunks = [];
    if (play.main) chunks.push(cardHtml(revealCardInst(play.main.defId, 'm'), { noBtn: true, noInfo: true }));
    if (play.gear) chunks.push(cardHtml(revealCardInst(play.gear.defId, 'g'), { noBtn: true, noInfo: true }));
    return chunks.length ? `<div class="vc-reveal-cards">${chunks.join('')}</div>` : '<p class="hint">No card played</p>';
  }

  function roundPointsEarned(bout, seat) {
    if (!bout || bout.skipped || bout.winSeat !== seat || !bout.scored) return 0;
    return bout.scored.add || 0;
  }

  function personalRoundRevealHtml(seat, rev) {
    const pl = G.state.players[seat];
    const bout = (rev.bouts || []).find((b) => b.a === seat || b.b === seat);
    let lead = '';
    let detail = '';
    if (!bout) {
      if (!E.inWeeklyMatchup(G.state, seat)) {
        lead = 'Bye this week — you sat out this round';
        detail = 'No contest and <b>+0</b> points this round. Cards stay in your hand.';
      } else {
        lead = 'No contest involving you this round';
        detail = '<b>+0</b> points this round.';
      }
    } else if (bout.skipped) {
      lead = 'You sat out — both schools passed';
      detail = '<b>+0</b> points scored this round.';
    } else {
      const play = seat === bout.a ? bout.playA : bout.playB;
      const satOut = !!(play && play.forfeited);
      const pts = roundPointsEarned(bout, seat);
      if (pts > 0) {
        lead = `You scored <b>+${pts}</b> this round`;
        detail = bout.scored && bout.scored.detail ? esc(bout.scored.detail) : '';
      } else if (satOut) {
        lead = 'You sat out this round';
        const opp = seat === bout.a ? bout.b : bout.a;
        const oppName = esc(G.state.players[opp].name.split(/\s+/)[0]);
        detail = `No card played — <b>+0</b> points this round.${bout.winSeat === opp ? ` ${oppName} could score from the contest.` : ''}`;
      } else {
        lead = 'You played — no scoring roll this round';
        detail = 'Rival had the higher contest total — <b>+0</b> points this round.';
      }
    }
    return `<section class="vc-personal-round" style="--school:${esc(pl.color || '#1f4d8c')}">
      <h3 class="vc-personal-round-h">Your round</h3>
      <p class="vc-personal-round-lead">${lead}</p>
      ${detail ? `<p class="vc-personal-round-detail">${detail}</p>` : ''}
      <p class="vc-personal-round-week muted-sm">Week total: <b>${pl.weekScore || 0}</b> pts · season ${E.recordLabel(pl)}</p>
    </section>`;
  }

  function renderRevealSide(seat, play, tot, bout, role) {
    const pl = G.state.players[seat];
    const satOut = !!(play && play.forfeited);
    const rolled = !bout.skipped && bout.winSeat === seat;
    const pts = roundPointsEarned(bout, seat);
    const sc = pl.color || '#1f4d8c';
    const scoreDetail = rolled && bout.scored && bout.scored.detail ? `<span class="vc-reveal-detail">${esc(bout.scored.detail)}</span>` : '';
    let ptsLine = '';
    if (bout.skipped || satOut) {
      ptsLine = satOut
        ? 'Sat out — <b>+0</b> points this round'
        : '<span class="muted-sm">Both sat out — <b>+0</b> points</span>';
    } else if (pts > 0) {
      ptsLine = `Scored <b>+${pts}</b> this round ${scoreDetail}`;
    } else {
      ptsLine = '<span class="muted-sm">+0 this round — no scoring roll</span>';
    }
    const totalLine = satOut || bout.skipped
      ? '<p class="vc-reveal-total muted-sm">No contest</p>'
      : `<p class="vc-reveal-total"><b>${tot.total}</b> contest total <span class="muted-sm">(${tot.str} + d6 ${tot.d6})</span></p>`;
    return `<div class="vc-reveal-side${pts > 0 ? ' won' : ''}" style="--school:${esc(sc)}">
      <p class="vc-reveal-school">${esc(pl.name)}</p>
      ${revealPlayCardsHtml(play)}
      ${totalLine}
      <p class="vc-reveal-pts">${ptsLine}</p>
    </div>`;
  }

  function renderRoundReveal() {
    const rev = G.state.lastRoundReveal;
    if (!rev) {
      return `<div class="board-panel"><p>No round data.</p><button type="button" class="btn" data-reveal="ack">Continue</button></div>`;
    }
    const viewSeat = isPassAndPlay() ? activeSeat() : humanSeat();
    const sportId = E.weekSport(G.state);
    const personal = personalRoundRevealHtml(viewSeat, rev);
    const bouts = (rev.bouts || []).map((bout) => {
      const sideA = renderRevealSide(bout.a, bout.playA, bout.totA, bout, 'a');
      const sideB = renderRevealSide(bout.b, bout.playB, bout.totB, bout, 'b');
      const na = esc(G.state.players[bout.a].name.split(/\s+/)[0]);
      const nb = esc(G.state.players[bout.b].name.split(/\s+/)[0]);
      let sub = 'both sat out';
      if (!bout.skipped && bout.winSeat != null) {
        sub = `${esc(G.state.players[bout.winSeat].name.split(/\s+/)[0])} rolls to score`;
      }
      return `<section class="vc-bout">
        <p class="vc-bout-head"><b>${na}</b> vs <b>${nb}</b> — ${sub}</p>
        <div class="vc-bout-grid">${sideA}<div class="vc-bout-vs">VS</div>${sideB}</div>
      </section>`;
    }).join('');
    const boutBlock = bouts || '<p class="hint">No head-to-head contests this round.</p>';
    const weekRows = G.state.players.map((pl) =>
      `<li><span style="color:${esc(pl.color)}">●</span> ${esc(pl.name.split(/\s+/)[0])}: <b>${pl.weekScore || 0}</b> pts · season ${E.recordLabel(pl)}</li>`
    ).join('');
    const pending = G.state._pendingEndWeek
      ? '<p class="hint">Last round of the week — continue for <b>final matchup scores</b> and who won the week.</p>'
      : '';
    const needAck = isPassAndPlay()
      ? E.waitingOn(G.state).length > 0
      : E.waitingOn(G.state).includes(humanSeat());
    const ackUi = needAck
      ? '<div class="actions"><button type="button" class="btn big" data-reveal="ack">Continue</button></div>'
      : '<p class="hint">Continuing…</p>';
    return `<div class="board-panel vc-round-reveal">
      <h2 class="display">Round ${rev.round + 1} — round results</h2>
      <p class="vc-compete-lead">${sportLabelHtml(sportId)} See what you scored this round, then full contest details below.</p>
      ${personal}
      ${boutBlock}
      <h3 class="vc-reveal-week-h">Week scoreboard</h3>
      <ul class="vc-reveal-week">${weekRows}</ul>
      ${pending}
      ${ackUi}
    </div>`;
  }

  function matchupOutcomeHtml(m) {
    if (m.winnerSeat >= 0) {
      const w = G.state.players[m.winnerSeat].name.split(/\s+/)[0];
      return `<b>${esc(w)}</b> wins the weekly matchup`;
    }
    return 'Tie — no weekly win or loss';
  }

  function renderWeekResult() {
    const rev = G.state.weekResultReveal;
    const seat = uiSeat();
    if (!rev) {
      return `<div class="board-panel"><p class="muted">Loading week results…</p></div>`;
    }
    const sport = sportLabelHtml(rev.sportId);
    const yours = rev.matchups.find((m) => m.a === seat || m.b === seat);
    let primary = '';
    if (yours) {
      primary = weeklyScoreboardPanel(
        yours.a,
        yours.b,
        yours.scoreA,
        yours.scoreB,
        seat,
        {
          title: 'Your weekly matchup',
          sportId: rev.sportId,
          final: true,
          showSeason: true,
          outcome: `<p class="vc-sb-outcome">${matchupOutcomeHtml(yours)}</p>`,
        },
      );
    } else {
      const me = rev.ranked.find((r) => r.seat === seat);
      const wk = me?.weekResult === 'W' ? 'Weekly win' : me?.weekResult === 'L' ? 'Weekly loss' : 'Bye week — no matchup';
      primary = `<section class="vc-scoreboard"><h3 class="vc-panel-title">Your week</h3>
        <p class="vc-sb-meta">${sport}</p>
        <p class="vc-sb-bye">Bye week — no opponent. Season record unchanged unless noted in standings.</p>
        <p class="vc-sb-outcome">${esc(wk)} · season ${me ? esc(me.seasonRecord) : ''}</p></section>`;
    }
    const otherMatchups = rev.matchups
      .filter((m) => m !== yours)
      .map((m) => weeklyScoreboardPanel(m.a, m.b, m.scoreA, m.scoreB, seat, {
        title: 'Other matchup',
        sportId: rev.sportId,
        final: true,
        showSeason: true,
        compact: true,
        outcome: `<p class="vc-sb-outcome">${matchupOutcomeHtml(m)}</p>`,
      }))
      .join('');
    const needAck = isPassAndPlay()
      ? E.waitingOn(G.state).length > 0
      : E.waitingOn(G.state).includes(humanSeat());
    const cta = rev.seasonFinale
      ? 'Continue to Varsity Cup results'
      : 'Continue to next week';
    const ackUi = needAck
      ? `<div class="actions"><button type="button" class="btn big" data-week-result="ack">${cta}</button></div>`
      : '<p class="hint">Continuing…</p>';
    return `<div class="board-panel vc-week-result-board">
      <h2 class="display">Week ${rev.week} — final scores</h2>
      <p class="vc-compete-lead">${sport} Weekly W/L is your points vs your one opponent this week.</p>
      <div class="vc-week-result-boards">${primary}${otherMatchups}</div>
      ${ackUi}
    </div>`;
  }

  function renderRollPhase() {
    const round = G.state.round || 0;
    const sportId = E.weekSport(G.state);
    const rollSeat = uiContestRollSeat();
    const status = G.state.players.map((pl, i) => {
      if (!pl._ready) return `<li>${esc(pl.name.split(/\s+/)[0])}: still choosing a card</li>`;
      if (E.needsD6Roll(G.state, i)) return `<li>${esc(pl.name.split(/\s+/)[0])}: waiting on d6 roll</li>`;
      return `<li>${esc(pl.name.split(/\s+/)[0])}: rolled ✓</li>`;
    }).join('');
    const rollUi = rollSeat >= 0 && !G.state.players[rollSeat].ai
      ? '<p class="hint">The dice roller is front and center — tap <b>Roll</b>, then <b>Continue</b>.</p>'
      : '<p class="hint">Waiting on contest rolls — opponent rolls play in the center pop-up.</p>';
    const seat = uiSeat();
    const panel = `<p class="vc-compete-lead">${sportLabelHtml(sportId)} Everyone who played a card rolls a d6 for this matchup.</p>
      <ul class="vc-roll-status">${status}</ul>
      ${rollUi}`;
    return `<div class="board-panel vc-compete-board vc-roll-phase">
      <h2 class="display">Round ${round + 1} — roll contest dice</h2>
      ${vcPageGrid(`<section class="vc-main-panel">${panel}</section>`, vcCompeteSidebar(seat))}
    </div>`;
  }

  function renderBoutResultPhase() {
    const rev = G.state.lastRoundReveal;
    const sportId = E.weekSport(G.state);
    const round = rev ? rev.round + 1 : (G.state.round || 0);
    const boutSeat = uiBoutResultSeat();
    const seat = boutSeat >= 0 ? boutSeat : uiSeat();
    const lead = boutSeat >= 0
      ? '<p class="hint">Your contest result banner will appear — tap <b>Continue</b> when ready.</p>'
      : '<p class="hint">Other schools are viewing contest totals…</p>';
    const panel = `<p class="vc-compete-lead">${sportLabelHtml(sportId)} Contest totals are in.</p>${lead}`;
    return `<div class="board-panel vc-compete-board vc-bout-result-phase">
      <h2 class="display">Round ${round} — contest totals</h2>
      ${vcPageGrid(`<section class="vc-main-panel">${panel}</section>`, vcCompeteSidebar(seat))}
    </div>`;
  }

  function renderScorePhase() {
    const rev = G.state.lastRoundReveal;
    const sportId = E.weekSport(G.state);
    const round = rev ? rev.round + 1 : (G.state.round || 0);
    const bouts = (rev && rev.bouts) || [];
    const rows = bouts.map((bout) => {
      if (!bout || bout.skipped || bout.winSeat == null) {
        const na = esc(G.state.players[bout?.a]?.name?.split(/\s+/)[0] || 'School');
        const nb = esc(G.state.players[bout?.b]?.name?.split(/\s+/)[0] || 'School');
        return `<li>${na} vs ${nb} — both sat out</li>`;
      }
      const pl = G.state.players[bout.winSeat];
      const roller = pl ? pl.name.split(/\s+/)[0] : '—';
      const done = !!bout.scored;
      const pending = E.needsScoreRoll(G.state, bout.winSeat);
      const rolls = (bout.scoreRolls || []).join(', ');
      return `<li><b>${esc(roller)}</b> rolls — ${done ? `+${bout.scored.add} (${esc(bout.scored.detail)})` : pending ? `rolling… (${rolls || 'd10'})` : '—'}</li>`;
    }).join('');
    const scoreSeat = uiScoreRollSeat();
    const lead = scoreSeat >= 0 && !G.state.players[scoreSeat].ai
      ? '<p class="hint">You have the higher contest total — the <b>scoring d10</b> roller will appear. Basketball uses four d10 rolls.</p>'
      : '<p class="hint">Schools with the higher total are rolling on the scoring chart in the center pop-up…</p>';
    const seat = scoreSeat >= 0 ? scoreSeat : uiSeat();
    const panel = `<p class="vc-compete-lead">${sportLabelHtml(sportId)} Roll on this sport's scoring table for weekly points.</p>
      <ul class="vc-roll-status">${rows || '<li>No matchups.</li>'}</ul>
      ${lead}`;
    return `<div class="board-panel vc-compete-board vc-score-phase">
      <h2 class="display">Round ${round} — score points</h2>
      ${vcPageGrid(`<section class="vc-main-panel">${panel}</section>`, vcCompeteSidebar(seat))}
    </div>`;
  }

  function renderCompetePlayPanel(seat, p, sportId, round) {
    const handEmpty = !(p.hand || []).length;
    const inMatch = E.inWeeklyMatchup(G.state, seat);
    const weeklyOpp = E.weekOpponent(G.state, seat);
    const handCount = (p.hand || []).length;
    if (!inMatch) {
      return `<section class="vc-main-panel vc-status-panel">
        <p class="vc-compete-lead">${sportLabelHtml(sportId)}</p>
        <p class="vc-status-msg">Bye week — no weekly opponent. Sit tight while other schools play their four-round matchups.</p>
        <p class="hint">Your hand is saved for next week’s matchup.</p>
      </section>`;
    }
    if (p._ready) {
      return `<section class="vc-main-panel vc-status-panel">
        <p class="vc-status-msg">Waiting for other schools to play…</p>
        <p class="hint">Check the matchup board on the right for weekly points.</p>
      </section>`;
    }
    if (handEmpty) {
      const msg = inMatch
        ? 'You have <b>no cards left</b> this week. Sit out — your rival takes the scoring roll by forfeit.'
        : 'You have <b>no cards left</b>. Sit out this round without playing.';
      return `<section class="vc-main-panel vc-status-panel">
        <p class="vc-compete-lead">${sportLabelHtml(sportId)}</p>
        <p class="vc-status-msg">${msg}</p>
        <div class="actions">
          <button type="button" class="btn" data-play="skip">Continue — sit out</button>
        </div>
      </section>`;
    }
    if (playUi.main) {
      const md = E.cardDef(p.hand.find((c) => c.uid === playUi.main));
      if (md && md.type === 'player' && !E.playerEligibleForSport(md, sportId)) playUi = { main: null, gear: null };
    }
    const hand = (p.hand || []).map((c) => {
      const mainSel = playUi.main === c.uid;
      const gearSel = playUi.gear === c.uid;
      return cardHtml(c, { selected: mainSel || gearSel });
    }).join('');
    const oppLabel = weeklyOpp >= 0
      ? esc(G.state.players[weeklyOpp].name.split(/\s+/)[0])
      : 'your rival';
    return `<section class="vc-main-panel">
      <p class="vc-compete-lead">${sportLabelHtml(sportId)} Weekly matchup vs <b>${oppLabel}</b> — round ${round + 1} of ${E.ROUNDS_PER_WEEK}. Pick one card to play.</p>
      <p class="hint vc-compete-hint">Gray athletes cannot play in this week’s gender sport. <b>?</b> opens details. Cards left after this play: <b>${handCount}</b>.</p>
      <div class="vc-hand-head"><h3>Play a card</h3><span class="hint">? opens details</span></div>
      <div class="card-grid vc-hand vc-hand-scroll">${hand}</div>
      <div class="actions vc-play-actions">
        <button type="button" class="btn" data-play="submit" ${!playUi.main ? 'disabled' : ''}>Play selected</button>
        <button type="button" class="btn outline" data-play="skip" title="Keep your hand for later rounds this week">Sit out (save cards)</button>
        <button type="button" class="btn outline sm" data-play="clear">Clear</button>
      </div>
    </section>`;
  }

  function renderCompete() {
    if (!isPassAndPlay()) E.runComputers(G.state);
    if (G.state.competeSub === 'weekResult') return renderWeekResult();
    if (G.state.competeSub === 'reveal') return renderRoundReveal();
    if (G.state.competeSub === 'boutResult') return renderBoutResultPhase();
    if (G.state.competeSub === 'score') return renderScorePhase();
    if (G.state.competeSub === 'roll') return renderRollPhase();
    const seat = uiSeat();
    const p = G.state.players[seat];
    const sportId = E.weekSport(G.state);
    const round = G.state.round || 0;
    const main = renderCompetePlayPanel(seat, p, sportId, round);
    const weeklyOpp = E.weekOpponent(G.state, seat);
    const oppSub = weeklyOpp >= 0
      ? ` vs ${G.state.players[weeklyOpp].name.split(/\s+/)[0]}`
      : '';
    return `<div class="board-panel vc-compete-board">
      <header class="vc-board-head">
        <h2 class="display">Round ${round + 1} <span class="vc-board-of">/ ${E.ROUNDS_PER_WEEK}</span></h2>
        <p class="vc-board-sub">${esc(p.name)}${oppSub ? ` · ${esc(oppSub.trim())}` : ''}</p>
      </header>
      ${vcPageGrid(main, vcCompeteSidebar(seat))}
    </div>`;
  }

  function renderOver() {
    if (G.state.phase === 'over' && !G.revealed && !document.querySelector('.vc-finals-reveal')) {
      return '<div class="vc-finals-wait"><p class="hint muted">Season complete…</p></div>';
    }
    const ranked = G.state.result.ranked;
    const humanIx = ranked.findIndex((r) => !G.state.players[r.seat]?.ai);
    const you = humanIx >= 0 ? ranked[humanIx] : null;
    const place = humanIx >= 0 ? humanIx + 1 : null;
    const placeOrd = place === 1 ? '1st' : place === 2 ? '2nd' : place === 3 ? '3rd' : place === 4 ? '4th' : '';
    const rec = (r) => `${r.wins}–${r.losses}–${r.ties || 0}`;
    const youLine = you
      ? `<p class="vc-finals-you">You finished <b>${placeOrd}</b> at <b>${rec(you)}</b>.</p>`
      : '';
    return `<div class="board-panel vc-finals-panel">
      <h2 class="display">Varsity Cup — final standings</h2>
      <p class="vc-finals-champ"><b>${esc(ranked[0].name)}</b> wins the cup at <b>${rec(ranked[0])}</b> (best season record).</p>
      ${youLine}
      <ol class="vc-finals-list">${ranked.map((r, i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '';
        return `<li><span class="vc-finals-rank">${medal || `${i + 1}.`}</span> ${esc(r.name)} — <b>${rec(r)}</b></li>`;
      }).join('')}</ol>
      <button type="button" class="btn ghost sm" data-act="finals-replay">🏆 See who won</button>
      <button type="button" class="btn big" data-act="again">New season</button>
    </div>`;
  }

  function render() {
    if (G?.mode === 'sim' && !isAdmin) {
      G = null;
      return showSetup();
    }
    if (!G) return showSetup();
    syncGameUrl();
    if (G.mode === 'sim') {
      const wait = E.waitingOn(G.state);
      G.view = wait[0] != null ? wait[0] : (G.view ?? 0);
    }
    if (E.healCompeteState) E.healCompeteState(G.state);
    applyStoredSchoolName(G.state);
    let body = '';
    if (G.state.phase === 'build') body = renderBuild();
    else if (G.state.phase === 'compete') {
      body = renderCompete();
      if (G.state.phase === 'over') body = renderOver();
    } else if (G.state.phase === 'over') body = renderOver();

    app.innerHTML = `${playTopbar()}<div class="vc-app">
      <div class="vc-dash">${standingsHtml()}${calendarHtml()}</div>
      ${body}
    </div>${cardModalHtml()}${seasonScoresModalHtml()}${seasonLogModalHtml()}`;

    const openModal = (uid) => {
      cardModalUid = uid;
      render();
    };

    app.querySelectorAll('[data-card-info]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        openModal(b.dataset.cardInfo);
      };
    });

    app.querySelectorAll('[data-close-modal]').forEach((b) => {
      b.onclick = () => {
        cardModalUid = null;
        render();
      };
    });

    app.querySelectorAll('[data-open-scores]').forEach((b) => {
      b.onclick = () => {
        seasonScoresOpen = true;
        render();
      };
    });
    app.querySelectorAll('[data-close-scores]').forEach((b) => {
      b.onclick = () => {
        seasonScoresOpen = false;
        render();
      };
    });

    app.querySelectorAll('[data-open-log]').forEach((b) => {
      b.onclick = () => {
        seasonLogOpen = true;
        render();
      };
    });
    app.querySelectorAll('[data-close-log]').forEach((b) => {
      b.onclick = () => {
        seasonLogOpen = false;
        render();
      };
    });

    app.querySelectorAll('[data-card]').forEach((b) => {
      b.onclick = (ev) => {
        if (ev.target.closest('[data-card-info]')) return;
        if (!canHumanAct()) return;
        const uid = b.dataset.card;
        const seat = uiSeat();
        const p = G.state.players[seat];
        const card = p.hand.find((c) => c.uid === uid);
        const d = E.cardDef(card);
        if (G.state.phase === 'build') {
          ensureBuildUiWeek();
          if (buildUi.choosingDraws) {
            toast('Finish choosing deck vs market for each replacement, or cancel.');
            return;
          }
          if (buildUi.step === 'stash') {
            if (buildUi.stash.has(uid)) buildUi.stash.delete(uid);
            else {
              const room = E.buildStashRoom(G.state, seat) - buildUi.stash.size;
              if (room > 0) buildUi.stash.add(uid);
              else toast(`You can stash at most ${E.buildStashCap(G.state, seat)} per week.`);
            }
          } else if (buildUi.step === 'discard') {
            if (buildUi.discard.has(uid)) buildUi.discard.delete(uid);
            else if (buildUi.discard.size < 2) buildUi.discard.add(uid);
            else toast('Select at most 2 cards to discard.');
          } else {
            openModal(uid);
          }
          render();
          return;
        }
        if (G.state.phase === 'compete') {
          if (G.state.competeSub === 'reveal') return;
          if (!d) return;
          if (d.type === 'player' && !playerWeekEligible(d)) {
            toast(d.gender === 'g' ? 'Girls athletes cannot play in boys sports this week.' : 'Boys athletes cannot play in girls sports this week.');
            return;
          }
          if (d.type === 'gear') {
            playUi.gear = playUi.gear === uid ? null : uid;
          } else if (d.type === 'player' || d.type === 'coach') {
            playUi.main = playUi.main === uid ? null : uid;
            if (d.type !== 'player') playUi.gear = null;
          }
          render();
        }
      };
    });

    const stashBtn = app.querySelector('[data-build="stash"]');
    if (stashBtn) stashBtn.onclick = () => {
      if (!canHumanAct()) return;
      const uids = [...buildUi.stash];
      if (!uids.length) {
        act({ t: 'stash', uids: [] });
        return;
      }
      beginDrawChoice(uids.length);
      render();
    };
    app.querySelectorAll('[data-build="back-discard"]').forEach((b) => {
      b.onclick = () => act({ t: 'reopenDiscard' });
    });
    const discBtn = app.querySelector('[data-build="discard"]');
    if (discBtn) discBtn.onclick = () => {
      if (!canHumanAct()) return;
      const n = buildUi.discard.size;
      if (n > 2) { toast('Select at most 2 cards to discard.'); return; }
      if (!n) {
        act({ t: 'discardDraw', discardUids: [], draws: [] });
        return;
      }
      beginDrawChoice(n);
      render();
    };

    const cancelDrawBtn = app.querySelector('[data-build="cancel-draws"]');
    if (cancelDrawBtn) cancelDrawBtn.onclick = () => {
      cancelDrawChoice();
      render();
    };

    const deckPickBtn = app.querySelector('[data-draw-deck]');
    if (deckPickBtn) deckPickBtn.onclick = () => {
      if (!canHumanAct() || G.state.phase !== 'build' || !buildUi.choosingDraws) return;
      assignDrawPick('deck');
    };

    app.querySelectorAll('[data-draw-market-slot]').forEach((el) => {
      const pickFromSlot = (ev) => {
        if (ev?.target?.closest?.('[data-card-info]')) return;
        if (!canHumanAct() || G.state.phase !== 'build' || !buildUi.choosingDraws) return;
        const slot = Number(el.dataset.drawMarketSlot);
        if (!Number.isFinite(slot)) return;
        assignDrawPick('market', slot);
      };
      el.onclick = pickFromSlot;
      el.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          pickFromSlot(ev);
        }
      };
    });
    const playSubmit = app.querySelector('[data-play="submit"]');
    if (playSubmit) playSubmit.onclick = () => {
      if (!playUi.main) return;
      const mainCard = G.state.players[uiSeat()].hand.find((c) => c.uid === playUi.main);
      const mainD = E.cardDef(mainCard);
      if (mainD && mainD.type === 'player' && !E.playerEligibleForSport(mainD, E.weekSport(G.state))) {
        toast('That athlete cannot play this week\'s sport.');
        return;
      }
      const a = { t: 'play', mainUid: playUi.main };
      if (mainD && mainD.type === 'player' && playUi.gear) a.gearUid = playUi.gear;
      act(a);
    };
    const playClear = app.querySelector('[data-play="clear"]');
    if (playClear) playClear.onclick = () => { playUi = { main: null, gear: null }; render(); };
    const playSkip = app.querySelector('[data-play="skip"]');
    if (playSkip) playSkip.onclick = () => {
      if (!canHumanAct()) return;
      act({ t: 'skipPlay' });
    };

    if (G.state.phase === 'compete' && G.state.competeSub !== 'weekResult') queueDicePrompt();

    const weekResultAck = app.querySelector('[data-week-result="ack"]');
    if (weekResultAck) {
      weekResultAck.onclick = () => {
        if (isPassAndPlay()) {
          while (E.waitingOn(G.state).length) {
            const who = E.waitingOn(G.state)[0];
            const r = E.apply(G.state, who, { t: 'ackWeekResult' });
            if (!r.ok) break;
          }
        } else {
          const hs = humanSeat();
          if (E.waitingOn(G.state).includes(hs)) E.apply(G.state, hs, { t: 'ackWeekResult' });
        }
        G.moved = true;
        tick();
      };
    } else if (G.state.phase === 'compete' && G.state.competeSub === 'weekResult' && !E.waitingOn(G.state).length) {
      tick();
    }

    const revealAck = app.querySelector('[data-reveal="ack"]');
    if (revealAck) {
      revealAck.onclick = () => {
        if (isPassAndPlay()) {
          while (E.waitingOn(G.state).length) {
            const who = E.waitingOn(G.state)[0];
            const r = E.apply(G.state, who, { t: 'ackReveal' });
            if (!r.ok) break;
          }
        } else {
          const hs = humanSeat();
          if (E.waitingOn(G.state).includes(hs)) E.apply(G.state, hs, { t: 'ackReveal' });
        }
        G.moved = true;
        tick();
      };
    } else if (G.state.phase === 'compete' && G.state.competeSub === 'reveal' && !E.waitingOn(G.state).length) {
      tick();
    }

    const home = app.querySelector('[data-act="home"]');
    if (home) {
      home.onclick = async () => {
        if (G.mode === 'sim') {
          stopSim();
          return;
        }
        if (await askLeaveSetup()) showSetup();
      };
    }
    const again = app.querySelector('[data-act="again"]');
    if (again) again.onclick = () => showSetup();
    const finalsReplay = app.querySelector('[data-act="finals-replay"]');
    if (finalsReplay) finalsReplay.onclick = () => showGameOver(true);
  }

  /** Each local game has its own ?local=id URL so refresh reopens this season. */
  function syncGameUrl() {
    if (!history.replaceState) return;
    if (G?.mode === 'sim') {
      if (new URLSearchParams(location.search).has('local')) {
        history.replaceState(null, '', location.pathname);
      }
      return;
    }
    if (G && G.gid && G.state && G.state.phase !== 'over') {
      const q = `?local=${encodeURIComponent(G.gid)}`;
      if (location.search !== q) history.replaceState(null, '', location.pathname + q);
      return;
    }
    if (new URLSearchParams(location.search).has('local')) {
      history.replaceState(null, '', location.pathname);
    }
  }

  function startFrom(data) {
    if (data.mode === 'sim' && !isAdmin) {
      toast('Computer vs computer is admin only.');
      showSetup();
      return;
    }
    const sim = data.mode === 'sim';
    G = {
      mode: sim ? 'sim' : 'local',
      gid: sim ? null : (data.gid || newId()),
      state: data.state,
      moved: sim ? false : data.moved !== false,
      speed: sim ? (data.speed || 'fast') : undefined,
      view: sim ? (data.view ?? 0) : undefined,
    };
    if (E.migrateState) E.migrateState(G.state);
    if (!sim) save();
    syncGameUrl();
    tick();
  }

  let simOverlayEl = null;

  function closeSimModal() {
    if (simOverlayEl) {
      simOverlayEl.remove();
      simOverlayEl = null;
    }
  }

  function openSimSetup() {
    if (!isAdmin) return;
    const sim = Object.assign({ schools: 4, speed: 'fast' }, simPrefs());
    const speeds = Object.fromEntries(Object.keys(SIM_SPEEDS).map((k) => [k, SIM_SPEEDS[k].name]));
    const seg = (k, opts) => `<div class="seg" data-k="${k}">${Object.keys(opts).map((v) => `<button type="button" data-v="${v}" class="${String(sim[k]) === String(v) ? 'on' : ''}">${opts[v]}</button>`).join('')}</div>`;
    closeSimModal();
    simOverlayEl = document.createElement('div');
    simOverlayEl.className = 'vc-sim-dialog';
    simOverlayEl.innerHTML = `<button type="button" class="vc-sim-dialog-back" aria-label="Close"></button>
      <div class="vc-sim-dialog-panel setup-card gh-card panel" role="dialog" aria-modal="true" aria-labelledby="vc-sim-title">
        <h2 id="vc-sim-title">🧪 Computer vs computer</h2>
        <p class="muted">Admin only. Schools play a full card season while you watch. Nothing is saved or added to game history.</p>
        <div class="field vc-setup-size">
          <span class="label">Schools in the season</span>
          <p class="field-hint muted">2 or 4 computer schools only.</p>
          ${seg('schools', { 2: '2 schools', 4: '4 schools' })}
        </div>
        <div class="field">
          <span class="label">Speed</span>
          ${seg('speed', speeds)}
          <p class="muted field-hint">Turbo runs instantly; Fast and Watch step through rounds at normal pace.</p>
        </div>
        <div class="vc-sim-dialog-actions">
          <button type="button" class="btn big" id="vc-sim-go">▶ Start</button>
          <button type="button" class="btn ghost" id="vc-sim-x">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(simOverlayEl);
    const panel = simOverlayEl.querySelector('.vc-sim-dialog-panel');
    simOverlayEl.querySelector('.vc-sim-dialog-back').onclick = () => closeSimModal();
    panel.addEventListener('click', (e) => e.stopPropagation());
    simOverlayEl.addEventListener('click', (e) => {
      if (e.target === simOverlayEl || e.target.classList.contains('vc-sim-dialog-back')) closeSimModal();
    });
    panel.querySelector('#vc-sim-x').onclick = () => closeSimModal();
    panel.querySelector('#vc-sim-go').onclick = () => {
      if (!isAdmin) return;
      saveSimPrefs(sim);
      startSim(sim);
    };
    panel.querySelectorAll('.seg button').forEach((b) => {
      b.onclick = () => {
        const k = b.parentNode.dataset.k;
        if (k === 'schools') sim.schools = Number(b.dataset.v);
        else if (k === 'speed') sim.speed = b.dataset.v;
        [...b.parentNode.children].forEach((x) => x.classList.toggle('on', x === b));
      };
    });
  }

  function startSim(sim) {
    if (!isAdmin) return;
    closeSimModal();
    const n = normalizeLeagueSize(sim.schools);
    const players = [];
    for (let i = 0; i < n; i++) {
      players.push({ name: E.SCHOOL_NAMES[i] || `School ${i + 1}`, ai: true });
    }
    startFrom({
      mode: 'sim',
      state: E.newGame({ players }),
      speed: sim.speed || 'fast',
      view: 0,
    });
  }

  function stopSim() {
    closeSimModal();
    document.querySelectorAll('.vc-finals-reveal').forEach((x) => x.remove());
    G = null;
    syncGameUrl();
    showSetup();
  }

  function setupModeClass() {
    const m = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    return m === 'local' ? ' is-local' : m === 'online' ? ' is-online' : '';
  }

  function leagueSizeSeg(id, val, labels) {
    const cur = normalizeLeagueSize(val);
    const btns = LEAGUE_SIZES.map((n) => {
      const text = labels[n] || String(n);
      return `<button type="button" class="${cur === n ? 'on' : ''}" data-${id}="${n}">${text}</button>`;
    }).join('');
    return `<div class="seg vc-league-size-seg" role="radiogroup">${btns}</div>`;
  }

  function schoolNameForSeat(i) {
    const raw = String((setup.seats[i] && setup.seats[i].name) || '').trim();
    return (raw || E.SCHOOL_NAMES[i] || `School ${i + 1}`).slice(0, 22);
  }

  function syncSetupNamesFromDom() {
    if (!app) return;
    app.querySelectorAll('[data-name]').forEach((inp) => {
      const i = Number(inp.dataset.name);
      if (!Number.isFinite(i) || i < 0 || i > 3) return;
      setup.seats[i].name = inp.value.slice(0, 22);
    });
  }

  function buildPlayersFromSetup() {
    syncSetupNamesFromDom();
    setup.schoolCount = normalizeLeagueSize(setup.schoolCount);
    setup.playerCount = normalizeLeagueSize(setup.playerCount);
    const count = setup.mode === 'local' ? setup.playerCount : setup.schoolCount;
    const n = normalizeLeagueSize(count);
    const players = [];
    for (let i = 0; i < n; i++) {
      const human = setup.mode === 'local' || (setup.mode === 'ai' && i === 0);
      players.push({ name: schoolNameForSeat(i), ai: !human });
    }
    persistSchoolName(schoolNameForSeat(0));
    return players;
  }

  function startGame() {
    if (setup.mode === 'online') return;
    G = { mode: 'local', gid: newId(), state: E.newGame({ players: buildPlayersFromSetup() }), moved: false };
    tick();
  }

  function showSetup() {
    G = null;
    syncGameUrl();
    setup.schoolCount = normalizeLeagueSize(setup.schoolCount);
    setup.playerCount = normalizeLeagueSize(setup.playerCount);
    const saved = loadSave();
    const mode = ['ai', 'local', 'online'].includes(setup.mode) ? setup.mode : 'ai';
    const localRows = setup.playerCount;
    const seatRows = (max) => setup.seats.slice(0, max).map((s, i) =>
      `<div class="seat-row" style="--rc:${E.SCHOOL_COLORS[i]}">${schoolImg(i, 'school-crest seat-crest')}
        <div class="seat-meta"><span class="label">Player ${i + 1} — school name</span></div>
        <input type="text" maxlength="22" data-name="${i}" value="${esc(s.name)}" placeholder="${esc(E.SCHOOL_NAMES[i])}" autocomplete="organization"></div>`
    ).join('');

    app.innerHTML = `<div class="setup gh${setupModeClass()}">${heroHtml(true)}
      <div class="setup-card gh-card panel">
        <h2>New card season</h2>
        ${saved ? `<div class="gh-resume"><p><b>Continue</b> week ${saved.state.week}</p><button class="btn" id="resume">Resume</button></div>` : ''}
        <div class="field solo-school-name offline-only">
          <span class="label">Name your school</span>
          <div class="seat-row vc-school-pick" style="--rc:${E.SCHOOL_COLORS[0]}">${schoolImg(0, 'school-crest seat-crest')}
            <input type="text" maxlength="22" data-name="0" value="${esc(setup.seats[0].name)}" placeholder="e.g. Northridge High" autocomplete="organization" aria-label="Your school name">
          </div>
          <p class="muted">This name appears on the standings and build screen all season.</p>
        </div>
        <div class="gh-modes" id="mode">
          <button type="button" data-v="ai" class="gh-mode${mode === 'ai' ? ' on' : ''}"><span>🤖</span><b>Computer</b></button>
          <button type="button" data-v="local" class="gh-mode${mode === 'local' ? ' on' : ''}"><span>📱</span><b>Same device</b></button>
          <button type="button" data-v="online" class="gh-mode${mode === 'online' ? ' on' : ''}"><span>🌐</span><b>Online</b></button>
        </div>
        <div class="field ai-only vc-setup-size">
          <span class="label">Schools in the season</span>
          <p class="field-hint">Total schools competing — <b>you</b> plus computer rivals. Not “extra” CPUs on top of you.</p>
          ${leagueSizeSeg('school-count', setup.schoolCount, {
            2: '2 · you vs 1 CPU',
            4: '4 · you vs 3 CPUs',
          })}
        </div>
        <div class="field local-only vc-setup-size">
          <span class="label">Human players</span>
          <p class="field-hint">People on this device — <b>no computers</b>. Each player runs one school (2 or 4 only).</p>
          ${leagueSizeSeg('player-count', setup.playerCount, {
            2: '2 players',
            4: '4 players',
          })}
        </div>
        <div class="seats local-only">${seatRows(localRows)}</div>
        <div class="online-only field" id="online-box"></div>
        <button type="button" class="btn big offline-only" id="start">Deal in »</button>
        <div class="gh-links"><button type="button" class="btn ghost sm" data-game-rules-open="${GAME_ID}">📖 Rules</button>${isAdmin ? '<button type="button" class="btn ghost sm" id="sim">🧪 Computer vs computer</button>' : ''}<a class="btn ghost sm" href="/">Lobby</a></div>
      </div></div>`;

    app.querySelectorAll('#mode [data-v]').forEach((b) => { b.onclick = () => { setup.mode = b.dataset.v; showSetup(); }; });
    app.querySelectorAll('[data-school-count]').forEach((b) => { b.onclick = () => { setup.schoolCount = Number(b.dataset.schoolCount); showSetup(); }; });
    app.querySelectorAll('[data-player-count]').forEach((b) => { b.onclick = () => { setup.playerCount = Number(b.dataset.playerCount); showSetup(); }; });
    app.querySelectorAll('[data-name]').forEach((inp) => {
      const on = () => {
        setup.seats[Number(inp.dataset.name)].name = inp.value.slice(0, 22);
        if (Number(inp.dataset.name) === 0) persistSchoolName(inp.value);
      };
      inp.oninput = on; inp.onchange = on;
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
  try { olPrefs = JSON.parse(read('varsity.olprefs') || '{}') || {}; } catch { olPrefs = {}; }
  const Online = window.BoardOnline ? window.BoardOnline.attach({
    apiPrefix: '/api/varsity',
    title: 'Varsity Cup',
    onlineKey: 'varsity.online',
    maxPlayers: 4,
    esc,
    toast: (m) => toast(m),
    sessionId: session,
    prefs: () => olPrefs,
    savePrefs: (p) => {
      olPrefs = p;
      try { localStorage.setItem('varsity.olprefs', JSON.stringify(p)); } catch { /* ignore */ }
    },
    blurb: 'Invite rivals for a full Varsity Cup card season (2 or 4 schools). Quick games use a 2-minute turn clock on your build and contest moves.',
    roundText: (g) => (g.round ? `week ${g.round}` : ''),
    getG: () => G,
    isMyTurn: () => !!G && G.mode === 'online' && G.status === 'active' && E.waitingOn(G.state).includes(G.me),
    showSetup: () => showSetup(),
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
      resetBuildUiWeek(G.state.week);
      tick();
      if (G.status === 'active' && G.gmode === 'quick') Online.tickClock();
    },
    applyView: (v) => {
      if (!G || G.mode !== 'online') return;
      Object.assign(G, { version: v.version, status: v.status, result: v.result, deadline: v.deadline || null });
      if (v.now) G.skew = v.now - Date.now();
      const prevOver = G.state?.phase === 'over';
      if (v.state) G.state = v.state;
      playUi = { main: null, gear: null };
      resetBuildUiWeek(G.state.week);
      render();
      if (G.state.phase === 'over') maybeShowVictory(prevOver);
      if (G.gmode === 'quick' && G.status === 'active') Online.tickClock();
    },
  }) : null;

  if (!Cards || !E) {
    gate('<p>Game failed to load — refresh the page.</p>');
    return;
  }

  function boot() {
    const params = new URLSearchParams(location.search);
    const gameId = params.get('game');
    if (gameId && Online) {
      showSetup();
      Online.openOnline(gameId);
      return;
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
            toast('That game could not be found — it may have finished or been removed.');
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
  boot();
})();