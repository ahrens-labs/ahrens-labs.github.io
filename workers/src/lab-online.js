import { trackTurns, nextReminderAt, remindersDue, sendDueReminders } from './game-reminders.js';
// Shared online multiplayer for Atlantis Expedition, Cauldron Lane, Hero League and The Masquerade Court.
// LabGame (one Durable Object per game) owns state and runs legal/apply from the browser engines. Games with more
// than two seats can mix invited players and computer players; the computer seats move on the server.
// LabLobby (one per user) holds small summaries so the board-games shelf is a single read.
import Atlantis from '../../js/atlantis-engine.js';
import Cauldron from '../../js/cauldron-engine.js';
import Heroes from '../../js/heroes-engine.js';
import Masquerade from '../../js/masquerade-engine.js';
import Whiteout from '../../js/whiteout-engine.js';
import '../../js/mythvale-factions.js';
import '../../js/mythvale-resources.js';
import '../../js/mythvale-cards.js';
import Mythvale from '../../js/mythvale-engine.js';
import '../../js/varsity-cards.js';
import Varsity from '../../js/varsity-engine.js';

// Quick challenges are for people who are both online now — expire fast so stale invites don't linger.
const PENDING_TTL_MS = { quick: 90 * 1000, long: 7 * 24 * 60 * 60 * 1000 };
const MODES = new Set(['quick', 'long']);
const QUICK_TURN_MS = 2 * 60 * 1000;
const QUICK_FIRST_TURN_MS = 5 * 60 * 1000;
const QUICK_MAX_MISSES = 3;
const MAX_PENDING_OUT = 5;
const MAX_OPEN_GAMES = 20;
const LOBBY_KEEP_FINISHED = 10;
const HISTORY_KEEP = 200;
const BOT_LEVELS = new Set(['easy', 'normal', 'hard', 'brutal']);
const MAX_BOT_STEPS = 400;
// A computer noble that wants to call "Unmask!" waits a moment, so a person can beat it to the call.
const BOT_CALL_MS = [1200, 4000];
// Computer moves are played instantly on the server, so each update also carries a snapshot after every move
// (the last few) and the page plays them back one at a time instead of jumping straight to the result.
const MAX_STEPS = 12;
const snapshot = (state, by) => ({ by, state: structuredClone(state) });
const isBot = (p) => !!(p && p.bot);

const GAMES = {
  atlantis: {
    key: 'atlantis',
    E: Atlantis,
    idPrefix: 'at',
    idRe: /^at[0-9a-f]{18}$/,
    page: 'atlantis',
    title: 'Atlantis Expedition',
    maxPlayers: 2,
    botNames: [],
    roundOf: (s) => (s ? s.tide : 0),
    logEntry: (s, text, who) => ({ t: s.tide, text, who }),
    rounds: () => Atlantis.TIDES,
    turnOf: (s) => (s && s.phase !== 'over' ? s.turn : null),
    offTurnOk: () => false,
    legalOk: (E, state, me, a) => {
      const why = E.legal(state, me, a);
      return why ? why : null;
    },
    afterApply: () => {},
    scoreTotal: (E, state, p) => E.score(state, p).total,
    historyCats: (E, state) => state.players.map((p) => E.score(state, p)),
    cleanAction: null,
    publicState: null,
  },
  cauldron: {
    key: 'cauldron',
    E: Cauldron,
    idPrefix: 'cl',
    idRe: /^cl[0-9a-f]{18}$/,
    page: 'cauldron',
    title: 'Cauldron Lane',
    maxPlayers: 4,
    botNames: ['The Red Cauldron', 'Blue Phial & Co.', 'Greenroot Remedy', 'Violet Moon'],
    roundOf: (s) => (s ? Cauldron.today(s) : 0),
    logEntry: (s, text, who) => ({ d: Cauldron.today(s), text, who }),
    rounds: () => Cauldron.DAYS,
    turnOf: (s) => (s && s.phase !== 'over' ? s.turn : null),
    offTurnOk: () => false,
    legalOk: (E, state, me, a) => E.legal(state, me, a) || null,
    afterApply: () => {},
    scoreTotal: (E, state, p) => E.score(state, p).total,
    historyCats: (E, state) => state.players.map((p) => E.score(state, p)),
    cleanAction: null,
    publicState: null,
  },
  heroes: {
    key: 'heroes',
    E: Heroes,
    idPrefix: 'he',
    idRe: /^he[0-9a-f]{18}$/,
    page: 'heroes',
    title: 'Hero League',
    maxPlayers: 5,
    botNames: ['Crimson League', 'Azure Guard', 'Emerald Watch', 'Violet Vanguard', 'Golden Legion'],
    // A computer league picks its secret identity as soon as it sits down (and its suits, if the hands are already down).
    botSetup: (E, state, pi, level) => {
      if (state.players[pi].idOffer) E.apply(state, pi, E.aiIdentity(state, pi, level));
      if (state.phase === 'suits' && !state.players[pi].suits) E.apply(state, pi, E.aiChoose(state, pi, level));
    },
    roundOf: (s) => (s ? s.turns : 0),
    logEntry: (s, text, who) => ({ n: s.turns, text, who }),
    rounds: () => Heroes.PLAZA_END,
    // When the hands go down, everyone holding Mimic, the Hero Signal or Penny Press chooses suits at the same time.
    turnOf: (s) => (s && s.phase !== 'over' ? (Heroes.waitingOn(s)[0] ?? null) : null),
    waitingOn: (s) => (s ? Heroes.waitingOn(s) : []),
    allAtOnce: (s) => !!(s && s.phase === 'suits'),
    offTurnOk: (a) => a && a.t === 'identity',
    legalOk: (E, state, me, a) => {
      if (a.t === 'suits') {
        if (state.phase !== 'suits') return 'There are no suits to choose right now.';
        try {
          E.checkSuits(state, me, a);
          return null;
        } catch (e) {
          return e.message || 'Illegal move.';
        }
      }
      if (a.t === 'identity') {
        try {
          const q = state.players[me];
          if (!q || !q.idOffer) return 'You already have a secret identity.';
          if (!q.idOffer.includes(a.id)) return 'That identity wasn’t dealt to you.';
          return null;
        } catch (e) {
          return e.message || 'Illegal move.';
        }
      }
      const moves = E.legal(state, me);
      return moves.some((m) => sameMove(m, a)) ? null : 'That isn’t a legal move right now.';
    },
    afterApply: () => {},
    scoreTotal: (E, state, p) => E.score(state, p).total,
    historyCats: (E, state) => state.players.map((p) => E.score(state, p)),
    cleanAction: null,
    publicState: null,
  },
  masquerade: {
    key: 'masquerade',
    E: Masquerade,
    idPrefix: 'mq',
    idRe: /^mq[0-9a-f]{18}$/,
    page: 'masquerade',
    title: 'The Masquerade Court',
    maxPlayers: 5,
    botNames: ['Contessa Rosa', 'Count Azzurro', 'Lady Verde', 'Baron Viola', 'Marchesa Oro'],
    roundOf: (s) => (s ? s.round : 0),
    logEntry: (s, text, who) => ({ r: s.round, text, who }),
    // While a claim is open everyone answers at once, so `turn` is just the first noble still deciding.
    turnOf: (s) => (s && s.phase !== 'over' ? (Masquerade.waitingOn(s)[0] ?? null) : null),
    waitingOn: (s) => (s ? Masquerade.waitingOn(s) : []),
    answering: (s) => !!(s && s.pending && s.pending.stage === 'challenge'),
    offTurnOk: () => false,
    legalOk: (E, state, me, a) => E.legal(state, me, a) || null,
    afterApply: () => {},
    scoreTotal: (E, state, p) => E.score(state, p).total,
    historyCats: (E, state) => state.players.map((p) => E.score(state, p)),
    cleanAction: null,
    publicState: null,
  },
};
GAMES.masquerade.cleanAction = cleanMasquerade;
GAMES.masquerade.publicState = publicMasquerade;

