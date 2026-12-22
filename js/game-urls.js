// Canonical play + rules URLs for Ahrens board games (single source of truth).
(() => {
  'use strict';

  /** @type {Record<string, { id: string, title: string, play: string, rules: string, rulesInApp?: boolean, rulesSections?: { title: string, body: string }[] }>} */
  const REGISTRY = {
    dino: {
      id: 'dino',
      title: 'Dino Dynasty',
      play: '/dino',
      rules: '/dino/rules',
      rulesSections: [
        { title: 'Goal', body: 'Build the strongest dinosaur park across generations — breed species, balance enclosures, and outscore rivals.' },
        { title: 'Players', body: '1–2 players (you vs a computer rival or hotseat).' },
        { title: 'Flow', body: 'Seasons of actions: grow your park, research, breed, and compete on exhibit quality and visitor appeal.' },
      ],
    },
    hearthhold: {
      id: 'hearthhold',
      title: 'Oakhaven',
      play: '/oakhaven',
      rules: '/oakhaven/rules',
      rulesSections: [
        { title: 'Goal', body: 'Grow a medieval village through the seasons while a dragon threatens the realm — earn glory and survive.' },
        { title: 'Players', body: '1–2 players.' },
        { title: 'Flow', body: 'Draft cards each round, build structures, manage resources, and face the dragon on a shared timeline.' },
      ],
    },
    atlantis: {
      id: 'atlantis',
      title: 'Atlantis Expedition',
      play: '/atlantis',
      rules: '/atlantis/rules',
      rulesSections: [
        { title: 'Goal', body: 'Dive for relics before the rising tide buries the city — most recovered treasure wins.' },
        { title: 'Players', body: '1–2 players.' },
        { title: 'Flow', body: 'Each tide reveals new map tiles; move divers, manage air, and grab loot before waters close in.' },
      ],
    },
    cauldron: {
      id: 'cauldron',
      title: 'Cauldron Lane',
      play: '/cauldron',
      rules: '/cauldron/rules',
      rulesSections: [
        { title: 'Goal', body: 'Run potion shops on a shared lane — fulfill orders and earn the most coins over the month.' },
        { title: 'Players', body: '1–4 players.' },
        { title: 'Flow', body: 'Daily turns: gather ingredients, brew recipes, serve customers, and upgrade your shop.' },
      ],
    },
    heroes: {
      id: 'heroes',
      title: 'Hero League',
      play: '/heroes',
      rules: '/heroes/rules',
      rulesSections: [
        { title: 'Goal', body: 'Recruit heroes and villains, claim city blocks, and score the most fame in the plaza.' },
        { title: 'Players', body: '1–4 players.' },
        { title: 'Flow', body: 'Card-driven turns with battles, territory control, and league objectives across multiple rounds.' },
      ],
    },
    masquerade: {
      id: 'masquerade',
      title: 'The Masquerade Court',
      play: '/masquerade',
      rules: '/masquerade/rules',
      rulesSections: [
        { title: 'Goal', body: 'Win favor at the Venetian ball — deduce identities, complete schemes, and reach seven favor first.' },
        { title: 'Players', body: '1–4 players.' },
        { title: 'Flow', body: 'Masked roles, secret goals, and social deduction mixed with set collection and court intrigue.' },
      ],
    },
    whiteout: {
      id: 'whiteout',
      title: 'Whiteout Station',
      play: '/whiteout',
      rules: '/whiteout/rules',
      rulesSections: [
        { title: 'Goal', body: 'Co-op: repair the radio, verify samples, and call the rescue plane before the final whiteout.' },
        { title: 'Players', body: '1–4 players vs the storm.' },
        { title: 'Secrets', body: 'Each player has private clues; you may share only one signal per round.' },
      ],
    },
    mythvale: {
      id: 'mythvale',
      title: 'Mythvale',
      play: '/mythvale',
      rules: '/mythvale/rules',
      rulesInApp: true,
    },
    varsity: {
      id: 'varsity',
      title: 'Varsity Cup',
      play: '/varsity',
      rules: '/varsity/rules',
      rulesInApp: true,
    },
  };

  function get(gameId) {
    return REGISTRY[gameId] || null;
  }

  function play(gameId) {
    const g = get(gameId);
    return g ? g.play : null;
  }

  function rules(gameId) {
    const g = get(gameId);
    return g ? g.rules : null;
  }

  function playHome(gameId) {
    const p = play(gameId);
    return p ? `${p}?home` : null;
  }

  function gameIdFromPath(pathname) {
    const path = String(pathname || '').replace(/\/$/, '') || '/';
    for (const g of Object.values(REGISTRY)) {
      if (path === g.play || path === `${g.play}/`) return g.id;
      if (path === g.rules) return g.id;
    }
    if (path.endsWith('/rules')) {
      const base = path.slice(0, -'/rules'.length);
      for (const g of Object.values(REGISTRY)) {
        if (g.play === base) return g.id;
      }
    }
    return null;
  }

  window.AhrensGameUrls = {
    REGISTRY,
    get,
    play,
    rules,
    playHome,
    gameIdFromPath,
  };
})();