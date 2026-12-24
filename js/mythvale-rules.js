// Mythvale — full rulebook chapters + detailed people reference (modal / rules link only).
(function (root) {
  'use strict';

  const RULEBOOK = [
    {
      title: 'Goal & ways to play',
      sections: [
        {
          title: 'Goal',
          body: 'Race to 25 Glory before any rival. Glory comes from bold deeds during your turn and from your Ledger when you end turn. First player to 25 wins (scorecard reveal is skippable).',
        },
        {
          title: 'Players & modes',
          body: 'Two to four players; each picks a different mythical people for the whole match. Pass-and-play on one device, solo vs up to three computer rivals, or online (invite from the lobby; quick turns may use a clock). Offline games use a ?local=… link you can bookmark; online games use the shared table link.',
        },
        {
          title: 'What you are doing each game',
          body: 'You claim a shared hex map with warriors and structures, spend action points (AP) to march and fight, gather Wood/Stone/Gold to build, and shape territory so your people’s Ledger pays at end turn. Rivals contest the same borders, summits, and trophies.',
        },
      ],
    },
    {
      title: 'The map & pieces',
      sections: [
        {
          title: 'Terrain',
          body: 'Five terrain types: plains, forest, mountain, water, and wild (ruined bogs). Icons on the map match the legend. Mountain and wild cost +1 AP extra to march or muster onto (Goblins ignore wild surcharges). Water is impassable for most peoples.',
        },
        {
          title: 'Pieces',
          body: 'Each hex holds at most one piece: usually a warrior, or a structure (Hoard, Warren, Outpost, etc.). Warriors are your movers; structures stay put until destroyed. Only Unicorns can crown a Herald (see their detailed entry below).',
        },
        {
          title: 'Territory paint',
          body: 'Any hex with your warrior or structure is always yours (solid border in your color). Warriors and structures also nominate adjacent empty hexes — one step only — when no rival warrior or structure touches that empty hex. If two rivals both qualify, the hex stays neutral (dashed) until only one side can reach it. March and muster refresh borders immediately.',
        },
      ],
    },
    {
      title: 'Your turn (Omen → Deeds → End)',
      sections: [
        {
          title: 'Omen — dawn',
          body: 'Your people’s refresh power runs (gems, Warren spawns, free shots, etc.). You draw one Vale card (your deck) and one Wayfarer card (shared deck). You do not receive free Wood, Stone, or Gold at Omen.',
        },
        {
          title: 'Return to the field',
          body: 'If you have no warriors on the map after Omen, you must place one warrior for free before Deeds: any empty hex you own, any neutral land hex, or any empty hex beside your structure (Kraken may use tentacle water).',
        },
        {
          title: 'Deeds — spend AP',
          body: 'You start Deeds with 5 AP (Griffin summits and cards can add more). Spend AP on march, muster, gather, build, battle, people powers, and cards. Some payoffs award Glory immediately; most income arrives when you end turn.',
        },
        {
          title: 'End turn — Ledger',
          body: 'Tap End turn to tally Ledger Glory from the board you still hold, then pass play. Dragon also banks Hoard gems into Glory at this moment. Stock in your wallet never adds Ledger Glory.',
        },
      ],
    },
    {
      title: 'Core actions',
      sections: [
        {
          title: 'March (from 1 AP)',
          body: 'Select your warrior, then an empty legal hex one step away. Base 1 AP; +1 AP if the destination is mountain or wild. Battle is separate (see Combat).',
        },
        {
          title: 'Muster (from 2 AP)',
          body: 'Recruit on an empty hex you own that touches your warrior or structure (not water). Base 2 AP; +1 AP on mountain or wild (Goblins ignore wild). New warriors claim safe neighboring empties right away.',
        },
        {
          title: 'Build',
          body: 'Each people builds one structure type on an empty owned hex that touches your line. Cost is listed on the Build button (AP plus Wood, Stone, and/or Gold). Terrain rules vary by people (e.g. Hoards only on mountains).',
        },
        {
          title: 'Gather (1 AP each)',
          body: 'Tap Chop, Quarry, or Prospect, then a highlighted hex where your warrior stands (structures cannot gather). Each hex pays at most once per turn. Wood: forest you own (Goblins: wild). Stone: mountain you own. Gold: sparkle meadows, coast, pass, summit, Phoenix ash on your warrior’s hex, or mountain beside a Dragon Hoard.',
        },
        {
          title: 'Playing cards',
          body: 'Max 5 cards in hand. Tap a Vale or Wayfarer card, pay its AP and material costs, discard it, then follow targeting highlights. Vale decks are per people (six cards each); Wayfarers are shared (twenty cards). Empty decks reshuffle from discards.',
        },
      ],
    },
    {
      title: 'Combat',
      sections: [
        {
          title: 'Starting a battle (1 AP)',
          body: 'Your warrior must stand on a hex adjacent to the target. Warrior clash: each side rolls d6, +1 per friendly warrior on any of the six hexes around either fighter (the two fighters themselves do not count). Mountains +1 to defender; Elves +1 in forest. Higher total wins; defender wins ties.',
        },
        {
          title: 'Assaulting structures',
          body: 'Roll d6 plus adjacent friendly warriors. Beat 2 (base) plus defender warriors adjacent to the structure plus shield stacks from Bulwark and cards. If you win, choose to advance onto the hex or hold. Destroying a rival structure awards +1 Glory to whoever removed it (every people). Hoards or mountain works may pay extra trophies (+2 total); cards like Scrap Bomb count too. Phoenix warriors leave Ash when removed.',
        },
        {
          title: 'Instant Glory (examples)',
          body: 'Winning fights and powers can award Glory before End turn: +1 per enemy structure destroyed (assault, Flame Sweep, Scrap Bomb, etc.), summit seized (+2), hoard plundered or scorched (+2 total), Unicorn successful defense (+1), Kraken drowning Undertow (+2), Sphinx cashing five Riddle tokens (+3), Troll smashes on high ground, and similar. Routine marching does not score.',
        },
      ],
    },
    {
      title: 'Glory & Ledger',
      sections: [
        {
          title: 'Two paths to 25',
          body: 'Instant Glory rewards fight trophies and rare deeds mid-turn. Ledger Glory pays for the map you built and still hold when you end turn. Both count toward the same 25 Glory goal.',
        },
        {
          title: 'Ledger by people (end turn)',
          body: 'Dragon: bank each gem on your Hoards (+1 Glory per gem). Unicorn: +2 Glory immediately when you bless a forest; at end turn +1 Ledger while your Herald stands on a blessed forest you own (not per blessed forest). Elf: +N Glory immediately when you build an Outpost (N = how many Outposts you have on the map after that build — 1st → 1, 2nd → 2, …; destroyed Outposts no longer count). Goblin: +1 per every 7 warriors on the map. Phoenix: +1 per pair of fallen-Ash markers from your warriors (not card Ash). Griffin: +2 per summit hex you occupy. Kraken: +1 per water hex with your tentacle and your paint. Fairy: +1 per 8 hexes you own. Troll: +2 per mountain pass in your territory. Sphinx: +1 per Obelisk. See the detailed people section below for powers and timings.',
        },
        {
          title: 'Dawn gifts (Omen)',
          body: 'Dragon: +1 gem per Hoard (cap 6). Goblin: each Warren spawns a goblin on every adjacent empty land hex (not water). Griffin: +1 AP if a warrior stands on a summit. Kraken: tentacles may spread. Troll: Free Smash. Sphinx: sometimes +1 supply. Everyone draws Vale and Wayfarer cards.',
        },
      ],
    },
    {
      title: 'Materials',
      sections: [
        {
          title: 'Wood, Stone, Gold',
          body: 'Shown in the Stock meter during play. Used for builds and many cards only — holding large stockpiles never adds Ledger Glory.',
        },
        {
          title: 'On the map',
          body: 'Use Chop / Quarry / Prospect during Deeds. Plan routes so warriors stand on the right terrain; rivals can block or steal borders while you gather.',
        },
      ],
    },
  ];

  const FACTION_REFERENCE = {
    dragon: {
      opening: 'Raid peaks, bank gems, and burn rival works.',
      structure: 'Hoard — empty mountain hex you own, touching your line. Build: 2 AP + 1 Wood + 1 Stone + 1 Gold.',
      dawn: 'Each Hoard gains 1 gem at Omen (max 6 per Hoard).',
      ledger: 'When you end turn, every gem on your Hoards becomes +1 Glory (gems reset to 0 after banking).',
      instant: '+1 Glory per enemy structure you destroy (any method). Flame Sweep (1 AP): scorch each adjacent rival work (+2 total for hoards or mountain works). Battle: +2 summit seized; hoard or mountain assault trophies still +2 total.',
      powers: [
        'Peak Flight (2 AP): move a warrior from any mountain hex to any other mountain hex.',
        'Flame Sweep (1 AP): see Instant Glory above; targets every adjacent structure.',
      ],
      gather: 'Prospect gold on special sites; quarrying a mountain next to your Hoard can yield extra gold.',
      start: '2 warriors, no structures — first Hoard is a early goal.',
    },
    unicorn: {
      opening: 'Bless forests, crown a Herald, and earn defensive glory.',
      structure: 'Sanctum — forest you own. Build: 2 AP + 2 Wood + 1 Gold. When it is built, bless that forest hex and every adjacent forest hex.',
      dawn: 'Draw Vale and Wayfarer cards (no special resource gift).',
      ledger: '+1 Glory at end turn if your Herald stands on a blessed forest hex you own.',
      instant: '+2 Glory each time you newly bless a forest (Bless Forest, Sanctum, or cards). +1 Glory when you win a battle as defender.',
      powers: [
        'Bless Forest (3 AP): place a Blessing marker on a forest hex you own (Ledger +1 while you keep it).',
        'Gleam Rush (2 AP): move one warrior up to two forest steps without fighting mid-path.',
        'Crown Herald (2 AP + 1 Wood + 1 Gold): upgrade your warrior on blessed forest you own to a Herald — no Glory for crowning.',
      ],
      gather: '+1 extra Wood when chopping forest you own; +1 more on blessed forest.',
      start: '2 warriors.',
    },
    elf: {
      opening: 'Hold the treeline with Outposts and snipe from the woods.',
      structure: 'Outpost — empty forest hex you own. Build: 2 AP + 1 Wood + 1 Stone.',
      dawn: 'Draw Vale and Wayfarer cards.',
      ledger: 'No end-turn pay for Outposts — Glory is only when you build them (see Instant).',
      instant: '+N Glory when you build an Outpost (N = how many Outposts you have on the map after that build — 1st → 1, 2nd → 2, …). +2 Glory when you win a battle that seizes a summit hex.',
      powers: [
        'Arrow Shot (1 AP): warrior adjacent to your Outpost shoots an enemy exactly two hexes away — roll d6, 4+ hits and removes them.',
        'Fade Back (1 AP, once per turn after battle): retreat your surviving warrior one hex.',
        'Forest march: warriors adjacent to your Outpost pay no extra AP to enter forest.',
      ],
      gather: '+1 extra Wood per forest chop.',
      start: '3 warriors.',
    },
    goblin: {
      opening: 'Warrens spill goblins; horde size pays Ledger; raids feed Wood and borders.',
      structure: 'Warren — empty wild or plains hex you own. Build: 2 AP + 2 Wood + 1 Gold. Glory only on wild: +1 immediately, +1 more from your 3rd Warren onward; plains Warrens count on the map but grant no Glory.',
      dawn: 'Each Warren places one warrior on every adjacent empty land hex (not water).',
      ledger: '+1 Glory per 7 warriors on the map at end turn (14 goblins = +2).',
      instant: 'Warren builds on wild pay Glory as above; plains Warrens and raids do not.',
      powers: [
        'Mob Shift (2 AP): pick a hex with your goblins; each warrior there moves one hex in the direction you choose (legal moves; fights can stop the mob).',
        'Raid (1 AP, once per turn): warrior on wild hex you own → +1 Wood, then claim one neighboring empty land hex that is safe (no rival warrior or structure touches it), if any exist.',
      ],
      gather: 'Chop wild hexes for Wood with +1 bonus; ignore wild march and muster surcharges.',
      start: '4 warriors.',
    },
    phoenix: {
      opening: 'Ash remembers your fallen; kindle and pair embers for Ledger.',
      structure: 'Pyre — empty plains or wild hex you own. Build: 1 AP + 1 Wood.',
      dawn: 'Draw cards; Ash from fallen warriors remains on the map.',
      ledger: '+1 Glory per pair of Ash markers left when your warriors were removed (card-placed Ash is for kindling only, not Ledger pairs).',
      instant: 'Prospect on ash hexes for gold; battle removals feed future Ledger.',
      powers: [
        'Kindle (1 AP): on a hex with Ash, if your Pyre is adjacent, place a warrior there (rebirth).',
        'Fallen warriors leave Ash on their hex instead of vanishing.',
      ],
      gather: 'Prospect gold on ash while your warrior stands there.',
      start: '2 warriors and 1 Pyre.',
    },
    griffin: {
      opening: 'Own summits for steady Ledger and strike from the sky.',
      structure: 'Aerie — empty mountain hex you own. Build: 2 AP + 1 Wood + 1 Stone + 1 Gold.',
      dawn: 'Each warrior standing on a summit at Omen gains +1 AP that turn.',
      ledger: '+2 Glory per summit hex you occupy with any of your pieces at end turn.',
      instant: '+2 Glory when you win a battle on a summit (warrior clashes).',
      powers: [
        'Soar (1 AP): move a warrior to any mountain within three hexes, ignoring blockers.',
        'Talon Grab (2 AP): pull an adjacent enemy warrior to the hex behind you (swap if you must).',
      ],
      gather: 'Prospect gold on passes and summits like other peoples.',
      start: '2 warriors.',
    },
    kraken: {
      opening: 'Mark tentacles, drag shore foes to drown, and score the water web.',
      structure: 'Pool — water hex in your network. Build: 2 AP + 1 Wood + 2 Stone.',
      dawn: 'Existing tentacles may spread to a random neighboring water hex.',
      ledger: '+1 Glory per water hex that has your tentacle marker and your territory color at end turn.',
      instant: '+2 Glory when Undertow drowns an enemy in deep water (no tentacle path for them).',
      powers: [
        'Tentacle (1 AP): mark adjacent water from your Pool or from another tentacle.',
        'Undertow (2 AP): drag an enemy warrior on a coastal hex into water; Glory only if they drown.',
        'March only along tentacle chains (including water hexes with tentacles).',
      ],
      gather: 'Standard gold sites on coasts you can reach.',
      start: '2 warriors and 1 Pool.',
    },
    fairy: {
      opening: 'Paint wide realms; Sparkles feed gold, not Ledger.',
      structure: 'Fairies do not place a unique structure — expand with warriors and Sparkles.',
      dawn: 'Draw cards.',
      ledger: '+1 Glory per 8 hexes you own at end turn (owned = your paint color).',
      instant: 'Glamour and swaps do not grant Glory; fights for territory do.',
      powers: [
        'Sparkle (1 AP): mark a plains hex you own (prospect +2 gold there; no Ledger from Sparkles).',
        'Glamour Swap (2 AP): swap two warriors on adjacent hexes (any owners).',
        'Pixie Lift (1 AP): move your warrior to any adjacent hex ignoring enemy warriors (not structures).',
      ],
      gather: 'Sparkled plains give richer gold prospects.',
      start: '3 warriors.',
    },
    troll: {
      opening: 'Toll passes, smash intruders, and bulwark your bridges.',
      structure: 'Bridge — placed on water to link two shores (special link). Build: 2 AP + 2 Wood + 1 Stone.',
      dawn: 'Free Smash is ready (first Smash costs 0 AP).',
      ledger: '+2 Glory per mountain pass hex in your territory at end turn.',
      instant: 'Smash (1 AP): delete adjacent enemy warrior (not on a structure hex). +1 Glory when smashing on summit or pass. Assaulting or burning rival structures: +1 Glory each (+2 total for hoards).',
      powers: [
        'Bulwark (1 AP): +1 shield on your structure (needs extra hits to destroy).',
        'Smash (1 AP, free once per turn): see Instant.',
      ],
      gather: 'Quarry stone on mountains you hold.',
      start: '3 warriors.',
    },
    sphinx: {
      opening: 'Obelisks, riddles from battle, and prophesy for supply.',
      structure: 'Obelisk — empty wild hex you own. Build: 2 AP + 1 Wood + 1 Gold.',
      dawn: '50% chance +1 supply; draw cards.',
      ledger: '+1 Glory per Obelisk at end turn.',
      instant: 'Trade 5 Riddle tokens for +3 Glory anytime in Deeds. +1 Riddle when you remove an enemy warrior in battle. +2 hoard plunder in battle like other peoples.',
      powers: [
        'Prophesy (1 AP): +1 supply and +1 Gold.',
        'Riddle payout: at 5+ tokens, spend them for +3 Glory.',
        'Obelisk adjacency: win a battle on a hex next to your Obelisk to earn +1 Riddle when you win.',
      ],
      gather: 'Standard sites; prophesy supplements gold.',
      start: '2 warriors; begins with 2 supplies in faction state.',
    },
  };

  root.MythvaleRules = { RULEBOOK, FACTION_REFERENCE };
}(typeof globalThis !== 'undefined' ? globalThis : window));