// Whiteout Station is cooperative: the crew wins or loses together. The four roles are shared out among the
// seats; computer seats play theirs. Everyone sends a signal at the same time, then the crew acts in role order.
const WO_PLACES = new Set(Object.keys(Whiteout.PLACES));
const WO_T = new Set(['signal', 'end', 'move', 'search', 'take', 'drop', 'install', 'analyze', 'refuel', 'repair', 'warm', 'treat', 'reroute', 'call']);
function cleanWhiteout(a) {
  if (!a || typeof a !== 'object' || !WO_T.has(a.t)) return null;
  const out = { t: a.t };
  const int = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : null);
  if (a.t === 'signal') {
    out.ci = int(a.ci, 4);
    if (out.ci == null) return null;
    if (a.none) out.none = true;
    else {
      if (!WO_PLACES.has(a.at) || !['go', 'avoid', 'check'].includes(a.kind)) return null;
      out.at = a.at;
      out.kind = a.kind;
    }
    return out;
  }
  if (a.t === 'move') {
    if (!WO_PLACES.has(a.to)) return null;
    out.to = a.to;
  }
  if (a.t === 'take') {
    if (!['sample', 'fuel', 'ground', 'crew'].includes(a.what)) return null;
    out.what = a.what;
    if (a.what === 'sample') {
      if (!/^s\d{1,2}$/.test(String(a.id))) return null;
      out.id = String(a.id);
    }
    if (a.what === 'ground') {
      out.k = int(a.k, 40);
      if (out.k == null) return null;
    }
    if (a.what === 'crew') {
      out.i = int(a.i, 4);
      if (out.i == null) return null;
    }
  }
  if (a.t === 'warm' || a.t === 'treat') {
    out.i = int(a.i, 4);
    if (out.i == null) return null;
  }
  return out;
}
const woSame = (a, b) => ['t', 'to', 'what', 'id', 'k', 'i', 'at', 'kind', 'none', 'ci'].every((k) => (a[k] ?? null) === (b[k] ?? null));
GAMES.whiteout = {
  key: 'whiteout',
  E: Whiteout,
  coop: true,
  idPrefix: 'wo',
  idRe: /^wo[0-9a-f]{18}$/,
  page: 'whiteout',
  title: 'Whiteout Station',
  maxPlayers: 4,
  botNames: ['Computer crew A', 'Computer crew B', 'Computer crew C'],
  cleanOpts: (o) => (o && Whiteout.DIFF[o.diff] ? { diff: o.diff } : { diff: 'standard' }),
  roundOf: (s) => (s ? s.round : 0),
  logEntry: (s, text, who) => ({ n: s.round, text, who }),
  rounds: () => 10,
  turnOf: (s) => (s && s.phase !== 'over' ? (Whiteout.waitingOn(s)[0] ?? null) : null),
  waitingOn: (s) => (s ? Whiteout.waitingOn(s) : []),
  allAtOnce: (s) => !!(s && s.phase === 'signal'),
  offTurnOk: () => false,
  legalOk: (E, state, me, a) => (E.legal(state, me).some((o) => woSame(o, a)) ? null : 'That isn’t possible right now.'),
  afterApply: () => {},
  // Team progress: radio parts installed plus samples verified.
  scoreTotal: (E, state) => state.installed + state.verified,
  historyCats: (E, state) => state.players.map(() => ({ total: state.installed + state.verified, rescued: state.result && state.result.win ? 1 : 0 })),
  cleanAction: cleanWhiteout,
  publicState: (state, me) => Whiteout.publicState(state, me),
};

const MV_FACTIONS = new Set(['dragon', 'unicorn', 'elf', 'goblin', 'fairy', 'griffin', 'kraken', 'phoenix', 'sphinx', 'troll']);
const MV_PUBLIC_FACTIONS = new Set(['dragon', 'unicorn', 'elf', 'goblin']);
const AHRENS_GAMES_ADMIN_EMAIL = 'calebahrens2011@gmail.com';

function isAhrensGamesAdmin(profile) {
  const email = normalizeEmail(profile?.email || '');
  return !!email && email === AHRENS_GAMES_ADMIN_EMAIL;
}

function mythvaleFactionAllowSet(profile) {
  return isAhrensGamesAdmin(profile) ? MV_FACTIONS : MV_PUBLIC_FACTIONS;
}

function cleanMythvaleOpts(o, profile) {
  const allow = mythvaleFactionAllowSet(profile);
  const factionPool = [...allow];
  if (!o || !Array.isArray(o.factions)) return { factionPool };
  const factions = [];
  const seen = new Set();
  o.factions.slice(0, 4).forEach((f) => {
    const id = String(f || '');
    if (!allow.has(id) || seen.has(id)) return;
    seen.add(id);
    factions.push(id);
  });
  const out = { factionPool };
  if (factions.length) out.factions = factions;
  return out;
}
const MV_T = new Set([
  'endTurn', 'muster', 'march', 'build', 'bless_grove', 'sparkle', 'tentacle', 'kindle', 'flame_sweep', 'smash',
  'gleam_rush', 'riddle_payout', 'soar', 'pixie_lift', 'undertow', 'glamour_swap', 'mob_shift', 'raid', 'prophesy',
  'bulwark', 'gather_wood', 'gather_stone', 'gather_gold', 'crown_herald', 'playCard', 'arrow_shot',
]);
function cleanMythvale(a) {
  if (!a || typeof a !== 'object' || !MV_T.has(a.t)) return null;
  const out = { t: a.t };
  const tid = (v) => (Number.isInteger(v) && v >= 0 && v < 200 ? v : null);
  const dir = (v) => (Number.isInteger(v) && v >= 0 && v < 6 ? v : null);
  if (a.t === 'endTurn' || a.t === 'prophesy' || a.t === 'riddle_payout') return out;
  if (a.t === 'playCard') {
    if (!isStr(a.cardId, 48)) return null;
    out.cardId = a.cardId;
    const f = tid(a.fromId);
    const to = tid(a.toId);
    const tile = tid(a.tileId);
    const swap = tid(a.swapA);
    if (f != null) out.fromId = f;
    if (to != null) out.toId = to;
    if (tile != null) out.tileId = tile;
    if (swap != null) out.swapA = swap;
    return out;
  }
  if (a.t === 'march' || a.t === 'smash' || a.t === 'soar' || a.t === 'gleam_rush' || a.t === 'pixie_lift' || a.t === 'undertow' || a.t === 'arrow_shot') {
    out.fromId = tid(a.fromId);
    out.toId = tid(a.toId);
    if (out.fromId == null || out.toId == null) return null;
    return out;
  }
  if (a.t === 'mob_shift') {
    out.tileId = tid(a.tileId);
    out.dir = dir(a.dir);
    if (out.tileId == null || out.dir == null) return null;
    return out;
  }
  if (a.t === 'glamour_swap') {
    out.tileId = tid(a.tileId);
    const swap = tid(a.swapA);
    if (out.tileId == null) return null;
    if (swap != null) out.swapA = swap;
    return out;
  }
  out.tileId = tid(a.tileId);
  if (out.tileId == null) return null;
  return out;
}

GAMES.mythvale = {
  key: 'mythvale',
  E: Mythvale,
  idPrefix: 'mv',
  idRe: /^mv[0-9a-f]{18}$/,
  page: 'mythvale',
  title: 'Mythvale',
  maxPlayers: 4,
  botNames: ['Oracle of Ash', 'Sable Warren', 'Starlit Grove', 'Iron Peak', 'Deep Tide', 'Sun Griffin'],
  cleanOpts: cleanMythvaleOpts,
  roundOf: (s) => (s ? s.turn : 0),
  logEntry: (s, text, who) => ({ turn: s.turn, text, who }),
  rounds: () => 99,
  turnOf: (s) => (s && s.phase !== 'over' ? s.turnSeat : null),
  waitingOn: (s) => (s ? Mythvale.waitingOn(s) : []),
  offTurnOk: () => false,
  legalOk: (E, state, me, a) => (E.legal(state, me, a) ? null : 'That isn’t allowed right now.'),
  afterApply: () => {},
  scoreTotal: (E, state, p) => p.glory || 0,
  historyCats: (E, state) => state.players.map((p) => ({ glory: p.glory || 0, total: p.glory || 0 })),
  cleanAction: cleanMythvale,
  publicState: null,
};

