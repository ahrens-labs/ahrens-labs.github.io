// Mythvale — mythical creature territory game (no DOM).
(function (root) {
  'use strict';

  function Factions() { return root.MythvaleFactions; }
  function Cards() { return root.MythvaleCards; }
  function Res() { return root.MythvaleResources; }
  const SAVE_V = 28;
  /** Hex map radius for a full four-player match (91 hexes). */
  const BOARD_RADIUS = 5;

  function hexCountForRadius(radius) {
    const r = radius | 0;
    return r < 1 ? 1 : 3 * r * (r + 1) + 1;
  }

  function boardRadiusForPlayers(count) {
    const n = Math.min(4, Math.max(2, count | 0));
    if (n >= 4) return BOARD_RADIUS;
    if (n === 3) return BOARD_RADIUS - 1;
    return BOARD_RADIUS - 2;
  }

  function tileCountForPlayers(count) {
    return hexCountForRadius(boardRadiusForPlayers(count));
  }
  const GLORY_WIN = 25;
  const DRAGON_OMEN_GEMS_PER_HOARD = 1;
  /** Fairy end-of-turn Ledger: +1 per this many hexes you own (paint fights matter). */
  const FAIRY_LEDGER_HEX_CHUNK = 8;
  const DEFAULT_AP = 5;

  const TERRAINS = ['plains', 'forest', 'mountain', 'water', 'wild'];
  /** Relative frequency: plains > forest > mountain > water (wild = scarce ruins/bogs). */
  const TERRAIN_WEIGHT = { plains: 8, forest: 7, mountain: 4, wild: 2, water: 1 };
  const LEGACY_TERRAIN = { grove: 'forest', ruins: 'wild', swamp: 'wild' };
  /** Movement / rules blurbs for UI */
  const TERRAIN_RULES = {
    plains: { label: 'Plains', marchExtra: 0, musterExtra: 0, note: 'Open meadows — normal movement; Fairies sparkle here.' },
    forest: { label: 'Forest', marchExtra: 0, musterExtra: 0, note: 'Woods — Elves defend +1; Unicorn blessings & gleam rush.' },
    mountain: { label: 'Mountain', marchExtra: 1, musterExtra: 1, note: '+1 AP to enter or muster; defender +1 in battle.' },
    water: { label: 'Water', marchExtra: null, musterExtra: null, note: 'Impassable (Kraken: only along tentacles).' },
    wild: { label: 'Wild', marchExtra: 1, musterExtra: 1, note: 'Ruins and bogs — +1 AP; Goblins score warriors here.' },
  };
  const AP_COST = {
    muster: 2,
    build: 2,
    bless_grove: 3,
    sparkle: 1,
    tentacle: 1,
    kindle: 1,
    flame_sweep: 1,
    peak_flight: 2,
    smash: 1,
    gleam_rush: 2,
    arrow_shot: 1,
    soar: 1,
    pixie_lift: 1,
    undertow: 2,
    glamour_swap: 2,
    mob_shift: 2,
    prophesy: 1,
    bulwark: 1,
    raid: 1,
    gather_wood: 1,
    gather_stone: 1,
    gather_gold: 1,
    crown_herald: 2,
    battle: 1,
  };
  const STRUCTURE_BY_FACTION = {
    dragon: 'hoard',
    unicorn: 'sanctum',
    elf: 'outpost',
    goblin: 'warren',
    phoenix: 'pyre',
    griffin: 'aerie',
    kraken: 'pool',
    troll: 'bridge',
    sphinx: 'obelisk',
  };
  /** AP + Wood/Stone/Gold per structure type (not all peoples pay the same). */
  const BUILD_BY_SUBTYPE = {
    pyre: { ap: 1, wood: 1, stone: 0, gold: 0 },
    obelisk: { ap: 2, wood: 1, stone: 0, gold: 1 },
    outpost: { ap: 2, wood: 1, stone: 1, gold: 0 },
    sanctum: { ap: 2, wood: 2, stone: 0, gold: 1 },
    aerie: { ap: 2, wood: 1, stone: 1, gold: 1 },
    bridge: { ap: 2, wood: 2, stone: 1, gold: 0 },
    warren: { ap: 2, wood: 2, stone: 0, gold: 1 },
    pool: { ap: 2, wood: 1, stone: 2, gold: 0 },
    hoard: { ap: 2, wood: 1, stone: 1, gold: 1 },
  };
  /** Minimum assault threshold for any structure (before adjacent enemies and shields). */
  const STRUCTURE_BASE_DEFENSE = 2;

  function buildSpec(subtype) {
    const s = BUILD_BY_SUBTYPE[subtype];
    if (s) return { ap: s.ap, wood: s.wood || 0, stone: s.stone || 0, gold: s.gold || 0 };
    return { ap: AP_COST.build, wood: 1, stone: 1, gold: 1 };
  }

  function buildApCost(subtype) {
    return buildSpec(subtype).ap;
  }

  function buildResourceCost(subtype) {
    const s = buildSpec(subtype);
    return { wood: s.wood, stone: s.stone, gold: s.gold };
  }

  function buildCostForFaction(factionId) {
    const subtype = STRUCTURE_BY_FACTION[factionId];
    if (!subtype) return null;
    return buildSpec(subtype);
  }
  const UNICORN_GLEAM_MAX_STEPS = 2;

  const GLORY_MAX = GLORY_WIN;

  const AXIAL = [
    [1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1],
  ];

  function rnd(state) {
    let t = (state.seed = (state.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const rint = (state, n) => Math.floor(rnd(state) * n);
  const rollD6 = (state) => 1 + rint(state, 6);

  function axialKey(q, r) { return `${q},${r}`; }
  function axialDist(a, b) {
    return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
  }

  function rebuildTileIndex(state) {
    if (!state?.tiles) return;
    const tileByKey = Object.create(null);
    state.tiles.forEach((t) => {
      tileByKey[axialKey(t.q, t.r)] = t;
    });
    state.tileByKey = tileByKey;
  }

  function tileAt(state, q, r) {
    if (!state) return null;
    const key = axialKey(q, r);
    if (state.tileByKey && state.tileByKey[key]) return state.tileByKey[key];
    for (let i = 0; i < state.tiles.length; i++) {
      const t = state.tiles[i];
      if (t.q === q && t.r === r) return t;
    }
    return null;
  }

  /** Six axial neighbors of this hex (coordinates only). */
  function neighbors(tile) {
    return AXIAL.map(([dq, dr]) => ({ q: tile.q + dq, r: tile.r + dr }));
  }

  /** Resolved board tiles adjacent to `tile` (skips off-map). */
  function neighborTiles(state, tile) {
    if (!tile || !state) return [];
    const out = [];
    neighbors(tile).forEach((nb) => {
      const t = tileAt(state, nb.q, nb.r);
      if (t) out.push(t);
    });
    return out;
  }

  function tilesAdjacent(a, b) {
    return !!(a && b && neighbors(a).some((n) => n.q === b.q && n.r === b.r));
  }

  function isLandTerrain(tile) {
    return !!(tile && tile.terrain !== 'water');
  }

  function hasLandNeighbor(state, tile) {
    return neighborTiles(state, tile).some((t) => isLandTerrain(t));
  }

  /** Warriors and Heralds may not stand on water or a land hex surrounded only by water. */
  function legalMoverStand(state, tile) {
    return isLandTerrain(tile) && hasLandNeighbor(state, tile);
  }

  /** Break single-tile (or trapped) land islands so units are never marooned. */
  function fixWaterTrappedLand(state) {
    let changed = true;
    let guard = 0;
    while (changed && guard < 256) {
      changed = false;
      guard += 1;
      for (const tile of state.tiles) {
        if (!isLandTerrain(tile) || hasLandNeighbor(state, tile)) continue;
        const waterN = neighborTiles(state, tile).filter((t) => t.terrain === 'water');
        if (!waterN.length) continue;
        waterN.sort((a, b) => a.q - b.q || a.r - b.r || a.id - b.id);
        waterN[0].terrain = 'plains';
        changed = true;
      }
    }
  }

  function findMoverSpawnSite(state, preferred, { emptyOnly = false } = {}) {
    const origin = preferred || { q: 0, r: 0 };
    const ranked = state.tiles.slice().sort((a, b) => {
      const da = axialDist(a, origin);
      const db = axialDist(b, origin);
      return da - db || a.id - b.id;
    });
    const ok = (t) => (!emptyOnly || emptyHex(t)) && legalMoverStand(state, t);
    return ranked.find(ok) || ranked.find((t) => (!emptyOnly || emptyHex(t)) && isLandTerrain(t)) || null;
  }

  function rescueMoversFromBadTiles(state) {
    fixWaterTrappedLand(state);
    state.tiles.forEach((tile) => {
      const p = tile.piece;
      if (!p || !isMover(p)) return;
      if (legalMoverStand(state, tile)) return;
      const seat = p.seat;
      const fresh = !!p.fresh;
      const herald = p.kind === 'herald';
      tile.piece = null;
      const dest = state.tiles.find((t) => emptyHex(t) && legalMoverStand(state, t) && t.owner === seat)
        || state.tiles.find((t) => emptyHex(t) && legalMoverStand(state, t));
      if (!dest) return;
      if (herald) dest.piece = { kind: 'herald', seat };
      else placeWarrior(state, dest, seat, { fresh });
    });
  }

  function pickTerrain(state) {
    const pool = [];
    TERRAINS.forEach((t) => {
      const w = TERRAIN_WEIGHT[t] || 1;
      for (let i = 0; i < w; i++) pool.push(t);
    });
    return pool[rint(state, pool.length)];
  }

  function buildBoard(state, radius) {
    const tiles = [];
    const tileByKey = {};
    for (let r = -radius; r <= radius; r++) {
      for (let q = Math.max(-radius, -r - radius); q <= Math.min(radius, -r + radius); q++) {
        const dist = axialDist({ q, r }, { q: 0, r: 0 });
        let terrain = pickTerrain(state);
        if (dist === radius && rnd(state) < 0.22) terrain = 'water';
        const id = tiles.length;
        const tile = {
          id,
          q,
          r,
          terrain,
          owner: null,
          piece: null,
          markers: {},
          summit: terrain === 'mountain' && dist >= 2 && rnd(state) < 0.25,
        };
        tiles.push(tile);
        tileByKey[axialKey(q, r)] = tile;
      }
    }
    state.tiles = tiles;
    state.tileByKey = tileByKey;
    fixWaterTrappedLand(state);
  }

  function spawnCoords(count, radius) {
    const d = Math.max(1, (radius | 0) - 1);
    const four = [
      { q: -d, r: 0 },
      { q: d, r: 0 },
      { q: 0, r: -d },
      { q: 0, r: d },
    ];
    const three = [
      { q: 0, r: -d },
      { q: d, r: 0 },
      { q: -d, r: d },
    ];
    if (count <= 2) return [four[0], four[1]];
    if (count === 3) return three;
    return four;
  }

  function factionDef(state, seat) {
    const p = state.players[seat];
    return Factions() && p ? Factions().byId[p.factionId] : null;
  }

  function gloryTarget(_seat, _state) {
    return GLORY_WIN;
  }

  function awardGlory(state, seat, amount, message) {
    const n = amount | 0;
    if (n <= 0 || !state.players[seat]) return;
    state.players[seat].glory = (state.players[seat].glory || 0) + n;
    log(state, seat, message || `+${n} Glory.`);
    checkWin(state);
  }

  function hasOpponent(state, seat) {
    if (!state?.players) return false;
    for (let i = 0; i < state.players.length; i++) {
      if (i !== seat && state.players[i]) return true;
    }
    return false;
  }

  function isEnemyPiece(piece, seat) {
    return !!(piece && piece.seat != null && piece.seat !== seat);
  }

  /** Ash left when your Phoenix warriors fell (card-placed ash has no ashFrom). */
  function phoenixFallenAshMarkers(state, seat) {
    return state.tiles.filter((t) => t.markers?.ash && t.markers.ashFrom === seat);
  }

  const GOBLIN_LEDGER_WARRIORS_PER_GLORY = 7;
  const UNICORN_GLORY_PER_FOREST_BLESS = 2;
  const ELF_ARROW_HIT_D6_MIN = 4;
  /** d6 hit chance for Elf Arrow Shot (and Hail Volley). */
  const ELF_ARROW_HIT_CHANCE = (6 - ELF_ARROW_HIT_D6_MIN + 1) / 6;

  function goblinLedgerGloryFromMovers(n) {
    return Math.floor((n || 0) / GOBLIN_LEDGER_WARRIORS_PER_GLORY);
  }

  function goblinWarriorsUntilNextLedgerGlory(n) {
    const stack = Math.max(0, n | 0);
    const rem = stack % GOBLIN_LEDGER_WARRIORS_PER_GLORY;
    return rem === 0 ? GOBLIN_LEDGER_WARRIORS_PER_GLORY : GOBLIN_LEDGER_WARRIORS_PER_GLORY - rem;
  }

  function goblinDawnSpawnCapacity(state, seat) {
    let slots = 0;
    state.tiles.forEach((t) => {
      if (t.piece?.kind === 'structure' && t.piece.subtype === 'warren' && t.piece.seat === seat) {
        slots += warrenAdjacentSpawnHexes(state, t).length;
      }
    });
    return slots;
  }

  /** Every adjacent empty land hex a Warren can spill a goblin onto at dawn (not water). */
  function warrenAdjacentSpawnHexes(state, warrenTile) {
    return neighborTiles(state, warrenTile)
      .filter((nt) => nt.terrain !== 'water' && emptyHex(nt))
      .sort((a, b) => a.id - b.id);
  }

  function goblinWarrenCount(state, seat) {
    return state.tiles.filter((t) => (
      t.piece?.kind === 'structure' && t.piece.subtype === 'warren' && t.piece.seat === seat
    )).length;
  }

  function warrenBuildTerrainOk(terrain) {
    return terrain === 'wild' || terrain === 'plains';
  }

  /** Instant Glory only when building on wild (plains Warrens still count toward warren total). */
  function warrenBuildGrantsGlory(terrain) {
    return terrain === 'wild';
  }

  /** Glory awarded the moment a Warren is built on wild (warrenCount includes the new Warren). */
  function goblinGloryOnWarrenBuilt(warrenCountOnMap) {
    const n = warrenCountOnMap | 0;
    if (n < 1) return 0;
    return n >= 3 ? 2 : 1;
  }

  /** Empty adjacent land hexes a new Warren would spill onto each dawn. */
  function warrenSpawnSlotCount(state, tile) {
    if (!tile) return 0;
    return warrenAdjacentSpawnHexes(state, tile).length;
  }

  function playerFactionId(state, seat) {
    return state.players[seat]?.factionId;
  }

  function tileTouchedByRivalForce(state, tile, seat) {
    if (!tile) return false;
    return neighborTiles(state, tile).some((t) => t.piece && t.piece.seat !== seat);
  }

  const GLORY_DESTROY_ENEMY_STRUCTURE = 1;

  /** Every people: +1 Glory per enemy structure removed; trophy bonuses may add on top. */
  function gloryOnEnemyStructureDestroyed(state, destroyerSeat, tile, destroyedPiece) {
    const st = destroyedPiece || tile?.piece;
    if (!st || st.kind !== 'structure' || !isEnemyPiece(st, destroyerSeat)) return 0;
    let extra = 0;
    const fid = playerFactionId(state, destroyerSeat);
    let label = 'Structure destroyed';
    if (st.subtype === 'hoard') {
      extra = 1;
      label = 'Hoard plundered';
    } else if (fid === 'dragon' && tile?.terrain === 'mountain') {
      extra = 1;
      label = 'Peak scorched';
    } else if ((st.shield || 0) > 0) {
      label = 'Bulwark broken';
    }
    const total = GLORY_DESTROY_ENEMY_STRUCTURE + extra;
    awardGlory(state, destroyerSeat, total, `${label} (+${total} Glory).`);
    return total;
  }

  function gloryOnEnemyStructureDestroyedFromSweep(state, destroyerSeat, tile, destroyedPiece) {
    const st = destroyedPiece || tile?.piece;
    if (!st || st.kind !== 'structure' || !isEnemyPiece(st, destroyerSeat)) return 0;
    let extra = 0;
    const fid = playerFactionId(state, destroyerSeat);
    let label = 'Structure scorched';
    if (st.subtype === 'hoard') {
      extra = 1;
      label = 'Hoard scorched';
    } else if (fid === 'dragon' && tile?.terrain === 'mountain') {
      extra = 1;
      label = 'Peak scorched';
    } else if ((st.shield || 0) > 0) {
      label = 'Shielded works burned';
    }
    const total = GLORY_DESTROY_ENEMY_STRUCTURE + extra;
    awardGlory(state, destroyerSeat, total, `${label} (+${total} Glory).`);
    return total;
  }

  /** Glory for deeds rivals fight to stop — not for doing your basic battle plan. */
  function gloryOnBattleWon(state, attackerSeat, fromTile, toTile, result) {
    if (!result?.won || !toTile) return;
    const defPiece = toTile.piece;
    const defSeat = defPiece?.seat;
    if (defSeat == null || defSeat === attackerSeat) return;
    if (result.kind === 'warrior') {
      if (toTile.summit) {
        awardGlory(state, attackerSeat, 2, 'Summit seized in battle (+2 Glory).');
      }
    } else if (result.kind === 'structure' && defPiece) {
      gloryOnEnemyStructureDestroyed(state, attackerSeat, toTile, defPiece);
    }
  }

  function gloryOnBattleDefended(state, defenderSeat, fromTile, toTile, result) {
    if (!result || result.won || defenderSeat == null) return;
    if (playerFactionId(state, defenderSeat) !== 'unicorn') return;
    if (result.kind !== 'warrior' && result.kind !== 'structure') return;
    awardGlory(state, defenderSeat, 1, 'Defended against attack (+1 Glory).');
  }

  function flameSweepAdjacentStructures(state, fromTile, actorSeat) {
    const out = [];
    neighbors(fromTile).forEach((n) => {
      const t = tileAt(state, n.q, n.r);
      if (t?.piece?.kind === 'structure' && isEnemyPiece(t.piece, actorSeat)) out.push(t);
    });
    return out;
  }

  function canFlameSweepFrom(state, seat, fromId) {
    const from = state.tiles[fromId];
    if (!from?.piece || from.piece.seat !== seat || !isMover(from.piece)) return false;
    return flameSweepAdjacentStructures(state, from, seat).length > 0;
  }

  function emptyHex(tile) {
    return tile && !tile.piece;
  }

  function isMover(piece) {
    return piece && (piece.kind === 'warrior' || piece.kind === 'herald');
  }

  /** Gather requires your warrior standing on the resource hex (not a structure or Herald). */
  function warriorOnTile(tile, seat) {
    const p = tile?.piece;
    return !!(p && p.kind === 'warrior' && p.seat === seat);
  }

  function warriorCount(state, seat) {
    return state.tiles.filter((t) => t.piece && isMover(t.piece) && t.piece.seat === seat).length;
  }

  function heraldAlive(state, seat) {
    return state.tiles.some((t) => t.piece?.kind === 'herald' && t.piece.seat === seat);
  }

  function unicornHeraldOnBlessed(state, seat) {
    return state.tiles.some((t) => (
      t.piece?.kind === 'herald' && t.piece.seat === seat
      && t.owner === seat && t.terrain === 'forest' && t.markers?.blessing
    ));
  }

  /** Forest hexes a Sanctum blesses: its hex and every adjacent forest. */
  function sanctumBlessTargets(state, sanctumTile) {
    const out = [];
    const consider = (t) => {
      if (t?.terrain === 'forest' && !out.includes(t)) out.push(t);
    };
    if (sanctumTile) consider(sanctumTile);
    if (sanctumTile) neighborTiles(state, sanctumTile).forEach(consider);
    return out;
  }

  function sanctumNewBlessingCount(state, sanctumTile) {
    return sanctumBlessTargets(state, sanctumTile).filter((t) => !t.markers?.blessing).length;
  }

  function unicornBlessInstantGlory(newlyBlessedCount) {
    return (newlyBlessedCount | 0) * UNICORN_GLORY_PER_FOREST_BLESS;
  }

  /** Score a forest hex for Sanctum placement (higher = more new blessings / better cluster). */
  function unicornSanctumSiteScore(state, seat, tile) {
    if (!tile || tile.terrain !== 'forest' || !emptyHex(tile)) return -99;
    if (!legalBuildPlacement(state, seat, tile.id)) return -99;
    const newBless = sanctumNewBlessingCount(state, tile);
    if (newBless <= 0) return -12;
    let score = newBless * 16;
    const adj = neighborTiles(state, tile);
    const forestAdj = adj.filter((t) => t.terrain === 'forest').length;
    score += forestAdj * 2.2;
    const ownedNew = adj.filter((t) => (
      t.terrain === 'forest' && t.owner === seat && !t.markers?.blessing
    )).length;
    score += ownedNew * 3.5 + (tile.owner === seat ? 1.5 : 0);
    const sanctums = state.tiles.filter((t) => (
      t.piece?.kind === 'structure' && t.piece.subtype === 'sanctum' && t.piece.seat === seat
    )).length;
    if (sanctums >= 4) score -= 8;
    else if (sanctums >= 2) score -= 3;
    const need = aiGloryStillNeeded(state, seat);
    if (need > 0 && newBless >= 2) score += 6;
    if (newBless === 1 && blessedOwnedForestCount(state, seat) >= 6) score -= 4;
    return score;
  }

  function blessedOwnedForestCount(state, seat) {
    return state.tiles.filter((t) => (
      t.owner === seat && t.terrain === 'forest' && t.markers?.blessing
    )).length;
  }

  function aiUnicornSanctumBuildMinScore(state, seat) {
    const need = aiGloryStillNeeded(state, seat);
    if (need <= 0) return 10;
    if (need >= 8) return 5;
    return 7;
  }

  /** @returns {boolean} newly blessed */
  function blessForestHex(state, seat, tile, opts = {}) {
    if (!tile || tile.terrain !== 'forest') return false;
    const fresh = !tile.markers?.blessing;
    tile.markers.blessing = true;
    const award = opts.awardGlory !== false;
    if (fresh && award && playerFactionId(state, seat) === 'unicorn') {
      awardGlory(
        state,
        seat,
        UNICORN_GLORY_PER_FOREST_BLESS,
        `Forest blessed (+${UNICORN_GLORY_PER_FOREST_BLESS} Glory).`,
      );
    }
    return fresh;
  }

  function applySanctumBlessings(state, seat, sanctumTile) {
    const targets = sanctumBlessTargets(state, sanctumTile);
    let n = 0;
    targets.forEach((t) => {
      if (blessForestHex(state, seat, t, { awardGlory: false })) n++;
    });
    if (n > 0) {
      const g = unicornBlessInstantGlory(n);
      awardGlory(
        state,
        seat,
        g,
        n === 1
          ? `Sanctum blessed a forest (+${g} Glory).`
          : `Sanctum blessed ${n} forests (+${g} Glory).`,
      );
    } else if (targets.length) {
      log(state, seat, 'Sanctum raised (those forests were already blessed).');
    }
  }

  function hoardAdjacent(state, seat, tile) {
    return neighbors(tile).some((n) => {
      const t = tileAt(state, n.q, n.r);
      return t && t.piece?.kind === 'structure' && t.piece.subtype === 'hoard' && t.piece.seat === seat;
    });
  }

  function hexGatherUsedThisTurn(state, seat, tile) {
    if (!tile) return true;
    const tr = state.turnDeedTrack;
    if (!tr || tr.seat !== seat) return false;
    const ids = tr.gatheredTileIds;
    return Array.isArray(ids) && ids.includes(tile.id);
  }

  function markHexGathered(state, seat, tileId) {
    const tr = state.turnDeedTrack;
    if (!tr || tr.seat !== seat || tileId == null) return;
    if (!tr.gatheredTileIds) tr.gatheredTileIds = [];
    if (!tr.gatheredTileIds.includes(tileId)) tr.gatheredTileIds.push(tileId);
  }

  function canGatherWood(state, seat, tile) {
    if (hexGatherUsedThisTurn(state, seat, tile)) return false;
    if (!warriorOnTile(tile, seat)) return false;
    const fid = state.players[seat].factionId;
    if (tile.terrain === 'forest' && tile.owner === seat) return true;
    if (fid === 'goblin' && tile.terrain === 'wild' && tile.owner === seat) return true;
    return false;
  }

  function canGatherStone(state, seat, tile) {
    if (hexGatherUsedThisTurn(state, seat, tile)) return false;
    if (!warriorOnTile(tile, seat)) return false;
    return tile.terrain === 'mountain' && tile.owner === seat;
  }

  function canGatherGold(state, seat, tile) {
    if (hexGatherUsedThisTurn(state, seat, tile)) return false;
    if (!warriorOnTile(tile, seat)) return false;
    const fid = state.players[seat].factionId;
    if (tile.markers?.sparkle && tile.owner === seat) return true;
    if (tile.markers?.pass && tile.owner === seat) return true;
    if (tile.summit && tile.owner === seat) return true;
    if (tile.markers?.ash && tile.owner === seat && fid === 'phoenix') return true;
    if (coastal(tile, state)) return true;
    if (fid === 'dragon' && hoardAdjacent(state, seat, tile)) return true;
    return false;
  }

  function yieldGatherWood(state, seat, tile) {
    const fid = state.players[seat].factionId;
    let wood = 1;
    if (fid === 'elf') wood += 1;
    if (fid === 'goblin' && tile.terrain === 'wild') wood += 1;
    if (fid === 'unicorn' && tile.markers?.blessing) wood += 1;
    return { wood, stone: 0, gold: 0 };
  }

  function yieldGatherStone(state, seat, tile) {
    const fid = state.players[seat].factionId;
    let stone = 1;
    if (fid === 'troll' && tile.markers?.pass) stone += 1;
    let gold = 0;
    if (fid === 'dragon' && hoardAdjacent(state, seat, tile)) gold += 1;
    return { wood: 0, stone, gold };
  }

  function yieldGatherGold(state, seat, tile) {
    const fid = state.players[seat].factionId;
    let gold = 1;
    if (tile.markers?.sparkle) gold = 2;
    else if (tile.markers?.pass) gold = 2;
    else if (tile.summit && fid === 'griffin') gold = 2;
    else if (tile.markers?.ash && fid === 'phoenix') gold = 2;
    else if (coastal(tile, state) && fid === 'kraken') gold = 2;
    return { wood: 0, stone: 0, gold };
  }

  const GATHER_TYPES = ['gather_wood', 'gather_stone', 'gather_gold'];

  function gatherTypesLegalOnTile(state, seat, tileId) {
    return GATHER_TYPES.filter((gt) => legal(state, seat, { t: gt, tileId }));
  }

  function anyLegalGather(state, seat, gatherType) {
    if (state.apLeft < 1) return false;
    return state.tiles.some((t) => legal(state, seat, { t: gatherType, tileId: t.id }));
  }

  function previewGatherYield(state, seat, tile, gatherType) {
    if (!tile) return { wood: 0, stone: 0, gold: 0 };
    if (gatherType === 'gather_wood') return yieldGatherWood(state, seat, tile);
    if (gatherType === 'gather_stone') return yieldGatherStone(state, seat, tile);
    if (gatherType === 'gather_gold') return yieldGatherGold(state, seat, tile);
    return { wood: 0, stone: 0, gold: 0 };
  }

  /** Hex could pay a gather if a warrior stood here (ignores current occupant). */
  function tileGatherResourceAvailable(state, seat, tile, gatherType) {
    if (!tile || hexGatherUsedThisTurn(state, seat, tile)) return false;
    const fid = state.players[seat].factionId;
    if (gatherType === 'gather_wood') {
      if (tile.terrain === 'forest' && tile.owner === seat) return true;
      if (fid === 'goblin' && tile.terrain === 'wild' && tile.owner === seat) return true;
      return false;
    }
    if (gatherType === 'gather_stone') return tile.terrain === 'mountain' && tile.owner === seat;
    if (gatherType === 'gather_gold') {
      if (tile.markers?.sparkle && tile.owner === seat) return true;
      if (tile.markers?.pass && tile.owner === seat) return true;
      if (tile.summit && tile.owner === seat) return true;
      if (tile.markers?.ash && tile.owner === seat && fid === 'phoenix') return true;
      if (coastal(tile, state)) return true;
      if (fid === 'dragon' && hoardAdjacent(state, seat, tile)) return true;
      return false;
    }
    return false;
  }

  function aiBestGatherValueAtTile(state, seat, tile) {
    let best = 0;
    GATHER_TYPES.forEach((gt) => {
      if (!tileGatherResourceAvailable(state, seat, tile, gt)) return;
      const got = previewGatherYield(state, seat, tile, gt);
      const v = aiMarginalResourceUtility(state, seat, got) + aiGatherPlanBonus(state, seat, got) + 1.25;
      if (v > best) best = v;
    });
    return best;
  }

  function aiHasLegalGatherNow(state, seat) {
    if ((state.apLeft | 0) < AP_COST.gather_wood) return false;
    return state.tiles.some((t) => (
      warriorOnTile(t, seat) && GATHER_TYPES.some((gt) => legal(state, seat, { t: gt, tileId: t.id }))
    ));
  }

  function formatGatherYieldBrief(got) {
    const parts = [];
    if (got.wood) parts.push(`+${got.wood} Wood`);
    if (got.stone) parts.push(`+${got.stone} Stone`);
    if (got.gold) parts.push(`+${got.gold} Gold`);
    return parts.join(', ') || '';
  }

  function ownedAdjacent(state, seat, tile) {
    return neighbors(tile).some((n) => {
      const t = tileAt(state, n.q, n.r);
      return t && t.owner === seat;
    });
  }

  function forcesAdjacent(state, seat, tile) {
    return neighborTiles(state, tile).some((t) => {
      const p = t.piece;
      if (!p || p.seat !== seat) return false;
      return isMover(p) || p.kind === 'structure';
    });
  }

  function outpostAdjacent(state, seat, tile) {
    return neighbors(tile).some((n) => {
      const t = tileAt(state, n.q, n.r);
      return t && t.piece && t.piece.kind === 'structure' && t.piece.subtype === 'outpost' && t.piece.seat === seat;
    });
  }

  /** Elf Arrow Shot (and Hail Volley): shooter must stand next to your Outpost. */
  function canElfArrowFrom(state, seat, fromTile) {
    if (!fromTile?.piece || fromTile.piece.seat !== seat || fromTile.piece.kind !== 'warrior') return false;
    if (playerFactionId(state, seat) !== 'elf') return false;
    return outpostAdjacent(state, seat, fromTile);
  }

  /** Best deny weight among enemy warriors two hexes from this hex (if shooter stood here by an Outpost). */
  function elfArrowSnipeValueFromHex(state, seat, shooterHex) {
    if (!shooterHex || !outpostAdjacent(state, seat, shooterHex)) return 0;
    let best = 0;
    state.tiles.forEach((t) => {
      if (axialDist(shooterHex, t) !== 2) return;
      if (t.piece?.kind !== 'warrior' || t.piece.seat === seat) return;
      best = Math.max(best, aiOpponentPieceDeny(state, seat, t));
    });
    return best;
  }

  function elfHasLegalArrowShot(state, seat) {
    if (playerFactionId(state, seat) !== 'elf') return false;
    for (const from of state.tiles) {
      if (!canElfArrowFrom(state, seat, from)) continue;
      for (const dest of state.tiles) {
        if (axialDist(from, dest) !== 2) continue;
        if (dest.piece?.kind !== 'warrior' || dest.piece.seat === seat) continue;
        if (legal(state, seat, { t: 'arrow_shot', fromId: from.id, toId: dest.id })) return true;
      }
    }
    return false;
  }

  function elfOutpostCount(state, seat) {
    return state.tiles.filter((t) => (
      t.piece?.kind === 'structure' && t.piece.subtype === 'outpost' && t.piece.seat === seat
    )).length;
  }

  /** +N Glory when an Outpost is placed: N = how many Outposts you have on the map after this build (1st → 1, 2nd → 2, …). */
  function elfOutpostBuildGlory(outpostCountOnMap) {
    const n = outpostCountOnMap | 0;
    return n > 0 ? n : 0;
  }

  function elfGloryOnOutpostBuilt(state, seat) {
    return elfOutpostBuildGlory(elfOutpostCount(state, seat));
  }

  function coastal(tile, state) {
    return neighbors(tile).some((n) => {
      const t = tileAt(state, n.q, n.r);
      return t && t.terrain === 'water';
    });
  }

  /** +AP for entering wild/mountain (Goblins ignore wild; Elves ignore forest from Outpost on march only). */
  function moveDestinationExtra(state, seat, toTile, fromTile, { forMuster = false } = {}) {
    if (!toTile || toTile.terrain === 'water') return 0;
    const tr = TERRAIN_RULES[toTile.terrain];
    const pool = forMuster ? 'musterExtra' : 'marchExtra';
    if (!tr || tr[pool] == null) return 0;
    let extra = tr[pool] || 0;
    const fid = state.players[seat].factionId;
    if (!forMuster && fid === 'elf' && toTile.terrain === 'forest' && fromTile && outpostAdjacent(state, seat, fromTile)) {
      extra = 0;
    }
    if (fid === 'goblin' && toTile.terrain === 'wild') extra = 0;
    return extra;
  }

  function terrainExtraMarch(state, seat, toTile, fromTile) {
    if (!toTile || toTile.terrain === 'water') return null;
    return moveDestinationExtra(state, seat, toTile, fromTile, { forMuster: false });
  }

  function terrainMusterExtra(state, seat, tile) {
    return moveDestinationExtra(state, seat, tile, null, { forMuster: true });
  }

  function marchApCost(state, seat, fromId, toId) {
    const from = state.tiles[fromId];
    const to = state.tiles[toId];
    if (!from || !to) return 99;
    if (to.terrain === 'water') return 99;
    const extra = terrainExtraMarch(state, seat, to, from);
    if (extra == null) return 99;
    return 1 + extra;
  }

  function musterApCost(state, seat, tileOrId) {
    const tile = typeof tileOrId === 'number' ? state.tiles[tileOrId] : tileOrId;
    if (!tile || tile.terrain === 'water') return 99;
    return AP_COST.muster + terrainMusterExtra(state, seat, tile);
  }

  /** Muster sites by map rules only (ignores AP) — for map highlights. */
  function legalMusterPlacement(state, seat, tileId) {
    const tile = state.tiles[tileId];
    if (!tile || !emptyHex(tile) || !legalMoverStand(state, tile)) return false;
    if (!territoryOwnedBy(state, seat, tile)) return false;
    if (!forcesAdjacent(state, seat, tile)) return false;
    return true;
  }

  /** Free warrior placement at dawn when you have no warriors or Heralds left (after Warren spawns). */
  function legalReinforcePlacement(state, seat, tileId) {
    const tile = state.tiles[tileId];
    if (!tile || !emptyHex(tile)) return false;
    const fid = state.players[seat]?.factionId;
    if (!legalMoverStand(state, tile)) return false;
    if (territoryOwnedBy(state, seat, tile)) return true;
    if (tile.owner == null) return true;
    return forcesAdjacent(state, seat, tile);
  }

  function needsReinforceAtTurnStart(state, seat) {
    return warriorCount(state, seat) === 0;
  }

  function powerMoveApCost(state, seat, fromTile, toTile, baseAp) {
    if (!toTile || toTile.terrain === 'water') return 99;
    return baseAp + moveDestinationExtra(state, seat, toTile, fromTile, { forMuster: false });
  }

  function affordAp(state, cost, dry, needMsg) {
    if (cost <= 0) return true;
    if (state.apLeft < cost) {
      const msg = needMsg || `Need ${cost} AP (${state.apLeft} left).`;
      return dry ? false : { ok: false, error: msg };
    }
    return true;
  }

  function spendAp(state, cost) {
    if (cost > 0) state.apLeft -= cost;
  }

  function grantActionPoints(state, amount) {
    const n = amount | 0;
    if (n <= 0) return;
    if (state.apMax == null) state.apMax = state.apLeft ?? DEFAULT_AP;
    state.apLeft += n;
    state.apMax += n;
  }

  function log(state, seat, msg) {
    state.log = state.log || [];
    state.log.push({ seat, msg, turn: state.turn });
    if (state.log.length > 80) state.log.shift();
  }

  function freshActionStats(playerCount) {
    return Array.from({ length: playerCount }, () => ({ structures: {} }));
  }

  function ensureActionStats(state) {
    if (!state.players?.length) return;
    if (!Array.isArray(state.actionStats) || state.actionStats.length !== state.players.length) {
      state.actionStats = freshActionStats(state.players.length);
    }
    state.actionStats.forEach((st) => {
      if (!st.structures) st.structures = {};
    });
  }

  function recordActionStat(state, seat, action) {
    if (!action?.t || !Number.isInteger(seat) || seat < 0) return;
    ensureActionStats(state);
    const st = state.actionStats[seat];
    const inc = (key, n = 1) => { st[key] = (st[key] || 0) + n; };
    const t = action.t;
    if (t === 'battle_resolve') {
      inc(action.advance ? 'battleAdvance' : 'battleHold');
      return;
    }
    if (t === 'build') {
      inc('build');
      const subtype = STRUCTURE_BY_FACTION[state.players[seat]?.factionId];
      if (subtype) st.structures[subtype] = (st.structures[subtype] || 0) + 1;
      return;
    }
    if (t === 'playCard') {
      inc('playCard');
      return;
    }
    if (t === 'arrow_shot' && state.players[seat]?.factionId === 'elf') {
      inc('arrowShot');
      return;
    }
    const keyByType = {
      muster: 'muster',
      march: 'march',
      battle: 'battle',
      endTurn: 'endTurn',
      reinforce: 'reinforce',
      gather_wood: 'gatherWood',
      gather_stone: 'gatherStone',
      gather_gold: 'gatherGold',
      playCard: 'playCard',
      bless_grove: 'blessGrove',
      gleam_rush: 'gleamRush',
      crown_herald: 'crownHerald',
      sparkle: 'sparkle',
      tentacle: 'tentacle',
      kindle: 'kindle',
      flame_sweep: 'flameSweep',
      peak_flight: 'peakFlight',
      smash: 'smash',
      soar: 'soar',
      pixie_lift: 'pixieLift',
      glamour_swap: 'glamourSwap',
      undertow: 'undertow',
      mob_shift: 'mobShift',
      raid: 'raid',
      prophesy: 'prophesy',
      riddle_payout: 'riddlePayout',
      bulwark: 'bulwark',
      arrow_shot: 'arrowShot',
    };
    const key = keyByType[t] || t;
    inc(key);
  }

  function applySucceeded(result, dry) {
    if (dry) return false;
    if (result === true) return true;
    return !!(result && result.ok === true);
  }

  function affordResources(state, seat, cost, dry, needMsg) {
    if (!Res()) return true;
    const c = cost || Res().zero();
    const total = (c.wood || 0) + (c.stone || 0) + (c.gold || 0);
    if (total <= 0) return true;
    const p = state.players[seat];
    if (!Res().canAfford(p, c)) {
      const have = Res().amounts(p);
      const msg = needMsg || `Need ${Res().formatCost(c, 'glyph')} (you have ${Res().formatCost(have, 'glyph')}).`;
      return dry ? false : { ok: false, error: msg };
    }
    return true;
  }

  function spendResources(state, seat, cost) {
    if (!Res() || !cost) return;
    const p = state.players[seat];
    Res().initPlayer(p);
    Res().TYPES.forEach((t) => { p.factionState[t] -= cost[t] || 0; });
  }

  function gainResources(state, seat, cost) {
    if (!Res() || !cost) return;
    const p = state.players[seat];
    Res().initPlayer(p);
    Res().TYPES.forEach((t) => { p.factionState[t] += cost[t] || 0; });
  }

  /** @deprecated — use affordResources */
  function affordResource(state, seat, n, dry, msg) {
    return affordResources(state, seat, { wood: n || 0, stone: 0, gold: 0 }, dry, msg);
  }

  function spendResource(state, seat, n) {
    spendResources(state, seat, { wood: n || 0, stone: 0, gold: 0 });
  }

  function gainResource(state, seat, n) {
    gainResources(state, seat, { wood: n || 0, stone: 0, gold: 0 });
  }

  function hexHasAdjacentEnemyWarrior(state, tile, forSeat) {
    return neighbors(tile).some((n) => {
      const t = tileAt(state, n.q, n.r);
      return t?.piece?.kind === 'warrior' && t.piece.seat !== forSeat;
    });
  }

  function hexHasAdjacentOpponentPiece(state, tile, forSeat) {
    return neighborTiles(state, tile).some((t) => t.piece && t.piece.seat !== forSeat);
  }

  /** Structures and warriors/heralds may nominate adjacent empty paint (safe-hex rules in recompute). */
  function pieceSpreadsPaint(piece) {
    if (!piece) return false;
    if (piece.kind === 'structure') return true;
    return isMover(piece);
  }

  /** Empty land/wild hex eligible for border paint (occupying pieces claim their own hex separately). */
  function canNominateTerritoryPaint(state, tile) {
    return !!(tile && tile.terrain !== 'water' && emptyHex(tile));
  }

  function territoryOwnedBy(state, seat, tile) {
    return territorySeat(state, tile) === seat;
  }

  /** Empty hex paints only on a hex adjacent to a spreading warrior/herald/structure (no chain through empties). */
  function recomputeTerritoryClaims(state) {
    const candidates = state.tiles.map(() => new Set());
    state.tiles.forEach((t) => {
      if (t.piece && t.piece.seat != null) setOwner(t, t.piece.seat);
      else if (emptyHex(t)) {
        if (t.terrain === 'water' && t.markers?.tentacle) { /* keep tentacle paint through recompute */ }
        else t.owner = null;
      }
    });

    state.players.forEach((_, seat) => {
      state.tiles.forEach((wt) => {
        if (!wt.piece || wt.piece.seat !== seat || !pieceSpreadsPaint(wt.piece)) return;
        neighborTiles(state, wt).forEach((adj) => {
          if (!canNominateTerritoryPaint(state, adj)) return;
          if (hexHasAdjacentOpponentPiece(state, adj, seat)) return;
          candidates[adj.id].add(seat);
        });
      });
    });

    state.tiles.forEach((t) => {
      if (!emptyHex(t)) return;
      const seats = [...candidates[t.id]];
      if (seats.length === 1) setOwner(t, seats[0]);
      // Two or more rivals bordering the same empty hex → contested, owned by neither.
    });
    state.tiles.forEach((t) => {
      if (t.piece && t.piece.seat != null) setOwner(t, t.piece.seat);
    });
  }

  function afterBoardChange(state) {
    recomputeTerritoryClaims(state);
  }

  function territorySeat(state, tile) {
    if (!tile) return null;
    if (tile.piece?.seat != null) return tile.piece.seat;
    if (!emptyHex(tile)) return null;
    if (tile.terrain === 'water') {
      return tile.markers?.tentacle && tile.owner != null ? tile.owner : null;
    }
    return tile.owner != null ? tile.owner : null;
  }

  function releaseFreshWarriors(state) {
    state.tiles.forEach((t) => {
      const p = t.piece;
      if (p && isMover(p) && p.fresh) delete p.fresh;
    });
  }

  function setMoverOnTile(state, tile, piece) {
    if (!piece || !isMover(piece) || !legalMoverStand(state, tile)) return false;
    tile.piece = piece;
    return true;
  }

  function moveMoverTo(state, to, mover, seat) {
    return setMoverOnTile(state, to, copyMoverForSeat(mover, seat));
  }

  function placeWarrior(state, tile, seat, { fresh = false } = {}) {
    return setMoverOnTile(
      state,
      tile,
      fresh ? { kind: 'warrior', seat, fresh: true } : { kind: 'warrior', seat },
    );
  }

  /** Preserve fresh recruits when moving so border paint matches Deeds rules. */
  function copyMoverForSeat(mover, seat) {
    if (!mover || !isMover(mover)) return null;
    if (mover.kind === 'herald') return { kind: 'herald', seat };
    if (mover.fresh) return { kind: 'warrior', seat, fresh: true };
    return { kind: 'warrior', seat };
  }

  function setOwner(tile, seat) {
    if (seat == null) return;
    tile.owner = seat;
  }

  /** Warrior/herald left — empty hex loses occupancy paint until recompute re-nominates it. */
  function vacateHex(tile) {
    if (!tile) return;
    tile.piece = null;
    if (!emptyHex(tile)) return;
    if (tile.terrain === 'water' && tile.markers?.tentacle) return;
    tile.owner = null;
  }

  function removeWarrior(state, tile, seat) {
    const p = tile.piece;
    if (!p || p.kind !== 'warrior') return;
    const victim = p.seat;
    tile.piece = null;
    const victimPlayer = state.players[victim];
    if (victimPlayer && victimPlayer.factionId === 'phoenix') {
      tile.markers.ash = true;
      tile.markers.ashFrom = victim;
      log(state, seat, 'Ash left where the flame fell.');
    }
    if (seat != null && seat !== victim && state.players[seat]?.factionId === 'sphinx') {
      state.players[seat].factionState.riddles = (state.players[seat].factionState.riddles || 0) + 1;
      log(state, seat, 'Riddle token claimed (+1 toward payout).');
    }
  }

  /** Friendly warrior or Herald in the clash ring (not the two fighters on from/to). */
  function isBattleSupportMover(piece, seat) {
    return !!(piece && isMover(piece) && piece.seat === seat);
  }

  /** Unique hexes adjacent to either clash tile; excludes the attacker and defender hexes. */
  function battleSupportRingTiles(state, fromTile, toTile) {
    const seen = new Set();
    const out = [];
    const add = (t) => {
      if (!t || seen.has(t.id)) return;
      if (fromTile && t.id === fromTile.id) return;
      if (toTile && t.id === toTile.id) return;
      seen.add(t.id);
      out.push(t);
    };
    if (fromTile) neighborTiles(state, fromTile).forEach(add);
    if (toTile) neighborTiles(state, toTile).forEach(add);
    return out;
  }

  function battleMoverSupportInRing(state, fromTile, toTile, seat) {
    let n = 0;
    battleSupportRingTiles(state, fromTile, toTile).forEach((t) => {
      if (isBattleSupportMover(t.piece, seat)) n += 1;
    });
    return n;
  }

  /** Defender warriors/Heralds on hexes adjacent to a structure under assault. */
  function battleWarriorSupportOnFight(state, fightTile, seat) {
    if (!fightTile) return 0;
    let n = 0;
    neighborTiles(state, fightTile).forEach((t) => {
      if (isBattleSupportMover(t.piece, seat)) n += 1;
    });
    return n;
  }

  function battleWarriorSupport(state, fromTile, toTile, seat, side) {
    if (!toTile) return 0;
    return battleMoverSupportInRing(state, fromTile, toTile, seat);
  }

  function battleBonusParts(state, attackerSeat, defSeat, fromTile, toTile, side) {
    const lines = [];
    const seat = side === 'a' ? attackerSeat : defSeat;
    const sup = battleWarriorSupport(state, fromTile, toTile, seat, side);
    if (sup > 0) lines.push({ label: 'Adjacent warriors & Heralds', value: sup });
    if (side === 'd' && toTile.terrain === 'mountain') {
      lines.push({ label: 'Mountain (defender)', value: 1 });
    }
    if (toTile.terrain === 'forest') {
      if (side === 'd' && state.players[defSeat]?.factionId === 'elf') {
        lines.push({ label: 'Elf in forest', value: 1 });
      }
      if (side === 'a' && state.players[attackerSeat]?.factionId === 'elf') {
        lines.push({ label: 'Elf in forest', value: 1 });
      }
    }
    if (side === 'a' && fromTile?.markers?.elfVeil) {
      lines.push({ label: 'Canopy Veil', value: 1 });
    }
    const defOnTile = toTile.piece && isMover(toTile.piece) ? toTile.piece : null;
    if (side === 'd' && toTile.markers?.elfVeil && defOnTile && defOnTile.seat === defSeat) {
      lines.push({ label: 'Forest veil (defender)', value: 1 });
    }
    const total = lines.reduce((s, l) => s + l.value, 0);
    return { total, lines };
  }

  function structureDefenseParts(state, toTile, defSeat) {
    const lines = [{ label: 'Structure base', value: STRUCTURE_BASE_DEFENSE }];
    const sup = battleWarriorSupportOnFight(state, toTile, defSeat);
    if (sup > 0) lines.push({ label: 'Adjacent defender warriors & Heralds', value: sup });
    const sh = (toTile.piece && toTile.piece.shield) || 0;
    if (sh > 0) lines.push({ label: 'Structure shields', value: sh });
    const total = STRUCTURE_BASE_DEFENSE + sup + sh;
    return { total, lines };
  }

  function battleSideBonus(state, attackerSeat, defSeat, fromTile, toTile, side) {
    return battleBonusParts(state, attackerSeat, defSeat, fromTile, toTile, side).total;
  }

  function canBattleTo(state, seat, fromId, toId) {
    const from = state.tiles[fromId];
    const to = state.tiles[toId];
    if (!from?.piece || !isMover(from.piece) || from.piece.seat !== seat) return false;
    if (from.markers?.snare) return false;
    if (!tilesAdjacent(from, to)) return false;
    if (!to.piece || to.piece.seat === seat) return false;
    if (to.piece.kind === 'structure') return true;
    return isMover(to.piece);
  }

  function resolveBattleRoll(state, attackerSeat, fromTile, toTile) {
    const defPiece = toTile.piece;
    if (!defPiece || defPiece.seat === attackerSeat) return null;
    if (defPiece.kind === 'structure') {
      const defSeat = defPiece.seat;
      const aDie = rollD6(state);
      const aParts = battleBonusParts(state, attackerSeat, defSeat, fromTile, toTile, 'a');
      const aLines = aParts.lines.slice();
      let aBonus = aParts.total;
      if (state.players[attackerSeat].factionState?.battleBuff) {
        aLines.push({ label: 'Battle buff (card/power)', value: 1 });
        aBonus += 1;
        state.players[attackerSeat].factionState.battleBuff = false;
      }
      const defParts = structureDefenseParts(state, toTile, defSeat);
      const target = defParts.total;
      const aTotal = aDie + aBonus;
      const won = aTotal >= target;
      return {
        kind: 'structure',
        aDie,
        dDie: null,
        aBonus,
        dBonus: 0,
        aTotal,
        dTotal: target,
        target,
        aLines,
        dLines: [],
        thresholdLines: defParts.lines,
        won,
        tie: false,
        atk: attackerSeat,
        def: defSeat,
        tileId: toTile.id,
        fromId: fromTile.id,
      };
    }
    if (!isMover(defPiece)) return null;
    const defSeat = defPiece.seat;
    const aDie = rollD6(state);
    const dDie = rollD6(state);
    const aParts = battleBonusParts(state, attackerSeat, defSeat, fromTile, toTile, 'a');
    const dParts = battleBonusParts(state, attackerSeat, defSeat, fromTile, toTile, 'd');
    const aLines = aParts.lines.slice();
    let aBonus = aParts.total;
    if (state.players[attackerSeat].factionState?.battleBuff) {
      aLines.push({ label: 'Battle buff (card/power)', value: 1 });
      aBonus += 1;
      state.players[attackerSeat].factionState.battleBuff = false;
    }
    const dLines = dParts.lines.slice();
    const dBonus = dParts.total;
    const aTotal = aDie + aBonus;
    const dTotal = dDie + dBonus;
    const won = aTotal > dTotal;
    return {
      kind: 'warrior',
      aDie,
      dDie,
      aBonus,
      dBonus,
      aTotal,
      dTotal,
      target: null,
      aLines,
      dLines,
      thresholdLines: [],
      won,
      tie: aTotal === dTotal,
      atk: attackerSeat,
      def: defSeat,
      tileId: toTile.id,
      fromId: fromTile.id,
    };
  }

  function recordLastBattle(state, result) {
    state.lastBattle = {
      ...result,
      aRoll: result.aTotal,
      dRoll: result.dTotal,
    };
  }

  function recordElfArrowShotStat(state, seat, hit) {
    if (playerFactionId(state, seat) !== 'elf') return;
    ensureActionStats(state);
    const st = state.actionStats[seat];
    st.elfArrowShots = (st.elfArrowShots || 0) + 1;
    if (hit) st.elfArrowHits = (st.elfArrowHits || 0) + 1;
  }

  function resolveArrowShotRoll(state, attackerSeat, fromTile, toTile) {
    const defPiece = toTile?.piece;
    if (!defPiece || defPiece.kind !== 'warrior' || defPiece.seat === attackerSeat) return null;
    const defSeat = defPiece.seat;
    const aDie = rollD6(state);
    const target = ELF_ARROW_HIT_D6_MIN;
    const hit = aDie >= target;
    return {
      kind: 'arrow_shot',
      aDie,
      dDie: null,
      aBonus: 0,
      dBonus: 0,
      aTotal: aDie,
      dTotal: 0,
      target,
      aLines: [],
      dLines: [],
      thresholdLines: [{ label: 'Hit on d6', value: `≥ ${target}` }],
      won: hit,
      tie: false,
      atk: attackerSeat,
      def: defSeat,
      tileId: toTile.id,
      fromId: fromTile.id,
    };
  }

  /** Roll, log, and remove target on hit. Returns shot record or null. */
  function executeElfArrowShot(state, seat, fromTile, toTile) {
    const shot = resolveArrowShotRoll(state, seat, fromTile, toTile);
    if (!shot) return null;
    recordLastBattle(state, shot);
    recordElfArrowShotStat(state, seat, shot.won);
    if (shot.won) {
      removeWarrior(state, toTile, seat);
      log(state, seat, `Arrow hits! (d6: ${shot.aDie}, needed ${ELF_ARROW_HIT_D6_MIN}+)`);
    } else {
      log(state, seat, `Arrow misses. (d6: ${shot.aDie}, needed ${ELF_ARROW_HIT_D6_MIN}+)`);
    }
    afterBoardChange(state);
    return shot;
  }

  /** Attach fight roll to apply result when a clash was resolved (for UI dice modal). */
  function withBattleOnSuccess(out, bout) {
    if (!bout?.battle) return out;
    const patch = { battle: bout.battle };
    if (bout.needsAdvance != null) patch.needsAdvance = bout.needsAdvance;
    return { ...out, ...patch };
  }

  /** Roll fight, remove losers or set pending advance for attacker wins. */
  function fightBattle(state, attackerSeat, fromTile, toTile, dry, opts) {
    const result = resolveBattleRoll(state, attackerSeat, fromTile, toTile);
    if (!result) return dry ? false : { ok: false, error: 'No battle here.' };
    if (dry) return true;
    recordLastBattle(state, result);
    if (result.won) {
      gloryOnBattleWon(state, attackerSeat, fromTile, toTile, result);
      if (result.kind === 'warrior') removeWarrior(state, toTile, attackerSeat);
      else toTile.piece = null;
        if (opts?.autoAdvance && fromTile.piece && fromTile.piece.seat === attackerSeat) {
        const mover = fromTile.piece;
        vacateHex(fromTile);
        moveMoverTo(state, toTile, mover, attackerSeat);
        afterBoardChange(state);
        log(state, attackerSeat, result.kind === 'structure' ? 'Assault and advance.' : 'Won the clash and advanced.');
        return { ok: true, battle: result, needsAdvance: false };
      }
      state.pendingBattle = { fromId: fromTile.id, toId: toTile.id, atk: attackerSeat, kind: result.kind };
      afterBoardChange(state);
      log(state, attackerSeat, result.kind === 'structure' ? 'Assault succeeded.' : 'Battle won.');
      return { ok: true, battle: result, needsAdvance: true };
    }
    gloryOnBattleDefended(state, result.def, fromTile, toTile, result);
    removeWarrior(state, fromTile, result.def);
    afterBoardChange(state);
    const err = result.kind === 'structure'
      ? `Assault failed (${result.aTotal} vs ${result.target} needed).`
      : result.tie ? 'Battle drawn — defender holds.' : 'Battle lost — warrior removed.';
    return { ok: false, error: err, battle: result };
  }

  function battle(state, attackerSeat, fromTile, toTile) {
    return fightBattle(state, attackerSeat, fromTile, toTile, false, { autoAdvance: true });
  }

  function canMarchTo(state, seat, fromId, toId) {
    const from = state.tiles[fromId];
    const to = state.tiles[toId];
    if (!from || !to || !from.piece || !isMover(from.piece) || from.piece.seat !== seat) return false;
    if (from.markers?.snare) return false;
    if (!tilesAdjacent(from, to)) return false;
    if (to.piece && to.piece.kind === 'structure') return false;
    if (!legalMoverStand(state, to)) return false;
    if (to.piece && isMover(to.piece) && to.piece.seat !== seat) return false;
    return emptyHex(to);
  }

  /** Goblin Sneak Line / Mire Step: adjacent march into wild (empty or enemy warrior). */
  function canMarchWildFree(state, seat, fromId, toId) {
    const from = state.tiles[fromId];
    const to = state.tiles[toId];
    if (!from || !to || !from.piece || from.piece.kind !== 'warrior' || from.piece.seat !== seat) return false;
    if (from.markers?.snare) return false;
    if (!tilesAdjacent(from, to)) return false;
    if (to.terrain !== 'wild') return false;
    if (to.piece && to.piece.kind === 'structure') return false;
    if (to.piece && to.piece.kind === 'warrior' && to.piece.seat === seat) return false;
    if (to.piece && to.piece.kind === 'warrior' && to.piece.seat !== seat) return true;
    return emptyHex(to);
  }

  function krakenHasTentaclePath(state, seat, tile) {
    if (tile.markers.tentacle) return true;
    return neighbors(tile).some((n) => {
      const t = tileAt(state, n.q, n.r);
      return t && (t.markers.tentacle || (t.piece && t.piece.kind === 'structure' && t.piece.seat === seat && t.piece.subtype === 'pool'));
    });
  }

  /** Per-warrior march memory this Deeds phase (stops AI yo-yo shuffles). */
  function beginTurnDeedTrack(state, seat) {
    const units = [];
    state.tiles.forEach((t) => {
      if (t.piece && t.piece.kind === 'warrior' && t.piece.seat === seat) {
        units.push({ startId: t.id, curId: t.id, visited: new Set([t.id]), edges: [] });
      }
    });
    state.turnDeedTrack = { seat, units, gatheredTileIds: [] };
  }

  function trackMoverStep(state, seat, fromId, toId) {
    const tr = state.turnDeedTrack;
    if (!tr || tr.seat !== seat || fromId == null || toId == null || fromId === toId) return;
    const u = tr.units.find((x) => x.curId === fromId);
    if (!u) return;
    u.edges.push({ fromId, toId });
    u.curId = toId;
    u.visited.add(toId);
  }

  function moverStepFromAction(action) {
    if (!action) return null;
    const t = action.t;
    const moverTypes = ['march', 'gleam_rush', 'soar', 'pixie_lift', 'peak_flight', 'mob_shift'];
    if (moverTypes.includes(t) && action.fromId != null && action.toId != null) {
      return { fromId: action.fromId, toId: action.toId };
    }
    if (t === 'playCard' && action.fromId != null && action.toId != null) {
      return { fromId: action.fromId, toId: action.toId };
    }
    return null;
  }

  function aiFutilityPenalty(state, seat, action) {
    const step = moverStepFromAction(action);
    if (!step) return 0;
    const tr = state.turnDeedTrack;
    if (!tr || tr.seat !== seat) return 0;
    const u = tr.units.find((x) => x.curId === step.fromId);
    if (!u) return 0;
    let pen = 0;
    const { fromId, toId } = step;
    if (u.edges.some((e) => e.fromId === toId && e.toId === fromId)) pen -= 32;
    if (toId === u.startId && fromId !== u.startId) pen -= 14;
    if (u.visited.has(toId)) pen -= 22;
    const to = state.tiles[toId];
    const from = state.tiles[fromId];
    if (to && from && emptyHex(to) && to.owner === seat && emptyHex(from) && from.owner === seat && u.visited.has(toId)) {
      pen -= 8;
    }
    return pen;
  }

  function aiLowValueMarchPenalty(state, seat, action) {
    if (action.t !== 'march') return 0;
    const to = state.tiles[action.toId];
    if (!to || (to.piece && to.piece.seat !== seat)) return 0;
    const gatherVal = aiBestGatherValueAtTile(state, seat, to);
    const tileVal = aiTileGloryValue(state, seat, to);
    if (gatherVal >= 0.4 || tileVal >= 2.8) return 0;
    if (emptyHex(to) && to.owner === seat) return -5.5;
    return -2.5;
  }

  function aiApRemainderBonus(state, seat, action) {
    const ap = state.apLeft | 0;
    if (ap <= 0) return 0;
    const t = action.t;
    if (t === 'gather_wood' || t === 'gather_stone' || t === 'gather_gold') {
      return 1.6 + Math.min(ap, 5) * 0.65;
    }
    if (t === 'march') {
      const to = state.tiles[action.toId];
      const gatherVal = to ? aiBestGatherValueAtTile(state, seat, to) : 0;
      const marchCost = marchApCost(state, seat, action.fromId, action.toId);
      if (gatherVal > 0 && ap >= marchCost + AP_COST.gather_wood) {
        return gatherVal * 0.85 + 0.8;
      }
    }
    return 0;
  }

  function aiPickFallbackSpend(state, seat, acts, reject) {
    let best = null;
    let bestScore = -Infinity;
    const tryActs = (pred) => {
      acts.forEach((a) => {
        if (a.t === 'endTurn' || a === reject || (pred && !pred(a))) return;
        const s = aiScoreAction(state, seat, a) + aiFutilityPenalty(state, seat, a) + aiActionTieBreak(state, a);
        if (s > bestScore) {
          bestScore = s;
          best = a;
        }
      });
    };
    tryActs((a) => a.t === 'gather_wood' || a.t === 'gather_stone' || a.t === 'gather_gold');
    if (bestScore > -8) return best;
    best = null;
    bestScore = -Infinity;
    tryActs(null);
    return bestScore > -16 ? best : null;
  }

  function aiActionTieBreak(state, action) {
    const s = JSON.stringify(action);
    let h = state.seed | 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(31, h) + s.charCodeAt(i) | 0;
    return (h >>> 0) / 4294967296 * 0.015;
  }

  function refreshTurn(state, seat) {
    const p = state.players[seat];
    const fid = p.factionId;
    p.factionState = p.factionState || {};
    state.apLeft = DEFAULT_AP;
    state.apMax = DEFAULT_AP;
    state.freeSmash = fid === 'troll';
    state.raidUsed = false;
    state.turnPhase = 'deeds';
    state.subPhase = 'actions';
    state.selected = { warriorTile: null, targetTile: null };

    if (fid === 'dragon') {
      state.tiles.forEach((t) => {
        if (t.piece && t.piece.kind === 'structure' && t.piece.subtype === 'hoard' && t.piece.seat === seat) {
          t.piece.gems = Math.min(6, (t.piece.gems || 0) + DRAGON_OMEN_GEMS_PER_HOARD);
        }
      });
      log(state, seat, 'Hoards gained gems.');
    }
    if (fid === 'goblin') {
      let spawned = 0;
      state.tiles.forEach((t) => {
        if (t.piece?.kind !== 'structure' || t.piece.subtype !== 'warren' || t.piece.seat !== seat) return;
        warrenAdjacentSpawnHexes(state, t).forEach((nt) => {
          placeWarrior(state, nt, seat, { fresh: true });
          setOwner(nt, seat);
          spawned += 1;
        });
      });
      log(state, seat, spawned
        ? `Warrens spawned ${spawned} goblin${spawned === 1 ? '' : 's'} on adjacent land hexes.`
        : 'Warrens could not spawn (no adjacent empty land hexes).');
    }
    if (fid === 'phoenix' && p.factionState.pendingPyre) {
      /* structure placed at start */
    }
    if (fid === 'griffin') {
      state.tiles.forEach((t) => {
        if (t.summit && t.piece && t.piece.seat === seat) grantActionPoints(state, 1);
      });
    }
    if (fid === 'kraken') {
      state.tiles.forEach((t) => {
        if (t.terrain === 'water' && t.markers.tentacle && rnd(state) < 0.2) {
          const n = neighbors(t)[rint(state, neighbors(t).length)];
          const nt = tileAt(state, n.q, n.r);
          if (nt && nt.terrain === 'water' && !nt.markers.tentacle) nt.markers.tentacle = true;
        }
      });
    }
    if (fid === 'sphinx') {
      p.factionState.supplies = (p.factionState.supplies || 0);
      if (rnd(state) < 0.5) {
        p.factionState.supplies += 1;
        log(state, seat, 'Prophesy whispered (+1 supply).');
      }
    }
    if (p.factionState.nextTurnApBonus) {
      const bonus = p.factionState.nextTurnApBonus;
      grantActionPoints(state, bonus);
      p.factionState.nextTurnApBonus = 0;
      log(state, seat, `Omen: +${bonus} AP from a Vale or Wayfarer card.`);
    }
    p.factionState.battleBuff = false;
    if (Res()) Res().omenRefresh(state, seat);
    if (Cards()) {
      Cards().ensurePiles(state);
      Cards().drawCards(state, seat, 1, 1);
    }
    afterBoardChange(state);
    state.tiles.forEach((t) => {
      if (t.markers?.snare && t.piece && t.piece.seat === seat) delete t.markers.snare;
      if (t.markers?.elfVeil && t.piece && t.piece.seat === seat) delete t.markers.elfVeil;
    });
    if (needsReinforceAtTurnStart(state, seat)) {
      state.subPhase = 'reinforce';
      state.reinforceSeat = seat;
      log(state, seat, 'No warriors on the map — place one to return (free).');
    } else {
      state.subPhase = 'actions';
      delete state.reinforceSeat;
      beginTurnDeedTrack(state, seat);
    }
  }

  /** Expected Ledger Glory at end of turn (read-only; mirrors scoreFaction). Map holdings only — never wallet/stock totals. */
  function ledgerGloryGain(state, seat) {
    const p = state.players[seat];
    if (!p) return 0;
    const fid = p.factionId;
    let gain = 0;
    if (fid === 'unicorn') {
      if (unicornHeraldOnBlessed(state, seat)) gain = 1;
    } else if (fid === 'goblin') {
      gain = goblinLedgerGloryFromMovers(warriorCount(state, seat));
    } else if (fid === 'phoenix') {
      gain = Math.floor(phoenixFallenAshMarkers(state, seat).length / 2);
    } else if (fid === 'griffin') {
      gain = state.tiles.filter((t) => (
        t.summit && t.piece && t.piece.seat === seat
      )).length * 2;
    } else if (fid === 'kraken') {
      gain = state.tiles.filter((t) => (
        t.terrain === 'water' && t.markers?.tentacle && t.owner === seat
      )).length;
    } else if (fid === 'fairy') {
      const owned = state.tiles.filter((t) => t.owner === seat).length;
      gain = Math.floor(owned / FAIRY_LEDGER_HEX_CHUNK);
    } else if (fid === 'troll') {
      gain = state.tiles.filter((t) => t.markers?.pass && t.owner === seat).length * 2;
    } else if (fid === 'sphinx') {
      gain = state.tiles.filter((t) => (
        t.piece?.kind === 'structure' && t.piece.subtype === 'obelisk' && t.piece.seat === seat
      )).length;
    }
    return gain;
  }

  function hoardGemsReady(state, seat) {
    let g = 0;
    state.tiles.forEach((t) => {
      if (t.piece?.subtype === 'hoard' && t.piece.seat === seat) g += t.piece.gems || 0;
    });
    return g;
  }

  function scoreFaction(state, seat) {
    const gain = ledgerGloryGain(state, seat);
    if (gain > 0) {
      awardGlory(state, seat, gain, `Ledger +${gain} Glory.`);
    }
  }

  function bankDragon(state, seat) {
    let g = 0;
    state.tiles.forEach((t) => {
      if (t.piece && t.piece.subtype === 'hoard' && t.piece.seat === seat) {
        g += t.piece.gems || 0;
        t.piece.gems = 0;
      }
    });
    if (g > 0) {
      awardGlory(state, seat, g, `Banked hoard for +${g} Glory.`);
    }
  }

  function checkWin(state) {
    for (let i = 0; i < state.players.length; i++) {
      if (state.players[i].glory >= gloryTarget(i, state)) {
        state.phase = 'over';
        state.winner = i;
        return;
      }
    }
  }

  function endTurn(state) {
    const seat = state.turnSeat;
    state.turnsElapsed = (state.turnsElapsed | 0) + 1;
    releaseFreshWarriors(state);
    afterBoardChange(state);
    if (state.players[seat].factionId === 'dragon') bankDragon(state, seat);
    scoreFaction(state, seat);
    checkWin(state);
    if (state.phase === 'over') return;
    state.turn += 1;
    let next = (seat + 1) % state.players.length;
    state.turnSeat = next;
    state.turn = state.turnSeat;
    refreshTurn(state, next);
  }

  function gleamPathExists(state, seat, fromId, toId, maxSteps = 3) {
    const start = state.tiles[fromId];
    const end = state.tiles[toId];
    if (!start || !end || !start.piece || start.piece.seat !== seat) return false;
    const limit = Math.max(1, maxSteps | 0);
    const q = [{ id: fromId, depth: 0 }];
    const seen = new Set([fromId]);
    while (q.length) {
      const { id, depth } = q.shift();
      if (id === toId) return depth >= 1 && depth <= limit;
      if (depth >= limit) continue;
      const tile = state.tiles[id];
      for (const n of neighbors(tile)) {
        const nt = tileAt(state, n.q, n.r);
        if (!nt || seen.has(nt.id)) continue;
        if (nt.terrain !== 'forest') continue;
        if (nt.piece && nt.piece.kind === 'structure') continue;
        if (nt.piece && nt.piece.kind === 'warrior' && !(nt.id === toId && nt.piece.seat !== seat)) continue;
        seen.add(nt.id);
        q.push({ id: nt.id, depth: depth + 1 });
      }
    }
    return false;
  }

  function refreshLines(state, seat) {
    const fid = state.players[seat].factionId;
    const lines = [];
    if (fid === 'dragon') lines.push('Hoards refresh gems');
    if (fid === 'goblin') lines.push('Warrens spawn goblins');
    if (fid === 'griffin') lines.push('Summits grant +1 AP');
    if (fid === 'kraken') lines.push('Tentacles may spread');
    if (fid === 'sphinx') lines.push('Prophesy may grant supply');
    if (fid === 'troll') lines.push('Free Smash ready');
    if (fid === 'elf') lines.push('Free Arrow ready');
    if (!lines.length) lines.push('Powers refreshed');
    return lines;
  }

  function terrainAllowsStructure(fid, terrain, subtype) {
    if (subtype === 'hoard') return terrain === 'mountain';
    if (subtype === 'sanctum') return terrain === 'forest';
    if (subtype === 'outpost') return terrain === 'forest';
    if (subtype === 'warren') return warrenBuildTerrainOk(terrain);
    if (subtype === 'pyre') return terrain === 'plains' || terrain === 'wild';
    if (subtype === 'aerie') return terrain === 'mountain';
    if (subtype === 'pool') return terrain === 'water';
    if (subtype === 'obelisk') return terrain === 'wild';
    if (subtype === 'bridge') return terrain === 'water';
    return true;
  }

  function normalizeState(state) {
    if (!state || !state.tiles) return state;
    rebuildTileIndex(state);
    state.tiles.forEach((t) => {
      const next = LEGACY_TERRAIN[t.terrain];
      if (next) t.terrain = next;
    });
    if (Res() && state.players) state.players.forEach((p) => Res().initPlayer(p));
    if (Cards() && state.players) {
      state.players.forEach((p, i) => {
        if (!p.cards) {
          p.cards = Cards().newPile(p.factionId, state);
          Cards().drawCards(state, i, 1, 1);
        }
      });
      Cards().ensurePiles(state);
    }
    fixWaterTrappedLand(state);
    rescueMoversFromBadTiles(state);
    if (!state.boardRadius && state.tiles.length) {
      let maxD = 0;
      state.tiles.forEach((t) => {
        const d = axialDist({ q: t.q, r: t.r }, { q: 0, r: 0 });
        if (d > maxD) maxD = d;
      });
      state.boardRadius = maxD || BOARD_RADIUS;
    }
    if (state.v < SAVE_V) afterBoardChange(state);
    state.v = SAVE_V;
    if (state.phase === 'play' && Number.isInteger(state.turnSeat) && !state.turnDeedTrack) {
      beginTurnDeedTrack(state, state.turnSeat);
    }
    if (state.turnDeedTrack && !Array.isArray(state.turnDeedTrack.gatheredTileIds)) {
      state.turnDeedTrack.gatheredTileIds = [];
    }
    ensureActionStats(state);
    return state;
  }

  function runCardEffect(state, seat, card, action, dry) {
    const p = state.players[seat];
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    const from = action.fromId != null ? state.tiles[action.fromId] : null;
    const to = action.toId != null ? state.tiles[action.toId] : null;
    const eff = card.effect;
    if (eff === 'hoard_gems') {
      if (!tile || !tile.piece || tile.piece.subtype !== 'hoard' || tile.piece.seat !== seat) return dry ? false : { ok: false, error: 'Need your Hoard.' };
      if (!dry) tile.piece.gems = Math.min(6, (tile.piece.gems || 0) + (card.amount || 1));
      return true;
    }
    if (eff === 'structure_shield') {
      if (!tile || !tile.piece || tile.piece.kind !== 'structure' || tile.piece.seat !== seat) return dry ? false : { ok: false, error: 'Need your structure.' };
      if (!dry) tile.piece.shield = (tile.piece.shield || 0) + (card.amount || 1);
      return true;
    }
    if (eff === 'bless_forest') {
      if (!tile || tile.terrain !== 'forest' || tile.owner !== seat) return dry ? false : { ok: false, error: 'Need your forest.' };
      if (!dry) blessForestHex(state, seat, tile);
      return true;
    }
    if (eff === 'sparkle') {
      if (!tile || tile.terrain !== 'plains' || tile.owner !== seat) return dry ? false : { ok: false, error: 'Need your plains.' };
      if (!dry) tile.markers.sparkle = true;
      return true;
    }
    if (eff === 'muster_free') {
      if (!tile || !emptyHex(tile) || tile.owner !== seat || !legalMoverStand(state, tile)) {
        return dry ? false : { ok: false, error: 'Need empty owned land hex.' };
      }
      if (!forcesAdjacent(state, seat, tile)) return dry ? false : { ok: false, error: 'Must be next to your warrior, Herald, or structure.' };
      const terrainCost = terrainMusterExtra(state, seat, tile);
      if (terrainCost > 0) {
        const afford = affordAp(state, terrainCost, dry, `Need ${terrainCost} AP for ${TERRAIN_RULES[tile.terrain]?.label || tile.terrain}.`);
        if (afford !== true) return afford;
        if (!dry) spendAp(state, terrainCost);
      }
      if (!dry) {
        if (!placeWarrior(state, tile, seat, { fresh: true })) {
          return { ok: false, error: 'Cannot muster on water.' };
        }
        const terrainNote = terrainCost ? ` (+${terrainCost} AP ${tile.terrain})` : '';
        log(state, seat, `${card.name} mustered a warrior${terrainNote}.`);
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'place_ash') {
      if (!tile || !emptyHex(tile) || tile.owner !== seat) return dry ? false : { ok: false, error: 'Need empty owned hex.' };
      if (!dry) {
        tile.markers.ash = true;
        delete tile.markers.ashFrom;
      }
      return true;
    }
    if (eff === 'kindle_ash') {
      if (!tile || tile.owner !== seat || !tile.markers.ash || tile.piece || !legalMoverStand(state, tile)) {
        return dry ? false : { ok: false, error: 'Need your Ash on legal land.' };
      }
      if (!dry) {
        delete tile.markers.ash;
        delete tile.markers.ashFrom;
        placeWarrior(state, tile, seat);
        setOwner(tile, seat);
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'gain_ap') return true;
    if (eff === 'draw' || eff === 'draw_common' || eff === 'draw_both') return true;
    if (eff === 'riddle') {
      if (!dry) p.factionState.riddles = (p.factionState.riddles || 0) + (card.amount || 1);
      return true;
    }
    if (eff === 'supply') {
      if (!dry) p.factionState.supplies = (p.factionState.supplies || 0) + (card.amount || 1);
      return true;
    }
    if (eff === 'supply_lore') {
      const n = card.amount || 1;
      const loreGain = card.loreGain === 'wood' ? 'wood' : 'gold';
      if (!dry) {
        p.factionState.supplies = (p.factionState.supplies || 0) + n;
        if (loreGain === 'wood') gainResources(state, seat, { wood: n, stone: 0, gold: 0 });
        else gainResources(state, seat, { wood: 0, stone: 0, gold: n });
      }
      return true;
    }
    if (eff === 'gain_stock') {
      const n = card.amount || 1;
      if (!dry) {
        if (n >= 3) gainResources(state, seat, { wood: 1, stone: 1, gold: 1 });
        else gainResources(state, seat, { wood: Math.ceil(n / 2), stone: Math.floor(n / 2), gold: 0 });
      }
      return true;
    }
    if (eff === 'claim_pulse') {
      if (!tile || !tile.piece || tile.piece.seat !== seat || tile.piece.kind !== 'warrior') {
        return dry ? false : { ok: false, error: 'Select your warrior.' };
      }
      let found = false;
      for (const n of neighbors(tile)) {
        const adj = tileAt(state, n.q, n.r);
        if (!adj || adj.terrain === 'water' || !emptyHex(adj)) continue;
        if (hexHasAdjacentOpponentPiece(state, adj, seat)) continue;
        found = true;
        if (!dry) {
          setOwner(adj, seat);
          afterBoardChange(state);
        }
        break;
      }
      if (!found) return dry ? false : { ok: false, error: 'No open neighbor without rival warriors nearby.' };
      return true;
    }
    if (eff === 'next_turn_ap') {
      const n = card.amount || 1;
      if (!dry) {
        p.factionState.nextTurnApBonus = (p.factionState.nextTurnApBonus || 0) + n;
        log(state, seat, `+${n} AP at your next Omen (${state.apLeft} AP now).`);
      }
      return true;
    }
    if (eff === 'battle_buff') {
      if (!dry) p.factionState.battleBuff = true;
      return true;
    }
    if (eff === 'forest_buff') {
      if (!tile || !tile.piece || tile.piece.kind !== 'warrior' || tile.piece.seat !== seat || tile.terrain !== 'forest') {
        return dry ? false : { ok: false, error: 'Your warrior on forest.' };
      }
      if (!dry) tile.markers.elfVeil = true;
      return true;
    }
    if (eff === 'snare') {
      if (!tile || !tile.piece || tile.piece.kind !== 'warrior' || tile.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy warrior.' };
      if (!dry) tile.markers.snare = true;
      return true;
    }
    if (eff === 'glory_if_wild') {
      const ok = state.tiles.some((t) => (
        t.terrain === 'wild' && territoryOwnedBy(state, seat, t)
        && t.piece?.kind === 'warrior' && t.piece.seat === seat
      ));
      if (!ok) return dry ? false : { ok: false, error: 'Need your warrior on wild hexes you own.' };
      if (!dry) awardGlory(state, seat, 1, 'War Cry in the wild (+1 Glory).');
      return true;
    }
    if (eff === 'glory_if_ash') {
      const n = phoenixFallenAshMarkers(state, seat).length;
      if (n < (card.amount || 2)) return dry ? false : { ok: false, error: `Need ${card.amount || 2}+ fallen Ash on the map (your warriors removed).` };
      if (!dry) awardGlory(state, seat, 1, 'Solar wash (+1 Glory).');
      return true;
    }
    if (eff === 'glory_if_pass') {
      const ok = state.tiles.some((t) => t.markers?.pass && t.owner === seat);
      if (!ok) return dry ? false : { ok: false, error: 'Need a mountain pass in your territory.' };
      if (!dry) awardGlory(state, seat, 1, 'Pass toll (+1 Glory).');
      return true;
    }
    if (eff === 'burn_structure') {
      if (!from || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Select your warrior.' };
      if (!tile || !tile.piece || tile.piece.kind !== 'structure' || tile.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy structure adjacent.' };
      if (!neighbors(from).some((n) => n.q === tile.q && n.r === tile.r)) return dry ? false : { ok: false, error: 'Not adjacent.' };
      if ((tile.piece.shield || 0) > 0) return dry ? false : { ok: false, error: 'Structure has shield.' };
      if (!dry) {
        const burned = tile.piece;
        tile.piece = null;
        gloryOnEnemyStructureDestroyed(state, seat, tile, burned);
        log(state, seat, 'Scrap Bomb destroyed a structure.');
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'remove_warrior') {
      if (!tile || !tile.piece || tile.piece.kind !== 'warrior' || tile.piece.seat === seat) return dry ? false : { ok: false, error: 'Need enemy warrior.' };
      if (card.target === 'mountain_enemy' && tile.terrain !== 'mountain') return dry ? false : { ok: false, error: 'Target must be on mountain.' };
      if (card.target === 'enemy_warrior_wild' && tile.terrain !== 'wild') return dry ? false : { ok: false, error: 'Target must be on wild.' };
      if (!dry) {
        removeWarrior(state, tile, seat);
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'arrow_shot') {
      if (!from || !to || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your warrior.' };
      if (!canElfArrowFrom(state, seat, from)) return dry ? false : { ok: false, error: 'Warrior must be adjacent to your Outpost.' };
      if (axialDist(from, to) !== 2) return dry ? false : { ok: false, error: 'Two hexes away.' };
      if (!to.piece || to.piece.kind !== 'warrior' || to.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy at range.' };
      if (dry) return true;
      const shot = executeElfArrowShot(state, seat, from, to);
      if (!shot) return { ok: false, error: 'No shot.' };
      return { ok: true, battle: shot };
    }
    if (eff === 'smash') {
      if (!from || !to || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your warrior adjacent to enemy.' };
      if (!neighbors(from).some((n) => n.q === to.q && n.r === to.r)) return dry ? false : { ok: false, error: 'Not adjacent.' };
      if (!to.piece || to.piece.kind !== 'warrior' || to.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy warrior.' };
      if (!dry) {
        removeWarrior(state, to, seat);
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'tentacle') {
      if (!tile || tile.terrain !== 'water' || !emptyHex(tile)) return dry ? false : { ok: false, error: 'Need open water.' };
      if (!krakenHasTentaclePath(state, seat, tile)) return dry ? false : { ok: false, error: 'Extend from tentacle or pool.' };
      if (!dry) {
        tile.markers.tentacle = true;
        tile.owner = seat;
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'undertow') {
      const victim = to;
      if (!from || !victim || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your warrior.' };
      if (!neighbors(from).some((n) => n.q === victim.q && n.r === victim.r)) return dry ? false : { ok: false, error: 'Adjacent shore target.' };
      if (!coastal(victim, state)) return dry ? false : { ok: false, error: 'Coastal hex.' };
      if (!victim.piece || victim.piece.kind !== 'warrior' || victim.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy on shore.' };
      const waterN = neighbors(victim).map((n) => tileAt(state, n.q, n.r)).find((t) => t && t.terrain === 'water' && emptyHex(t));
      if (!waterN) return dry ? false : { ok: false, error: 'No open water beside them.' };
      if (!dry) {
        victim.piece = null;
        log(state, seat, 'Undertow drowned a warrior in the tide.');
        awardGlory(state, seat, 2, 'Pulled into the deep (+2 Glory).');
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'glamour_swap') {
      const a = state.tiles[action.aId];
      const b = state.tiles[action.bId];
      if (!a || !b || !a.piece || !b.piece || a.piece.kind !== 'warrior' || b.piece.kind !== 'warrior') return dry ? false : { ok: false, error: 'Two warriors.' };
      if (!neighbors(a).some((n) => n.q === b.q && n.r === b.r)) return dry ? false : { ok: false, error: 'Adjacent warriors.' };
      if (!dry) {
        const pa = a.piece;
        a.piece = b.piece;
        b.piece = pa;
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'gleam_n') {
      const steps = card.amount ?? 2;
      if (!from || !to || !from.piece || from.piece.kind !== 'warrior' || from.piece.seat !== seat) {
        return dry ? false : { ok: false, error: 'Your warrior in forest.' };
      }
      if (from.terrain !== 'forest' || to.terrain !== 'forest') return dry ? false : { ok: false, error: 'Forest path only.' };
      if (to.piece && !(to.piece.kind === 'warrior' && to.piece.seat !== seat)) {
        return dry ? false : { ok: false, error: 'Destination must be empty or enemy warrior.' };
      }
      if (!gleamPathExists(state, seat, from.id, to.id, steps)) {
        const err = steps === 1 ? 'Need 1 forest step along the wildwood.' : `Need up to ${steps} forest steps.`;
        return dry ? false : { ok: false, error: err };
      }
      if (!dry) {
        if (to.piece && to.piece.kind === 'warrior' && to.piece.seat !== seat) {
          const bout = battle(state, seat, from, to);
          if (!bout.ok) return bout;
          trackMoverStep(state, seat, from.id, to.id);
          afterBoardChange(state);
          return withBattleOnSuccess({ ok: true }, bout);
        }
        const mover = from.piece;
        vacateHex(from);
        if (!moveMoverTo(state, to, mover, seat)) {
          from.piece = mover;
          return { ok: false, error: 'Cannot gleam onto water.' };
        }
        trackMoverStep(state, seat, from.id, to.id);
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'march_wild_free') {
      if (!from || !to || !from.piece || from.piece.kind !== 'warrior' || from.piece.seat !== seat) {
        return dry ? false : { ok: false, error: 'Your warrior.' };
      }
      if (!canMarchWildFree(state, seat, from.id, to.id)) return dry ? false : { ok: false, error: 'Illegal wild march.' };
      if (!dry) {
        if (to.piece && to.piece.kind === 'warrior' && to.piece.seat !== seat) {
          const bout = battle(state, seat, from, to);
          if (!bout.ok) return bout;
          trackMoverStep(state, seat, from.id, to.id);
          afterBoardChange(state);
          return withBattleOnSuccess({ ok: true }, bout);
        }
        const mover = from.piece;
        vacateHex(from);
        if (!moveMoverTo(state, to, mover, seat)) {
          from.piece = mover;
          return { ok: false, error: 'Cannot march onto water.' };
        }
        trackMoverStep(state, seat, from.id, to.id);
        afterBoardChange(state);
      }
      return true;
    }
    if (eff === 'wing_gust') {
      if (!from || !tile || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your adjacent warrior.' };
      if (!tile.piece || tile.piece.kind !== 'warrior' || tile.piece.seat === seat) return dry ? false : { ok: false, error: 'Adjacent enemy warrior.' };
      if (!neighbors(from).some((n) => n.q === tile.q && n.r === tile.r)) return dry ? false : { ok: false, error: 'Not adjacent.' };
      const behind = neighbors(tile).map((n) => tileAt(state, n.q, n.r)).find((nt) => nt && emptyHex(nt) && neighbors(from).every((nf) => nf.q !== nt.q || nf.r !== nt.r));
      if (!dry) {
        if (behind && legalMoverStand(state, behind)) {
          behind.piece = tile.piece;
          tile.piece = null;
        } else removeWarrior(state, tile, seat);
        afterBoardChange(state);
      }
      return true;
    }
    return dry ? false : { ok: false, error: 'Card not implemented.' };
  }

  function factionIdPool(cfg) {
    const all = Factions().FACTIONS.map((f) => f.id);
    if (Array.isArray(cfg?.factionPool) && cfg.factionPool.length) {
      const ok = new Set(all);
      const pool = cfg.factionPool.filter((id) => ok.has(id));
      if (pool.length) return pool;
    }
    return all;
  }

  function newGame(cfg) {
    const seed = (cfg && cfg.seed) || (Date.now() & 0x7fffffff);
    const poolIds = factionIdPool(cfg);
    const factionPicks = Array.isArray(cfg && cfg.factions) ? cfg.factions.filter(Boolean).slice() : [];
    const aiCfg = (cfg && cfg.ai) || [];
    const isAiSeat = (i) => (Array.isArray(aiCfg) && aiCfg.length && typeof aiCfg[0] === 'boolean' ? !!aiCfg[i] : aiCfg.includes(i));
    const names = (cfg && cfg.names) || [];
    let roster = (cfg && cfg.players && cfg.players.length >= 2) ? cfg.players.slice(0, 4) : null;
    if (!roster && names.length >= 2) {
      roster = names.slice(0, 4).map((name, i) => ({
        name: String(name || `Player ${i + 1}`).slice(0, 18),
        ai: isAiSeat(i),
        factionId: factionPicks[i],
      }));
    }
    const count = roster
      ? roster.length
      : Math.min(4, Math.max(2, (cfg && cfg.humans) || 2));
    const firstSeat = Number.isInteger(cfg && cfg.first) ? cfg.first : 0;
    const state = {
      v: SAVE_V,
      seed,
      phase: 'play',
      turn: 1,
      turnSeat: firstSeat,
      subPhase: 'actions',
      apLeft: DEFAULT_AP,
      tiles: [],
      tileByKey: {},
      log: [],
      players: [],
      selected: null,
      lastBattle: null,
      pendingBattle: null,
    };
    const boardRadius = boardRadiusForPlayers(count);
    buildBoard(state, boardRadius);
    state.boardRadius = boardRadius;
    const spawns = spawnCoords(count, boardRadius);
    for (let i = 0; i < count; i++) {
      let factionId = roster ? roster[i].factionId : factionPicks[i];
      if (!factionId || !Factions().byId[factionId] || !poolIds.includes(factionId) || factionPicks.includes(factionId)) {
        const pool = poolIds.filter((id) => !factionPicks.includes(id));
        factionId = pool[rint(state, pool.length)] || poolIds[i % poolIds.length] || poolIds[0];
      }
      factionPicks.push(factionId);
      const def = Factions().byId[factionId];
      const p = {
        seat: i,
        name: (roster && roster[i].name) || names[i] || `Player ${i + 1}`,
        ai: roster ? !!roster[i].ai : isAiSeat(i),
        factionId,
        glory: 0,
        factionState: { riddles: 0, supplies: 2 },
      };
      if (Res()) Res().initPlayer(p);
      state.players.push(p);
    }
    state.actionStats = freshActionStats(count);
    for (let i = 0; i < count; i++) {
      const p = state.players[i];
      const factionId = p.factionId;
      const def = Factions().byId[factionId];
      const tile = findMoverSpawnSite(state, spawns[i], { emptyOnly: true });
      if (tile) {
        setOwner(tile, i);
        const start = def.start || { warriors: 2, structures: 0 };
        placeWarrior(state, tile, i);
        const adjLand = neighborTiles(state, tile)
          .filter((nt) => emptyHex(nt) && legalMoverStand(state, nt))
          .sort((a, b) => a.id - b.id);
        for (let w = 1; w < start.warriors && w < adjLand.length; w++) {
          const nt = adjLand[w - 1];
          placeWarrior(state, nt, i);
          setOwner(nt, i);
        }
        const adj = neighbors(tile);
        if (start.structures > 0) {
          const st = STRUCTURE_BY_FACTION[factionId];
          const stTile = adj.map((n) => tileAt(state, n.q, n.r)).find((t) => t && emptyHex(t) && terrainAllowsStructure(factionId, t.terrain, st));
          if (st && stTile) {
            stTile.piece = { kind: 'structure', seat: i, subtype: st, gems: factionId === 'dragon' ? 2 : 0 };
            setOwner(stTile, i);
            if (factionId === 'kraken') stTile.markers.tentacle = true;
          }
        }
      }
    }
    markPasses(state);
    if (Cards()) {
      state.players.forEach((pl, i) => {
        pl.cards = Cards().newPile(pl.factionId, state);
        Cards().drawCards(state, i, 1, 1);
      });
    }
    refreshTurn(state, 0);
    state.turn = state.turnSeat;
    afterBoardChange(state);
    return state;
  }

  function markPasses(state) {
    state.tiles.forEach((t) => { delete t.markers.pass; });
    const mountains = state.tiles.filter((t) => t.terrain === 'mountain');
    mountains.forEach((m) => {
      const summits = neighbors(m).filter((n) => {
        const t = tileAt(state, n.q, n.r);
        return t && t.summit;
      });
      if (summits.length >= 2) m.markers.pass = true;
    });
  }

  function waitingOn(state) {
    if (state.phase !== 'play') return [];
    return [state.turnSeat];
  }

  function legal(state, seat, action) {
    return apply(state, seat, action, true);
  }

  /** Build placement by faction terrain / ownership / adjacency (ignores AP and stock). */
  function legalBuildPlacement(state, seat, tileId) {
    const fid = state.players[seat]?.factionId;
    const subtype = STRUCTURE_BY_FACTION[fid];
    if (!subtype) return false;
    const tile = state.tiles[tileId];
    if (!tile || !emptyHex(tile) || !territoryOwnedBy(state, seat, tile)) return false;
    if (!terrainAllowsStructure(fid, tile.terrain, subtype)) return false;
    if (!ownedAdjacent(state, seat, tile)) return false;
    return true;
  }

  function legalCard(state, seat, cardId, payload) {
    if (!Cards()) return false;
    const r = Cards().execute(state, seat, cardId, payload || { cardId }, true, {
      affordAp, spendAp, grantActionPoints, affordResources, spendResources, log, runCardEffect, afterBoardChange,
    });
    return r === true;
  }

  function applyImpl(state, seat, action, dry) {
    if (state.phase !== 'play' || seat !== state.turnSeat) return dry ? false : { ok: false, error: 'Not your turn.' };
    const p = state.players[seat];
    const fid = p.factionId;
    const t = action && action.t;

    if (state.subPhase === 'reinforce') {
      if (state.reinforceSeat !== seat) return dry ? false : { ok: false, error: 'Not your placement.' };
      if (t !== 'reinforce') return dry ? false : { ok: false, error: 'Choose a hex to place your warrior first.' };
      if (!legalReinforcePlacement(state, seat, action.tileId)) {
        return dry ? false : { ok: false, error: 'Need empty land hex you can reach (not water or trapped).' };
      }
      if (!dry) {
        const tile = state.tiles[action.tileId];
        if (!placeWarrior(state, tile, seat, { fresh: true })) {
          return { ok: false, error: 'Cannot place on water.' };
        }
        state.subPhase = 'actions';
        delete state.reinforceSeat;
        log(state, seat, 'Returned to the field.');
        afterBoardChange(state);
        beginTurnDeedTrack(state, seat);
      }
      return dry ? true : { ok: true };
    }

    if (state.pendingBattle) {
      if (t !== 'battle_resolve') return dry ? false : { ok: false, error: 'Finish your battle — advance or hold.' };
      const pb = state.pendingBattle;
      if (pb.atk !== seat) return dry ? false : { ok: false, error: 'Not your battle.' };
      const from = state.tiles[pb.fromId];
      const to = state.tiles[pb.toId];
      if (!from?.piece || from.piece.seat !== seat) {
        if (!dry) state.pendingBattle = null;
        return dry ? false : { ok: false, error: 'Battle stale.' };
      }
      if (!dry) {
        if (action.advance) {
          const mover = from.piece;
          vacateHex(from);
          moveMoverTo(state, to, mover, seat);
          log(state, seat, 'Advanced after victory.');
        } else log(state, seat, 'Held position after victory.');
        state.pendingBattle = null;
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'endTurn') {
      if (state.subPhase === 'reinforce') return dry ? false : { ok: false, error: 'Place your warrior first.' };
      if (state.subPhase !== 'actions') return dry ? false : { ok: false, error: 'Finish actions first.' };
      if (!dry) endTurn(state);
      return dry ? true : { ok: true };
    }

    if (t === 'muster') {
      const tile = state.tiles[action.tileId];
      if (!legalMusterPlacement(state, seat, action.tileId)) {
        return dry ? false : { ok: false, error: 'Need empty owned hex (not water) next to your warriors.' };
      }
      const cost = musterApCost(state, seat, tile);
      const afford = affordAp(state, cost, dry, `Need ${cost} AP.`);
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, cost);
        if (!placeWarrior(state, tile, seat, { fresh: true })) {
          return { ok: false, error: 'Cannot muster on water.' };
        }
        log(state, seat, 'Mustered a warrior.');
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'battle') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!canBattleTo(state, seat, action.fromId, action.toId)) return dry ? false : { ok: false, error: 'Illegal battle.' };
      const afford = affordAp(state, AP_COST.battle, dry, 'Need 1 AP to battle.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.battle);
        const b = fightBattle(state, seat, from, to, false);
        if (!b.ok) return b;
        return b;
      }
      return dry ? true : { ok: true };
    }

    if (t === 'march') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!canMarchTo(state, seat, action.fromId, action.toId)) return dry ? false : { ok: false, error: 'Illegal march.' };
      const cost = marchApCost(state, seat, action.fromId, action.toId);
      const afford = affordAp(state, cost, dry, `Need ${cost} AP to march there.`);
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, cost);
        const mover = from.piece;
        vacateHex(from);
        if (!moveMoverTo(state, to, mover, seat)) {
          from.piece = mover;
          return { ok: false, error: 'Cannot march onto water.' };
        }
        log(state, seat, `Marched (${cost} AP).`);
        trackMoverStep(state, seat, action.fromId, action.toId);
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'build') {
      const subtype = STRUCTURE_BY_FACTION[fid];
      if (!subtype) return dry ? false : { ok: false, error: 'Your people build no structures.' };
      const tile = state.tiles[action.tileId];
      if (!tile || !emptyHex(tile) || !territoryOwnedBy(state, seat, tile)) return dry ? false : { ok: false, error: 'Need empty owned hex.' };
      if (!terrainAllowsStructure(fid, tile.terrain, subtype)) return dry ? false : { ok: false, error: 'Wrong terrain for this build.' };
      if (!ownedAdjacent(state, seat, tile)) return dry ? false : { ok: false, error: 'Must be next to your forces.' };
      const buildAp = buildApCost(subtype);
      const buildRes = buildResourceCost(subtype);
      const affordR = affordResources(state, seat, buildRes, dry, Res() ? `Need ${Res().formatCost(buildRes, 'glyph')} to build.` : '');
      if (affordR !== true) return affordR;
      const afford = affordAp(state, buildAp, dry, `Need ${buildAp} AP.`);
      if (afford !== true) return afford;
      if (!dry) {
        spendResources(state, seat, buildRes);
        spendAp(state, buildAp);
        tile.piece = { kind: 'structure', seat, subtype, gems: 0, shield: 0 };
        if (subtype === 'pool') tile.markers.tentacle = true;
        log(state, seat, `Built ${subtype}.`);
        if (fid === 'goblin' && subtype === 'warren') {
          const warrens = goblinWarrenCount(state, seat);
          if (warrenBuildGrantsGlory(tile.terrain)) {
            const g = goblinGloryOnWarrenBuilt(warrens);
            const extra = warrens >= 3 ? ', +1 for your 3rd Warren or later' : '';
            awardGlory(state, seat, g, `Warren built on wild (+1 Glory${extra}).`);
          } else {
            log(state, seat, `Warren built on plains (${warrens} on the map — no Glory).`);
          }
        }
        if (fid === 'unicorn' && subtype === 'sanctum') applySanctumBlessings(state, seat, tile);
        if (fid === 'elf' && subtype === 'outpost') {
          const g = elfGloryOnOutpostBuilt(state, seat);
          const n = elfOutpostCount(state, seat);
          if (g > 0) awardGlory(state, seat, g, `Outpost built (+${g} Glory — ${n} on the map).`);
        }
        markPasses(state);
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'bless_grove' && fid === 'unicorn') {
      const tile = state.tiles[action.tileId];
      if (!tile || tile.terrain !== 'forest' || tile.owner !== seat) return dry ? false : { ok: false, error: 'Need your forest hex.' };
      const afford = affordAp(state, AP_COST.bless_grove, dry, `Need ${AP_COST.bless_grove} AP.`);
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.bless_grove);
        if (blessForestHex(state, seat, tile)) log(state, seat, 'Blessed the forest.');
        else log(state, seat, 'Forest was already blessed.');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'sparkle' && fid === 'fairy') {
      const tile = state.tiles[action.tileId];
      if (!tile || tile.terrain !== 'plains' || tile.owner !== seat) return dry ? false : { ok: false, error: 'Need your plains.' };
      const afford = affordAp(state, AP_COST.sparkle, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.sparkle);
        tile.markers.sparkle = true;
        log(state, seat, 'Sparkled the meadow.');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'tentacle' && fid === 'kraken') {
      const tile = state.tiles[action.tileId];
      if (!tile || tile.terrain !== 'water') return dry ? false : { ok: false, error: 'Need water.' };
      if (!krakenHasTentaclePath(state, seat, tile)) return dry ? false : { ok: false, error: 'Extend from tentacle or pool.' };
      const afford = affordAp(state, AP_COST.tentacle, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.tentacle);
        tile.markers.tentacle = true;
        tile.owner = seat;
        log(state, seat, 'Tentacle spread.');
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'kindle' && fid === 'phoenix') {
      const tile = state.tiles[action.tileId];
      if (!tile || !tile.markers.ash || tile.piece || !legalMoverStand(state, tile)) {
        return dry ? false : { ok: false, error: 'Need ash on empty land hex.' };
      }
      const pyreNear = neighbors(tile).some((n) => {
        const nt = tileAt(state, n.q, n.r);
        return nt && nt.piece && nt.piece.subtype === 'pyre' && nt.piece.seat === seat;
      });
      if (!pyreNear) return dry ? false : { ok: false, error: 'Pyre must be adjacent.' };
      const afford = affordAp(state, AP_COST.kindle, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.kindle);
        delete tile.markers.ash;
        delete tile.markers.ashFrom;
        if (!placeWarrior(state, tile, seat)) {
          return { ok: false, error: 'Cannot kindle on water.' };
        }
        setOwner(tile, seat);
        log(state, seat, 'Kindled rebirth.');
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'flame_sweep' && fid === 'dragon') {
      const from = state.tiles[action.fromId];
      if (!from || !from.piece || from.piece.seat !== seat || !isMover(from.piece)) {
        return dry ? false : { ok: false, error: 'Select your warrior.' };
      }
      const targets = flameSweepAdjacentStructures(state, from, seat);
      if (!targets.length) return dry ? false : { ok: false, error: 'No enemy structures on adjacent hexes.' };
      const afford = affordAp(state, AP_COST.flame_sweep, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.flame_sweep);
        targets.forEach((tile) => {
          const burned = tile.piece;
          tile.piece = null;
          gloryOnEnemyStructureDestroyedFromSweep(state, seat, tile, burned);
        });
        log(state, seat, `Flame sweep scorched ${targets.length} adjacent structure${targets.length === 1 ? '' : 's'}.`);
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'peak_flight' && fid === 'dragon') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!from || !to || !from.piece || from.piece.seat !== seat || !isMover(from.piece)) {
        return dry ? false : { ok: false, error: 'Select your warrior on a mountain.' };
      }
      if (from.id === to.id) return dry ? false : { ok: false, error: 'Pick a different mountain.' };
      if (from.terrain !== 'mountain' || to.terrain !== 'mountain') {
        return dry ? false : { ok: false, error: 'Fly from one mountain hex to another.' };
      }
      if (to.piece?.kind === 'structure') return dry ? false : { ok: false, error: 'Structure blocks landing.' };
      const afford = affordAp(state, AP_COST.peak_flight, dry, 'Need 2 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.peak_flight);
        const mover = from.piece;
        let bout = null;
        if (to.piece && to.piece.kind === 'warrior' && to.piece.seat !== seat) {
          bout = battle(state, seat, from, to);
          if (!bout.ok) return bout;
        }
        vacateHex(from);
        if (!moveMoverTo(state, to, mover, seat)) {
          from.piece = mover;
          return { ok: false, error: 'Cannot land on water.' };
        }
        log(state, seat, 'Wing flight between peaks (2 AP).');
        trackMoverStep(state, seat, action.fromId, action.toId);
        afterBoardChange(state);
        return withBattleOnSuccess({ ok: true }, bout);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'smash' && fid === 'troll') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!from || !to || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Select your warrior.' };
      if (!neighbors(from).some((n) => n.q === to.q && n.r === to.r)) return dry ? false : { ok: false, error: 'Not adjacent.' };
      if (!to.piece || to.piece.kind !== 'warrior' || to.piece.seat === seat) return dry ? false : { ok: false, error: 'Need enemy warrior.' };
      if (to.piece && to.piece.kind === 'structure') return dry ? false : { ok: false, error: 'Cannot smash on structure hex.' };
      let smashCost = AP_COST.smash;
      if (state.freeSmash) smashCost = 0;
      const afford = affordAp(state, smashCost, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, smashCost);
        if (smashCost === 0) state.freeSmash = false;
        removeWarrior(state, to, seat);
        if (to.summit || to.markers?.pass) awardGlory(state, seat, 1, 'Smash on the high ground (+1 Glory).');
        log(state, seat, 'Smashed a warrior.');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'gleam_rush' && fid === 'unicorn') {
      const fromId = action.fromId != null ? action.fromId : (action.tileIds && action.tileIds[0]);
      const toId = action.toId != null ? action.toId : (action.tileIds && action.tileIds[action.tileIds.length - 1]);
      if (fromId == null || toId == null || fromId === toId) return dry ? false : { ok: false, error: 'Pick start and end in forest.' };
      if (!gleamPathExists(state, seat, fromId, toId, UNICORN_GLEAM_MAX_STEPS)) {
        return dry ? false : { ok: false, error: `Need up to ${UNICORN_GLEAM_MAX_STEPS} forest steps.` };
      }
      const start = state.tiles[fromId];
      const end = state.tiles[toId];
      const afford = affordAp(state, AP_COST.gleam_rush, dry, 'Need 2 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.gleam_rush);
        const mover = start.piece;
        let bout = null;
        if (end.piece && end.piece.kind === 'warrior' && end.piece.seat !== seat) {
          bout = battle(state, seat, start, end);
          if (!bout.ok) return bout;
        }
        vacateHex(start);
        if (!moveMoverTo(state, end, mover, seat)) {
          start.piece = mover;
          return { ok: false, error: 'Cannot gleam onto water.' };
        }
        log(state, seat, 'Gleam rush (2 AP) through the wildwood.');
        trackMoverStep(state, seat, fromId, toId);
        afterBoardChange(state);
        return withBattleOnSuccess({ ok: true }, bout);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'riddle_payout' && fid === 'sphinx') {
      const r = p.factionState.riddles || 0;
      if (r < 5) return dry ? false : { ok: false, error: 'Need 5 Riddle tokens.' };
      if (!dry) {
        p.factionState.riddles -= 5;
        awardGlory(state, seat, 3, 'Five riddles answered (+3 Glory).');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'soar' && fid === 'griffin') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!from || !to || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Select your warrior.' };
      if (to.terrain !== 'mountain') return dry ? false : { ok: false, error: 'Target must be mountain.' };
      if (axialDist(from, to) > 3) return dry ? false : { ok: false, error: 'Max 3 hexes away.' };
      if (to.piece && to.piece.kind === 'structure') return dry ? false : { ok: false, error: 'Structure in the way.' };
      const afford = affordAp(state, AP_COST.soar, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.soar);
        const mover = from.piece;
        let bout = null;
        if (to.piece && to.piece.kind === 'warrior' && to.piece.seat !== seat) {
          bout = battle(state, seat, from, to);
          if (!bout.ok) return bout;
        }
        vacateHex(from);
        if (!moveMoverTo(state, to, mover, seat)) {
          from.piece = mover;
          return { ok: false, error: 'Cannot soar onto water.' };
        }
        log(state, seat, 'Soared to the peaks (1 AP).');
        trackMoverStep(state, seat, action.fromId, action.toId);
        afterBoardChange(state);
        return withBattleOnSuccess({ ok: true }, bout);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'pixie_lift' && fid === 'fairy') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!from || !to || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your warrior.' };
      if (!neighbors(from).some((n) => n.q === to.q && n.r === to.r)) return dry ? false : { ok: false, error: 'Adjacent hex only.' };
      if (!legalMoverStand(state, to) || (to.piece && to.piece.kind === 'structure')) {
        return dry ? false : { ok: false, error: 'Cannot pixie-lift there.' };
      }
      const liftCost = powerMoveApCost(state, seat, from, to, AP_COST.pixie_lift);
      const afford = affordAp(state, liftCost, dry, `Need ${liftCost} AP.`);
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, liftCost);
        const mover = from.piece;
        let bout = null;
        if (to.piece && to.piece.kind === 'warrior' && to.piece.seat !== seat) {
          bout = battle(state, seat, from, to);
          if (!bout.ok) return bout;
        }
        vacateHex(from);
        if (!moveMoverTo(state, to, mover, seat)) {
          from.piece = mover;
          return { ok: false, error: 'Cannot pixie-lift onto water.' };
        }
        log(state, seat, `Pixie lift (${liftCost} AP).`);
        trackMoverStep(state, seat, action.fromId, action.toId);
        afterBoardChange(state);
        return withBattleOnSuccess({ ok: true }, bout);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'undertow' && fid === 'kraken') {
      const from = state.tiles[action.fromId];
      const victim = state.tiles[action.toId];
      if (!from || !victim || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your warrior.' };
      if (!neighbors(from).some((n) => n.q === victim.q && n.r === victim.r)) return dry ? false : { ok: false, error: 'Must be adjacent to the shore target.' };
      if (!coastal(victim, state)) return dry ? false : { ok: false, error: 'Target must be on a coastal hex.' };
      if (!victim.piece || victim.piece.kind !== 'warrior' || victim.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy warrior on the shore.' };
      const waterN = neighbors(victim).map((n) => tileAt(state, n.q, n.r)).find((t) => t && t.terrain === 'water' && emptyHex(t));
      if (!waterN) return dry ? false : { ok: false, error: 'No open water beside them.' };
      const afford = affordAp(state, AP_COST.undertow, dry, 'Need 2 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.undertow);
        victim.piece = null;
        log(state, seat, 'Undertow drowned a warrior in the tide.');
        awardGlory(state, seat, 2, 'Pulled into the deep (+2 Glory).');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'glamour_swap' && fid === 'fairy') {
      const a = state.tiles[action.aId];
      const b = state.tiles[action.bId];
      if (!a || !b || !a.piece || !b.piece || a.piece.kind !== 'warrior' || b.piece.kind !== 'warrior') return dry ? false : { ok: false, error: 'Two warriors required.' };
      if (!neighbors(a).some((n) => n.q === b.q && n.r === b.r)) return dry ? false : { ok: false, error: 'Warriors must be adjacent.' };
      const afford = affordAp(state, AP_COST.glamour_swap, dry, 'Need 2 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.glamour_swap);
        const pa = a.piece;
        a.piece = b.piece;
        b.piece = pa;
        log(state, seat, 'Glamour swap (2 AP).');
        afterBoardChange(state);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'mob_shift' && fid === 'goblin') {
      const hub = state.tiles[action.tileId];
      const dir = action.dir;
      if (!hub || !hub.piece || hub.piece.kind !== 'warrior' || hub.piece.seat !== seat) return dry ? false : { ok: false, error: 'Pick your hex with goblins.' };
      if (dir < 0 || dir > 5) return dry ? false : { ok: false, error: 'Bad direction.' };
      const [dq, dr] = AXIAL[dir];
      const dest = tileAt(state, hub.q + dq, hub.r + dr);
      if (!dest || !legalMoverStand(state, dest) || (dest.piece && dest.piece.kind === 'structure')) {
        return dry ? false : { ok: false, error: 'Blocked that way.' };
      }
      const shiftCost = powerMoveApCost(state, seat, hub, dest, AP_COST.mob_shift);
      const afford = affordAp(state, shiftCost, dry, `Need ${shiftCost} AP.`);
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, shiftCost);
        const mover = hub.piece;
        let bout = null;
        if (dest.piece && dest.piece.kind === 'warrior' && dest.piece.seat !== seat) {
          bout = battle(state, seat, hub, dest);
          if (!bout.ok) return bout;
        }
        vacateHex(hub);
        if (!moveMoverTo(state, dest, mover, seat)) {
          hub.piece = mover;
          return { ok: false, error: 'Cannot mob shift onto water.' };
        }
        log(state, seat, `Mob shift (${shiftCost} AP).`);
        trackMoverStep(state, seat, hub.id, dest.id);
        afterBoardChange(state);
        return withBattleOnSuccess({ ok: true }, bout);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'raid' && fid === 'goblin') {
      if (state.raidUsed) return dry ? false : { ok: false, error: 'Already raided this turn.' };
      const tile = state.tiles[action.tileId];
      if (!tile || tile.terrain !== 'wild' || tile.owner !== seat) return dry ? false : { ok: false, error: 'Your wild hex.' };
      if (!tile.piece || tile.piece.seat !== seat) return dry ? false : { ok: false, error: 'Warrior must stand on the wild hex.' };
      const afford = affordAp(state, AP_COST.raid, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.raid);
        state.raidUsed = true;
        gainResources(state, seat, { wood: 1, stone: 0, gold: 0 });
        const claimables = neighborTiles(state, tile)
          .filter((nt) => nt.terrain !== 'water' && emptyHex(nt) && !hexHasAdjacentOpponentPiece(state, nt, seat))
          .sort((a, b) => a.id - b.id);
        let claimMsg = '';
        if (claimables.length) {
          setOwner(claimables[0], seat);
          claimMsg = ' Claimed a safe neighboring hex.';
        }
        afterBoardChange(state);
        log(state, seat, `Raid (1 AP): +1 Wood.${claimMsg}`);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'prophesy' && fid === 'sphinx') {
      const afford = affordAp(state, AP_COST.prophesy, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.prophesy);
        p.factionState.supplies = (p.factionState.supplies || 0) + 1;
        gainResources(state, seat, { wood: 0, stone: 0, gold: 1 });
        log(state, seat, 'Prophesy (1 AP): +1 supply and +1 Gold.');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'bulwark' && fid === 'troll') {
      const tile = state.tiles[action.tileId];
      if (!tile || !tile.piece || tile.piece.kind !== 'structure' || tile.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your structure.' };
      const afford = affordAp(state, AP_COST.bulwark, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.bulwark);
        tile.piece.shield = (tile.piece.shield || 0) + 1;
        log(state, seat, 'Bulwark (1 AP): +1 shield on structure.');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'gather_wood') {
      const tile = state.tiles[action.tileId];
      if (!canGatherWood(state, seat, tile)) return dry ? false : { ok: false, error: 'Your warrior must stand on forest you own (Goblins: wild).' };
      const afford = affordAp(state, AP_COST.gather_wood, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.gather_wood);
        const got = yieldGatherWood(state, seat, tile);
        gainResources(state, seat, got);
        markHexGathered(state, seat, tile.id);
        log(state, seat, `Gathered +${got.wood} Wood.`);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'gather_stone') {
      const tile = state.tiles[action.tileId];
      if (!canGatherStone(state, seat, tile)) return dry ? false : { ok: false, error: 'Your warrior must stand on mountain you own.' };
      const afford = affordAp(state, AP_COST.gather_stone, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.gather_stone);
        const got = yieldGatherStone(state, seat, tile);
        gainResources(state, seat, got);
        const bits = [`+${got.stone} Stone`];
        if (got.gold) bits.push(`+${got.gold} Gold`);
        markHexGathered(state, seat, tile.id);
        log(state, seat, `Quarried ${bits.join(', ')}.`);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'gather_gold') {
      const tile = state.tiles[action.tileId];
      if (!canGatherGold(state, seat, tile)) return dry ? false : { ok: false, error: 'Your warrior must stand on sparkle, coast, pass, summit, ash (Phoenix), or beside a Hoard (Dragon).' };
      const afford = affordAp(state, AP_COST.gather_gold, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.gather_gold);
        const got = yieldGatherGold(state, seat, tile);
        gainResources(state, seat, got);
        markHexGathered(state, seat, tile.id);
        log(state, seat, `Prospected +${got.gold} Gold.`);
      }
      return dry ? true : { ok: true };
    }

    if (t === 'crown_herald' && fid === 'unicorn') {
      const tile = state.tiles[action.tileId];
      if (!tile || tile.terrain !== 'forest' || tile.owner !== seat || !tile.markers?.blessing) {
        return dry ? false : { ok: false, error: 'Need blessed forest you own.' };
      }
      if (!tile.piece || tile.piece.seat !== seat || tile.piece.kind !== 'warrior') {
        return dry ? false : { ok: false, error: 'Crown one of your warriors there.' };
      }
      const others = state.tiles.some((t) => t.piece?.kind === 'herald' && t.piece.seat === seat && t.id !== tile.id);
      if (others) return dry ? false : { ok: false, error: 'You already have a Herald.' };
      const heraldCost = { wood: 1, stone: 0, gold: 1 };
      const affordR = affordResources(state, seat, heraldCost, dry, 'Need 1 Wood and 1 Gold.');
      if (affordR !== true) return affordR;
      const afford = affordAp(state, AP_COST.crown_herald, dry, 'Need 2 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendResources(state, seat, heraldCost);
        spendAp(state, AP_COST.crown_herald);
        tile.piece = { kind: 'herald', seat };
        log(state, seat, 'Crowned Herald.');
      }
      return dry ? true : { ok: true };
    }

    if (t === 'playCard') {
      if (state.subPhase === 'reinforce') return dry ? false : { ok: false, error: 'Place your warrior first.' };
      if (!Cards()) return dry ? false : { ok: false, error: 'Cards unavailable.' };
      return Cards().execute(state, seat, action.cardId, action, dry, {
        affordAp, spendAp, grantActionPoints, affordResources, spendResources, log, runCardEffect, afterBoardChange,
      });
    }

    if (t === 'arrow_shot' && fid === 'elf') {
      const from = state.tiles[action.fromId];
      const to = state.tiles[action.toId];
      if (!from || !to || !from.piece || from.piece.seat !== seat) return dry ? false : { ok: false, error: 'Your warrior.' };
      if (!canElfArrowFrom(state, seat, from)) return dry ? false : { ok: false, error: 'Warrior must be adjacent to your Outpost.' };
      if (axialDist(from, to) !== 2) return dry ? false : { ok: false, error: 'Two hexes away.' };
      if (!to.piece || to.piece.kind !== 'warrior' || to.piece.seat === seat) return dry ? false : { ok: false, error: 'Enemy warrior at range.' };
      if (to.piece.kind === 'structure') return dry ? false : { ok: false, error: 'Cannot shoot structure hex.' };
      const afford = affordAp(state, AP_COST.arrow_shot, dry, 'Need 1 AP.');
      if (afford !== true) return afford;
      if (!dry) {
        spendAp(state, AP_COST.arrow_shot);
        const shot = executeElfArrowShot(state, seat, from, to);
        if (!shot) return { ok: false, error: 'No shot.' };
        return { ok: true, battle: shot };
      }
      return dry ? true : { ok: true };
    }

    return dry ? false : { ok: false, error: 'Unknown action.' };
  }

  function apply(state, seat, action, dry) {
    const result = applyImpl(state, seat, action, dry);
    if (applySucceeded(result, dry)) recordActionStat(state, seat, action);
    return result;
  }

  function actionsFor(state, seat) {
    const acts = [{ t: 'endTurn' }];
    if (state.phase !== 'play' || seat !== state.turnSeat) return acts;
    const p = state.players[seat];
    const fid = p.factionId;
    if (state.apLeft > 0) {
      acts.push({ t: 'muster', tileId: -1 });
      acts.push({ t: 'march', fromId: -1, toId: -1 });
      acts.push({ t: 'battle', fromId: -1, toId: -1 });
      if (STRUCTURE_BY_FACTION[fid]) acts.push({ t: 'build', tileId: -1 });
    }
    if (fid === 'unicorn' && state.apLeft >= AP_COST.bless_grove) acts.push({ t: 'bless_grove', tileId: -1 });
    if (fid === 'fairy' && state.apLeft >= 1) acts.push({ t: 'sparkle', tileId: -1 });
    if (fid === 'kraken' && state.apLeft >= 1) acts.push({ t: 'tentacle', tileId: -1 });
    if (fid === 'phoenix' && state.apLeft >= 1) acts.push({ t: 'kindle', tileId: -1 });
    if (fid === 'dragon' && state.apLeft >= 1) acts.push({ t: 'flame_sweep', fromId: -1 });
    if (fid === 'dragon' && state.apLeft >= AP_COST.peak_flight) acts.push({ t: 'peak_flight', fromId: -1, toId: -1 });
    if (fid === 'troll' && state.apLeft >= 1) acts.push({ t: 'smash', fromId: -1, toId: -1 });
    if (fid === 'unicorn' && state.apLeft >= 2) acts.push({ t: 'gleam_rush', fromId: -1, toId: -1 });
    if (fid === 'elf' && state.apLeft >= AP_COST.arrow_shot) acts.push({ t: 'arrow_shot', fromId: -1, toId: -1 });
    if (fid === 'sphinx' && (p.factionState.riddles || 0) >= 5) acts.push({ t: 'riddle_payout' });
    if (fid === 'sphinx' && state.apLeft >= 1) acts.push({ t: 'prophesy' });
    if (fid === 'griffin' && state.apLeft >= 1) acts.push({ t: 'soar', fromId: -1, toId: -1 });
    if (fid === 'fairy' && state.apLeft >= 1) acts.push({ t: 'pixie_lift', fromId: -1, toId: -1 });
    if (fid === 'fairy' && state.apLeft >= 2) acts.push({ t: 'glamour_swap', aId: -1, bId: -1 });
    if (fid === 'kraken' && state.apLeft >= 2) acts.push({ t: 'undertow', fromId: -1, toId: -1 });
    if (fid === 'goblin' && state.apLeft >= 2) acts.push({ t: 'mob_shift', tileId: -1, dir: 0 });
    if (fid === 'goblin' && state.apLeft >= 1 && !state.raidUsed) acts.push({ t: 'raid', tileId: -1 });
    if (fid === 'troll' && state.apLeft >= 1) acts.push({ t: 'bulwark', tileId: -1 });
    return acts;
  }

  function findLegalCardPayload(state, seat, cardId) {
    const plays = [];
    collectLegalCardPlays(state, seat, cardId, plays);
    return plays[0] || null;
  }

  function collectLegalCardPlays(state, seat, cardId, out) {
    const deck = Cards();
    if (!deck?.byId || !Array.isArray(out)) return;
    const card = deck.byId[cardId];
    if (!card || state.apLeft < (card.cost || 0)) return;
    if (deck.resourceCost && Res() && !Res().canAfford(state.players[seat], deck.resourceCost(card))) return;
    const base = { cardId };
    const push = (payload) => {
      if (legalCard(state, seat, cardId, payload)) out.push(payload);
    };
    if (card.target === 'none') {
      push(base);
      return;
    }
    const single = [
      'own_structure', 'own_forest', 'own_empty_adj_warrior', 'own_empty', 'own_ash', 'own_plains',
      'own_forest_warrior', 'own_warrior', 'enemy_warrior', 'mountain_enemy', 'enemy_warrior_wild', 'water_empty',
    ];
    if (single.includes(card.target)) {
      state.tiles.forEach((t) => push({ ...base, tileId: t.id }));
      return;
    }
    if (card.target === 'adj_enemy_warrior' || card.target === 'adj_enemy_structure') {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat || from.piece.kind !== 'warrior') continue;
        for (const n of neighbors(from)) {
          const nt = tileAt(state, n.q, n.r);
          if (nt) push({ ...base, fromId: from.id, tileId: nt.id });
        }
      }
      return;
    }
    const two = ['gleam_two', 'march_wild', 'undertow', 'smash'];
    if (two.includes(card.target)) {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat || from.piece.kind !== 'warrior') continue;
        for (const dest of state.tiles) {
          if (dest.id === from.id) continue;
          push({ ...base, fromId: from.id, toId: dest.id });
        }
      }
      return;
    }
    if (card.target === 'arrow_two') {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat || from.piece.kind !== 'warrior') continue;
        for (const dest of state.tiles) {
          if (axialDist(from, dest) !== 2) continue;
          push({ ...base, fromId: from.id, toId: dest.id });
        }
      }
      return;
    }
    if (card.target === 'glamour_swap') {
      for (let i = 0; i < state.tiles.length; i++) {
        const a = state.tiles[i];
        if (!a.piece || a.piece.kind !== 'warrior') continue;
        for (let j = i + 1; j < state.tiles.length; j++) {
          const b = state.tiles[j];
          if (!b.piece || b.piece.kind !== 'warrior') continue;
          push({ ...base, aId: a.id, bId: b.id });
        }
      }
    }
  }

  function cardCanPlay(state, seat, cardId) {
    return findLegalCardPayload(state, seat, cardId) != null;
  }

  /** How close this seat is to the Glory target — scales hunger for scoring plays. */
  function aiGloryPressure(state, seat) {
    const p = state.players[seat];
    const tgt = gloryTarget(seat, state);
    const need = tgt - (p.glory || 0);
    if (need <= 0) return 1.45;
    if (need <= 2) return 1.38;
    if (need <= 5) return 1.22;
    if (need <= 9) return 1.08;
    if (need <= 14) return 1;
    return 0.94;
  }

  function aiGloryStillNeeded(state, seat) {
    const p = state.players[seat];
    return Math.max(0, gloryTarget(seat, state) - (p.glory || 0));
  }

  function aiWarriorCount(state, seat) {
    return state.tiles.filter((t) => t.piece?.kind === 'warrior' && t.piece.seat === seat).length;
  }

  function aiAttackerWinProb(state, attackerSeat, fromTile, toTile) {
    const defPiece = toTile?.piece;
    if (!defPiece || defPiece.seat === attackerSeat) return 0;
    const defSeat = defPiece.seat;
    let aBonus = battleSideBonus(state, attackerSeat, defSeat, fromTile, toTile, 'a');
    if (state.players[attackerSeat].factionState?.battleBuff) aBonus += 1;
    if (defPiece.kind === 'structure') {
      const target = structureDefenseParts(state, toTile, defSeat).total;
      if (aBonus >= target) return 1;
      const need = Math.max(1, target - aBonus);
      if (need > 6) return 0;
      return (7 - need) / 6;
    }
    if (!isMover(defPiece)) return 0;
    const dBonus = battleSideBonus(state, attackerSeat, defSeat, fromTile, toTile, 'd');
    let wins = 0;
    for (let aDie = 1; aDie <= 6; aDie++) {
      for (let dDie = 1; dDie <= 6; dDie++) {
        if (aDie + aBonus > dDie + dBonus) wins++;
      }
    }
    return wins / 36;
  }

  function aiWarriorLossCost(state, seat, fromTile) {
    const fid = state.players[seat].factionId;
    const n = aiWarriorCount(state, seat);
    let c = 4.2;
    if (fid === 'goblin' && fromTile?.terrain === 'wild') c += 2.5;
    if (fid === 'goblin' && warriorCount(state, seat) >= 18) c -= 1.2;
    if (n <= 2) c += 2.2;
    if (fid === 'dragon') {
      if (n <= 1) c += 9;
      else if (n <= 2) c += 5;
    }
    if (fid === 'elf' && n <= 2) c += 3;
    const leader = aiLeaderSeat(state);
    if (seat === leader && (state.players[seat].glory || 0) > 0) c += 0.8;
    return c;
  }

  function aiScoreArrowShotAction(state, seat, fromId, toId) {
    const to = state.tiles[toId];
    const from = state.tiles[fromId];
    let score = aiScoreCertainStrike(state, seat, to, AP_COST.arrow_shot);
    if (!from || !canElfArrowFrom(state, seat, from)) return score - 25;
    score = score * ELF_ARROW_HIT_CHANCE + 4 + Math.min(6, elfOutpostCount(state, seat) * 1.5);
    return score;
  }

  function aiScoreBattleAction(state, seat, fromId, toId) {
    const from = state.tiles[fromId];
    const to = state.tiles[toId];
    if (!from || !to || !canBattleTo(state, seat, fromId, toId)) return -99;
    const pWin = aiAttackerWinProb(state, seat, from, to);
    const tileVal = aiTileGloryValue(state, seat, to);
    const deny = aiOpponentPieceDeny(state, seat, to);
    let trophy = 0;
    if (to.piece?.kind === 'herald') trophy += 14;
    if (to.summit) trophy += 10;
    if (to.piece?.subtype === 'hoard') trophy += 12;
    if ((to.piece?.shield || 0) > 0) trophy += 5;
    const terrDeny = emptyHex(to) ? aiOpponentTerritoryDeny(state, seat, to) : 0;
    const totalDeny = deny + terrDeny * 0.65;
    const winGain = tileVal * 1.25 + totalDeny * 0.78 + (to.piece?.kind === 'structure' ? 3.5 : 1.5) + trophy;
    const loss = aiWarriorLossCost(state, seat, from);
    let score = pWin * winGain - (1 - pWin) * loss - AP_COST.battle * 0.38;
    if (pWin < 0.22 && totalDeny < 10) score -= 6;
    if (totalDeny >= 14) score += 1.5;
    if (state.players[seat]?.factionId === 'sphinx' && to.piece?.kind === 'warrior' && pWin >= 0.35) {
      const r = (state.players[seat].factionState?.riddles || 0) + 1;
      score += 1.8 + (r >= 3 ? 7 : r === 2 ? 3.5 : 0.8);
    }
    return score;
  }

  function aiScoreCertainStrike(state, seat, toTile, apCost) {
    if (!toTile?.piece || toTile.piece.seat === seat) return -99;
    const deny = aiOpponentPieceDeny(state, seat, toTile);
    const tileVal = aiTileGloryValue(state, seat, toTile);
    return deny * 0.95 + tileVal * 0.38 + 2.8 - (apCost || 1) * 0.35;
  }

  function aiGriffinSummitLedgerBump(state, seat, dest) {
    if (!dest?.summit) return 0;
    if (dest.piece && dest.piece.seat !== seat) return 0;
    return 2;
  }

  function aiPhoenixAshPairBump(state, seat, addAsh, removeAsh) {
    const ashes = phoenixFallenAshMarkers(state, seat).length;
    const after = Math.max(0, ashes + (addAsh || 0) - (removeAsh || 0));
    return Math.floor(after / 2) - Math.floor(ashes / 2);
  }

  /** Extra Ledger Glory expected this turn if the action succeeds (approximate). */
  function aiLedgerBumpFromAction(state, seat, action) {
    const fid = state.players[seat].factionId;
    const t = action.t;
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    const to = action.toId != null ? state.tiles[action.toId] : null;
    const ownedNow = state.tiles.filter((x) => x.owner === seat).length;
    const fairyTerritoryBump = (hexesGained) => {
      if (fid !== 'fairy' || hexesGained <= 0) return 0;
      const after = ownedNow + hexesGained;
      return Math.floor(after / FAIRY_LEDGER_HEX_CHUNK) - Math.floor(ownedNow / FAIRY_LEDGER_HEX_CHUNK);
    };
    const goblinHordeBump = (added) => {
      if (fid !== 'goblin' || added <= 0) return 0;
      const before = warriorCount(state, seat);
      return goblinLedgerGloryFromMovers(before + added) - goblinLedgerGloryFromMovers(before);
    };
    const trollPassBump = (dest) => {
      if (fid !== 'troll' || !dest?.markers?.pass) return 0;
      return dest.owner === seat ? 2 : 0;
    };

    if (t === 'crown_herald' && fid === 'unicorn' && tile?.markers?.blessing && tile?.terrain === 'forest') {
      return unicornHeraldOnBlessed(state, seat) ? 0 : 1;
    }
    if (t === 'build' && fid === 'dragon' && tile && emptyHex(tile) && tile.terrain === 'mountain') return 1;
    if (t === 'build' && fid === 'goblin' && tile && emptyHex(tile) && warrenBuildTerrainOk(tile.terrain)) {
      const slots = warrenSpawnSlotCount(state, tile);
      if (slots <= 0) return 0;
      const dawns = 2;
      return goblinHordeBump(Math.min(slots * dawns, 18));
    }
    if (t === 'raid' && fid === 'goblin') return 0;

    if (t === 'march' && to && emptyHex(to)) {
      return fairyTerritoryBump(1) + trollPassBump(to) + aiGriffinSummitLedgerBump(state, seat, to);
    }
    if (t === 'muster' && tile && emptyHex(tile)) {
      let bump = goblinHordeBump(1);
      if (fid === 'goblin') {
        const after = warriorCount(state, seat) + 1;
        if (bump <= 0) {
          bump = (after % GOBLIN_LEDGER_WARRIORS_PER_GLORY) / GOBLIN_LEDGER_WARRIORS_PER_GLORY * 0.45;
        }
      }
      return bump + fairyTerritoryBump(1) + trollPassBump(tile)
        + aiGriffinSummitLedgerBump(state, seat, tile);
    }
    if (t === 'kindle' && fid === 'phoenix' && tile) {
      return aiPhoenixAshPairBump(state, seat, 0, 1);
    }
    if ((t === 'soar' || t === 'pixie_lift') && fid === 'griffin') {
      return aiGriffinSummitLedgerBump(state, seat, to);
    }
    if (t === 'playCard' && fid === 'phoenix') {
      const card = Cards()?.byId[action.cardId];
      if (card?.effect === 'place_ash') return 0;
      if (card?.effect === 'kindle_ash' && tile) return aiPhoenixAshPairBump(state, seat, 0, 1);
    }
    return 0;
  }

  /** Primary stackable Ledger sources (outposts, blessings, goblin horde size, etc.). */
  function aiLedgerUnitCount(state, seat) {
    const fid = playerFactionId(state, seat);
    if (fid === 'unicorn') return unicornHeraldOnBlessed(state, seat) ? 1 : 0;
    if (fid === 'elf') {
      return state.tiles.filter((t) => (
        t.piece?.kind === 'structure' && t.piece.subtype === 'outpost' && t.piece.seat === seat
      )).length;
    }
    if (fid === 'goblin') return warriorCount(state, seat);
    if (fid === 'phoenix') return phoenixFallenAshMarkers(state, seat).length;
    if (fid === 'griffin') {
      return state.tiles.filter((t) => t.summit && t.piece && t.piece.seat === seat).length;
    }
    if (fid === 'kraken') {
      return state.tiles.filter((t) => (
        t.terrain === 'water' && t.markers?.tentacle && t.owner === seat
      )).length;
    }
    if (fid === 'fairy') return state.tiles.filter((t) => t.owner === seat).length;
    if (fid === 'troll') return state.tiles.filter((t) => t.markers?.pass && t.owner === seat).length;
    if (fid === 'sphinx') {
      return state.tiles.filter((t) => (
        t.piece?.kind === 'structure' && t.piece.subtype === 'obelisk' && t.piece.seat === seat
      )).length;
    }
    if (fid === 'dragon') {
      return state.tiles.filter((t) => t.piece?.subtype === 'hoard' && t.piece.seat === seat).length;
    }
    return ledgerGloryGain(state, seat);
  }

  /** How many Ledger units the AI still aims to accumulate before treating the plan as "done". */
  function aiLedgerUnitTarget(state, seat) {
    const fid = playerFactionId(state, seat);
    const need = aiGloryStillNeeded(state, seat);
    const tgt = gloryTarget(seat, state);
    const cur = aiLedgerUnitCount(state, seat);
    let goal = Math.max(cur + 1, 3, Math.ceil(tgt * 0.5));
    if (need > 0) goal = Math.max(goal, Math.ceil(need * 0.55));
    if (fid === 'elf' || fid === 'kraken') goal = Math.max(goal, Math.ceil(tgt * 0.65));
    if (fid === 'unicorn') {
      goal = Math.max(goal, 1);
      if (!heraldAlive(state, seat)) goal = Math.max(goal, 1);
    }
    if (fid === 'phoenix') goal = Math.max(goal, Math.ceil(need * 1.1), 6);
    if (fid === 'griffin') {
      const summitCap = state.tiles.filter((t) => t.summit).length;
      goal = Math.min(summitCap, Math.max(goal, Math.ceil(need / 2) + 1));
    }
    if (fid === 'troll') goal = Math.max(goal, Math.ceil(need / 2) + 1);
    if (fid === 'fairy') {
      const chunks = Math.max(4, Math.ceil(tgt / FAIRY_LEDGER_HEX_CHUNK) + 1);
      goal = Math.max(goal, chunks * FAIRY_LEDGER_HEX_CHUNK);
    }
    if (fid === 'sphinx') goal = Math.max(goal, Math.ceil(tgt * 0.45));
    if (fid === 'dragon') {
      goal = Math.max(goal, Math.min(6, 2 + Math.ceil(need / 2.5) + Math.ceil(need / 5)));
    }
    if (fid === 'goblin') {
      const horde = aiLedgerUnitCount(state, seat);
      const ledgerNeed = Math.max(4, Math.ceil(need) + 1);
      goal = Math.max(goal, Math.min(70, horde + 12, ledgerNeed * GOBLIN_LEDGER_WARRIORS_PER_GLORY + 7));
    }
    const caps = {
      elf: 16, unicorn: 16, goblin: 70, phoenix: 16, griffin: 8, kraken: 16,
      fairy: 64, troll: 10, sphinx: 12, dragon: 6,
    };
    const cap = caps[fid];
    if (cap != null) goal = Math.min(cap, goal);
    return goal;
  }

  function aiLedgerStackUrgency(state, seat) {
    const fid = playerFactionId(state, seat);
    const base = Math.max(0, aiLedgerUnitTarget(state, seat) - aiLedgerUnitCount(state, seat));
    if (fid === 'dragon') {
      const gems = hoardGemsReady(state, seat);
      const gemBankUrg = gems >= 8 ? 11 : gems >= 5 ? 8 : gems >= 3 ? 5 : gems >= 2 ? 2 : 0;
      return base + gemBankUrg;
    }
    if (fid === 'goblin') {
      const need = aiGloryStillNeeded(state, seat);
      const warrens = goblinWarrenCount(state, seat);
      const warrenGoal = Math.min(8, Math.max(3, 2 + Math.ceil(need / 2.75)));
      const warrenGap = Math.max(0, warrenGoal - warrens);
      const horde = warriorCount(state, seat);
      const toNext = goblinWarriorsUntilNextLedgerGlory(horde);
      const nearLedger = toNext <= 4 ? (5 - toNext) * 1.75 : 0;
      const spawnCap = goblinDawnSpawnCapacity(state, seat);
      let warrenUrg = warrenGap * (warrens < 3 ? 6.5 : 5.25);
      if (warrens === 2) warrenUrg += 11;
      else if (warrens < 2 && need > 0) warrenUrg += 6;
      else if (warrens >= 3 && warrenGap > 0) warrenUrg += 5 + need * 0.12;
      return base + warrenUrg + nearLedger + spawnCap * 0.22;
    }
    if (fid === 'unicorn') {
      const stillNeed = aiGloryStillNeeded(state, seat);
      let u = base;
      if (!heraldAlive(state, seat)) u += 6;
      if (heraldAlive(state, seat) && !unicornHeraldOnBlessed(state, seat)) u += 8;
      const blessable = state.tiles.filter((t) => (
        t.owner === seat && t.terrain === 'forest' && !t.markers?.blessing
      )).length;
      if (blessable > 0 && stillNeed > 0) u += Math.min(4, blessable * 0.35);
      return u;
    }
    if (fid === 'elf') {
      const outposts = elfOutpostCount(state, seat);
      const need = aiGloryStillNeeded(state, seat);
      const nextGlory = elfOutpostBuildGlory(outposts + 1);
      let u = base;
      if (need > 0 && outposts < 8) u += Math.min(14, (8 - outposts) * (nextGlory * 0.75 + 0.5));
      if (outposts < 2) u += 9;
      else if (outposts < 4) u += 5;
      return u;
    }
    return base;
  }

  function aiActionAdvancesLedgerStack(state, seat, action) {
    if (aiLedgerBumpFromAction(state, seat, action) > 0) return true;
    const fid = playerFactionId(state, seat);
    const t = action.t;
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    if (t === 'build' && tile && emptyHex(tile)) {
      if (fid === 'elf' && tile.terrain === 'forest') return true;
      if (fid === 'sphinx' && tile.terrain === 'wild') return true;
      if (fid === 'dragon' && tile.terrain === 'mountain') return true;
      if (fid === 'goblin' && warrenBuildTerrainOk(tile.terrain)) return true;
    }
    if (t === 'crown_herald' && fid === 'unicorn') return true;
    if (t === 'sparkle' && fid === 'fairy' && tile && !tile.markers?.sparkle) return true;
    if (t === 'tentacle' && fid === 'kraken') return true;
    if (t === 'kindle' && fid === 'phoenix') return true;
    const dest = action.toId != null ? state.tiles[action.toId] : tile;
    if (t === 'muster' && fid === 'goblin' && goblinWarrenCount(state, seat) >= 2) return true;
    if ((t === 'soar' || t === 'march' || t === 'muster' || t === 'pixie_lift') && fid === 'griffin' && dest?.summit) {
      return true;
    }
    if ((t === 'march' || t === 'muster') && fid === 'troll' && dest?.markers?.pass) return true;
    if ((t === 'march' || t === 'muster' || t === 'sparkle') && fid === 'fairy') return true;
    return false;
  }

  function aiLedgerStackPlaybookBonus(state, seat, action) {
    const urgency = aiLedgerStackUrgency(state, seat);
    if (urgency <= 0 || !aiActionAdvancesLedgerStack(state, seat, action)) return 0;
    return 3 + urgency * 1.35;
  }

  /** Nudges actions toward each faction's win condition (creature playbook). */
  function aiFactionPlaybookBonus(state, seat, action) {
    const fid = state.players[seat]?.factionId;
    if (!fid) return 0;
    const t = action.t;
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    const to = action.toId != null ? state.tiles[action.toId] : null;
    const press = aiGloryPressure(state, seat);
    let b = 0;

    const stack = aiLedgerUnitCount(state, seat);

    if (fid === 'dragon') {
      const hoards = stack;
      const gems = hoardGemsReady(state, seat);
      const dragons = aiWarriorCount(state, seat);
      const hoardPush = hoards < 1 ? 15 : hoards < 2 ? 13 : hoards < 4 ? 10 : hoards < 6 ? 7 : 4;
      if (t === 'build' && tile?.terrain === 'mountain' && emptyHex(tile)) b += hoardPush;
      if (t === 'gather_gold' && tile && hoardAdjacent(state, seat, tile)) b += 6;
      if (t === 'gather_stone' || t === 'gather_wood') {
        const plan = aiBestPendingBuild(state, seat);
        if (plan?.fid === 'dragon' && plan.gapTotal > 0) b += 5 + plan.stackUrg;
      }
      if (t === 'muster' || t === 'reinforce') {
        if (dragons <= 1) b += 14;
        else if (dragons <= 2) b += 8;
        else if (dragons <= 3) b += 3;
      }
      if (t === 'peak_flight' && to?.terrain === 'mountain') b += dragons <= 1 ? 1 : 6;
      if (t === 'flame_sweep') b += 5 + press;
      if (t === 'battle' && to?.piece?.subtype === 'hoard') b += 9;
      if (t === 'battle' && to?.summit) b += 4;
      if ((t === 'battle' || t === 'peak_flight') && dragons <= 1) b -= 12;
      if (t === 'endTurn' && gems >= 2) b += 4 + gems * 0.85;
      if (t === 'endTurn' && gems >= 4 && dragons <= 1) b += 7;
    } else if (fid === 'goblin') {
      const warrens = goblinWarrenCount(state, seat);
      const ledgerNow = goblinLedgerGloryFromMovers(stack);
      const toNext = goblinWarriorsUntilNextLedgerGlory(stack);
      const nextWarrenGlory = goblinGloryOnWarrenBuilt(warrens + 1);
      const warrenPush = warrens < 2 ? 20 : warrens < 3 ? 18 : 16;
      const hordePush = stack < 21 ? 14 : stack < 35 ? 11 : stack < 49 ? 8 : 5;
      if (t === 'build' && tile && emptyHex(tile) && warrenBuildTerrainOk(tile.terrain)) {
        const slots = warrenSpawnSlotCount(state, tile);
        const onWild = warrenBuildGrantsGlory(tile.terrain);
        b += slots * 3.2 + (onWild ? warrenPush : warrenPush * 0.4);
        if (onWild) {
          b += nextWarrenGlory * 11;
          if (warrens < 3) b += 15;
          if (warrens === 2) b += 20;
          else if (nextWarrenGlory >= 2) b += 12;
        } else {
          b += slots * 2.8;
        }
      }
      if (t === 'muster') {
        if (warrens >= 3) b += hordePush * 1.85;
        else if (warrens === 2) b += hordePush * 0.7;
        else if (warrens === 1) b += hordePush * 0.4;
        else b += hordePush * 0.15;
        if (toNext <= 3 && warrens >= 3) b += 6 - toNext;
        if (warrens >= 2 && tile?.terrain === 'wild') b += warrens >= 3 ? 2 : 0.5;
      }
      if (t === 'gather_wood') b += (tile?.terrain === 'wild' ? 5 : 2);
      if (t === 'gather_gold') b += 3;
      const plan = aiBestPendingBuild(state, seat);
      if (plan?.fid === 'goblin' && plan.gapTotal > 0) {
        if (t === 'gather_wood' && plan.gap.wood > 0) b += 8 + plan.stackUrg;
        if (t === 'gather_gold' && plan.gap.gold > 0) b += 7 + plan.stackUrg;
      }
      if (t === 'raid') {
        b += (warrens >= 3 ? hordePush * 0.65 : warrens >= 2 ? hordePush * 0.35 : 1.5)
          + (ledgerNow < 4 && warrens >= 3 ? 3 : warrens >= 3 ? 1.5 : 0);
        if (warrens < 3) b -= 6 - warrens * 1.5;
      }
      if (t === 'mob_shift') {
        b += hordePush * (warrens >= 3 ? 0.5 : 0.22) + (warrens >= 2 ? 3.5 : 0);
        if (warrens < 3) b -= 4;
      }
      if (t === 'march' && to?.terrain === 'wild') b += 3 + hordePush * 0.2;
      if (t === 'endTurn') {
        b += ledgerNow * 3.2 + (ledgerNow >= 3 ? 7 : ledgerNow >= 2 ? 4 : 0);
        if (toNext <= 2 && state.apLeft >= 2 && warrens >= 2) b -= 5;
      }
    } else if (fid === 'phoenix') {
      const ashPush = stack < 4 ? 8 : stack < 8 ? 5 : 3;
      if (t === 'kindle') b += ashPush;
      if (t === 'gather_gold' && tile?.markers?.ash) b += 2;
    } else if (fid === 'griffin') {
      const peakPush = stack < 2 ? 8 : stack < 4 ? 6 : 4;
      if ((t === 'soar' || t === 'march') && to?.summit) b += peakPush;
      if (t === 'muster' && tile?.summit) b += peakPush - 1;
    } else if (fid === 'fairy') {
      const realmPush = stack < FAIRY_LEDGER_HEX_CHUNK * 2 ? 6 : stack < FAIRY_LEDGER_HEX_CHUNK * 4 ? 4 : 2.5;
      if (t === 'sparkle') b += realmPush;
      if (t === 'muster' && tile?.terrain === 'plains' && tile.owner === seat) b += realmPush - 1;
      if (t === 'march') b += 2;
    } else if (fid === 'troll') {
      const passPush = stack < 2 ? 7 : stack < 4 ? 5 : 3;
      if (t === 'march' && to?.markers?.pass) b += passPush;
      if (t === 'muster' && tile?.markers?.pass) b += passPush - 1;
    } else if (fid === 'kraken') {
      const inkPush = stack < 4 ? 7 : stack < 8 ? 5 : 3;
      if (t === 'tentacle') b += inkPush;
      if (t === 'undertow' && to?.piece?.kind === 'warrior' && to.piece.seat !== seat) b += 6 + press;
    } else if (fid === 'elf') {
      const opPush = stack < 2 ? 10 : stack < 5 ? 8 : stack < 9 ? 6 : 4;
      const outposts = elfOutpostCount(state, seat);
      if (t === 'build' && tile?.terrain === 'forest') {
        b += opPush + elfOutpostBuildGlory(elfOutpostCount(state, seat) + 1) * 3.5;
      }
      if (t === 'arrow_shot') {
        const from = state.tiles[action.fromId];
        if (from && canElfArrowFrom(state, seat, from)) {
          b += (14 + press * 3) * ELF_ARROW_HIT_CHANCE;
          if (outposts >= 2) b += 2 * ELF_ARROW_HIT_CHANCE;
        } else b -= 10;
      }
      if (t === 'march') {
        const from = state.tiles[action.fromId];
        if (to && emptyHex(to) && outpostAdjacent(state, seat, to)) {
          b += 5 + elfArrowSnipeValueFromHex(state, seat, to) * 0.55;
        }
        if (from && canElfArrowFrom(state, seat, from) && to?.piece?.kind === 'warrior' && to.piece.seat !== seat
          && axialDist(from, to) === 2) {
          b -= 4;
        }
      }
      if (t === 'muster' && tile && emptyHex(tile) && outpostAdjacent(state, seat, tile)) {
        b += 7 + elfArrowSnipeValueFromHex(state, seat, tile) * 0.45;
      }
      const plan = aiBestPendingBuild(state, seat);
      if (plan && !plan.canBuildNow && plan.gapTotal > 0) {
        if (t === 'gather_wood' && plan.gap.wood > 0) b += 7 + plan.stackUrg;
        if (t === 'gather_stone' && plan.gap.stone > 0) b += 6 + plan.stackUrg;
      }
    } else if (fid === 'unicorn') {
      const hasHerald = heraldAlive(state, seat);
      const heraldGrove = unicornHeraldOnBlessed(state, seat);
      const blessedOwned = blessedOwnedForestCount(state, seat);
      const blessPush = blessedOwned < 2 ? 13 : blessedOwned < 5 ? 11 : blessedOwned < 9 ? 8 : blessedOwned < 13 ? 5 : 3;
      if (t === 'bless_grove' && tile?.terrain === 'forest' && tile.owner === seat && !tile.markers?.blessing) {
        b += blessPush + (hasHerald && !heraldGrove ? 4 : 0);
      }
      if (t === 'build' && tile?.terrain === 'forest' && emptyHex(tile)) {
        const site = unicornSanctumSiteScore(state, seat, tile);
        const minSite = aiUnicornSanctumBuildMinScore(state, seat);
        if (site >= minSite) b += site * 0.92;
        else b -= 8;
      }
      if (t === 'crown_herald') {
        b += hasHerald ? 1 : 9;
        if (tile?.markers?.blessing) b += 4;
        else if (!hasHerald) b -= 3;
      }
      if (t === 'gleam_rush' && to?.terrain === 'forest') b += 4 + (to.markers?.blessing ? 2 : 0);
      if (t === 'muster' && tile?.terrain === 'forest' && tile.owner === seat) b += 2.5;
      if (t === 'march' && to?.terrain === 'forest' && to.owner === seat) b += 2.5;
      if (t === 'gather_wood' && tile?.markers?.blessing) b += 5;
      const plan = aiBestPendingBuild(state, seat);
      if (plan?.fid === 'unicorn' && plan.gapTotal > 0) {
        if (t === 'gather_wood' && plan.gap.wood > 0) b += 7 + plan.stackUrg;
        if (t === 'gather_gold' && plan.gap.gold > 0) b += 6 + plan.stackUrg;
      }
      if (t === 'battle' && to?.piece && to.piece.seat !== seat && to.terrain === 'forest') b += 2;
    } else if (fid === 'sphinx') {
      const obPush = stack < 2 ? 9 : stack < 5 ? 7 : 4;
      if (t === 'build' && tile?.terrain === 'wild') b += obPush;
      if (t === 'riddle_payout') b += 10;
      if (t === 'prophesy') b += 3;
      if (t === 'battle' && to?.piece?.kind === 'warrior') {
        const r = (state.players[seat].factionState?.riddles || 0) + 1;
        b += 1.5 + (r >= 5 ? 8 : r >= 3 ? 4 : 0);
      }
    }

    b += aiLedgerStackPlaybookBonus(state, seat, action);
    return b * (0.55 + press * 0.45);
  }

  function aiImmediateGlory(state, seat, action) {
    const t = action.t;
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    const to = action.toId != null ? state.tiles[action.toId] : null;
    if (t === 'reinforce') {
      const tile = state.tiles[action.tileId];
      return 8 + (tile ? aiTileGloryValue(state, seat, tile) : 0);
    }
    if (t === 'riddle_payout') return 3;
    if (t === 'flame_sweep' && action.fromId != null) {
      const from = state.tiles[action.fromId];
      if (from) {
        let g = 0;
        flameSweepAdjacentStructures(state, from, seat).forEach((adj) => {
          const p = adj.piece;
          if (!p) return;
          g += GLORY_DESTROY_ENEMY_STRUCTURE;
          if (p.subtype === 'hoard') g += 1;
          else if (playerFactionId(state, seat) === 'dragon' && adj.terrain === 'mountain') g += 1;
        });
        return g;
      }
    }
    if (t === 'smash' && isEnemyPiece(to?.piece, seat) && (to?.summit || to?.markers?.pass)) return 1;
    if (t === 'battle' && isEnemyPiece(to?.piece, seat) && to?.summit) return 2;
    if (t === 'battle' && isEnemyPiece(to?.piece, seat) && to?.piece?.kind === 'structure') {
      let g = GLORY_DESTROY_ENEMY_STRUCTURE;
      if (to.piece.subtype === 'hoard') g += 1;
      else if (playerFactionId(state, seat) === 'dragon' && to.terrain === 'mountain') g += 1;
      return g;
    }
    if (t === 'playCard') {
      const card = Cards()?.byId[action.cardId];
      if (card?.effect === 'burn_structure') return GLORY_DESTROY_ENEMY_STRUCTURE;
    }
    if (t === 'undertow') {
      const victim = action.toId != null ? state.tiles[action.toId] : null;
      if (isEnemyPiece(victim?.piece, seat)) return 2;
    }
    const fid = playerFactionId(state, seat);
    if (t === 'build' && fid === 'goblin' && tile && emptyHex(tile) && warrenBuildGrantsGlory(tile.terrain)) {
      return goblinGloryOnWarrenBuilt(goblinWarrenCount(state, seat) + 1);
    }
    if (t === 'build' && fid === 'elf' && tile && emptyHex(tile) && tile.terrain === 'forest') {
      return elfOutpostBuildGlory(elfOutpostCount(state, seat) + 1);
    }
    if (t === 'build' && fid === 'sphinx' && tile && emptyHex(tile) && tile.terrain === 'wild') return 1;
    if (t === 'bless_grove' && fid === 'unicorn' && tile && !tile.markers?.blessing && tile.terrain === 'forest') {
      return UNICORN_GLORY_PER_FOREST_BLESS;
    }
    if (t === 'build' && fid === 'unicorn' && tile && emptyHex(tile) && tile.terrain === 'forest') {
      return unicornBlessInstantGlory(sanctumNewBlessingCount(state, tile));
    }
    return 0;
  }

  function aiGloryTilt(state, seat, gloryLikePoints) {
    const need = aiGloryStillNeeded(state, seat);
    if (gloryLikePoints <= 0) return 0;
    let bonus = gloryLikePoints * 5.5;
    if (gloryLikePoints >= need) bonus += 120;
    else if (gloryLikePoints >= need * 0.65) bonus += 18;
    return bonus * aiGloryPressure(state, seat);
  }

  function aiApplyGloryLens(state, seat, action, baseScore) {
    if (baseScore < -90) return baseScore;
    const now = aiImmediateGlory(state, seat, action);
    let s = baseScore;
    if (now > 0) s += aiGloryTilt(state, seat, now);
    const ledgerBump = aiLedgerBumpFromAction(state, seat, action);
    if (ledgerBump > 0) {
      const urg = aiLedgerStackUrgency(state, seat);
      let tiltMul = 0.9 + Math.min(1.6, urg * 0.14);
      if (playerFactionId(state, seat) === 'goblin' && action.t === 'build') tiltMul += 0.85;
      else if (playerFactionId(state, seat) === 'goblin' && action.t === 'muster') tiltMul += 0.4;
      s += aiGloryTilt(state, seat, ledgerBump) * tiltMul;
    } else if (aiActionAdvancesLedgerStack(state, seat, action)) {
      const urg = aiLedgerStackUrgency(state, seat);
      if (urg > 0) s += urg * 1.15;
    }
    const press = aiGloryPressure(state, seat);
    if (s > 0) s *= 0.78 + press * 0.22;
    return s;
  }

  /** Build/card affordance only — stock amounts never award Ledger Glory. */
  function aiMarginalResourceUtility(state, seat, got) {
    if (!got || (!got.wood && !got.stone && !got.gold)) return 0;
    return (got.wood || 0) * 0.06 + (got.stone || 0) * 0.08 + (got.gold || 0) * 0.1;
  }

  function aiPlayerStock(state, seat) {
    const p = state.players[seat];
    if (!p || !Res()) return { wood: 0, stone: 0, gold: 0 };
    return Res().amounts(p);
  }

  /** Best structure the AI could place this turn if it had resources & AP (forward-looking build plan). */
  function aiBestPendingBuild(state, seat) {
    const fid = playerFactionId(state, seat);
    const subtype = STRUCTURE_BY_FACTION[fid];
    if (!subtype) return null;
    const cost = buildSpec(subtype);
    const have = aiPlayerStock(state, seat);
    const gap = {
      wood: Math.max(0, (cost.wood || 0) - have.wood),
      stone: Math.max(0, (cost.stone || 0) - have.stone),
      gold: Math.max(0, (cost.gold || 0) - have.gold),
    };
    const gapTotal = gap.wood + gap.stone + gap.gold;
    let bestSite = 0;
    let siteCount = 0;
    state.tiles.forEach((tile) => {
      if (!legalBuildPlacement(state, seat, tile.id)) return;
      siteCount += 1;
      let v;
      if (fid === 'unicorn') {
        v = unicornSanctumSiteScore(state, seat, tile);
      } else {
        const buildAct = { t: 'build', tileId: tile.id };
        v = 2.5 + aiTileGloryValue(state, seat, tile)
          + aiImmediateGlory(state, seat, buildAct) * 6.5
          + aiLedgerBumpFromAction(state, seat, buildAct) * 5.5;
      }
      if (v > bestSite) bestSite = v;
    });
    if (siteCount === 0) return null;
    if (fid === 'unicorn' && bestSite < aiUnicornSanctumBuildMinScore(state, seat)) bestSite = 0;
    const p = state.players[seat];
    const affordR = !Res() || Res().canAfford(p, buildResourceCost(subtype));
    const affordA = state.apLeft >= buildApCost(subtype);
    return {
      fid,
      subtype,
      cost,
      gap,
      gapTotal,
      bestSite,
      siteCount,
      canBuildNow: affordR && affordA,
      stackUrg: aiLedgerStackUrgency(state, seat),
    };
  }

  /** Score gathers that close the gap toward an imminent high-value build (outposts, hoards, etc.). */
  function aiGatherPlanBonus(state, seat, got) {
    const plan = aiBestPendingBuild(state, seat);
    if (!plan || plan.canBuildNow || plan.gapTotal <= 0 || plan.bestSite < 3) return 0;
    let b = 0;
    ['wood', 'stone', 'gold'].forEach((t) => {
      const need = plan.gap[t] || 0;
      const gain = got[t] || 0;
      if (need > 0 && gain > 0) {
        b += Math.min(need, gain) * 3.2 + (gain >= need ? 5 : 0);
      }
    });
    if (b <= 0) return 0;
    const press = aiGloryPressure(state, seat);
    return b * (0.6 + press * 0.4) * (0.8 + plan.stackUrg * 0.18) * (0.7 + plan.bestSite * 0.09);
  }

  /** Discourage burning AP on low-impact moves while a ledger build is one gather away. */
  function aiSpendApWithoutPlanPenalty(state, seat, action) {
    const t = action.t;
    if (t === 'endTurn' || t === 'gather_wood' || t === 'gather_stone' || t === 'gather_gold' || t === 'build') {
      return 0;
    }
    const plan = aiBestPendingBuild(state, seat);
    if (!plan || plan.canBuildNow || plan.gapTotal <= 0 || plan.bestSite < 4) return 0;
    const ledgerNow = aiLedgerBumpFromAction(state, seat, action);
    if (ledgerNow > 0 && ledgerNow * 4.5 >= plan.bestSite * 0.55) return 0;
    if (t === 'march' || t === 'battle' || t === 'smash') {
      const to = action.toId != null ? state.tiles[action.toId] : null;
      if (to && aiTileGloryValue(state, seat, to) >= plan.bestSite * 0.7) return 0;
    }
    if (t === 'muster') {
      const musterLedger = aiLedgerBumpFromAction(state, seat, action);
      const goblinWarrens = plan.fid === 'goblin' ? goblinWarrenCount(state, seat) : 99;
      const goblinHorde = plan.fid === 'goblin' && musterLedger > 0 && plan.stackUrg > 0 && goblinWarrens >= 3;
      if (goblinHorde) return 0;
      if (plan.fid === 'goblin' && goblinWarrens < 3 && plan.gapTotal > 0) {
        return -7 - (3 - goblinWarrens) * 3.5 - plan.stackUrg;
      }
      if (musterLedger >= 1 && plan.stackUrg >= 3 && plan.fid !== 'elf') return 0;
      let pen = -4 - plan.stackUrg * 1.15 - plan.gapTotal;
      if (plan.fid === 'elf') pen -= 4;
      if (plan.fid === 'sphinx' || plan.fid === 'unicorn' || plan.fid === 'kraken') pen -= 1.5;
      return pen;
    }
    if (plan?.fid === 'goblin' && plan.gapTotal > 0 && goblinWarrenCount(state, seat) < 3) {
      if (t === 'raid' || t === 'mob_shift') {
        const w = goblinWarrenCount(state, seat);
        return -6 - (3 - w) * 2.8 - plan.stackUrg * 0.85;
      }
    }
    if (t === 'march' && plan.fid === 'elf' && plan.gap.wood > 0) {
      return -2 - plan.stackUrg * 0.5;
    }
    if (t === 'march' && plan.fid === 'unicorn' && plan.gap.wood > 0) {
      return -1.5 - plan.stackUrg * 0.4;
    }
    return 0;
  }

  function aiLeaderSeat(state) {
    let best = -1;
    let bestG = -1;
    state.players.forEach((p, i) => {
      const g = p.glory || 0;
      if (g > bestG) {
        bestG = g;
        best = i;
      }
    });
    return best;
  }

  /** Ledger Glory an opponent would bank if they ended turn now (incl. Dragon gems). */
  function aiOpponentIncomingLedger(state, oppSeat) {
    let incoming = ledgerGloryGain(state, oppSeat);
    if (playerFactionId(state, oppSeat) === 'dragon') incoming += hoardGemsReady(state, oppSeat);
    return incoming;
  }

  function aiMaxOpponentIncomingLedger(state, actorSeat) {
    let max = 0;
    state.players.forEach((_, i) => {
      if (i === actorSeat) return;
      max = Math.max(max, aiOpponentIncomingLedger(state, i));
    });
    return max;
  }

  function aiDenyScoreMultiplier(state, seat) {
    const incoming = aiMaxOpponentIncomingLedger(state, seat);
    let m = 1.08 + aiGloryPressure(state, seat) * 0.26 + Math.min(0.65, incoming * 0.14);
    const leader = aiLeaderSeat(state);
    if (leader >= 0 && leader !== seat) {
      const toWin = Math.max(0, gloryTarget(leader, state) - (state.players[leader].glory || 0));
      if (toWin <= 6) m += 0.22;
      if (toWin <= 3) m += 0.18;
    }
    return m;
  }

  /** How important is this seat to stop (Glory lead, near win, looming Ledger). */
  function aiOpponentThreatMul(state, actorSeat, oppSeat) {
    if (oppSeat === actorSeat) return 0;
    const p = state.players[oppSeat];
    if (!p) return 0;
    const g = p.glory || 0;
    const tgt = gloryTarget(oppSeat, state);
    let m = 0.35 + g / Math.max(tgt, 14);
    const leader = aiLeaderSeat(state);
    if (oppSeat === leader && leader !== actorSeat) m += 0.75;
    const toWin = Math.max(0, tgt - g);
    if (toWin <= 5) m += (6 - toWin) * 0.16;
    if (toWin <= 2) m += 0.5;
    const incoming = aiOpponentIncomingLedger(state, oppSeat);
    if (incoming >= toWin && toWin > 0) m += 1.55;
    else if (incoming >= Math.max(1, toWin * 0.55)) m += 0.55;
    if (incoming >= 4) m += 0.35;
    if (incoming >= 7) m += 0.45;
    return m;
  }

  function aiTileScoringValue(state, ownerSeat, tile) {
    if (!tile) return 0;
    const fid = state.players[ownerSeat]?.factionId;
    if (!fid) return 0;
    let v = tile.owner === ownerSeat ? 0.3 : tile.owner == null ? 1.2 : 2;
    if (fid === 'goblin') {
      const warrens = goblinWarrenCount(state, ownerSeat);
      if (tile.piece?.kind === 'structure' && tile.piece.subtype === 'warren' && tile.piece.seat === ownerSeat) {
        v += 6 + warrenSpawnSlotCount(state, tile) * 0.85;
      }
      if (emptyHex(tile) && tile.terrain === 'wild' && tile.owner === ownerSeat) {
        v += 0.85 + warrenSpawnSlotCount(state, tile) * 0.55;
        if (warrens < 3) v += 2.2 + (3 - warrens) * 1.1;
      }
      if (tile.piece?.kind === 'warrior' && tile.piece.seat === ownerSeat) v += 0.35;
      if (tile.terrain === 'wild' && tile.owner === ownerSeat) v += 0.8;
    }
    if (fid === 'unicorn' && tile.terrain === 'forest' && tile.owner === ownerSeat) {
      v += tile.markers.blessing ? 3.2 : 1.35;
      if (tile.piece?.kind === 'herald' && tile.piece.seat === ownerSeat && tile.markers.blessing) v += 4;
      if (tile.piece?.kind === 'structure' && tile.piece.subtype === 'sanctum' && tile.piece.seat === ownerSeat) {
        v += 4 + sanctumBlessTargets(state, tile).filter((t) => t.markers?.blessing).length * 0.65;
      }
    }
    if (fid === 'elf' && tile.piece?.kind === 'structure' && tile.piece.subtype === 'outpost' && tile.piece.seat === ownerSeat) v += 4;
    if (fid === 'elf' && tile.terrain === 'forest' && tile.owner === ownerSeat) v += 1;
    if (fid === 'phoenix' && tile.markers.ash) v += 1.5;
    if (fid === 'griffin' && tile.summit) {
      const uncontested = !state.tiles.some((o) => o.summit && o.piece && o.piece.seat !== ownerSeat);
      v += uncontested ? 9 : 4;
    }
    if (fid === 'kraken' && tile.terrain === 'water' && tile.markers.tentacle && tile.owner === ownerSeat) v += 3.5;
    if (fid === 'fairy') {
      if (tile.owner === ownerSeat) v += 0.8;
      if (tile.terrain === 'plains' && tile.markers.sparkle && tile.owner === ownerSeat) v += 2.5;
      if (tile.terrain === 'plains' && tile.owner === ownerSeat && !tile.markers.sparkle) v += 1.5;
    }
    if (fid === 'troll' && tile.markers.pass && tile.owner === ownerSeat) v += 5;
    if (fid === 'dragon' && tile.piece?.subtype === 'hoard' && tile.piece.seat === ownerSeat) {
      v += 3 + (tile.piece.gems || 0) * 0.65;
    }
    if (fid === 'dragon' && emptyHex(tile) && tile.terrain === 'mountain' && tile.owner === ownerSeat) v += 4.5;
    return v;
  }

  function aiTileGloryValue(state, seat, tile) {
    return aiTileScoringValue(state, seat, tile);
  }

  function aiOpponentPieceDeny(state, actorSeat, tile) {
    if (!tile?.piece || tile.piece.seat === actorSeat) return 0;
    const opp = tile.piece.seat;
    const mul = aiOpponentThreatMul(state, actorSeat, opp);
    if (mul <= 0) return 0;
    let extra = 3.5;
    if (tile.piece.kind === 'structure') {
      extra = 6 + (tile.piece.shield || 0) * 0.85;
      if (tile.piece.subtype === 'hoard') extra += 2 + (tile.piece.gems || 0) * 1.65;
      if (tile.piece.subtype === 'outpost') extra += 4.5;
      if (tile.piece.subtype === 'warren') {
        const oppWarrens = goblinWarrenCount(state, opp);
        extra += 6 + warrenSpawnSlotCount(state, tile) * 1.35 + Math.min(4, oppWarrens) * 2.2;
        if (oppWarrens >= 3) extra += 5;
      }
      if (tile.piece.subtype === 'obelisk') extra += 4;
      if (tile.piece.subtype === 'sanctum') {
        extra += 5 + sanctumBlessTargets(state, tile).filter((t) => t.markers?.blessing && t.owner === opp).length * 1.4;
      }
      if (tile.piece.subtype === 'pyre') extra += 2.5;
      if (tile.piece.subtype === 'pool') extra += 3.5;
    }
    if (tile.piece.kind === 'warrior' || tile.piece.kind === 'herald') {
      const oppFid = playerFactionId(state, opp);
      if (oppFid === 'goblin') {
        const n = warriorCount(state, opp);
        const ledgerDrop = goblinLedgerGloryFromMovers(n) - goblinLedgerGloryFromMovers(Math.max(0, n - 1));
        extra += 2.5 + ledgerDrop * 8;
      }
      if (oppFid === 'griffin' && tile.summit) extra += 6;
    }
    if (tile.piece.kind === 'herald') {
      extra += 11;
      if (tile.markers?.blessing) extra += 5;
    }
    return (aiTileScoringValue(state, opp, tile) + extra) * mul;
  }

  function aiOpponentTerritoryDeny(state, actorSeat, tile) {
    if (!tile || !emptyHex(tile)) return 0;
    const painted = territorySeat(state, tile);
    if (painted == null || painted === actorSeat) return 0;
    let v = aiTileScoringValue(state, painted, tile) * aiOpponentThreatMul(state, actorSeat, painted) * 0.92;
    const pfid = playerFactionId(state, painted);
    if (pfid === 'unicorn' && tile.terrain === 'forest' && tile.markers?.blessing && tile.owner === painted) v += 1.1;
    if (pfid === 'fairy' && tile.owner === painted) v += 0.35;
    return v;
  }

  function aiOpponentDenyScore(state, seat, action) {
    let bonus = 0;
    const t = action.t;
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    const to = action.toId != null ? state.tiles[action.toId] : null;

    const strike = (target) => {
      if (!target) return;
      bonus += aiOpponentPieceDeny(state, seat, target);
      bonus += aiOpponentTerritoryDeny(state, seat, target);
    };

    if (t === 'battle' || t === 'smash' || t === 'arrow_shot' || t === 'undertow' || t === 'gleam_rush') {
      strike(to);
    } else if (t === 'flame_sweep') {
      const from = action.fromId != null ? state.tiles[action.fromId] : null;
      if (from) flameSweepAdjacentStructures(state, from, seat).forEach((adj) => strike(adj));
      else strike(tile);
    } else if (t === 'march') {
      if (to?.piece && to.piece.seat !== seat) strike(to);
      else bonus += aiOpponentTerritoryDeny(state, seat, to) * 1.1;
    } else if (t === 'soar' || t === 'pixie_lift') {
      if (to?.piece?.seat != null && to.piece.seat !== seat) strike(to);
      else bonus += aiOpponentTerritoryDeny(state, seat, to);
    } else if (t === 'mob_shift') {
      const hub = state.tiles[action.tileId];
      const [dq, dr] = AXIAL[action.dir];
      const dest = hub ? tileAt(state, hub.q + dq, hub.r + dr) : null;
      if (dest?.piece?.seat != null && dest.piece.seat !== seat) strike(dest);
      else bonus += aiOpponentTerritoryDeny(state, seat, dest);
    } else if (t === 'playCard') {
      const card = Cards()?.byId[action.cardId];
      const eff = card?.effect;
      if (['remove_warrior', 'smash', 'arrow_shot', 'snare', 'wing_gust', 'burn_structure'].includes(eff)) {
        strike(tile || to);
      } else if (eff === 'undertow') {
        strike(to);
      } else if (eff === 'gleam_n' || eff === 'march_wild_free') {
        if (to?.piece?.seat != null && to.piece.seat !== seat) strike(to);
        else bonus += aiOpponentTerritoryDeny(state, seat, to);
      } else if (eff === 'claim_pulse' && tile) {
        for (const n of neighbors(tile)) {
          const adj = tileAt(state, n.q, n.r);
          if (!adj || adj.terrain === 'water' || !emptyHex(adj)) continue;
          if (hexHasAdjacentOpponentPiece(state, adj, seat)) continue;
          bonus += aiOpponentTerritoryDeny(state, seat, adj) * 1.15;
        }
      }
    }

    const incoming = aiMaxOpponentIncomingLedger(state, seat);
    if (incoming >= 5) bonus *= 1.12;
    return bonus * 0.74;
  }

  function aiEndTurnGlory(state, seat) {
    const ledger = ledgerGloryGain(state, seat);
    const hoard = state.players[seat]?.factionId === 'dragon' ? hoardGemsReady(state, seat) : 0;
    let score = 1.2 + ledger * 2.1 + hoard * 3;
    const need = aiGloryStillNeeded(state, seat);
    if (playerFactionId(state, seat) === 'goblin' && ledger > 0) score += ledger * 2.8;
    if (need <= 4) score += 3.5;
    if (ledger + hoard >= need && need > 0) score += 6;
    if (playerFactionId(state, seat) === 'elf' && elfHasLegalArrowShot(state, seat) && state.apLeft >= AP_COST.arrow_shot) {
      score -= state.apLeft * 1.8;
    }
    score += aiFactionPlaybookBonus(state, seat, { t: 'endTurn' });
    const waste = Math.max(0, state.apLeft);
    if (waste > 0) {
      score -= waste * (need <= 5 ? 2.9 : 2.2);
      if (aiHasLegalGatherNow(state, seat)) score -= waste * 1.2;
    }
    const stackUrg = aiLedgerStackUrgency(state, seat);
    if (stackUrg > 0) {
      score -= Math.min(14, stackUrg * 0.65);
      if (waste > 0) score -= waste * 0.35;
    }
    return score;
  }

  function aiScoreCardPlay(state, seat, action) {
    const deck = Cards();
    const card = deck?.byId[action.cardId];
    if (!card) return 0;
    const fid = state.players[seat].factionId;
    let s = 0;
    const eff = card.effect;
    const tile = action.tileId != null ? state.tiles[action.tileId] : null;
    const to = action.toId != null ? state.tiles[action.toId] : tile;
    if (eff === 'glory_if_wild') {
      const has = state.tiles.some((t) => (
        t.terrain === 'wild' && territoryOwnedBy(state, seat, t)
        && t.piece?.kind === 'warrior' && t.piece.seat === seat
      ));
      if (has) s += 16 * aiGloryPressure(state, seat);
    } else if (eff === 'glory_if_ash') {
      const n = phoenixFallenAshMarkers(state, seat).length;
      if (n >= (card.amount || 2)) s += 14 * aiGloryPressure(state, seat);
    } else if (eff === 'glory_if_pass') {
      if (state.tiles.some((t) => t.markers.pass && t.owner === seat)) s += 18 * aiGloryPressure(state, seat);
    } else if (eff === 'hoard_gems') {
      s += (card.amount || 1) * (fid === 'dragon' ? 2.8 : 0.35);
    } else if (eff === 'structure_shield') s += 2;
    else if (eff === 'bless_forest') s += fid === 'unicorn' ? 7 : 2;
    else if (eff === 'sparkle') s += fid === 'fairy' ? 4 : 2;
    else if (eff === 'muster_free' && tile) s += 2 + aiTileGloryValue(state, seat, tile);
    else if (eff === 'place_ash') {
      s += fid === 'phoenix' ? 3 : 1;
    }
    else if (eff === 'kindle_ash' && tile) s += 3 + aiTileGloryValue(state, seat, tile);
    else if (eff === 'gain_ap') s += (card.amount || 1) * 1.6;
    else if (eff === 'draw' || eff === 'draw_common') s += 2.5;
    else if (eff === 'draw_both') s += 3.5;
    else if (eff === 'riddle') {
      const r = (state.players[seat].factionState?.riddles || 0) + (card.amount || 1);
      s += 0.75 * (card.amount || 1) + (r >= 3 ? 8 : r === 2 ? 3.5 : 1.2);
    }
    else if (eff === 'supply_lore') s += (card.loreGain === 'wood' ? 1.5 : 2) + (card.amount || 1) * 0.4;
    else if (eff === 'gain_stock') s += aiMarginalResourceUtility(state, seat, { wood: 1, stone: 1, gold: 1 });
    else if (eff === 'claim_pulse' && tile) {
      let best = 0;
      for (const n of neighbors(tile)) {
        const adj = tileAt(state, n.q, n.r);
        if (!adj || adj.terrain === 'water' || !emptyHex(adj)) continue;
        if (hexHasAdjacentOpponentPiece(state, adj, seat)) continue;
        best = Math.max(best, aiTileGloryValue(state, seat, adj));
      }
      s += best * 0.9 + 1;
    } else if (eff === 'next_turn_ap') s += (card.amount || 1) * 1.4;
    else if (eff === 'battle_buff') s += 3;
    else if (eff === 'forest_buff') s += 2.5;
    else if (eff === 'snare') s += 2.8;
    else if (eff === 'burn_structure') s += 5 + GLORY_DESTROY_ENEMY_STRUCTURE * 2.5;
    else if (eff === 'remove_warrior' || eff === 'smash') s += 4.5;
    else if (eff === 'arrow_shot') s += 4.5 * ELF_ARROW_HIT_CHANCE + (fid === 'elf' ? 2 : 0);
    else if (eff === 'tentacle' && tile) s += aiTileGloryValue(state, seat, tile) + 2;
    else if (eff === 'undertow') s += 4;
    else if (eff === 'gleam_n' || eff === 'march_wild_free') s += to ? aiTileGloryValue(state, seat, to) + 2 : 0;
    else if (eff === 'wing_gust') s += 3;
    else if (eff === 'glamour_swap') s += 2;
    else s += 1.5;

    s -= (card.cost || 0) * 0.45;
    if (deck.resourceCost && Res()) {
      const cost = deck.resourceCost(card);
      s -= (cost.wood || 0) * 0.2 + (cost.stone || 0) * 0.25 + (cost.gold || 0) * 0.35;
    }
    return s;
  }

  function aiScoreAction(state, seat, action) {
    const t = action.t;
    const p = state.players[seat];
    const fid = p.factionId;
    let score;

    if (t === 'endTurn') score = aiEndTurnGlory(state, seat);
    else if (t === 'battle_resolve') {
      const to = state.tiles[state.pendingBattle?.toId];
      const tileVal = to ? aiTileGloryValue(state, seat, to) : 0;
      if (!action.advance) score = to && to.terrain === 'water' ? 2 : 0.8;
      else score = 2.8 + tileVal * 1.35 + aiLedgerBumpFromAction(state, seat, { t: 'march', toId: to?.id });
    } else if (t === 'riddle_payout') score = 14 + aiGloryPressure(state, seat) * 4;
    else if (t === 'raid') {
      const rTile = state.tiles[action.tileId];
      score = 4 + aiMarginalResourceUtility(state, seat, { wood: 1, stone: 0, gold: 0 })
        + aiLedgerBumpFromAction(state, seat, action) * 3.5;
      if (fid === 'goblin') {
        const w = goblinWarrenCount(state, seat);
        score += 2 + w * 0.55;
        if (w < 3) score -= (3 - w) * 2.8;
      }
      if (rTile) {
        const claimables = neighborTiles(state, rTile)
          .filter((nt) => nt.terrain !== 'water' && emptyHex(nt) && !hexHasAdjacentOpponentPiece(state, nt, seat));
        if (claimables.length) {
          score += 2.5 + aiOpponentTerritoryDeny(state, seat, claimables[0]) * 0.35;
        }
      }
    }
    else if (t === 'playCard') score = aiScoreCardPlay(state, seat, action);
    else if (t === 'gather_wood' || t === 'gather_stone' || t === 'gather_gold') {
      const tile = state.tiles[action.tileId];
      const got = previewGatherYield(state, seat, tile, t);
      score = aiMarginalResourceUtility(state, seat, got) - 0.5 + aiGatherPlanBonus(state, seat, got)
        + aiApRemainderBonus(state, seat, action);
    } else if (t === 'battle') {
      score = aiScoreBattleAction(state, seat, action.fromId, action.toId);
    } else if (t === 'march') {
      const to = state.tiles[action.toId];
      const cost = marchApCost(state, seat, action.fromId, action.toId);
      let v = to ? aiTileGloryValue(state, seat, to) * 1.15 : 0;
      v += aiLedgerBumpFromAction(state, seat, action) * 4.2;
      if (fid === 'goblin' && to?.terrain === 'wild') v += 3.5;
      if (fid === 'elf' && to && emptyHex(to) && outpostAdjacent(state, seat, to)) {
        v += 5 + elfArrowSnipeValueFromHex(state, seat, to) * 0.72;
      }
      if (to && emptyHex(to)) v += aiBestGatherValueAtTile(state, seat, to) * 1.1;
      score = v - cost * 0.55 + aiApRemainderBonus(state, seat, action);
    } else if (t === 'muster') {
      const tile = state.tiles[action.tileId];
      const ledgerBump = aiLedgerBumpFromAction(state, seat, action);
      score = 1.5 + (tile ? aiTileGloryValue(state, seat, tile) : 0)
        + ledgerBump * 5.5
        - musterApCost(state, seat, tile) * 0.35;
      if (fid === 'elf' && tile && emptyHex(tile) && outpostAdjacent(state, seat, tile)) {
        score += 6 + elfArrowSnipeValueFromHex(state, seat, tile) * 0.65;
      }
      if (fid === 'goblin') {
        const warrens = goblinWarrenCount(state, seat);
        const horde = warriorCount(state, seat);
        if (ledgerBump > 0 && warrens >= 3) score += ledgerBump * 7;
        if (warrens >= 3) {
          score += (5 - Math.min(5, goblinWarriorsUntilNextLedgerGlory(horde))) * 0.85 + 5;
        } else {
          score -= 4 - warrens * 1.25;
        }
      }
    } else if (t === 'build') {
      const tile = state.tiles[action.tileId];
      let v = 2.5 + (tile ? aiTileGloryValue(state, seat, tile) : 0) + aiLedgerBumpFromAction(state, seat, action) * 4;
      const instant = aiImmediateGlory(state, seat, action);
      if (instant > 0) v += instant * 5.5;
      if (fid === 'elf') v += 3;
      if (fid === 'dragon') v += 4.5;
      if (fid === 'goblin' && tile && warrenBuildTerrainOk(tile.terrain)) {
        const warrens = goblinWarrenCount(state, seat);
        v += warrenSpawnSlotCount(state, tile) * 3.4;
        if (warrenBuildGrantsGlory(tile.terrain)) {
          const nextG = goblinGloryOnWarrenBuilt(warrens + 1);
          v += nextG * 6;
          if (warrens < 3) v += 9 + (3 - warrens) * 3;
          else if (nextG >= 2) v += 12;
        } else {
          v += 2.5;
        }
      }
      if (fid === 'unicorn' && tile?.terrain === 'forest') {
        const site = unicornSanctumSiteScore(state, seat, tile);
        const minSite = aiUnicornSanctumBuildMinScore(state, seat);
        if (site >= minSite) v += site * 1.05;
        else v -= 18;
      }
      if (fid === 'kraken') v += 3.5;
      const buildAp = buildApCost(STRUCTURE_BY_FACTION[fid]);
      score = v - buildAp * 0.4;
    } else if (t === 'bless_grove') {
      const tile = state.tiles[action.tileId];
      const now = aiImmediateGlory(state, seat, action);
      score = (tile?.markers?.blessing ? 0.5 : 5.5 + now * 6)
        - AP_COST.bless_grove * 0.35;
    } else if (t === 'sparkle') {
      const tile = state.tiles[action.tileId];
      score = (tile?.markers?.sparkle ? 0.5 : 6 + aiLedgerBumpFromAction(state, seat, action) * 2) - 0.2;
    } else if (t === 'tentacle') {
      const tile = state.tiles[action.tileId];
      score = 3 + (tile ? aiTileGloryValue(state, seat, tile) : 0) + aiLedgerBumpFromAction(state, seat, action) * 5;
    } else if (t === 'kindle') {
      const tile = state.tiles[action.tileId];
      score = 3.5 + (tile ? aiTileGloryValue(state, seat, tile) : 0) + aiLedgerBumpFromAction(state, seat, action) * 3;
    } else if (t === 'flame_sweep') {
      const from = state.tiles[action.fromId];
      score = 1.5;
      if (from) {
        flameSweepAdjacentStructures(state, from, seat).forEach((adj) => {
          score += aiOpponentPieceDeny(state, seat, adj) * 0.82;
          score += 2.5;
        });
      }
      score += aiImmediateGlory(state, seat, action) * 0.85;
      score -= AP_COST.flame_sweep * 0.35;
    } else if (t === 'smash') {
      score = aiScoreCertainStrike(state, seat, state.tiles[action.toId], state.freeSmash ? 0 : AP_COST.smash);
    } else if (t === 'gleam_rush') {
      const to = state.tiles[action.toId];
      if (to?.piece?.kind === 'warrior' && to.piece.seat !== seat) {
        score = aiScoreBattleAction(state, seat, action.fromId, action.toId) - 0.5;
      } else {
        score = 2 + (to ? aiTileGloryValue(state, seat, to) * 1.25 : 0) - AP_COST.gleam_rush * 0.35;
      }
    } else if (t === 'arrow_shot') {
      score = aiScoreArrowShotAction(state, seat, action.fromId, action.toId);
    } else if (t === 'soar' || t === 'pixie_lift' || t === 'peak_flight') {
      const to = state.tiles[action.toId];
      if (to?.piece?.kind === 'warrior' && to.piece.seat !== seat) {
        score = aiScoreBattleAction(state, seat, action.fromId, action.toId);
      } else {
        score = 2 + (to ? aiTileGloryValue(state, seat, to) : 0) + aiLedgerBumpFromAction(state, seat, action) * 3;
        if (t === 'peak_flight') score -= AP_COST.peak_flight * 0.3;
      }
    } else if (t === 'undertow') {
      score = aiScoreCertainStrike(state, seat, state.tiles[action.toId], AP_COST.undertow);
      if (fid === 'kraken') score += aiImmediateGlory(state, seat, action) * 2.5;
    } else if (t === 'reinforce') {
      const tile = state.tiles[action.tileId];
      score = 6 + (tile ? aiTileGloryValue(state, seat, tile) : 0);
      if (fid === 'dragon' && aiWarriorCount(state, seat) <= 1) score += 14;
    }
    else if (t === 'glamour_swap') score = 2.5;
    else if (t === 'mob_shift') {
      const hub = state.tiles[action.tileId];
      const [dq, dr] = AXIAL[action.dir];
      const dest = hub ? tileAt(state, hub.q + dq, hub.r + dr) : null;
      if (dest?.piece?.kind === 'warrior' && dest.piece.seat !== seat) {
        score = aiScoreBattleAction(state, seat, hub.id, dest.id) - 0.4;
      } else {
        const shiftAp = hub && dest ? powerMoveApCost(state, seat, hub, dest, AP_COST.mob_shift) : AP_COST.mob_shift;
        score = 2 + (dest ? aiTileGloryValue(state, seat, dest) : 0)
          + aiLedgerBumpFromAction(state, seat, { t: 'march', toId: dest?.id }) - shiftAp * 0.3;
      }
    } else if (t === 'prophesy') score = aiMarginalResourceUtility(state, seat, { gold: 1 }) + 1;
    else if (t === 'bulwark') score = 2;
    else if (t === 'crown_herald') {
      const tile = state.tiles[action.tileId];
      const bump = aiLedgerBumpFromAction(state, seat, action);
      score = heraldAlive(state, seat) ? 2 : 6 + bump * 2.5;
      if (tile && bump >= 2) score += 3;
    } else score = legal(state, seat, action) ? 1 : -99;

    if (score > -90 && t !== 'endTurn') {
      score += aiOpponentDenyScore(state, seat, action) * aiDenyScoreMultiplier(state, seat);
    }
    if (t === 'battle_resolve' && action.advance && score > -90) {
      score += aiOpponentDenyScore(state, seat, { t: 'march', fromId: state.pendingBattle?.fromId, toId: state.pendingBattle?.toId });
    }
    if (score > -90 && t !== 'endTurn') score += aiSpendApWithoutPlanPenalty(state, seat, action);
    if (score > -90 && t === 'march') score += aiLowValueMarchPenalty(state, seat, action);
    if (score > -90 && t !== 'endTurn') score += aiFutilityPenalty(state, seat, action);
    if (score > -90 && t !== 'endTurn') score += aiFactionPlaybookBonus(state, seat, action);
    if (score > -90 && t !== 'endTurn') score = aiApplyGloryLens(state, seat, action, score);
    return score;
  }

  function aiPushLegal(out, state, seat, action) {
    if (legal(state, seat, action)) out.push(action);
  }

  function aiCollectActions(state, seat) {
    const acts = [];
    const p = state.players[seat];
    const fid = p.factionId;

    if (state.pendingBattle?.atk === seat) {
      aiPushLegal(acts, state, seat, { t: 'battle_resolve', advance: true });
      aiPushLegal(acts, state, seat, { t: 'battle_resolve', advance: false });
      return acts;
    }

    if (state.subPhase === 'reinforce' && state.reinforceSeat === seat) {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'reinforce', tileId: tile.id }));
      if (!acts.length) {
        state.subPhase = 'actions';
        delete state.reinforceSeat;
        beginTurnDeedTrack(state, seat);
        acts.push({ t: 'endTurn' });
      }
      return acts;
    }

    acts.push({ t: 'endTurn' });

    const hand = p.cards?.hand || [];
    hand.forEach((cid) => {
      const payloads = [];
      collectLegalCardPlays(state, seat, cid, payloads);
      payloads.forEach((pl) => acts.push({ t: 'playCard', ...pl }));
    });

    if (state.apLeft <= 0) return acts;

    if (fid === 'sphinx' && legal(state, seat, { t: 'riddle_payout' })) acts.push({ t: 'riddle_payout' });

    GATHER_TYPES.forEach((gt) => {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: gt, tileId: tile.id }));
    });

    state.tiles.forEach((from) => {
      if (!from.piece || !isMover(from.piece) || from.piece.seat !== seat) return;
      neighbors(from).forEach((n) => {
        const to = tileAt(state, n.q, n.r);
        if (to) {
          aiPushLegal(acts, state, seat, { t: 'battle', fromId: from.id, toId: to.id });
          if (from.piece.kind === 'warrior') {
            aiPushLegal(acts, state, seat, { t: 'march', fromId: from.id, toId: to.id });
          }
        }
      });
    });

    state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'muster', tileId: tile.id }));

    if (STRUCTURE_BY_FACTION[fid]) {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'build', tileId: tile.id }));
    }

    if (fid === 'unicorn') {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'bless_grove', tileId: tile.id }));
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'crown_herald', tileId: tile.id }));
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat) continue;
        for (const dest of state.tiles) {
          if (from.id === dest.id) continue;
          if (gleamPathExists(state, seat, from.id, dest.id, UNICORN_GLEAM_MAX_STEPS)) {
            aiPushLegal(acts, state, seat, { t: 'gleam_rush', fromId: from.id, toId: dest.id });
          }
        }
      }
    }
    if (fid === 'fairy') {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'sparkle', tileId: tile.id }));
    }
    if (fid === 'kraken') {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'tentacle', tileId: tile.id }));
    }
    if (fid === 'phoenix') {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'kindle', tileId: tile.id }));
    }
    if (fid === 'dragon') {
      for (const from of state.tiles) {
        if (canFlameSweepFrom(state, seat, from.id)) {
          aiPushLegal(acts, state, seat, { t: 'flame_sweep', fromId: from.id });
        }
      }
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat || from.terrain !== 'mountain') continue;
        for (const dest of state.tiles) {
          if (dest.terrain === 'mountain' && dest.id !== from.id) {
            aiPushLegal(acts, state, seat, { t: 'peak_flight', fromId: from.id, toId: dest.id });
          }
        }
      }
    }
    if (fid === 'troll') {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat) continue;
        neighbors(from).forEach((n) => {
          const to = tileAt(state, n.q, n.r);
          if (to) aiPushLegal(acts, state, seat, { t: 'smash', fromId: from.id, toId: to.id });
        });
      }
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'bulwark', tileId: tile.id }));
    }
    if (fid === 'elf') {
      for (const from of state.tiles) {
        if (!canElfArrowFrom(state, seat, from)) continue;
        for (const dest of state.tiles) {
          if (axialDist(from, dest) !== 2) continue;
          aiPushLegal(acts, state, seat, { t: 'arrow_shot', fromId: from.id, toId: dest.id });
        }
      }
    }
    if (fid === 'griffin') {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat) continue;
        for (const dest of state.tiles) {
          if (axialDist(from, dest) <= 3) {
            aiPushLegal(acts, state, seat, { t: 'soar', fromId: from.id, toId: dest.id });
          }
        }
      }
    }
    if (fid === 'fairy') {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat) continue;
        neighbors(from).forEach((n) => {
          const to = tileAt(state, n.q, n.r);
          if (to) aiPushLegal(acts, state, seat, { t: 'pixie_lift', fromId: from.id, toId: to.id });
        });
      }
      for (let i = 0; i < state.tiles.length; i++) {
        const a = state.tiles[i];
        for (let j = i + 1; j < state.tiles.length; j++) {
          const b = state.tiles[j];
          aiPushLegal(acts, state, seat, { t: 'glamour_swap', aId: a.id, bId: b.id });
        }
      }
    }
    if (fid === 'kraken') {
      for (const from of state.tiles) {
        if (!from.piece || from.piece.seat !== seat) continue;
        for (const dest of state.tiles) {
          if (from.id === dest.id) continue;
          aiPushLegal(acts, state, seat, { t: 'undertow', fromId: from.id, toId: dest.id });
        }
      }
    }
    if (fid === 'goblin') {
      state.tiles.forEach((tile) => aiPushLegal(acts, state, seat, { t: 'raid', tileId: tile.id }));
      for (const hub of state.tiles) {
        for (let dir = 0; dir < 6; dir++) {
          aiPushLegal(acts, state, seat, { t: 'mob_shift', tileId: hub.id, dir });
        }
      }
    }
    if (fid === 'sphinx') {
      aiPushLegal(acts, state, seat, { t: 'prophesy' });
    }

    return acts;
  }

  function aiChoose(state, seat) {
    const acts = aiCollectActions(state, seat);
    const endAct = acts.find((a) => a.t === 'endTurn') || { t: 'endTurn' };
    const endScore = aiScoreAction(state, seat, endAct);
    const apLeft = state.apLeft | 0;
    let best = endAct;
    let bestScore = endScore;
    let bestSpend = null;
    let bestSpendScore = -Infinity;
    acts.forEach((a) => {
      if (a.t === 'endTurn') return;
      let score = aiScoreAction(state, seat, a);
      score += aiActionTieBreak(state, a);
      if (score > bestSpendScore) {
        bestSpendScore = score;
        bestSpend = a;
      }
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    });
    if (best.t !== 'endTurn' && aiFutilityPenalty(state, seat, best) <= -22) {
      const alt = aiPickFallbackSpend(state, seat, acts, best);
      if (alt) {
        best = alt;
        bestScore = aiScoreAction(state, seat, alt) + aiFutilityPenalty(state, seat, alt);
      } else if (endScore >= bestScore - 1.5 && apLeft <= 0) {
        return endAct;
      }
    }
    if (best.t !== 'endTurn' && state.apLeft <= 0) return endAct;
    if (apLeft > 0 && bestSpend) {
      const fid = playerFactionId(state, seat);
      const gems = fid === 'dragon' ? hoardGemsReady(state, seat) : 0;
      const dragonBank = gems >= 6 && endScore >= bestSpendScore + 0.25;
      const dragonsLeft = fid === 'dragon' ? aiWarriorCount(state, seat) : 99;
      const mustUseAp = bestSpendScore > -14 && !dragonBank && dragonsLeft > 1;
      if (mustUseAp && best.t === 'endTurn') best = bestSpend;
      if (mustUseAp && best.t === 'endTurn') {
        const gatherAlt = aiPickFallbackSpend(state, seat, acts, null);
        if (gatherAlt) best = gatherAlt;
      }
      if (mustUseAp && best.t === 'endTurn') best = bestSpend;
    }
    if (playerFactionId(state, seat) === 'dragon') {
      const gems = hoardGemsReady(state, seat);
      const dragonsLeft = aiWarriorCount(state, seat);
      if (apLeft > 0 && gems >= 6 && endScore >= bestSpendScore + 1) return endAct;
      if (apLeft <= 0 && gems >= 4 && endScore >= bestScore - 0.35) return endAct;
      if (dragonsLeft <= 1 && bestSpend && ['battle', 'peak_flight'].includes(bestSpend.t)
        && gems >= 2 && endScore >= bestSpendScore - 2) {
        return endAct;
      }
    }
    return best;
  }

  function winner(state) {
    if (!state || state.phase !== 'over') return -1;
    if (Number.isInteger(state.winner) && state.winner >= 0) return state.winner;
    return -1;
  }

  function runComputers(state, maxSteps = 80) {
    for (let k = 0; k < maxSteps && state.phase !== 'over'; k++) {
      const w = waitingOn(state);
      const seat = w[0];
      if (seat == null || !state.players[seat].ai) return;
      const a = aiChoose(state, seat);
      apply(state, seat, a);
    }
  }

  const api = {
    SAVE_V,
    BOARD_RADIUS,
    boardRadiusForPlayers,
    hexCountForRadius,
    tileCountForPlayers,
    GLORY_MAX,
    TERRAINS,
    TERRAIN_RULES,
    AP_COST,
    GLORY_WIN,
    ELF_ARROW_HIT_D6_MIN,
    ledgerGloryGain,
    hoardGemsReady,
    unicornGleamMaxSteps: UNICORN_GLEAM_MAX_STEPS,
    STRUCTURE_BY_FACTION,
    BUILD_BY_SUBTYPE,
    buildSpec,
    buildApCost,
    buildResourceCost,
    buildCostForFaction,
    newGame,
    afterBoardChange,
    normalizeState,
    winner,
    legal,
    legalBuildPlacement,
    legalMusterPlacement,
    legalReinforcePlacement,
    needsReinforceAtTurnStart,
    apply,
    ensureActionStats,
    waitingOn,
    actionsFor,
    aiChoose,
    runComputers,
    factionDef,
    gloryTarget,
    tileAt,
    neighbors,
    neighborTiles,
    tilesAdjacent,
    rebuildTileIndex,
    axialDist,
    canMarchTo,
    emptyHex,
    marchApCost,
    musterApCost,
    terrainMusterExtra,
    powerMoveApCost,
    refreshLines,
    gleamPathExists,
    forcesAdjacent,
    legalCard,
    cardCanPlay,
    findLegalCardPayload,
    canGatherWood,
    canGatherStone,
    canGatherGold,
    GATHER_TYPES,
    hexGatherUsedThisTurn,
    gatherTypesLegalOnTile,
    anyLegalGather,
    previewGatherYield,
    formatGatherYieldBrief,
    isMover,
    heraldAlive,
    canBattleTo,
    territorySeat,
    neighborTile(state, tile, edgeIndex) {
      const [dq, dr] = AXIAL[((edgeIndex % 6) + 6) % 6];
      return tileAt(state, tile.q + dq, tile.r + dr);
    },
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MythvaleEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);