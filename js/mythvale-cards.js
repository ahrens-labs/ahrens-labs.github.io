// Mythvale — faction Vale decks + shared Wayfarer deck.
(function (root) {
  'use strict';

  const ART_BASE = '/img/mythvale/cards';
  const ART_V = 6;

  /** @type {Array<{id:string,factionId:string,name:string,cost:number,res?:number,text:string,target:string,effect:string,amount?:number}>} */
  const FACTION_CARDS = [
    { id: 'dragon_ember_rain', factionId: 'dragon', name: 'Ember Rain', cost: 1, res: 1, target: 'own_structure', text: 'Add 2 gems to your Hoard (1 AP + 1 Material).', effect: 'hoard_gems', amount: 2 },
    { id: 'dragon_scale_bastion', factionId: 'dragon', name: 'Scale Bastion', cost: 1, res: 1, target: 'own_structure', text: '+1 shield on your structure (1 AP + 1 Material).', effect: 'structure_shield', amount: 1 },
    { id: 'dragon_wing_gust', factionId: 'dragon', name: 'Wing Gust', cost: 1, target: 'adj_enemy_warrior', text: 'Shove an adjacent enemy warrior back or off the map.', effect: 'wing_gust' },
    { id: 'unicorn_star_charm', factionId: 'unicorn', name: 'Star Charm', cost: 0, res: 1, target: 'own_forest', text: 'Bless a forest you own (1 Material).', effect: 'bless_forest' },
    { id: 'unicorn_healing_hoof', factionId: 'unicorn', name: 'Healing Hoof', cost: 1, res: 1, target: 'own_empty_adj_warrior', text: 'Muster 1 warrior on owned hex by your warriors.', effect: 'muster_free' },
    { id: 'unicorn_moon_trail', factionId: 'unicorn', name: 'Moon Trail', cost: 1, res: 1, target: 'gleam_two', text: 'Gleam rush up to 2 forest hexes.', effect: 'gleam_n', amount: 2 },
    { id: 'elf_volley', factionId: 'elf', name: 'Hail Volley', cost: 1, target: 'arrow_two', text: 'From a warrior beside your Outpost, shoot an enemy 2 hexes away (d6, 4+ hits).', effect: 'arrow_shot' },
    { id: 'elf_root_snare', factionId: 'elf', name: 'Root Snare', cost: 0, res: 1, target: 'enemy_warrior', text: 'Enemy cannot march next turn (1 Material).', effect: 'snare' },
    { id: 'elf_canopy_veil', factionId: 'elf', name: 'Canopy Veil', cost: 1, res: 1, target: 'own_forest_warrior', text: '+1 battle on forest until your next turn.', effect: 'forest_buff' },
    { id: 'goblin_scrap_bomb', factionId: 'goblin', name: 'Scrap Bomb', cost: 1, target: 'adj_enemy_structure', text: 'Destroy adjacent enemy structure (no shield).', effect: 'burn_structure' },
    { id: 'goblin_sneak_line', factionId: 'goblin', name: 'Sneak Line', cost: 0, res: 1, target: 'march_wild', text: 'March into wild for no extra AP (1 Material).', effect: 'march_wild_free' },
    { id: 'goblin_war_cry', factionId: 'goblin', name: 'War Cry', cost: 1, res: 1, target: 'none', text: '+1 Glory if your warrior stands on wild hexes you own.', effect: 'glory_if_wild' },
    { id: 'phoenix_ash_bloom', factionId: 'phoenix', name: 'Ash Bloom', cost: 0, res: 1, target: 'own_empty', text: 'Place Ash on empty owned hex.', effect: 'place_ash' },
    { id: 'phoenix_rebirth_cinder', factionId: 'phoenix', name: 'Rebirth Cinder', cost: 1, res: 2, target: 'own_ash', text: 'Kindle warrior on your Ash.', effect: 'kindle_ash' },
    { id: 'phoenix_solar_wash', factionId: 'phoenix', name: 'Solar Wash', cost: 1, target: 'none', text: '+1 Glory if 2+ fallen Ash on the map from your warriors.', effect: 'glory_if_ash', amount: 2 },
    { id: 'griffin_tailwind', factionId: 'griffin', name: 'Tailwind', cost: 0, res: 1, target: 'none', text: '+1 AP this turn (1 Material).', effect: 'gain_ap', amount: 1 },
    { id: 'griffin_peak_scout', factionId: 'griffin', name: 'Peak Scout', cost: 1, target: 'none', text: 'Draw 1 card.', effect: 'draw', amount: 1 },
    { id: 'griffin_talon_jab', factionId: 'griffin', name: 'Talon Jab', cost: 1, res: 1, target: 'mountain_enemy', text: 'Remove enemy on mountain.', effect: 'remove_warrior' },
    { id: 'kraken_ink_veil', factionId: 'kraken', name: 'Ink Veil', cost: 0, res: 1, target: 'none', text: 'Next battle +1 (1 Material).', effect: 'battle_buff' },
    { id: 'kraken_tidal_push', factionId: 'kraken', name: 'Tidal Push', cost: 1, res: 1, target: 'water_empty', text: 'Place tentacle on open water.', effect: 'tentacle' },
    { id: 'kraken_shore_hook', factionId: 'kraken', name: 'Shore Hook', cost: 1, res: 2, target: 'undertow', text: 'Undertow a coastal enemy.', effect: 'undertow' },
    { id: 'fairy_glitter_dust', factionId: 'fairy', name: 'Glitter Dust', cost: 0, res: 1, target: 'own_plains', text: 'Sparkle on your plains.', effect: 'sparkle' },
    { id: 'fairy_mischief_swap', factionId: 'fairy', name: 'Mischief Swap', cost: 1, res: 1, target: 'glamour_swap', text: 'Swap two adjacent warriors.', effect: 'glamour_swap' },
    { id: 'fairy_pollen_store', factionId: 'fairy', name: 'Pollen Store', cost: 0, res: 2, target: 'none', text: '+1 AP next Omen.', effect: 'next_turn_ap', amount: 1 },
    { id: 'troll_boulder_toss', factionId: 'troll', name: 'Boulder Toss', cost: 1, target: 'smash', text: 'Smash adjacent enemy.', effect: 'smash' },
    { id: 'troll_timber_mend', factionId: 'troll', name: 'Timber Mend', cost: 1, res: 1, target: 'own_structure', text: '+1 structure shield.', effect: 'structure_shield', amount: 1 },
    { id: 'troll_pass_toll', factionId: 'troll', name: 'Pass Toll', cost: 1, res: 2, target: 'none', text: '+1 Glory if you own a mountain pass hex.', effect: 'glory_if_pass' },
    { id: 'sphinx_riddle_snare', factionId: 'sphinx', name: 'Riddle Snare', cost: 0, res: 1, target: 'none', text: '+1 Riddle token.', effect: 'riddle', amount: 1 },
    { id: 'sphinx_prophecy_scroll', factionId: 'sphinx', name: 'Prophecy Scroll', cost: 0, res: 1, target: 'none', text: '+1 Material and +1 supply.', effect: 'supply_lore', amount: 1, loreGain: 'wood' },
    { id: 'sphinx_sand_lash', factionId: 'sphinx', name: 'Sand Lash', cost: 1, res: 1, target: 'enemy_warrior_wild', text: 'Remove enemy on wild.', effect: 'remove_warrior' },
    { id: 'dragon_cinder_hoard', factionId: 'dragon', name: 'Cinder Hoard', cost: 0, res: 1, target: 'own_structure', text: '+1 gem to your Hoard.', effect: 'hoard_gems', amount: 1 },
    { id: 'dragon_dragon_roar', factionId: 'dragon', name: 'Dragon Roar', cost: 1, res: 1, target: 'none', text: 'Next battle +1 roll.', effect: 'battle_buff' },
    { id: 'dragon_tail_slam', factionId: 'dragon', name: 'Tail Slam', cost: 1, target: 'adj_enemy_warrior', text: 'Shove adjacent enemy warrior.', effect: 'wing_gust' },
    { id: 'unicorn_grove_light', factionId: 'unicorn', name: 'Grove Light', cost: 1, target: 'own_forest', text: 'Bless a forest you own.', effect: 'bless_forest' },
    { id: 'unicorn_sanctuary_call', factionId: 'unicorn', name: 'Sanctuary Call', cost: 2, res: 1, target: 'own_empty_adj_warrior', text: 'Muster on owned hex by warriors.', effect: 'muster_free' },
    { id: 'unicorn_aurora_step', factionId: 'unicorn', name: 'Aurora Step', cost: 1, res: 1, target: 'gleam_two', text: 'Gleam rush through forest (1 step).', effect: 'gleam_n', amount: 1 },
    { id: 'elf_branchesong', factionId: 'elf', name: 'Branchesong', cost: 0, res: 1, target: 'none', text: 'Draw 1 Vale card.', effect: 'draw', amount: 1 },
    { id: 'elf_hollow_snare', factionId: 'elf', name: 'Hollow Snare', cost: 1, target: 'enemy_warrior', text: 'Enemy warrior cannot march next turn.', effect: 'snare' },
    { id: 'elf_bramble_mail', factionId: 'elf', name: 'Bramble Mail', cost: 1, res: 1, target: 'own_structure', text: '+1 shield on your structure.', effect: 'structure_shield', amount: 1 },
    { id: 'goblin_rust_bomb', factionId: 'goblin', name: 'Rust Bomb', cost: 1, target: 'adj_enemy_structure', text: 'Destroy adjacent enemy structure.', effect: 'burn_structure' },
    { id: 'goblin_mire_step', factionId: 'goblin', name: 'Mire Step', cost: 0, res: 1, target: 'march_wild', text: 'March into wild for no extra AP.', effect: 'march_wild_free' },
    { id: 'goblin_loot_chest', factionId: 'goblin', name: 'Loot Chest', cost: 1, target: 'none', text: '+1 Wood, Stone, and Gold.', effect: 'gain_stock', amount: 3 },
    { id: 'phoenix_falling_ash', factionId: 'phoenix', name: 'Falling Ash', cost: 0, res: 1, target: 'own_empty', text: 'Place Ash on empty owned hex.', effect: 'place_ash' },
    { id: 'phoenix_nest_kindle', factionId: 'phoenix', name: 'Nest Kindle', cost: 1, res: 1, target: 'own_ash', text: 'Kindle warrior on your Ash.', effect: 'kindle_ash' },
    { id: 'phoenix_dawn_chorus', factionId: 'phoenix', name: 'Dawn Chorus', cost: 0, target: 'none', text: '+1 AP this turn.', effect: 'gain_ap', amount: 1 },
    { id: 'griffin_windfall', factionId: 'griffin', name: 'Windfall', cost: 0, res: 1, target: 'none', text: 'Draw 1 Wayfarer card.', effect: 'draw_common', amount: 1 },
    { id: 'griffin_high_perch', factionId: 'griffin', name: 'High Perch', cost: 1, res: 1, target: 'mountain_enemy', text: 'Remove enemy on mountain.', effect: 'remove_warrior' },
    { id: 'griffin_ridge_stand', factionId: 'griffin', name: 'Ridge Stand', cost: 0, res: 1, target: 'none', text: '+1 AP next Omen (1 Material).', effect: 'next_turn_ap', amount: 1 },
    { id: 'kraken_salt_sigil', factionId: 'kraken', name: 'Salt Sigil', cost: 0, res: 1, target: 'none', text: 'Next battle +1 roll.', effect: 'battle_buff' },
    { id: 'kraken_brine_lash', factionId: 'kraken', name: 'Brine Lash', cost: 1, target: 'water_empty', text: 'Place tentacle on open water.', effect: 'tentacle' },
    { id: 'kraken_drag_below', factionId: 'kraken', name: 'Drag Below', cost: 2, res: 1, target: 'undertow', text: 'Undertow a coastal enemy.', effect: 'undertow' },
    { id: 'fairy_stardust', factionId: 'fairy', name: 'Stardust', cost: 0, res: 1, target: 'own_plains', text: 'Sparkle on your plains.', effect: 'sparkle' },
    { id: 'fairy_trick_exchange', factionId: 'fairy', name: 'Trick Exchange', cost: 1, res: 1, target: 'glamour_swap', text: 'Swap two adjacent warriors.', effect: 'glamour_swap' },
    { id: 'fairy_sweet_hoard', factionId: 'fairy', name: 'Sweet Hoard', cost: 0, res: 2, target: 'none', text: '+1 AP next Omen.', effect: 'next_turn_ap', amount: 1 },
    { id: 'troll_rock_hurl', factionId: 'troll', name: 'Rock Hurl', cost: 1, target: 'smash', text: 'Smash adjacent enemy warrior.', effect: 'smash' },
    { id: 'troll_bridge_patch', factionId: 'troll', name: 'Bridge Patch', cost: 1, res: 1, target: 'own_structure', text: '+1 shield on structure.', effect: 'structure_shield', amount: 1 },
    { id: 'troll_toll_gate', factionId: 'troll', name: 'Toll Gate', cost: 1, res: 1, target: 'none', text: '+1 Glory if you own a mountain pass hex.', effect: 'glory_if_pass' },
    { id: 'sphinx_lost_parable', factionId: 'sphinx', name: 'Lost Parable', cost: 0, res: 1, target: 'none', text: '+1 Riddle token.', effect: 'riddle', amount: 1 },
    { id: 'sphinx_oracle_cache', factionId: 'sphinx', name: 'Oracle Cache', cost: 1, target: 'none', text: '+1 Gold and +1 supply.', effect: 'supply_lore', amount: 1 },
    { id: 'sphinx_dust_strike', factionId: 'sphinx', name: 'Dust Strike', cost: 1, res: 1, target: 'enemy_warrior_wild', text: 'Remove enemy on wild.', effect: 'remove_warrior' },
  ];

  const COMMON_CARDS = [
    { id: 'common_waystone', factionId: 'common', name: 'Waystone', cost: 1, target: 'own_warrior', text: 'Spread claim: take one empty neighbor hex with no rivals nearby.', effect: 'claim_pulse' },
    { id: 'common_forager', factionId: 'common', name: 'Forager', cost: 0, target: 'none', text: '+1 Wood, +1 Stone, +1 Gold.', effect: 'gain_stock', amount: 3 },
    { id: 'common_war_drums', factionId: 'common', name: 'War Drums', cost: 1, res: 1, target: 'none', text: 'Next battle +1 roll.', effect: 'battle_buff' },
    { id: 'common_scout_map', factionId: 'common', name: 'Scout’s Map', cost: 1, target: 'none', text: 'Draw 1 Wayfarer card.', effect: 'draw_common', amount: 1 },
    { id: 'common_muster_tent', factionId: 'common', name: 'Muster Tent', cost: 1, res: 2, target: 'own_empty_adj_warrior', text: 'Muster on owned hex by warriors.', effect: 'muster_free' },
    { id: 'common_rations', factionId: 'common', name: 'Rations', cost: 0, target: 'none', text: '+1 AP this turn.', effect: 'gain_ap', amount: 1 },
    { id: 'common_barricade', factionId: 'common', name: 'Barricade', cost: 1, res: 1, target: 'own_structure', text: '+1 shield on your structure.', effect: 'structure_shield', amount: 1 },
    { id: 'common_net_snare', factionId: 'common', name: 'Hunter’s Net', cost: 1, res: 1, target: 'enemy_warrior', text: 'Enemy warrior snared (no march).', effect: 'snare' },
    { id: 'common_trade_cache', factionId: 'common', name: 'Trade Cache', cost: 1, target: 'none', text: 'Draw 1 faction + 1 Wayfarer card.', effect: 'draw_both', amount: 1 },
    { id: 'common_heroic_stand', factionId: 'common', name: 'Heroic Stand', cost: 2, target: 'own_forest_warrior', text: '+1 battle on chosen warrior’s hex.', effect: 'forest_buff' },
    { id: 'common_ledger_stone', factionId: 'common', name: 'Ledger Stone', cost: 0, target: 'none', text: '+1 Wood, Stone, and Gold.', effect: 'gain_stock', amount: 3 },
    { id: 'common_spring_water', factionId: 'common', name: 'Spring Water', cost: 0, target: 'none', text: '+1 AP this turn.', effect: 'gain_ap', amount: 1 },
    { id: 'common_veteran_drill', factionId: 'common', name: 'Veteran Drill', cost: 1, res: 1, target: 'none', text: 'Next battle +1 roll.', effect: 'battle_buff' },
    { id: 'common_supply_line', factionId: 'common', name: 'Supply Line', cost: 1, target: 'none', text: 'Draw 1 Vale card.', effect: 'draw', amount: 1 },
    { id: 'common_wayfarer_gift', factionId: 'common', name: 'Wayfarer Gift', cost: 0, target: 'none', text: 'Draw 1 Wayfarer card.', effect: 'draw_common', amount: 1 },
    { id: 'common_fortify', factionId: 'common', name: 'Fortify', cost: 1, res: 1, target: 'own_structure', text: '+1 shield on your structure.', effect: 'structure_shield', amount: 1 },
    { id: 'common_border_mark', factionId: 'common', name: 'Border Mark', cost: 1, target: 'own_warrior', text: 'Claim one safe neighbor hex.', effect: 'claim_pulse' },
    { id: 'common_coin_purse', factionId: 'common', name: 'Coin Purse', cost: 1, target: 'none', text: '+1 Gold and +1 supply token.', effect: 'supply_lore', amount: 1 },
    { id: 'common_war_council', factionId: 'common', name: 'War Council', cost: 2, target: 'none', text: 'Draw 1 Vale + 1 Wayfarer card.', effect: 'draw_both', amount: 1 },
    { id: 'common_night_watch', factionId: 'common', name: 'Night Watch', cost: 1, res: 1, target: 'enemy_warrior', text: 'Snare an enemy warrior.', effect: 'snare' },
    { id: 'common_pilgrim_rest', factionId: 'common', name: 'Pilgrim Rest', cost: 0, res: 1, target: 'none', text: '+1 AP next Omen.', effect: 'next_turn_ap', amount: 1 },
  ];

  const CARDS = FACTION_CARDS.concat(COMMON_CARDS);

  const byId = {};
  const byFaction = { common: COMMON_CARDS.map((c) => c.id) };
  FACTION_CARDS.forEach((c) => {
    byId[c.id] = c;
    if (!byFaction[c.factionId]) byFaction[c.factionId] = [];
    byFaction[c.factionId].push(c.id);
  });
  COMMON_CARDS.forEach((c) => { byId[c.id] = c; });

  const HAND_MAX = 5;

  function artUrl(card) {
    return `${ART_BASE}/${card.id}.webp?v=${ART_V}`;
  }

  function shuffle(ids, state) {
    const a = ids.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor((state.seed = ((state.seed * 1103515245 + 12345) | 0)) % (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function newPile(factionId, state) {
    const factionDeck = shuffle(byFaction[factionId] || [], state);
    const commonDeck = shuffle(byFaction.common.slice(), state);
    return {
      hand: [],
      factionDeck,
      factionDiscard: [],
      commonDeck,
      commonDiscard: [],
    };
  }

  function migratePile(pile, factionId, state) {
    if (pile.factionDeck) return pile;
    const deck = pile.deck || [];
    const discard = pile.discard || [];
    return {
      hand: pile.hand || [],
      factionDeck: deck.length ? deck : shuffle(byFaction[factionId] || [], state),
      factionDiscard: discard,
      commonDeck: shuffle(byFaction.common.slice(), state),
      commonDiscard: [],
    };
  }

  function mergeMissingDeckIds(pile, deckKey, discardKey, allIds, state) {
    const seen = new Set([...(pile.hand || []), ...(pile[deckKey] || []), ...(pile[discardKey] || [])]);
    const missing = allIds.filter((id) => !seen.has(id));
    if (!missing.length) return;
    pile[deckKey] = shuffle((pile[deckKey] || []).concat(missing), state);
  }

  function ensurePiles(state) {
    state.players.forEach((p) => {
      if (!p.cards) p.cards = newPile(p.factionId, state);
      else {
        p.cards = migratePile(p.cards, p.factionId, state);
        mergeMissingDeckIds(p.cards, 'factionDeck', 'factionDiscard', byFaction[p.factionId] || [], state);
        mergeMissingDeckIds(p.cards, 'commonDeck', 'commonDiscard', byFaction.common, state);
      }
    });
  }

  function drawOne(pile, deckKey, discardKey, state) {
    if (!pile[deckKey].length) {
      pile[deckKey] = shuffle(pile[discardKey].splice(0), state);
    }
    if (!pile[deckKey].length) return null;
    return pile[deckKey].shift();
  }

  function drawCards(state, seat, nFaction, nCommon) {
    const p = state.players[seat];
    if (!p?.cards) return;
    ensurePiles(state);
    const pile = p.cards;
    const nf = nFaction == null ? 1 : nFaction;
    const nc = nCommon == null ? 1 : nCommon;
    for (let k = 0; k < nf; k++) {
      if (pile.hand.length >= HAND_MAX) break;
      const id = drawOne(pile, 'factionDeck', 'factionDiscard', state);
      if (id) pile.hand.push(id);
    }
    for (let k = 0; k < nc; k++) {
      if (pile.hand.length >= HAND_MAX) break;
      const id = drawOne(pile, 'commonDeck', 'commonDiscard', state);
      if (id) pile.hand.push(id);
    }
  }

  function drawFactionOnly(state, seat, n) {
    const p = state.players[seat];
    if (!p?.cards) return;
    ensurePiles(state);
    for (let k = 0; k < n; k++) {
      if (p.cards.hand.length >= HAND_MAX) break;
      const id = drawOne(p.cards, 'factionDeck', 'factionDiscard', state);
      if (id) p.cards.hand.push(id);
    }
  }

  function drawCommonOnly(state, seat, n) {
    const p = state.players[seat];
    if (!p?.cards) return;
    ensurePiles(state);
    for (let k = 0; k < n; k++) {
      if (p.cards.hand.length >= HAND_MAX) break;
      const id = drawOne(p.cards, 'commonDeck', 'commonDiscard', state);
      if (id) p.cards.hand.push(id);
    }
  }

  function cardInHand(state, seat, cardId) {
    const h = state.players[seat]?.cards?.hand;
    return h && h.includes(cardId);
  }

  function resourceCost(card) {
    if (!card) return { wood: 0, stone: 0, gold: 0 };
    if (card.wood || card.stone || card.gold) {
      return { wood: card.wood || 0, stone: card.stone || 0, gold: card.gold || 0 };
    }
    const r = card.res || 0;
    if (r <= 0) return { wood: 0, stone: 0, gold: 0 };
    if (r === 1) return { wood: 1, stone: 0, gold: 0 };
    if (r === 2) return { wood: 1, stone: 1, gold: 0 };
    return { wood: r, stone: 0, gold: 0 };
  }

  function discardFromHand(state, seat, cardId) {
    const pile = state.players[seat].cards;
    const i = pile.hand.indexOf(cardId);
    if (i < 0) return;
    const card = byId[cardId];
    pile.hand.splice(i, 1);
    if (card?.factionId === 'common') pile.commonDiscard.push(cardId);
    else pile.factionDiscard.push(cardId);
  }

  function drawEffectCount(state, seat, card) {
    const pile = state.players[seat]?.cards;
    if (!pile) return 0;
    const before = pile.hand.length;
    const n = card.amount || 1;
    if (card.effect === 'draw') drawFactionOnly(state, seat, n);
    else if (card.effect === 'draw_common') drawCommonOnly(state, seat, n);
    else if (card.effect === 'draw_both') drawCards(state, seat, n, n);
    return Math.max(0, pile.hand.length - before);
  }

  function execute(state, seat, cardId, payload, dry, ctx) {
    const card = byId[cardId];
    if (!card) return dry ? false : { ok: false, error: 'Unknown card.' };
    if (!cardInHand(state, seat, cardId)) return dry ? false : { ok: false, error: 'Card not in hand.' };
    const apCost = card.cost || 0;
    const resCost = resourceCost(card);
    const affordAp = ctx.affordAp(state, apCost, dry, apCost ? `Need ${apCost} AP.` : '');
    if (affordAp !== true) return affordAp;
    const affordRes = ctx.affordResources(state, seat, resCost, dry);
    if (affordRes !== true) return affordRes;
    const check = ctx.runCardEffect(state, seat, card, payload, true);
    if (check === true) {
      /* ok */
    } else if (check && check.ok === true) {
      /* ok */
    } else {
      return check;
    }
    if (dry) return true;

    if (apCost) ctx.spendAp(state, apCost);
    ctx.spendResources(state, seat, resCost);
    discardFromHand(state, seat, cardId);

    let battleFromCard = null;
    const applied = ctx.runCardEffect(state, seat, card, payload, false);
    if (applied === true) {
      /* ok */
    } else if (applied && applied.ok === true) {
      battleFromCard = applied.battle || null;
    } else {
      return applied;
    }

    let drew = 0;
    if (card.effect === 'draw' || card.effect === 'draw_common' || card.effect === 'draw_both') {
      drew = drawEffectCount(state, seat, card);
    }
    if (card.effect === 'gain_ap' && ctx.grantActionPoints) {
      ctx.grantActionPoints(state, card.amount || 1);
    }

    const bits = [`Played ${card.factionId === 'common' ? 'Wayfarer' : 'Vale'} card: ${card.name}`];
    if (apCost) bits.push(`${apCost} AP`);
    const rTxt = root.MythvaleResources?.formatCost(resCost, 'glyph');
    if (rTxt) bits.push(rTxt);
    if (card.effect === 'gain_ap') bits.push(`+${card.amount || 1} AP (${state.apLeft} left)`);
    if (drew > 0) bits.push(`drew ${drew} card${drew === 1 ? '' : 's'}`);
    else if (card.effect === 'draw' || card.effect === 'draw_common' || card.effect === 'draw_both') {
      bits.push('hand full or deck empty');
    }
    ctx.log(state, seat, bits.join(' · ') + '.');
    if (ctx.afterBoardChange) ctx.afterBoardChange(state);
    return { ok: true, battle: battleFromCard || undefined, drew: drew || undefined };
  }

  root.MythvaleCards = {
    CARDS,
    FACTION_CARDS,
    COMMON_CARDS,
    byId,
    byFaction,
    HAND_MAX,
    artUrl,
    newPile,
    ensurePiles,
    drawCards,
    drawFactionOnly,
    drawCommonOnly,
    cardInHand,
    resourceCost,
    execute,
  };
}(typeof globalThis !== 'undefined' ? globalThis : window));