const VC_T = new Set([
  'stash', 'discardDraw', 'reopenDiscard', 'reopenStash', 'confirmBuild', 'ackReveal', 'ackWeekResult', 'ackBoutResult',
  'rollD6', 'rollScore', 'skipPlay', 'play',
]);
function cleanVarsity(a) {
  if (!a || typeof a !== 'object' || !VC_T.has(a.t)) return null;
  const out = { t: a.t };
  const uid = (u) => (typeof u === 'string' && /^c\d{1,6}$/.test(u) ? u : null);
  const draw = (dr) => {
    if (!dr || typeof dr !== 'object') return null;
    if (dr.source === 'deck') return { source: 'deck' };
    if (dr.source === 'market' && Number.isInteger(dr.slot) && dr.slot >= 0 && dr.slot < 8) return { source: 'market', slot: dr.slot };
    return null;
  };
  if (a.t === 'confirmBuild' || a.t === 'reopenDiscard' || a.t === 'reopenStash' || a.t === 'ackReveal' || a.t === 'ackWeekResult' || a.t === 'ackBoutResult' || a.t === 'skipPlay') return out;
  if (a.t === 'rollD6') {
    if (a.value != null) {
      if (!Number.isInteger(a.value) || a.value < 1 || a.value > 6) return null;
      out.value = a.value;
    }
    return out;
  }
  if (a.t === 'rollScore') return out;
  if (a.t === 'play') {
    out.mainUid = uid(a.mainUid);
    if (!out.mainUid) return null;
    if (a.gearUid != null) {
      out.gearUid = uid(a.gearUid);
      if (!out.gearUid) return null;
    }
    return out;
  }
  if (a.t === 'stash') {
    const uids = Array.isArray(a.uids) ? a.uids.map(uid).filter(Boolean).slice(0, 8) : [];
    const draws = Array.isArray(a.draws) ? a.draws.map(draw).filter(Boolean).slice(0, 8) : [];
    if (draws.length && draws.some((d) => !d)) return null;
    out.uids = uids;
    out.draws = draws;
    return out;
  }
  if (a.t === 'discardDraw') {
    const discardUids = Array.isArray(a.discardUids) ? a.discardUids.map(uid).filter(Boolean).slice(0, 4) : [];
    const draws = Array.isArray(a.draws) ? a.draws.map(draw).filter(Boolean).slice(0, 4) : [];
    if (draws.length && draws.some((d) => !d)) return null;
    out.discardUids = discardUids;
    out.draws = draws;
    return out;
  }
  return null;
}

GAMES.varsity = {
  key: 'varsity',
  E: Varsity,
  idPrefix: 'vc',
  idRe: /^vc[0-9a-f]{18}$/,
  page: 'varsity',
  title: 'Varsity Cup',
  maxPlayers: 4,
  botNames: ['Northlake High', 'Riverside Academy', 'Summit Prep', 'Valley Tech'],
  roundOf: (s) => (s ? s.week : 0),
  logEntry: (s, text, who) => ({ week: s.week, text, who }),
  rounds: () => 8,
  turnOf: (s) => (s && s.phase !== 'over' ? (Varsity.waitingOn(s)[0] ?? null) : null),
  waitingOn: (s) => (s ? Varsity.waitingOn(s) : []),
  allAtOnce: (s) => {
    if (!s || s.phase === 'over') return false;
    if (s.phase === 'build') return true;
    if (s.phase !== 'compete') return false;
    if (s.competeSub === 'reveal' || s.competeSub === 'weekResult' || s.competeSub === 'boutResult') return true;
    if (s.competeSub === 'play') return s.players.some((p) => !p._ready);
    return false;
  },
  offTurnOk: () => false,
  legalOk: (E, state, me, a) => (E.legal(state, me, a) ? null : 'That isn’t allowed right now.'),
  afterApply: () => {},
  scoreTotal: (E, state, p) => (p.wins || 0) * 100 - (p.losses || 0),
  historyCats: (E, state) => state.players.map((p) => ({ wins: p.wins || 0, losses: p.losses || 0, total: (p.wins || 0) * 100 - (p.losses || 0) })),
  cleanAction: cleanVarsity,
  publicState: null,
};

function sameMove(a, b) {
  if (!a || !b || a.t !== b.t) return false;
  if (a.t === 'draw') return a.from === b.from && (a.from === 'deck' || a.c === b.c);
  if (a.t === 'discard') return a.c === b.c;
  if (a.t === 'identity') return a.id === b.id;
  return JSON.stringify(a) === JSON.stringify(b);
}

function jsonResponse(body, corsHeaders, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function normalizeEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return e.includes('@') ? e : '';
}

function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
}

function generateUserId(email) {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = ((hash << 5) - hash) + email.charCodeAt(i);
    hash = hash & hash;
  }
  return `user_${Math.abs(hash)}`;
}

function bearerSession(request) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)/i);
  return m ? m[1] : null;
}

async function userIdForSession(env, sessionId) {
  if (!sessionId) return null;
  const session = env.SESSION.get(env.SESSION.idFromName(sessionId));
  const res = await session.fetch(new Request('http://do/getUserId', { method: 'GET' }));
  const data = await res.json().catch(() => ({}));
  return data.userId || null;
}

async function fetchProfile(env, userId) {
  try {
    const account = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
    const res = await account.fetch(new Request('http://do/getData', { method: 'GET' }));
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || (!data.username && !data.email)) return null;
    return {
      userId,
      username: String(data.username || 'Player').slice(0, 40),
      email: normalizeEmail(data.email || ''),
      emailVerified: data.emailVerified !== false,
      challengeEmails: !(data.gamesSettings && data.gamesSettings.challengeEmails === false),
    };
  } catch {
    return null;
  }
}

async function resolveOpponent(env, raw) {
  const value = String(raw || '').trim();
  if (!value) return { error: 'Enter a username or email', status: 400 };
  let userId = '';
  if (value.includes('@')) {
    const email = normalizeEmail(value);
    if (!email) return { error: 'Invalid email', status: 400 };
    userId = generateUserId(email);
  } else {
    const username = normalizeUsername(value);
    if (!username) return { error: 'Invalid username', status: 400 };
    const registry = env.USERNAME_REGISTRY.get(env.USERNAME_REGISTRY.idFromName('global'));
    const res = await registry.fetch(new Request('http://do/resolve', { method: 'POST', body: JSON.stringify({ username }) }));
    const data = await res.json().catch(() => ({}));
    if (!data.success || !data.userId) return { error: 'No Ahrens Labs user with that name', status: 404 };
    userId = data.userId;
  }
  const profile = await fetchProfile(env, userId);
  if (!profile) return { error: 'No Ahrens Labs user with that name', status: 404 };
  return { profile };
}

function gameStub(env, id) {
  return env.LAB_GAME.get(env.LAB_GAME.idFromName(`game:${id}`));
}

function lobbyStub(env, userId) {
  return env.LAB_LOBBY.get(env.LAB_LOBBY.idFromName(`lobby:${userId}`));
}

function historyStub(env, gameKey, userId) {
  return env.HEARTHHOLD_LOBBY.get(env.HEARTHHOLD_LOBBY.idFromName(`${gameKey}:${userId}`));
}

function newGameId(cfg) {
  return cfg.idPrefix + crypto.randomUUID().replace(/-/g, '').slice(0, 18);
}

function randomInt(n) {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
}

const isInt = (n) => Number.isInteger(n) && n >= 0 && n < 1e6;
const isStr = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;

function cleanAction(a) {
  if (!a || typeof a !== 'object' || typeof a.t !== 'string') return null;
  switch (a.t) {
    case 'hire':
      return (isInt(a.d) || isStr(a.d, 40)) ? { t: 'hire', d: a.d } : null;
    case 'build':
      return isStr(a.k, 40) ? { t: 'build', k: a.k } : null;
    case 'upgrade':
      return isInt(a.s) && isStr(a.k, 40) ? { t: 'upgrade', s: a.s, k: a.k } : null;
    case 'fit':
      return isInt(a.s) && isStr(a.m, 40) ? { t: 'fit', s: a.s, m: a.m } : null;
    case 'dive':
    case 'salvage': {
      const crew = Array.isArray(a.crew) ? a.crew.filter((id) => isInt(id) || isStr(id, 40)).slice(0, 8) : null;
      if (!crew || !crew.length) return null;
      const out = { t: a.t, crew };
      if (a.s != null) {
        if (!isInt(a.s)) return null;
        out.s = a.s;
      }
      if (a.t === 'dive') {
        if (!isInt(a.x) && !isStr(a.x, 40)) return null;
        out.x = a.x;
      }
      return out;
    }
    case 'pass':
      return { t: 'pass' };
    default:
      return null;
  }
}

