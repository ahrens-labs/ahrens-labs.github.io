// Mythvale — Vale Omen cards (one illustrated deck per people).
(function (root) {
  'use strict';

  const ART_BASE = '/img/mythvale/cards';
  const ART_V = 1;

  /** @type {Array<{id:string,factionId:string,name:string,cost:number,text:string,target:string,effect:string,amount?:number}>} */
  const CARDS = [
    // Dragon
    { id: 'dragon_ember_rain', factionId: 'dragon', name: 'Ember Rain', cost: 2, target: 'own_structure', text: 'Add 2 gems to one Hoard you own.', effect: 'hoard_gems', amount: 2 },
    { id: 'dragon_scale_bastion', factionId: 'dragon', name: 'Scale Bastion', cost: 1, target: 'own_structure', text: '+1 shield on your structure.', effect: 'structure_shield', amount: 1 },
    { id: 'dragon_wing_gust', factionId: 'dragon', name: 'Wing Gust', cost: 1, target: 'adj_enemy_warrior', text: 'Shove an adjacent enemy warrior onto an empty hex behind them, or remove them if trapped.', effect: 'wing_gust' },
    // Unicorn
    { id: 'unicorn_star_charm', factionId: 'unicorn', name: 'Star Charm', cost: 1, target: 'own_forest', text: 'Place a Blessing on a forest hex you own.', effect: 'bless_forest' },
    { id: 'unicorn_healing_hoof', factionId: 'unicorn', name: 'Healing Hoof', cost: 2, target: 'own_empty_adj_warrior', text: 'Muster 1 warrior on an empty owned hex next to your warriors.', effect: 'muster_free' },
    { id: 'unicorn_moon_trail', factionId: 'unicorn', name: 'Moon Trail', cost: 2, target: 'gleam_two', text: 'Move a warrior up to 2 forest hexes (same rules as Gleam Rush).', effect: 'gleam_n', amount: 2 },
    // Elf
    { id: 'elf_volley', factionId: 'elf', name: 'Hail Volley', cost: 1, target: 'arrow_two', text: 'Remove an enemy warrior exactly 2 hexes away (no structure there).', effect: 'arrow_shot' },
    { id: 'elf_root_snare', factionId: 'elf', name: 'Root Snare', cost: 1, target: 'enemy_warrior', text: 'Mark an enemy warrior: they cannot march on their next turn.', effect: 'snare' },
    { id: 'elf_canopy_veil', factionId: 'elf', name: 'Canopy Veil', cost: 1, target: 'own_forest_warrior', text: 'Your warrior on forest gains +1 to battle rolls until your next turn.', effect: 'forest_buff' },
    // Goblin
    { id: 'goblin_scrap_bomb', factionId: 'goblin', name: 'Scrap Bomb', cost: 1, target: 'adj_enemy_structure', text: 'Destroy an enemy structure adjacent to your warrior (no shield).', effect: 'burn_structure' },
    { id: 'goblin_sneak_line', factionId: 'goblin', name: 'Sneak Line', cost: 1, target: 'march_wild', text: 'March 1 hex into wild terrain for no extra AP (must be legal).', effect: 'march_wild_free' },
    { id: 'goblin_war_cry', factionId: 'goblin', name: 'War Cry', cost: 2, target: 'none', text: '+1 Glory if you occupy a wild hex with a warrior.', effect: 'glory_if_wild' },
    // Phoenix
    { id: 'phoenix_ash_bloom', factionId: 'phoenix', name: 'Ash Bloom', cost: 1, target: 'own_empty', text: 'Place an Ash marker on an empty hex you own.', effect: 'place_ash' },
    { id: 'phoenix_rebirth_cinder', factionId: 'phoenix', name: 'Rebirth Cinder', cost: 2, target: 'own_ash', text: 'Kindle a warrior on your Ash (no pyre needed).', effect: 'kindle_ash' },
    { id: 'phoenix_solar_wash', factionId: 'phoenix', name: 'Solar Wash', cost: 1, target: 'none', text: '+1 Glory if at least 2 Ash markers are on the map.', effect: 'glory_if_ash', amount: 2 },
    // Griffin
    { id: 'griffin_tailwind', factionId: 'griffin', name: 'Tailwind', cost: 1, target: 'none', text: 'Gain +1 AP this turn.', effect: 'gain_ap', amount: 1 },
    { id: 'griffin_peak_scout', factionId: 'griffin', name: 'Peak Scout', cost: 1, target: 'none', text: 'Draw 1 Vale card.', effect: 'draw', amount: 1 },
    { id: 'griffin_talon_jab', factionId: 'griffin', name: 'Talon Jab', cost: 1, target: 'mountain_enemy', text: 'Remove an enemy warrior on a mountain hex.', effect: 'remove_warrior' },
    // Kraken
    { id: 'kraken_ink_veil', factionId: 'kraken', name: 'Ink Veil', cost: 1, target: 'none', text: 'Your next battle this turn adds +1 to your roll.', effect: 'battle_buff' },
    { id: 'kraken_tidal_push', factionId: 'kraken', name: 'Tidal Push', cost: 2, target: 'water_empty', text: 'Mark tentacle on an empty water hex next to your tentacles or Pool.', effect: 'tentacle' },
    { id: 'kraken_shore_hook', factionId: 'kraken', name: 'Shore Hook', cost: 2, target: 'undertow', text: 'Undertow: drag a coastal enemy warrior into water.', effect: 'undertow' },
    // Fairy
    { id: 'fairy_glitter_dust', factionId: 'fairy', name: 'Glitter Dust', cost: 1, target: 'own_plains', text: 'Place Sparkle on a plains hex you own.', effect: 'sparkle' },
    { id: 'fairy_mischief_swap', factionId: 'fairy', name: 'Mischief Swap', cost: 2, target: 'glamour_swap', text: 'Swap two adjacent warriors (any owners).', effect: 'glamour_swap' },
    { id: 'fairy_pollen_store', factionId: 'fairy', name: 'Pollen Store', cost: 1, target: 'none', text: 'Start your next turn with +1 AP.', effect: 'next_turn_ap', amount: 1 },
    // Troll
    { id: 'troll_boulder_toss', factionId: 'troll', name: 'Boulder Toss', cost: 1, target: 'smash', text: 'Smash an adjacent enemy warrior.', effect: 'smash' },
    { id: 'troll_timber_mend', factionId: 'troll', name: 'Timber Mend', cost: 1, target: 'own_structure', text: '+1 shield on your structure.', effect: 'structure_shield', amount: 1 },
    { id: 'troll_pass_toll', factionId: 'troll', name: 'Pass Toll', cost: 2, target: 'none', text: '+2 Glory if you own a mountain pass hex.', effect: 'glory_if_pass' },
    // Sphinx
    { id: 'sphinx_riddle_snare', factionId: 'sphinx', name: 'Riddle Snare', cost: 1, target: 'none', text: 'Gain 1 Riddle token.', effect: 'riddle', amount: 1 },
    { id: 'sphinx_prophecy_scroll', factionId: 'sphinx', name: 'Prophecy Scroll', cost: 1, target: 'none', text: '+1 supply.', effect: 'supply', amount: 1 },
    { id: 'sphinx_sand_lash', factionId: 'sphinx', name: 'Sand Lash', cost: 2, target: 'enemy_warrior_wild', text: 'Remove an enemy warrior on wild terrain.', effect: 'remove_warrior' },
  ];

  const byId = {};
  const byFaction = {};
  CARDS.forEach((c) => {
    byId[c.id] = c;
    if (!byFaction[c.factionId]) byFaction[c.factionId] = [];
    byFaction[c.factionId].push(c.id);
  });

  function artUrl(card) {
    return `${ART_BASE}/${card.id}.webp?v=${ART_V}`;
  }

  function newPile(factionId, state) {
    const ids = (byFaction[factionId] || []).slice();
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor((state.seed = ((state.seed * 1103515245 + 12345) | 0)) % (i + 1));
      const t = ids[i];
      ids[i] = ids[j];
      ids[j] = t;
    }
    return { hand: [], deck: ids, discard: [] };
  }

  function ensurePiles(state) {
    state.players.forEach((p) => {
      if (!p.cards) p.cards = newPile(p.factionId, state);
    });
  }

  function drawCards(state, seat, n) {
    const p = state.players[seat];
    if (!p?.cards) return;
    ensurePiles(state);
    const pile = p.cards;
    for (let k = 0; k < n; k++) {
      if (pile.hand.length >= 4) break;
      if (!pile.deck.length) {
        pile.deck = pile.discard.splice(0);
        for (let i = pile.deck.length - 1; i > 0; i--) {
          const j = Math.floor((state.seed = ((state.seed * 1103515245 + 12345) | 0)) % (i + 1));
          const t = pile.deck[i];
          pile.deck[i] = pile.deck[j];
          pile.deck[j] = t;
        }
      }
      if (!pile.deck.length) break;
      pile.hand.push(pile.deck.shift());
    }
  }

  function cardInHand(state, seat, cardId) {
    const h = state.players[seat]?.cards?.hand;
    return h && h.includes(cardId);
  }

  function discardFromHand(state, seat, cardId) {
    const pile = state.players[seat].cards;
    const i = pile.hand.indexOf(cardId);
    if (i >= 0) {
      pile.hand.splice(i, 1);
      pile.discard.push(cardId);
    }
  }

  /** Delegate card execution to engine helpers passed in ctx */
  function execute(state, seat, cardId, payload, dry, ctx) {
    const card = byId[cardId];
    if (!card) return dry ? false : { ok: false, error: 'Unknown card.' };
    if (!cardInHand(state, seat, cardId)) return dry ? false : { ok: false, error: 'Card not in hand.' };
    const afford = ctx.affordAp(state, card.cost, dry, `Need ${card.cost} AP for ${card.name}.`);
    if (afford !== true) return afford;
    const run = ctx.runCardEffect(state, seat, card, payload, dry);
    if (run !== true) return run;
    if (!dry) {
      ctx.spendAp(state, card.cost);
      discardFromHand(state, seat, cardId);
      ctx.log(state, seat, `Played Vale card: ${card.name} (${card.cost} AP).`);
    }
    return dry ? true : { ok: true };
  }

  root.MythvaleCards = {
    CARDS,
    byId,
    byFaction,
    artUrl,
    newPile,
    ensurePiles,
    drawCards,
    cardInHand,
    execute,
  };
}(typeof globalThis !== 'undefined' ? globalThis : window));