// Mythvale — ten mythical peoples (original rules; not based on any commercial faction set).
(function (root) {
  'use strict';

  const GLORY_WIN = 25;
  const GLORY_GOALS = {
    dragon: GLORY_WIN,
    unicorn: GLORY_WIN,
    elf: GLORY_WIN,
    goblin: GLORY_WIN,
    phoenix: GLORY_WIN,
    griffin: GLORY_WIN,
    kraken: GLORY_WIN,
    fairy: GLORY_WIN,
    troll: GLORY_WIN,
    sphinx: GLORY_WIN,
  };

  /** Playable in public builds; other peoples are admin-only while balance is tested. */
  const PUBLIC_FACTION_IDS = ['dragon', 'unicorn', 'elf', 'goblin'];

  const FACTIONS = [
    {
      id: 'dragon',
      name: 'Dragon',
      icon: '🐉',
      color: '#c0392b',
      tagline: 'Hoard gems on peaks and scorch rival works.',
      scoring: `Reach ${GLORY_GOALS.dragon} Glory. End turn: bank hoard gems. Destroy rival structures: +1 Glory each (+2 total for hoards / mountain trophies). +2 seize summits.`,
      turn: 'Each Hoard gains 1 gem at dawn · Spend 5 AP raiding the map · End turn banks hoard gems and scores your Ledger.',
      actions: ['march', 'muster', 'build_hoard', 'flame_sweep', 'peak_flight', 'gather_gold'],
      unique: [
        'Build Hoard only on mountain hexes you own.',
        'Flame Sweep (1 AP): scorch every structure on hexes adjacent to your warrior (+1 Glory each; hoards / mountain works +2).',
        'Peak Flight (2 AP): fly a warrior from any mountain hex to any other mountain hex.',
        'Gems on Hoards bank into Glory when you end turn — rivals will assault your peaks.',
      ],
      start: { warriors: 2, structures: 0 },
    },
    {
      id: 'unicorn',
      name: 'Unicorn',
      icon: '🦄',
      color: '#9b59b6',
      tagline: 'Bless the deep woods and outrun foes through the wildwood.',
      scoring: `Reach ${GLORY_GOALS.unicorn} Glory. +2 Glory immediately each time you bless a forest (Sanctums count). End turn: +1 Ledger while your Herald stands on a blessed forest you own. +1 when you win a battle as defender.`,
      turn: 'Draw at dawn · Spend 5 AP blessing forest and crowning your Herald · Blessed woods still fuel Wood and Herald placement.',
      actions: ['march', 'muster', 'bless_grove', 'gleam_rush', 'build_sanctum'],
      unique: [
        'Gleam Rush (2 AP): move one warrior up to 2 forest hexes (no battle mid-path).',
        'Bless Forest (3 AP): bless a forest you own (+2 Glory now; needed to crown Herald there).',
        'Crown Herald (2 AP + 1 Wood + 1 Gold): power piece on blessed forest — no Glory for crowning (rivals want it dead).',
        'Sanctum on forest: blesses that hex and every adjacent forest when built.',
        'Chop forest for Wood; blessed forests give +1 extra Wood per gather.',
      ],
      start: { warriors: 2, structures: 0 },
    },
    {
      id: 'elf',
      name: 'Elf',
      icon: '🏹',
      color: '#27ae60',
      tagline: 'Hold the tree-line with outposts and striking at range.',
      scoring: `Reach ${GLORY_GOALS.elf} Glory. Each Outpost built: +N Glory where N is how many you have on the map after that build (1st → 1, 2nd → 2, …). Now: +2 seize summits.`,
      turn: 'Draw at dawn · Outposts pay +N when built (N = count on map after build) · Summit battles +2.',
      actions: ['march', 'muster', 'build_outpost', 'arrow_shot', 'fade_back'],
      unique: [
        'Outpost on forest you own: +N Glory when built (N = how many Outposts you have on the map after this one — 1st gives 1, 2nd gives 2, …).',
        'Arrow Shot (1 AP): warrior adjacent to your Outpost shoots an enemy 2 hexes away — roll d6; 4+ hits and removes them.',
        'Warriors adjacent to your Outpost march into forest for 0 extra AP.',
        'Fade Back (1 AP): after battle, retreat surviving warrior 1 hex (once per turn).',
        'Chop forest: +1 extra Wood per gather.',
      ],
      start: { warriors: 3, structures: 0 },
    },
    {
      id: 'goblin',
      name: 'Goblin',
      icon: '👺',
      color: '#6c8d3b',
      tagline: 'Spill from warrens and overrun the wild hexes in a mob.',
      scoring: `Reach ${GLORY_GOALS.goblin} Glory. Warren on wild: +1 Glory when built (+1 more from your 3rd onward). Plains Warrens count on the map but grant no Glory. End turn: +1 Ledger Glory per 7 warriors. Raids — no Glory.`,
      turn: 'Each Warren spills goblins on every adjacent empty land hex at dawn · Spend 5 AP mustering and raiding · End turn pays +1 per 7 warriors you field.',
      actions: ['march', 'muster', 'build_warren', 'mob_shift', 'raid'],
      unique: [
        'Warren on wild or plains you own: wild builds +1 Glory (+1 more from 3rd Warren onward); plains builds count toward your warrens but pay no Glory; each Warren spills goblins on adjacent empty land at dawn.',
        'Mob Shift (2 AP): every warrior on one hex steps one hex the same direction (legal paths; battles can interrupt).',
        'Raid (1 AP, once per turn): warrior on wild you own → +1 Wood and claim one safe neighboring empty land hex if possible (no Glory).',
        'Chop wild hexes for Wood (+1 bonus); ignore wild march/muster surcharges.',
      ],
      start: { warriors: 4, structures: 0 },
    },
    {
      id: 'phoenix',
      name: 'Phoenix',
      icon: '🔥',
      color: '#e67e22',
      tagline: 'Fall to ash and rise again; the map remembers every flame.',
      scoring: `Reach ${GLORY_GOALS.phoenix} Glory. End turn: +1 per pair of fallen-Ash markers from your warriors (anywhere). Card-placed Ash is for kindling only.`,
      turn: 'Ashes linger on the map · Spend 5 AP kindling and prospecting · End turn scores ash pairs and ember gold.',
      actions: ['march', 'muster', 'build_pyre', 'kindle', 'rebirth'],
      unique: [
        'When your warrior is removed, place Ash on that hex instead.',
        'Kindle (1 AP): convert Ash on your hex to a warrior (pyre must be adjacent).',
        'Pyre (structure) on plains or wild hexes.',
      ],
      start: { warriors: 2, structures: 1 },
    },
    {
      id: 'griffin',
      name: 'Griffin',
      icon: '🦅',
      color: '#2980b9',
      tagline: 'Strike from the sky and lock the high passes.',
      scoring: `Reach ${GLORY_GOALS.griffin} Glory. End turn: +2 per summit hex you occupy. Now: +2 win a battle on a summit.`,
      turn: 'Summit warriors gain +1 AP · Spend 5 AP soaring between peaks · End turn pays for each summit you hold.',
      actions: ['march', 'muster', 'soar', 'build_aerie', 'talon_grab'],
      unique: [
        'Soar (1 AP): move warrior to any mountain within 3 hexes ignoring blockers.',
        'Aerie on mountain; warriors starting turn on summit get +1 AP.',
        'Talon Grab (2 AP): move enemy warrior from adjacent hex to hex behind you (swap if empty).',
      ],
      start: { warriors: 2, structures: 0 },
    },
    {
      id: 'kraken',
      name: 'Kraken',
      icon: '🦑',
      color: '#16a085',
      tagline: 'Crawl the shores and drag the land into the tide.',
      scoring: `Reach ${GLORY_GOALS.kraken} Glory. End turn: +1 per tentacle water hex you control. Now: +2 when Undertow drowns a foe in deep water (no tentacle).`,
      turn: 'Tide creeps at dawn · Spend 5 AP on tentacles and drags · End turn scores your water web.',
      actions: ['march', 'muster', 'build_pool', 'tentacle', 'undertow'],
      unique: [
        'Warriors may enter water only along marked Tentacle chains from your Pool.',
        'Tentacle (1 AP): mark adjacent water from Pool or tentacle.',
        'Undertow (2 AP): pull enemy warrior on coastal hex into water — +2 Glory only if they drown (no tentacle).',
      ],
      start: { warriors: 2, structures: 1 },
    },
    {
      id: 'fairy',
      name: 'Fairy',
      icon: '🧚',
      color: '#e056fd',
      tagline: 'Paint the vale in your colors — wide borders bring Ledger Glory.',
      scoring: `Reach ${GLORY_GOALS.fairy} Glory. End turn: +1 per 8 hexes you own (paint wars). Sparkles help gold, not Glory — deny rivals the realm chunks.`,
      turn: 'Spend 5 AP painting the vale — sparkle, swap, expand · End turn scores realm size and meadows.',
      actions: ['march', 'muster', 'glamour_swap', 'sparkle', 'pixie_lift'],
      unique: [
        'Glamour Swap (2 AP): exchange positions of two warriors on adjacent hexes (any owners).',
        'Sparkle (1 AP): mark a plains hex you own (prospect gold, not Glory).',
        'Pixie Lift (1 AP): move your warrior onto any adjacent hex ignoring enemy warrior (not structure).',
      ],
      start: { warriors: 3, structures: 0 },
    },
    {
      id: 'troll',
      name: 'Troll',
      icon: '🧌',
      color: '#7f5539',
      tagline: 'Smash bridges and toll the mountain gates.',
      scoring: `Reach ${GLORY_GOALS.troll} Glory. End turn: +2 per mountain pass in your territory. Now: +1 smash on summit/pass; +2 plunder hoards; break shields.`,
      turn: 'Free Smash at dawn · Spend 5 AP smashing and fortifying passes · End turn tolls your passes.',
      actions: ['march', 'muster', 'build_bridge', 'smash', 'bulwark'],
      unique: [
        'Bridge (structure) connects two non-water hexes across water (custom link).',
        'Smash (1 AP): remove enemy warrior on adjacent hex (not on structure hex).',
        'Bulwark (1 AP): place shield on your structure — needs 2 hits to remove.',
      ],
      start: { warriors: 3, structures: 0 },
    },
    {
      id: 'sphinx',
      name: 'Sphinx',
      icon: '🦁',
      color: '#d4ac0d',
      tagline: 'Hoard riddles won from battle and prophesy the next clash.',
      scoring: `Reach ${GLORY_GOALS.sphinx} Glory. End turn: +1 per Obelisk. Now: trade 5 Riddle tokens for +3; plunder hoards.`,
      turn: 'Whispers at dawn · Spend 5 AP on riddles and omens · End turn scores each Obelisk.',
      actions: ['march', 'muster', 'build_obelisk', 'prophesy', 'riddle_payout'],
      unique: [
        'When you remove an enemy warrior in battle, gain 1 Riddle token.',
        'Prophesy (1 AP): look at top terrain card and keep or bury (stub: +1 supply).',
        'Obelisk on wild hexes; battle on adjacent hex gives you +1 Riddle if you win.',
      ],
      start: { warriors: 2, structures: 0 },
    },
  ];

  const byId = {};
  FACTIONS.forEach((f) => { byId[f.id] = f; });

  /** Full rulebook chapters live in mythvale-rules.js (modal / rules link). */
  const SHARED_RULES = [];

    root.MythvaleFactions = {
      FACTIONS,
      byId,
      SHARED_RULES,
      GLORY_WIN,
      GLORY_GOALS,
      PUBLIC_FACTION_IDS,
    };
}(typeof globalThis !== 'undefined' ? globalThis : window));