function cleanCauldron(a) {
  if (!a || typeof a !== 'object' || typeof a.t !== 'string') return null;
  switch (a.t) {
    case 'tag':
      return (isInt(a.s) || isStr(a.s, 40)) && isInt(a.tag) && a.tag >= 1 && a.tag <= 99 ? { t: 'tag', s: a.s, tag: a.tag } : null;
    case 'market': {
      if (!a.buy || typeof a.buy !== 'object') return null;
      const buy = {};
      for (const [k, v] of Object.entries(a.buy)) {
        if (!isStr(k, 40) || !isInt(v) || v < 0 || v > 20) return null;
        if (v) buy[k] = v;
      }
      return Object.keys(buy).length ? { t: 'market', buy } : null;
    }
    case 'hunt':
      return isInt(a.c) || isStr(a.c, 40) ? { t: 'hunt', c: a.c } : null;
    case 'brew': {
      const ks = Array.isArray(a.ks) ? a.ks.filter((k) => isStr(k, 40)).slice(0, 6) : null;
      return ks && ks.length ? { t: 'brew', ks } : null;
    }
    case 'visit': {
      const s = Array.isArray(a.s) ? a.s.filter((id) => isInt(id) || isStr(id, 40)).slice(0, 6) : null;
      return isInt(a.from) && s && s.length ? { t: 'visit', from: a.from, s } : null;
    }
    case 'guild': {
      const s = Array.isArray(a.s) ? a.s.filter((id) => isInt(id) || isStr(id, 40)).slice(0, 12) : null;
      return s && s.length ? { t: 'guild', s } : null;
    }
    case 'learn':
      return isStr(a.k, 40) ? { t: 'learn', k: a.k } : null;
    case 'wait':
      return { t: 'wait' };
    default:
      return null;
  }
}

function cleanHeroes(a) {
  if (!a || typeof a !== 'object' || typeof a.t !== 'string') return null;
  if (a.t === 'identity') return isStr(a.id, 40) ? { t: 'identity', id: a.id } : null;
  if (a.t === 'draw') {
    if (a.from === 'deck') return { t: 'draw', from: 'deck' };
    if (a.from === 'plaza' && isStr(a.c, 40)) return { t: 'draw', from: 'plaza', c: a.c };
    return null;
  }
  if (a.t === 'discard') return isStr(a.c, 40) ? { t: 'discard', c: a.c } : null;
  if (a.t === 'suits') {
    const w = {};
    if (a.w && typeof a.w === 'object') Object.entries(a.w).slice(0, 8).forEach(([k, v]) => isStr(k, 40) && isStr(v, 40) && (w[k] = v));
    const re = a.re && isStr(a.re.c, 40) && isStr(a.re.s, 40) ? { c: a.re.c, s: a.re.s } : null;
    return { t: 'suits', w, re };
  }
  return null;
}

const MASK_KINDS = new Set(Masquerade.MASK_ORDER);
function cleanMasquerade(a) {
  if (!a || typeof a !== 'object' || typeof a.t !== 'string') return null;
  const idx = (n) => Number.isInteger(n) && n >= 0 && n < 8;
  switch (a.t) {
    case 'mingle': case 'toast': case 'pass': case 'challenge':
      return { t: a.t };
    case 'scandal':
      return idx(a.target) ? { t: 'scandal', target: a.target } : null;
    case 'claim':
      if (!MASK_KINDS.has(a.k)) return null;
      return { t: 'claim', k: a.k, target: idx(a.target) ? a.target : null, give: isInt(a.give) ? a.give : null, ...(a.pair === true ? { pair: true } : {}) };
    case 'whisper':
      return idx(a.target) && MASK_KINDS.has(a.k) ? { t: 'whisper', target: a.target, k: a.k } : null;
    case 'block':
      return MASK_KINDS.has(a.k) ? { t: 'block', k: a.k } : null;
    case 'lose':
      return isInt(a.id) ? { t: 'lose', id: a.id } : null;
    default:
      return null;
  }
}
// Every other noble's hidden masks, what they've peeked at, their secret Intrigue and its progress (which would give
// away bluffs), whether the claim on the table is honest, and the wardrobe stay on the server until the ball ends.
function publicMasquerade(state, me) {
  if (!state) return null;
  const s = Masquerade.clone(state);
  s.seed = 0;
  s.wardrobe = s.wardrobe.map(() => null);
  if (state.phase === 'over') return s;
  if (s.pending) {
    delete s.pending.honest;
    // Nobody may see who else has let a claim pass.
    if (Array.isArray(s.pending.passed)) s.pending.passed = s.pending.passed.filter((j) => j === me);
  }
  s.players.forEach((p, i) => {
    if (i === me) return;
    p.masks = p.masks.map((m) => (m.up === 'hidden' ? { id: m.id, k: null, up: 'hidden' } : m));
    p.seen = [];
    p.stats = null;
    if (p.intrigue && !p.intrigue.done) p.intrigue = { id: null, done: false };
  });
  return s;
}

function publicAtlantis(state, me) {
  if (!state) return null;
  const s = Atlantis.clone(state);
  s.seed = 0;
  s.diverDeck = new Array(state.diverDeck.length).fill(null);
  if (Array.isArray(s.forecast)) s.forecast = s.forecast.map((k, i) => (i < state.tide ? k : null));
  return s;
}

function publicCauldron(state, me) {
  if (!state) return null;
  if (state.phase === 'over') return Object.assign(Cauldron.clone(state), { seed: 0 });
  const s = Cauldron.clone(state);
  s.seed = 0;
  s.beastDeck = new Array((state.beastDeck || []).length).fill(null);
  s.beastPile = [];
  s.libDeck = new Array((state.libDeck || []).length).fill(null);
  s.folkDeck = new Array((state.folkDeck || []).length).fill(null);
  s.players = s.players.map((p, i) => {
    if (i === me) return p;
    return {
      ...p,
      pantry: Object.fromEntries(Object.keys(p.pantry || {}).map((k) => [k, 0])),
      recipes: [],
    };
  });
  return s;
}

function publicHeroes(state, me) {
  if (!state) return null;
  const s = JSON.parse(JSON.stringify(state));
  s.seed = 0;
  s.deck = new Array(state.deck.length).fill(null);
  s.players = s.players.map((p, i) => {
    if (i === me || state.phase === 'over') return p;
    return {
      ...p,
      hand: p.hand.map(() => null),
      fresh: p.fresh ? true : null,
      drew: null,
      identity: null,
      idOffer: p.idOffer ? [null, null] : null,
      suits: p.suits ? { w: {}, re: null } : p.suits,
    };
  });
  return s;
}

GAMES.atlantis.cleanAction = cleanAction;
GAMES.atlantis.publicState = publicAtlantis;
GAMES.cauldron.cleanAction = cleanCauldron;
GAMES.cauldron.publicState = publicCauldron;
GAMES.heroes.cleanAction = cleanHeroes;
GAMES.heroes.publicState = publicHeroes;

function acceptedOf(record) {
  return record.accepted || record.players.map((p, i) => i === 0 || isBot(p));
}
// "Alice, Bob + 2 computers" — everyone at the table except `me`.
function othersText(record, me) {
  const others = record.players.filter((_, i) => i !== me);
  const people = others.filter((p) => !isBot(p) || p.left).map((p) => p.username);
  const bots = others.length - people.length;
  return people.join(', ') + (bots ? `${people.length ? ' + ' : ''}${bots} computer${bots > 1 ? 's' : ''}` : '');
}

// Whose move it is, from `me`'s side: if I'm among several deciding at once, it's mine.
function turnFor(cfg, record, me) {
  return cfg.waitingOn && record.state && cfg.waitingOn(record.state).includes(me) ? me : record.turn;
}

function summaryFor(cfg, record, me) {
  const acc = acceptedOf(record);
  const humans = record.players
    .map((p, i) => (!isBot(p) && i !== me ? p.username : null))
    .filter(Boolean);
  return {
    game: cfg.key,
    id: record.id,
    status: record.status,
    me,
    opp: othersText(record, me),
    // Real online players only — used by the shared “recent opponents” chips.
    opponents: humans,
    names: record.players.map((p) => p.username),
    bots: record.players.map((p) => !!p.bot),
    seats: record.players.length,
    needsMe: record.status === 'pending' && me > 0 && !acc[me],
    unseen: record.status === 'over' && !!(record.unseen && record.unseen[me]),
    waiting: record.status === 'pending' ? record.players.filter((p, i) => !isBot(p) && !acc[i]).map((p) => p.username) : [],
    declinedBy: record.declinedBy != null ? record.declinedBy : null,
    turn: turnFor(cfg, record, me),
    mode: record.mode || 'long',
    deadline: record.deadline || null,
    round: cfg.roundOf(record.state),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    result: record.result || null,
  };
}

