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

  const FACTIONS = [
    {
      id: 'dragon',
      name: 'Dragon',
      icon: '🐉',
      color: '#c0392b',
      tagline: 'Hoard gems on peaks and scorch rival works.',
      scoring: `Reach ${GLORY_GOALS.dragon} Glory. End turn: bank hoard gems. Now: +2 scorch rival works on mountains (Flame Sweep or assault); +2 seize summits; +1 break shielded works.`,
      turn: 'Each Hoard gains 1 gem at dawn · Spend 5 AP raiding the map · End turn banks hoard gems and scores your Ledger.',
      actions: ['march', 'muster', 'build_hoard', 'flame_sweep', 'peak_flight', 'gather_gold'],
      unique: [
        'Build Hoard only on mountain hexes you own.',
        'Flame Sweep (1 AP): scorch every structure on hexes adjacent to your warrior (+Glory per rival work).',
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
      scoring: `Reach ${GLORY_GOALS.unicorn} Glory. End turn: +1 per blessed forest you still own. Now: +1 each time you win a battle as defender.`,
      turn: 'Draw at dawn · Spend 5 AP painting and blessing forest · End turn tallies blessed woods (rivals contest your border).',
      actions: ['march', 'muster', 'bless_grove', 'gleam_rush', 'build_sanctum'],
      unique: [
        'Gleam Rush (2 AP): move one warrior up to 2 forest hexes (no battle mid-path).',
        'Bless Forest (3 AP): place Blessing on a forest hex you own (scores on Ledger if you still own it).',
        'Crown Herald (2 AP + 1 Wood + 1 Gold): power piece on blessed forest — no Glory for crowning (rivals want it dead).',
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
      scoring: `Reach ${GLORY_GOALS.elf} Glory. End turn: +1 per Outpost on the map. Now: +2 seize summits in battle.`,
      turn: 'Free Arrow at dawn · Spend 5 AP on shots and outposts · End turn pays for each outpost you still hold.',
      actions: ['march', 'muster', 'build_outpost', 'arrow_shot', 'fade_back'],
      unique: [
        'Arrow Shot (1 AP): from a warrior adjacent to your Outpost, remove an enemy warrior 2 hexes away.',
        'Outposts in forest; warriors adjacent to your outpost may march into forest for 0 extra cost.',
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
      scoring: `Reach ${GLORY_GOALS.goblin} Glory. End turn: +1 Ledger Glory per 5 warriors on the map (warriors and Heralds). Raid scavenges Wood and snatches border hexes — no Glory.`,
      turn: 'Each Warren spawns on an adjacent land hex at dawn · Spend 5 AP mustering and raiding · End turn pays +1 per 5 warriors you field.',
      actions: ['march', 'muster', 'build_warren', 'mob_shift', 'raid'],
      unique: [
        'Warren on wild hexes: at dawn, each warren places one warrior on an adjacent empty land hex (not water). If no neighbor is free, that warren does not spawn.',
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

  const SHARED_RULES = [
    {
      title: 'Who plays',
      body: 'Two to four players; each picks a different mythical people for the whole match. Play on one device (pass when your turn ends), solo vs up to three computer rivals, or online (invite rivals from the lobby — quick turns use a 2‑minute clock, long turns have no timer; empty seats can be filled by computer peoples). Offline matches use a ?local=… link you can bookmark or reopen from Your games; online matches stay on the shared game link.',
    },
    {
      title: 'Words you’ll see',
      body: 'Hex / tile: one space on the map. Owned territory: solid border in that player’s color (yours is thicker). Neutral hex: dashed border. Warrior or Herald: your mover (one piece per hex). Structure: your people’s building (Hoard, Warren, etc.). Vale card: your people’s deck; Wayfarer card: shared deck any player can draw. Adjacent: any of the six neighboring hexes. Action points (AP): spent in the Deeds phase on marches, musters, gathers, builds, powers, and cards.',
    },
    {
      title: 'The wild map',
      body: 'Five terrain types (each has its own icon): plains, forest, mountain, water, and wild (ruined bogs). Each tile holds at most one warrior or one structure. Water cannot be marched onto or mustered on, except the Kraken people may step along hexes marked with tentacles (including water with tentacles).',
    },
    {
      title: 'Action points each turn',
      body: 'Everyone refreshes 5 AP at the start of Deeds. Griffin warriors standing on a mountain summit at dawn gain +1 AP that turn. Card effects and some powers can add more AP during the turn.',
    },
    {
      title: 'March costs (why 1+ AP)',
      body: 'March spends AP to move one warrior one hex into an empty legal hex. Base cost is 1 AP, plus 1 more AP when the destination is mountain or wild (2 AP total). Goblins ignore the wild surcharge on march, muster, and most moves. Water is impassable except Kraken tentacles. Fighting is separate: use Battle (1 AP) from a hex adjacent to an enemy warrior or structure.',
    },
    {
      title: 'Muster costs (why 2+ AP)',
      body: 'Muster recruits a warrior on an empty hex you already own, next to your warrior, Herald, or structure (not water). Base cost is 2 AP — marching the front line is cheaper than raising troops. +1 AP more on mountain or wild hexes (3 AP total; Goblins ignore wild). New warriors immediately claim safe empty neighbors — hexes with no rival warriors or structures touching them. Further border growth follows the warrior-border rules below.',
    },
    {
      title: 'Return to the field',
      body: 'At the start of your turn, after Omen powers (such as Goblin Warren spawns), if you have no warriors or Heralds on the map you must place one warrior for free before Deeds. Pick any empty hex you own, any neutral land hex, or any empty hex next to your structure (Kraken may use tentacle water). Then your 5 AP Deeds phase begins as usual.',
    },
    {
      title: 'Your long turn',
      body: 'Every turn has three beats. Omen (dawn): your people’s refresh powers run, you draw one Vale card and one Wayfarer card, and you receive no free Wood/Stone/Gold. Deeds: you spend your 5 action points (plus any bonuses) on marches, musters, gathers, builds, powers, battles, and cards; some results award Glory immediately (battle trophies, a few powers). End turn: you bank Ledger Glory from the board you still hold, then play passes. Structures cost AP plus specific materials; the Build button shows the exact price. A banner flashes whose turn it is; computer rivals act in visible steps.',
    },
    {
      title: 'Omen — dawn powers (by people)',
      body: 'Dragon: each Hoard you own gains 1 gem (gems bank into Glory when you end turn). Goblin: each Warren spawns one warrior on an adjacent empty land hex (not water). If no neighbor is free, that warren does not place a warrior at all. Warren spawns run before your free Return placement if you had zero warriors. Griffin: each warrior standing on a summit at dawn gains +1 AP that turn. Kraken: tentacles may spread to a neighboring water hex (random). Sphinx: sometimes +1 supply. Troll: Free Smash is charged. Elf: one free Arrow Shot is ready. Everyone else: powers refresh and you draw cards. Phoenix and others without a listed gift still draw both cards at Omen.',
    },
    {
      title: 'Ledger — what pays at end turn',
      body: 'Ledger Glory is read from the live map (never from how much Wood/Stone/Gold you stockpile). Dragon: bank all gems on your Hoards, then tally. Unicorn: +1 per blessed forest hex you own. Elf: +1 per Outpost structure. Goblin: +1 per every 5 warriors and Heralds you have on the map (12 warriors = +2 Ledger). Phoenix: +1 per pair of fallen-Ash markers left by your warriors (card Ash does not count). Griffin: +2 per summit hex you occupy with a piece. Kraken: +1 per water hex that has your tentacle marker and your paint. Fairy: +1 per 8 hexes you own. Troll: +2 per mountain pass in your territory. Sphinx: +1 per Obelisk. Instant Glory from battles and special deeds is separate and can push you to 25 before Ledger runs.',
    },
    {
      title: 'Goblins — Warrens, Mob Shift, and Raid',
      body: 'Warrens are structures on wild hexes you own. At the start of your turn, each Warren places one warrior on one neighboring empty hex that is not water (first open neighbor in map order if several qualify). If every neighbor is blocked or water, that Warren spawns nothing. Mob Shift (2 AP): choose a hex where you have warriors; each warrior there moves one step in the direction you pick, following normal march rules (Goblins ignore wild surcharges). Battles can trigger mid-shift. Raid (1 AP, once per Deeds phase): your warrior must stand on a wild hex you own. You gain +1 Wood immediately. You also claim one neighboring empty land hex that is “safe” — no rival warrior or structure touches that empty hex — which expands your paint like a normal border grab. Raid never awards Glory. Goblins chop wild hexes for +1 bonus Wood and ignore the extra AP cost other peoples pay to enter wild terrain.',
    },
    {
      title: 'Playing on the map',
      body: 'Pick March, Battle, Muster, Build, or a people power above the map — the tool stays selected until you choose another or play a card. Highlights show legal targets: yellow dashed rings for marches and battles, purple for muster/gather/special hex actions. Chop, Quarry, and Prospect cost 1 AP each: tap the button, then a purple hex where your warrior stands (each hex pays at most once per turn). Goblin Raid highlights wild hexes you own with your warrior on them. Cards list AP and material costs; tap a card, pay, then use the prompts for targets.',
    },
    {
      title: 'Battles & instant Glory',
      body: 'Battle costs 1 AP from a hex adjacent to the target. Winning fights can award Glory immediately (before End turn) for dramatic outcomes: examples include seizing a summit (+2), plundering or scorching a Hoard (+2), breaking a shielded structure (+1), Unicorn defensive stands (+1), Dragon Flame Sweep burns, Troll smashes on passes/summits, Kraken drownings, and Sphinx riddle cash-ins. Routine marches and musters do not grant Glory. Defender wins ties in warrior clashes.',
    },
    {
      title: 'Gathering Wood, Stone, and Gold',
      body: 'During Deeds, gathering costs 1 AP and you choose the hex: your warrior must stand there (Heralds and structures do not gather). Each hex yields at most once per turn — after you chop, quarry, or prospect it, that hex is done until your next turn. Wood: forest you own (Goblins may chop wild). Stone: mountain you own. Gold: prospect on Sparkle meadows, coastal shores, mountain passes, summits, Phoenix ash, or on a mountain beside a Dragon Hoard (bonuses vary by people). March onto the terrain; structures alone do not qualify.',
    },
    {
      title: 'Wood, Stone, and Gold (spending)',
      body: 'All players use Wood, Stone, and Gold (icon meters at the top of play). Builds and many cards cost specific types shown with the same icons on each card. Stock fuels builds and cards only — how much you hold never adds Ledger Glory (no bonuses for “15+ Wood” or similar). Glory comes from the map you create at end turn and from bold deeds in battle.',
    },
    {
      title: 'Vale & Wayfarer cards',
      body: 'Each people has six Vale cards in their deck (sixty Vale cards across all peoples). Everyone shares one Wayfarer deck of twenty cards. Max 5 cards in hand. At Omen you draw one of each. Played cards go to that deck’s discard pile; when a deck is empty, its discard shuffles into a new deck.',
    },
    {
      title: 'Warrior borders',
      body: 'Any hex with your warrior, herald, or structure is always yours. Each warrior, herald, or structure also nominates empty hexes directly beside it — one step only, not through a chain of empties — but only when no rival warrior or structure touches that empty hex. If only one people qualifies for an empty hex, it is yours. If two opposing players both qualify for the same empty hex, it is claimed by neither (neutral dashed border) until only one side reaches it. March and muster refresh these borders right away. Each claimed hex shows a full colored ring. Waystone and Border Mark can claim one extra safe neighbor when played.',
    },
    {
      title: 'Fighting',
      body: 'Battle (1 AP): your warrior must stand next to the target hex. Warrior clashes: each side rolls a d6; +1 per friendly warrior or Herald on any of the six hexes around either fighting tile (the two fighters themselves do not count); mountains still +1 to the defender; forest still helps Elves; higher total wins (defender wins ties). Assaulting a structure: you roll d6 + adjacent supporter warriors and must meet or beat 2 (structure base) plus defender warriors adjacent to that structure plus its shield bonuses from cards and Bulwark. If you win, choose to advance onto the hex or stay. Phoenix warriors leave Ash when removed.',
    },
    {
      title: 'Glory & victory',
      body: 'Every people races to 25 Glory (same goal for all). End turn Ledger pays for the board you create (blessings, outposts, wild camps, hoard gems, and so on) without waiting on rivals to cooperate. Instant Glory still rewards fight payoffs — summits seized, hoards plundered, Unicorn defensive stands, and similar. Track progress on the standings strip. First player to 25 wins; the game then shows a scorecard reveal (skippable).',
    },
  ];

  root.MythvaleFactions = { FACTIONS, byId, SHARED_RULES, GLORY_WIN, GLORY_GOALS };
}(typeof globalThis !== 'undefined' ? globalThis : window));