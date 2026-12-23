// Mythvale — ten mythical peoples (original rules; not based on any commercial faction set).
(function (root) {
  'use strict';

  const FACTIONS = [
    {
      id: 'dragon',
      name: 'Dragon',
      icon: '🐉',
      color: '#c0392b',
      tagline: 'Hoard gems on peaks and scorch rival works.',
      scoring: 'Win at 20 Glory. Gain Glory when you bank gems from your Hoard (1 per gem) at end of your turn.',
      turn: 'Refresh 2 gems on each Hoard · Spend 4 action points · Bank hoard · End.',
      actions: ['march', 'muster', 'build_hoard', 'flame_sweep', 'bank_hoard'],
      unique: [
        'Build Hoard only on mountain hexes you own.',
        'Flame Sweep (1 AP): destroy one enemy structure on a hex adjacent to your warrior.',
        'Bank Hoard (free at end): move gems to Glory.',
      ],
      start: { warriors: 2, structures: 0 },
    },
    {
      id: 'unicorn',
      name: 'Unicorn',
      icon: '🦄',
      color: '#9b59b6',
      tagline: 'Bless the deep woods and outrun foes through the wildwood.',
      scoring: 'Win at 18 Glory. +2 Glory per forest hex you own with a Blessing chit.',
      turn: 'Refresh movement blessing · 4 action points · Score blessings · End.',
      actions: ['march', 'muster', 'bless_grove', 'gleam_rush', 'build_sanctum'],
      unique: [
        'Gleam Rush (2 AP): move one warrior up to 3 forest hexes (no battle mid-path).',
        'Bless Forest (1 AP): place Blessing on a forest hex you own.',
        'Sanctum (structure) on forest only; counts as warrior supply.',
      ],
      start: { warriors: 3, structures: 0 },
    },
    {
      id: 'elf',
      name: 'Elf',
      icon: '🏹',
      color: '#27ae60',
      tagline: 'Hold the tree-line with outposts and striking at range.',
      scoring: 'Win at 17 Glory. +1 Glory per forest hex with your Outpost each scoring step.',
      turn: 'Refresh quiver · 3 action points + 1 free Arrow · End.',
      actions: ['march', 'muster', 'build_outpost', 'arrow_shot', 'fade_back'],
      unique: [
        'Arrow Shot (1 AP): remove a lone enemy warrior 2 hexes away (no structure there).',
        'Outposts in forest; warriors adjacent to your outpost may march into forest for 0 extra cost.',
        'Fade Back (1 AP): after battle, retreat surviving warrior 1 hex (once per turn).',
      ],
      start: { warriors: 3, structures: 0 },
    },
    {
      id: 'goblin',
      name: 'Goblin',
      icon: '👺',
      color: '#6c8d3b',
      tagline: 'Spill from warrens and overrun the wild hexes in a mob.',
      scoring: 'Win at 16 Glory. +1 Glory per wild hex you occupy with at least one warrior.',
      turn: 'Spawn 1 warrior at each Warren · 5 action points · End.',
      actions: ['march', 'muster', 'build_warren', 'mob_shift', 'raid'],
      unique: [
        'Warren (structure): at refresh, place 1 warrior on each warren you own (if hex empty).',
        'Mob Shift (2 AP): move every warrior on one hex one step in the same direction (if legal).',
        'Raid (1 AP): once per turn, +1 Glory while standing on your wild hex.',
      ],
      start: { warriors: 4, structures: 0 },
    },
    {
      id: 'phoenix',
      name: 'Phoenix',
      icon: '🔥',
      color: '#e67e22',
      tagline: 'Fall to ash and rise again; the map remembers every flame.',
      scoring: 'Win at 18 Glory. +1 Glory for every 2 Ash markers you have on the map (round down).',
      turn: 'Age ashes · 4 action points · Rebirth check · End.',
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
      scoring: 'Win at 17 Glory. +3 Glory for each mountain summit hex you alone occupy at scoring.',
      turn: 'Refresh talons · 4 action points · Summit score · End.',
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
      scoring: 'Win at 19 Glory. +1 Glory per water hex with your Tentacle ring (coastal + marked).',
      turn: 'Spread tentacle markers · 4 action points · Flood · End.',
      actions: ['march', 'muster', 'build_pool', 'tentacle', 'undertow'],
      unique: [
        'Warriors may enter water only along marked Tentacle chains from your Pool.',
        'Tentacle (1 AP): mark adjacent water from Pool or tentacle.',
        'Undertow (2 AP): pull enemy warrior on coastal hex into water (remove if no tentacle).',
      ],
      start: { warriors: 2, structures: 1 },
    },
    {
      id: 'fairy',
      name: 'Fairy',
      icon: '🧚',
      color: '#e056fd',
      tagline: 'Glamour the field and steal momentum from giants.',
      scoring: 'Win at 16 Glory. +1 Glory per plains meadow hex with a Sparkle marker you placed.',
      turn: 'Refresh glamour · 4 action points · Sparkle score · End.',
      actions: ['march', 'muster', 'glamour_swap', 'sparkle', 'pixie_lift'],
      unique: [
        'Glamour Swap (2 AP): exchange positions of two warriors on adjacent hexes (any owners).',
        'Sparkle (1 AP): mark a plains hex you own.',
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
      scoring: 'Win at 18 Glory. +2 Glory per Pass you control (mountain hex between two summits).',
      turn: 'Repair bridges · 3 action points + 1 free Smash · End.',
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
      scoring: 'Win at 15 Glory. Spend sets of 3 Riddle tokens for 2 Glory (anytime on your turn).',
      turn: 'Prophesy peek · 4 action points · Exchange riddles · End.',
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

  const SHARED_RULES = [
    {
      title: 'Who plays',
      body: 'Two to four players. Each player picks a different mythical people for the whole match. Pass the device when it is the next player’s turn, or pit yourself against up to three computer rivals. Every match gets its own link (?local=…) so you can bookmark it or resume from Your games.',
    },
    {
      title: 'The wild map',
      body: 'Everyone shares one big valley map with five terrain types (each has its own icon): plains, forest, mountain, water, and wild (ruined bogs). Water is impassable except for the Kraken along tentacles. Mountain and wild cost +1 AP to enter or muster on. Each tile holds at most one warrior or one structure.',
    },
    {
      title: 'Your long turn',
      body: 'Each turn has three steps on the turn ladder under the map: Omen (your people’s powers refresh at the start — you also draw one Vale card), Deeds (spend action points — costs in parentheses on the buttons), Ledger (press Close turn to tally Glory and pass the vale). Basics: Muster (1+ AP) on an empty owned hex next to your warriors; March (1+ AP) one hex — fight if you enter an enemy; Build (2 AP) your structure on the right terrain. Water cannot be marched onto.',
    },
    {
      title: 'Materials & builds',
      body: 'Besides action points, everyone uses the same pool of Materials (meter strip). You gain +1 Material each Omen. Building a structure costs 2 AP plus 2 Materials. Many Vale and Wayfarer cards spend Materials instead of—or in addition to—AP.',
    },
    {
      title: 'Vale & Wayfarer cards',
      body: 'Your faction Vale deck plus a shared Wayfarer deck any player can use. Each Omen, draw one of each (max 5 cards in hand). Tap a card, pay its costs, and target highlighted hexes. Illustrated art only—no symbol placeholders.',
    },
    {
      title: 'Warrior borders',
      body: 'After you march or muster, empty hexes next to your warriors become yours automatically when those hexes are not adjacent to any rival warriors. Wayfarer Waystone can push the border one more step.',
    },
    {
      title: 'Fighting & owning land',
      body: 'Moving onto an enemy warrior starts a battle (both sides roll, higher wins; ties favor the defender). Winning removes the loser’s warrior. Owned tiles show that player’s color on the border, a light tint, and their icon in the corner; neutral hexes have a dashed outline. You must own a hex to muster there and for many scoring powers.',
    },
    {
      title: 'Glory & victory',
      body: 'Each people has its own Glory goal and its own ways to earn points during the match. Track Glory on the standings strip. First player to reach their people’s goal wins the vale.',
    },
  ];

  root.MythvaleFactions = { FACTIONS, byId, SHARED_RULES };
}(typeof globalThis !== 'undefined' ? globalThis : window));