function viewFor(cfg, record, me, withState, steps) {
  return {
    game: cfg.key,
    id: record.id,
    status: record.status,
    me,
    players: record.players.map((p) => p.username),
    bots: record.players.map((p) => p.bot || null),
    waiting: record.status === 'pending' ? record.players.filter((p, i) => !isBot(p) && !acceptedOf(record)[i]).map((p) => p.username) : [],
    version: record.version,
    turn: turnFor(cfg, record, me),
    mode: record.mode || 'long',
    deadline: record.deadline || null,
    now: Date.now(),
    result: record.result || null,
    ...(withState ? { state: cfg.publicState(record.state, me) } : {}),
    ...(withState && steps && steps.length ? { steps: steps.slice(-MAX_STEPS).map((st) => ({ by: st.by, state: cfg.publicState(st.state, me) })) } : {}),
  };
}

function onlineHistoryItem(cfg, record, me) {
  const s = record.state;
  return {
    id: record.id,
    kind: 'online',
    at: Date.now(),
    names: record.players.map((p) => p.username.slice(0, 18)),
    cats: s ? cfg.historyCats(cfg.E, s) : null,
    winner: record.result && record.result.winner != null ? record.result.winner : -1,
    ended: s && s.ended ? s.ended : null,
    order: s && cfg.E.ranking && record.result && record.result.reason === 'finished' ? cfg.E.ranking(s) : null,
    fixed: 1,
    me,
    reason: record.result ? record.result.reason : null,
    ...(cfg.coop ? { coop: true, win: !!(record.result && record.result.reason === 'rescued') } : {}),
  };
}

function pendingTtl(record) {
  return PENDING_TTL_MS[record.mode] || PENDING_TTL_MS.long;
}

function cfgForId(id) {
  return Object.values(GAMES).find((c) => c.idRe.test(id)) || null;
}

// The last board of a finished online game, for game history. The game's own record is the saved copy, so
// nothing is duplicated; a game that ended by resigning or timing out is shown as it stood.
export async function onlineBoard(env, gameKey, id, userId) {
  const cfg = GAMES[gameKey];
  if (!cfg || !cfg.idRe.test(id) || !env.LAB_GAME) return null;
  const res = await gameStub(env, id).fetch(new Request('http://do/get', { method: 'POST', body: JSON.stringify({ userId }) }));
  if (!res.ok) return { status: res.status, body: { error: 'Game not found' } };
  const v = await res.json();
  if (v.status !== 'over' || !v.state) return { status: 409, body: { error: 'That game hasn’t finished yet.' } };
  return { status: 200, body: { state: Object.assign(v.state, { phase: 'over' }), me: v.me } };
}

export async function handleLabOnlineRequest(request, env, corsHeaders, path, gameKey, { executionCtx, notifyChallenge } = {}) {
  const cfg = GAMES[gameKey];
  if (!cfg) return jsonResponse({ error: 'Not found' }, corsHeaders, 404);
  const base = `/api/${gameKey}`;
  // Anything else (game history) belongs to the game's own handler, which still needs to read the request body.
  const ONLINE = ['live', 'games', 'challenge', 'game', 'respond', 'act', 'resign'].map((x) => `${base}/${x}`);
  if (!ONLINE.includes(path)) return null;
  if (!env.LAB_GAME || !env.LAB_LOBBY) {
    return jsonResponse({ error: 'Online play is not available yet' }, corsHeaders, 503);
  }
  const url = new URL(request.url);

  if (path === `${base}/live`) {
    const userId = await userIdForSession(env, String(url.searchParams.get('session') || '').trim() || null);
    if (!userId) return jsonResponse({ error: 'Not authenticated' }, corsHeaders, 401);
    if (request.headers.get('Upgrade') !== 'websocket') return jsonResponse({ error: 'Expected WebSocket upgrade' }, corsHeaders, 426);
    const id = String(url.searchParams.get('id') || '').trim();
    if (!cfg.idRe.test(id)) return jsonResponse({ error: 'Game not found' }, corsHeaders, 404);
    const headers = new Headers(request.headers);
    headers.set('X-Lab-User', userId);
    headers.set('X-Lab-Game', gameKey);
    return gameStub(env, id).fetch(new Request('http://do/live', { method: 'GET', headers }));
  }

  const userId = await userIdForSession(env, bearerSession(request));
  if (!userId) return jsonResponse({ error: 'Not authenticated' }, corsHeaders, 401);

  if (path === `${base}/games` && request.method === 'GET') {
    const res = await lobbyStub(env, userId).fetch(new Request('http://do/list'));
    const data = await res.json();
    const games = (data.games || []).filter((g) => g.game === gameKey);
    return jsonResponse({ games }, corsHeaders);
  }

  let body = {};
  if (request.method === 'POST') {
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON' }, corsHeaders, 400);
    }
  }

  if (path === `${base}/challenge` && request.method === 'POST') {
    const maxSeats = cfg.maxPlayers || 2;
    const asked = (Array.isArray(body.opponents) ? body.opponents : [body.opponent])
      .map((x) => String(x || '').trim())
      .filter(Boolean);
    const bots = (Array.isArray(body.bots) ? body.bots : []).map((x) => String(x)).filter((x) => BOT_LEVELS.has(x));
    if (!asked.length) return jsonResponse({ error: 'Invite at least one player' }, corsHeaders, 400);
    if (1 + asked.length + bots.length > maxSeats) {
      return jsonResponse({ error: `${cfg.title} seats at most ${maxSeats} players` }, corsHeaders, 400);
    }
    const [me, lobbyRes, ...targets] = await Promise.all([
      fetchProfile(env, userId),
      lobbyStub(env, userId).fetch(new Request('http://do/list')),
      ...asked.map((x) => resolveOpponent(env, x)),
    ]);
    if (!me) return jsonResponse({ error: 'Account not found' }, corsHeaders, 404);
    const bad = targets.findIndex((t) => t.error);
    if (bad >= 0) {
      const msg = asked.length > 1 ? `${targets[bad].error} (“${asked[bad].slice(0, 40)}”)` : targets[bad].error;
      return jsonResponse({ error: msg }, corsHeaders, targets[bad].status);
    }
    const opps = targets.map((t) => t.profile);
    if (opps.some((o) => o.userId === userId)) return jsonResponse({ error: 'You can’t challenge yourself' }, corsHeaders, 400);
    if (new Set(opps.map((o) => o.userId)).size < opps.length) return jsonResponse({ error: 'You invited the same player twice' }, corsHeaders, 400);
    const games = ((await lobbyRes.json()).games || []).filter((g) => g.game === gameKey);
    const open = games.filter((g) => g.status === 'pending' || g.status === 'active');
    if (open.length >= MAX_OPEN_GAMES) return jsonResponse({ error: `You already have ${MAX_OPEN_GAMES} open games` }, corsHeaders, 429);
    if (open.filter((g) => g.status === 'pending' && g.me === 0).length >= MAX_PENDING_OUT) {
      return jsonResponse({ error: 'Too many challenges waiting for an answer' }, corsHeaders, 429);
    }
    if (opps.length === 1 && !bots.length && open.some((g) => g.status === 'pending' && (g.seats || 2) === 2 && g.opp.toLowerCase() === opps[0].username.toLowerCase())) {
      return jsonResponse({ error: `You already have a challenge open with ${opps[0].username}` }, corsHeaders, 409);
    }
    const taken = new Set([me, ...opps].map((p) => p.username.toLowerCase()));
    const names = (cfg.botNames || []).filter((n) => !taken.has(n.toLowerCase()));
    const botSeats = bots.map((level, i) => ({ bot: level, username: names[i] || `Computer ${i + 1}` }));
    const gameId = newGameId(cfg);
    const res = await gameStub(env, gameId).fetch(new Request('http://do/create', {
      method: 'POST',
      body: JSON.stringify({
        id: gameId,
        game: gameKey,
        mode: MODES.has(body.mode) ? body.mode : 'long',
        opts: cfg.cleanOpts ? cfg.cleanOpts(body.opts, me) : null,
        players: [{ userId, username: me.username }, ...opps.map((o) => ({ userId: o.userId, username: o.username })), ...botSeats],
      }),
    }));
    if (!res.ok) return jsonResponse({ error: 'Could not create the game' }, corsHeaders, 500);
    const created = await res.json();
    if (notifyChallenge) {
      const sends = opps.filter((o) => o.email && o.emailVerified && o.challengeEmails).map((o) => Promise.resolve(notifyChallenge({
        to: o.email,
        recipientName: o.username,
        challengerName: me.username,
        gameId,
        mode: created.summary && created.summary.mode,
        gameKey,
        title: cfg.title,
        page: cfg.page,
      })).catch(() => {}));
      if (executionCtx && executionCtx.waitUntil) executionCtx.waitUntil(Promise.all(sends));
    }
    return jsonResponse({ success: true, game: created.summary }, corsHeaders);
  }

  const id = String(body.id || url.searchParams.get('id') || '').trim();
  if (!cfg.idRe.test(id)) return jsonResponse({ error: 'Game not found' }, corsHeaders, 404);
  const forward = async (op, payload) => {
    const res = await gameStub(env, id).fetch(new Request(`http://do/${op}`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, userId }),
    }));
    return jsonResponse(await res.json(), corsHeaders, res.status);
  };

  if (path === `${base}/game` && request.method === 'GET') return forward('get', { since: Number(url.searchParams.get('v')) || 0, seen: url.searchParams.get('seen') === '1' });
  if (path === `${base}/respond` && request.method === 'POST') return forward('respond', { accept: body.accept === true });
  if (path === `${base}/act` && request.method === 'POST') return forward('act', { base: body.base, a: body.a });
  if (path === `${base}/resign` && request.method === 'POST') return forward('resign', {});

  return null;
}

export class LabGame {
  constructor(state, env) {
    this.ctx = state;
    this.env = env;
    this.storage = state.storage;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  cfg(record) {
    return GAMES[record && record.game] || cfgForId(record && record.id);
  }

  async load() {
    if (!this.record) this.record = (await this.storage.get('game')) || null;
    return this.record;
  }

  async persist(record) {
    record.updatedAt = Date.now();
    trackTurns(record, this.waitingPeople(record), record.movedBy);
    delete record.movedBy;
    this.record = record;
    await this.storage.put('game', record);
  }

  // Pending invites can outlive a delayed alarm — expire them the moment anyone touches the game.
  async expirePendingIfDue(record) {
    if (!record || record.status !== 'pending') return false;
    if (Date.now() < record.createdAt + pendingTtl(record) - 1000) return false;
    record.status = 'expired';
    await this.persist(record);
    await this.scheduleAlarm(record);
    await this.publishLobbies(record);
    this.broadcast(record, null);
    return true;
  }

  // People (not computer seats) whose decision the game is waiting on.
  waitingPeople(record) {
    const cfg = this.cfg(record);
    if (!cfg || record.status !== 'active' || !record.state) return [];
    const seats = cfg.waitingOn ? cfg.waitingOn(record.state) : [cfg.turnOf(record.state)];
    return seats.filter((i) => i != null && record.players[i] && !isBot(record.players[i]) && !record.players[i].left);
  }

  async remind(record) {
    const cfg = this.cfg(record);
    if (!cfg) return;
    await sendDueReminders(this.env, record, {
      title: cfg.title,
      page: cfg.page,
      id: record.id,
      userIdOf: (i) => record.players[i] && record.players[i].userId,
      others: (i) => record.players.filter((p, j) => j !== i).map((p) => p.username),
    });
    await this.persist(record);
  }

  // A player opened the finished game (or watched it end): it leaves their Your games.
  async markSeen(record, me) {
    if (record.status !== 'over' || !record.unseen || !record.unseen[me]) return false;
    record.unseen[me] = false;
    await this.persist(record);
    const cfg = this.cfg(record);
    const p = record.players[me];
    if (cfg && p && p.userId) {
      await lobbyStub(this.env, p.userId)
        .fetch(new Request('http://do/upsert', { method: 'POST', body: JSON.stringify(summaryFor(cfg, record, me)) }))
        .catch(() => {});
    }
    return true;
  }

  async publishLobbies(record) {
    const cfg = this.cfg(record);
    if (!cfg) return;
    await Promise.all(record.players.map(async (p, i) => {
      if (!p.userId) return;
      const summary = summaryFor(cfg, record, i);
      await lobbyStub(this.env, p.userId)
        .fetch(new Request('http://do/upsert', {
          method: 'POST',
          body: JSON.stringify({
            ...summary,
            ...(record.status === 'over' ? { history: onlineHistoryItem(cfg, record, i) } : {}),
          }),
        }))
        .catch(() => {});
      if (record.status === 'over' && this.env.HEARTHHOLD_LOBBY) {
        await historyStub(this.env, cfg.key, p.userId)
          .fetch(new Request('http://do/record', {
            method: 'POST',
            body: JSON.stringify({ item: onlineHistoryItem(cfg, record, i), board: null }),
          }))
          .catch(() => {});
      }
    }));
  }

  broadcast(record, by, skip, steps) {
    const cfg = this.cfg(record);
    if (!cfg) return;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === skip) continue;
      const [uid] = this.ctx.getTags(ws);
      const me = record.players.findIndex((p) => p.userId === uid);
      if (me < 0) continue;
      try {
        ws.send(JSON.stringify({ type: 'state', by, ...viewFor(cfg, record, me, true, steps) }));
      } catch {
        /* closed */
      }
    }
  }

  playerIndex(record, userId) {
    return record && userId ? record.players.findIndex((p) => p.userId === userId) : -1;
  }

  async scheduleAlarm(record) {
    const at = [];
    if (record.status === 'pending') at.push(record.createdAt + pendingTtl(record));
    if (record.status === 'active') at.push(record.deadline, record.botCall && record.botCall.at, nextReminderAt(record));
    const next = Math.min(...at.filter(Boolean));
    if (Number.isFinite(next)) await this.storage.setAlarm(next);
    else await this.storage.deleteAlarm();
  }

  // Deal the game once everyone invited has said yes, and let any computer seats that go first play.
  start(cfg, record) {
    const seats = record.players;
    record.state = cfg.E.newGame({
      seed: randomInt(2 ** 31),
      names: seats.map((p) => p.username.slice(0, 18)),
      ai: seats.map(isBot),
      levels: seats.map((p) => p.bot || 'normal'),
      first: randomInt(seats.length),
      ...(record.opts || {}),
    });
    if (record.state.log && !cfg.coop) record.state.log.push(cfg.logEntry(record.state, `${record.state.players[record.state.turn].name} goes first.`, null));
    if (cfg.botSetup) seats.forEach((p, i) => isBot(p) && cfg.botSetup(cfg.E, record.state, i, p.bot));
    record.status = 'active';
    record.version = 1;
    this.runBots(cfg, record);
    record.turn = cfg.turnOf(record.state);
    if (record.state.phase === 'over') this.finishFromState(cfg, record);
    record.deadline = record.status === 'active' && record.mode === 'quick' ? Date.now() + QUICK_FIRST_TURN_MS : null;
  }

  // Computer seats move straight away, until it's a person's decision (or the game ends).
  runBots(cfg, record, steps) {
    const state = record.state;
    let moved = 0;
    if (record.botCall && !this.botCallValid(cfg, record)) delete record.botCall;
    for (let i = 0; i < MAX_BOT_STEPS && state && state.phase !== 'over'; i++) {
      if (cfg.answering && cfg.answering(state)) {
        // Every computer seat makes up its mind: passes go in quietly, and the first that wants to call
        // "Unmask!" is booked for a moment from now (see alarm()).
        const bots = cfg.waitingOn(state).filter((j) => isBot(record.players[j]) && !(record.botCall && record.botCall.seat === j));
        if (!bots.length) break;
        const mark = state.log.length;
        try {
          bots.forEach((j) => {
            if (cfg.E.aiChoose(state, j, record.players[j].bot).t !== 'challenge') {
              cfg.E.apply(state, j, { t: 'pass' });
              moved += 1;
              return;
            }
            const at = Date.now() + BOT_CALL_MS[0] + Math.random() * (BOT_CALL_MS[1] - BOT_CALL_MS[0]);
            if (!record.botCall || at < record.botCall.at) record.botCall = { seat: j, at, mark };
          });
        } catch {
          break;
        }
        if (cfg.answering(state)) break;
        delete record.botCall;
        continue;
      }
      if (cfg.allAtOnce && cfg.allAtOnce(state)) {
        const bots = cfg.waitingOn(state).filter((j) => isBot(record.players[j]));
        if (bots.length) {
          try {
            bots.forEach((j) => cfg.E.apply(state, j, cfg.E.aiChoose(state, j, record.players[j].bot)));
          } catch {
            break;
          }
          moved += bots.length;
          continue;
        }
      }
      const t = cfg.turnOf(state);
      const seat = t == null ? null : record.players[t];
      if (!isBot(seat)) break;
      try {
        const a = cfg.E.aiChoose(state, t, seat.bot);
        if (!a) break;
        cfg.E.apply(state, t, a);
        moved += 1;
        // One snapshot per computer turn (when the decision passes to someone else), not per action.
        if (steps && (state.phase === 'over' || cfg.turnOf(state) !== t)) {
          steps.push(snapshot(state, t));
          if (steps.length > MAX_STEPS) steps.shift();
        }
      } catch {
        break;
      }
    }
    return moved;
  }

  // A booked computer "Unmask!" only stands while that same claim is still open and the seat hasn't answered.
  botCallValid(cfg, record) {
    const c = record.botCall;
    const s = record.state;
    return !!(c && s && cfg.answering && cfg.answering(s) && s.log.length === c.mark && cfg.waitingOn(s).includes(c.seat));
  }

  // The booked computer call comes due: it challenges (if the claim is still open), then play carries on.
  async botCallDue(record) {
    const cfg = this.cfg(record);
    if (cfg && this.botCallValid(cfg, record)) {
      try {
        cfg.E.apply(record.state, record.botCall.seat, { t: 'challenge' });
      } catch {
        /* the claim moved on */
      }
    }
    delete record.botCall;
    const steps = cfg ? [snapshot(record.state, null)] : null;
    if (cfg) {
      this.runBots(cfg, record, steps);
      record.turn = cfg.turnOf(record.state);
      if (record.state.phase === 'over') this.finishFromState(cfg, record);
      else if (record.mode === 'quick') record.deadline = Date.now() + QUICK_TURN_MS;
    }
    record.version += 1;
    await this.persist(record);
    await this.scheduleAlarm(record);
    await this.publishLobbies(record);
    this.broadcast(record, null, null, steps && steps.length > 1 ? steps : null);
  }

  finishFromState(cfg, record) {
    if (cfg.coop) return this.finish(cfg, record, null, record.state.result && record.state.result.win ? 'rescued' : 'lost');
    const w = cfg.E.winner(record.state);
    this.finish(cfg, record, w < 0 ? null : w, 'finished');
  }

  // With more than two seats, a player who resigns or keeps timing out hands their seat to the computer.
  leaveSeat(cfg, record, pi, why) {
    const seat = record.players[pi];
    const state = record.state;
    seat.bot = 'normal';
    seat.left = why;
    const p = state.players[pi];
    p.ai = true;
    p.level = 'normal';
    if (state.log) {
      const what = why === 'timeout' ? 'ran out of time three turns running' : 'left the game';
      state.log.push(cfg.logEntry(state, `${p.name} ${what} — the computer plays their seat now.`, pi));
    }
    if (cfg.botSetup) cfg.botSetup(cfg.E, state, pi, 'normal');
    if (record.players.every(isBot)) return this.finish(cfg, record, null, 'abandoned');
    this.runBots(cfg, record);
    record.turn = cfg.turnOf(state);
    if (state.phase === 'over') this.finishFromState(cfg, record);
    else if (record.mode === 'quick') record.deadline = Date.now() + QUICK_TURN_MS;
  }

  finish(cfg, record, winner, reason) {
    record.status = 'over';
    // Until each player has seen how it ended, the game stays in their Your games as their turn.
    record.unseen = record.players.map((p) => !!p.userId && !isBot(p) && !p.left);
    record.turn = null;
    record.deadline = null;
    const scores = record.state ? record.state.players.map((p) => cfg.scoreTotal(cfg.E, record.state, p)) : null;
    record.result = { winner, reason, scores };
  }

  async fetch(request) {
    const url = new URL(request.url);
    const op = url.pathname.slice(1);

    if (op === 'live') {
      const userId = request.headers.get('X-Lab-User');
      const record = await this.load();
      await this.expirePendingIfDue(record);
      const me = this.playerIndex(record, userId);
      if (me < 0) return new Response('Not found', { status: 404 });
      const cfg = this.cfg(record);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [userId]);
      server.send(JSON.stringify({ type: 'state', by: null, ...viewFor(cfg, record, me, true) }));
      return new Response(null, { status: 101, webSocket: client });
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      /* empty */
    }

    if (op === 'create') {
      if (await this.load()) return Response.json({ error: 'exists' }, { status: 409 });
      const cfg = GAMES[body.game] || cfgForId(body.id);
      if (!cfg) return Response.json({ error: 'bad game' }, { status: 400 });
      const now = Date.now();
      const record = {
        id: body.id,
        game: cfg.key,
        status: 'pending',
        mode: MODES.has(body.mode) ? body.mode : 'long',
        opts: body.opts && typeof body.opts === 'object' ? body.opts : null,
        deadline: null,
        misses: body.players.map(() => 0),
        players: body.players,
        accepted: body.players.map((p, i) => i === 0 || isBot(p)),
        createdAt: now,
        updatedAt: now,
        version: 0,
        state: null,
        turn: null,
        result: null,
      };
      await this.persist(record);
      await this.scheduleAlarm(record);
      await this.publishLobbies(record);
      return Response.json({ summary: summaryFor(cfg, record, 0) });
    }

    const record = await this.load();
    await this.expirePendingIfDue(record);
    const cfg = this.cfg(record);
    const me = this.playerIndex(record, body.userId);
    if (me < 0 || !cfg) return Response.json({ error: 'Game not found' }, { status: 404 });

    if (op === 'get') {
      const reveal = record.status === 'over' && !!(record.unseen && record.unseen[me]);
      if (body.seen) await this.markSeen(record, me);
      if (body.since && body.since === record.version) return Response.json({ ...viewFor(cfg, record, me, false), unchanged: true });
      return Response.json({ ...viewFor(cfg, record, me, true), ...(reveal ? { unseen: true } : {}) });
    }

    if (op === 'respond') {
      if (record.status !== 'pending') return Response.json({ error: 'This challenge is no longer open', ...viewFor(cfg, record, me, true) }, { status: 409 });
      if (me === 0 || isBot(record.players[me])) return Response.json({ error: 'Only an invited player can answer' }, { status: 403 });
      const acc = acceptedOf(record);
      if (acc[me]) return Response.json({ error: 'You’ve already accepted — waiting for the others', ...viewFor(cfg, record, me, false) }, { status: 409 });
      if (!body.accept) {
        record.status = 'declined';
        record.declinedBy = me;
      } else {
        acc[me] = true;
        record.accepted = acc;
        record.version += 1;
        if (acc.every(Boolean)) this.start(cfg, record);
      }
      await this.persist(record);
      await this.scheduleAlarm(record);
      await this.publishLobbies(record);
      this.broadcast(record, me);
      return Response.json(viewFor(cfg, record, me, true));
    }

    if (op === 'resign') {
      if (record.status === 'pending') {
        record.status = me === 0 ? 'cancelled' : 'declined';
        if (me !== 0) record.declinedBy = me;
      } else if (record.status === 'active' && record.players[me].left) {
        return Response.json({ error: 'You’ve already left this game', ...viewFor(cfg, record, me, false) }, { status: 409 });
      } else if (record.status === 'active' && (record.players.length > 2 || cfg.coop)) {
        this.leaveSeat(cfg, record, me, 'resign');
        record.version += 1;
      } else if (record.status === 'active') this.finish(cfg, record, 1 - me, 'resign');
      else return Response.json({ error: 'This game is already over', ...viewFor(cfg, record, me, false) }, { status: 409 });
      if (record.unseen) record.unseen[me] = false;
      await this.persist(record);
      await this.scheduleAlarm(record);
      await this.publishLobbies(record);
      this.broadcast(record, me);
      return Response.json(viewFor(cfg, record, me, true));
    }

    if (op === 'act') {
      const out = await this.applyAction(record, me, body);
      return Response.json(out.body, { status: out.status });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  async applyAction(record, me, body, socket) {
    const cfg = this.cfg(record);
    const fresh = (error, status = 409) => ({ status, body: { error, ...viewFor(cfg, record, me, true) } });
    if (record.status !== 'active') return fresh('This game is not in progress');
    if (record.players[me].left) return fresh('You left this game — the computer plays your seat now.', 403);
    if (Number(body.base) !== record.version) return fresh('The game moved on — here is the latest.');
    const a = cfg.cleanAction(body.a);
    if (!a) return fresh('That isn’t a valid action.', 400);
    const state = record.state;
    const mine = cfg.waitingOn ? cfg.waitingOn(state).includes(me) : state.turn === me;
    if (!cfg.offTurnOk(a) && !mine) return fresh('It’s not your turn.');
    const why = cfg.legalOk(cfg.E, state, me, a);
    if (why) return fresh(why);
    const prevTurn = record.turn;
    const prevRound = cfg.roundOf(state);
    if (me === state.turn && record.misses) record.misses[me] = 0;
    try {
      cfg.E.apply(state, me, a);
    } catch (e) {
      return fresh(e.message || 'Illegal move.', 400);
    }
    cfg.afterApply(state, me, a);
    record.movedBy = me;
    const steps = [snapshot(state, me)];
    const botMoves = this.runBots(cfg, record, steps);
    const shown = botMoves ? steps : null;
    record.version += 1;
    record.turn = cfg.turnOf(state);
    if (state.phase === 'over') this.finishFromState(cfg, record);
    if (record.unseen) record.unseen[me] = false;
    const newTurn = record.turn !== prevTurn || cfg.roundOf(state) !== prevRound || botMoves > 0;
    if (record.status === 'active' && record.mode === 'quick' && newTurn) record.deadline = Date.now() + QUICK_TURN_MS;
    await this.persist(record);
    if (record.status === 'over' || newTurn || record.botCall) await this.scheduleAlarm(record);
    if (record.status === 'over' || newTurn) await this.publishLobbies(record);
    this.broadcast(record, me, socket, shown);
    return { status: 200, body: viewFor(cfg, record, me, true, shown) };
  }

  async turnTimedOut(record) {
    const cfg = this.cfg(record);
    if (!cfg) return;
    if (Date.now() < record.deadline - 1000) return this.scheduleAlarm(record);
    const state = record.state;
    const steps = [];
    if (cfg.allAtOnce && cfg.allAtOnce(state)) {
      // Out of time for a decision everyone makes together: the computer makes it for whoever hasn't.
      cfg.waitingOn(state).forEach((j) => {
        try {
          cfg.E.apply(state, j, cfg.E.aiChoose(state, j, 'normal'));
        } catch {
          /* already decided */
        }
      });
      this.runBots(cfg, record, steps);
      record.turn = cfg.turnOf(state);
      if (state.phase === 'over') this.finishFromState(cfg, record);
      else record.deadline = Date.now() + QUICK_TURN_MS;
      record.version += 1;
      await this.persist(record);
      await this.scheduleAlarm(record);
      await this.publishLobbies(record);
      this.broadcast(record, null, null, steps.length ? steps : null);
      return;
    }
    if (cfg.answering && cfg.answering(state)) {
      // Out of time to answer a claim: whoever hasn't called "Unmask!" lets it pass.
      cfg.waitingOn(state).filter((j) => !isBot(record.players[j])).forEach((j) => {
        try {
          cfg.E.apply(state, j, { t: 'pass' });
        } catch {
          /* already answered */
        }
      });
      this.runBots(cfg, record, steps);
      record.turn = cfg.turnOf(state);
      if (state.phase === 'over') this.finishFromState(cfg, record);
      else record.deadline = Date.now() + QUICK_TURN_MS;
      record.version += 1;
      await this.persist(record);
      await this.scheduleAlarm(record);
      await this.publishLobbies(record);
      this.broadcast(record, null, null, steps.length ? steps : null);
      return;
    }
    const pi = cfg.turnOf ? cfg.turnOf(state) : state.turn;
    record.misses = record.misses || record.players.map(() => 0);
    record.misses[pi] = (record.misses[pi] || 0) + 1;
    if (isBot(record.players[pi])) {
      this.runBots(cfg, record, steps);
      record.turn = cfg.turnOf(state);
      if (state.phase === 'over') this.finishFromState(cfg, record);
      else record.deadline = Date.now() + QUICK_TURN_MS;
    } else if (record.misses[pi] >= QUICK_MAX_MISSES && record.players.length > 2) {
      this.leaveSeat(cfg, record, pi, 'timeout');
    } else if (record.misses[pi] >= QUICK_MAX_MISSES) {
      this.finish(cfg, record, 1 - pi, 'timeout');
    } else {
      if (state.log) state.log.push(cfg.logEntry(state, `${state.players[pi].name} ran out of time, so the computer took the turn.`, pi));
      const mark = cfg.roundOf(state);
      const turn0 = state.turn;
      for (let i = 0; i < 40 && state.phase !== 'over' && state.turn === turn0 && cfg.roundOf(state) === mark; i++) {
        try {
          let a;
          if (cfg.key === 'heroes' && state.players[pi].idOffer) {
            a = { t: 'identity', id: state.players[pi].idOffer[0] };
          } else {
            a = cfg.E.aiChoose(state, pi, 'easy');
          }
          if (!a) break;
          cfg.E.apply(state, pi, a);
          steps.push(snapshot(state, pi));
        } catch {
          break;
        }
      }
      this.runBots(cfg, record, steps);
      record.turn = cfg.turnOf(state);
      if (state.phase === 'over') this.finishFromState(cfg, record);
      else record.deadline = Date.now() + QUICK_TURN_MS;
    }
    record.version += 1;
    await this.persist(record);
    await this.scheduleAlarm(record);
    await this.publishLobbies(record);
    this.broadcast(record, null, null, steps.length ? steps : null);
  }

  async webSocketMessage(ws, message) {
    const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || (msg.type !== 'act' && msg.type !== 'seen')) return;
    const record = await this.load();
    const [uid] = this.ctx.getTags(ws);
    const me = this.playerIndex(record, uid);
    if (me < 0) return;
    if (msg.type === 'seen') return void (await this.markSeen(record, me));
    const out = await this.applyAction(record, me, msg, ws);
    try {
      ws.send(JSON.stringify(out.status === 200 ? { type: 'ack', ...out.body } : { type: 'reject', ...out.body }));
    } catch {
      /* closed */
    }
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code, reason); } catch { /* already closed */ }
  }

  async alarm() {
    const record = await this.load();
    if (!record) return;
    if (record.status === 'active' && remindersDue(record)) await this.remind(record);
    if (record.status === 'active' && record.botCall && Date.now() >= record.botCall.at - 50) return this.botCallDue(record);
    if (record.status === 'active' && record.deadline) return this.turnTimedOut(record);
    if (record.status !== 'pending') return this.scheduleAlarm(record);
    if (Date.now() < record.createdAt + pendingTtl(record) - 1000) {
      await this.scheduleAlarm(record);
      return;
    }
    record.status = 'expired';
    await this.persist(record);
    await this.scheduleAlarm(record);
    await this.publishLobbies(record);
    this.broadcast(record, null);
  }
}

export class LabLobby {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const op = url.pathname;
    if (op === '/history') {
      return Response.json({ items: (await this.storage.get('history')) || [] });
    }
    if (op === '/record' && request.method === 'POST') {
      const { item, board } = await request.json();
      await this.addHistory(item, board || null);
      return Response.json({ ok: true });
    }
    const games = (await this.storage.get('games')) || {};
    if (op === '/list') {
      return Response.json({ games: Object.values(games).sort((a, b) => b.updatedAt - a.updatedAt) });
    }
    if (op === '/upsert' && request.method === 'POST') {
      const s = await request.json();
      if (!s || !s.id) return Response.json({ error: 'bad summary' }, { status: 400 });
      const { history, ...summary } = s;
      if (history) await this.addHistory(history);
      games[s.id] = summary;
      Object.values(games)
        .filter((g) => g.status !== 'pending' && g.status !== 'active' && !g.unseen)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(LOBBY_KEEP_FINISHED)
        .forEach((g) => { delete games[g.id]; });
      await this.storage.put('games', games);
      return Response.json({ ok: true });
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  async addHistory(item) {
    if (!item || !item.id) return;
    const list = (await this.storage.get('history')) || [];
    if (list.some((h) => h.id === item.id)) return;
    list.unshift(item);
    await this.storage.put('history', list.slice(0, HISTORY_KEEP));
  }
}
