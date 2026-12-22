// Per-game Rules / Play URLs and top-bar tab links.
(() => {
  'use strict';

  const GAMES = {
    mythvale: { rules: '/mythvale/rules', play: '/mythvale', title: 'Mythvale' },
    varsity: { rules: '/varsity/rules', play: '/varsity', title: 'Varsity Cup' },
    whiteout: { rules: '/whiteout/rules', play: '/whiteout.html', title: 'Whiteout Station' },
    dino: { rules: '/dino-board-game/rules', play: '/dino-board-game.html', title: 'Dino Dynasty' },
    hearthhold: { rules: '/oakhaven/rules', play: '/oakhaven.html', title: 'Oakhaven' },
    atlantis: { rules: '/atlantis/rules', play: '/atlantis.html', title: 'Atlantis Expedition' },
    cauldron: { rules: '/cauldron/rules', play: '/cauldron.html', title: 'Cauldron Lane' },
    heroes: { rules: '/heroes/rules', play: '/heroes.html', title: 'Hero League' },
    masquerade: { rules: '/masquerade/rules', play: '/masquerade.html', title: 'The Masquerade Court' },
  };

  function gamePaths(gameId) {
    return GAMES[gameId] || null;
  }

  function normalizePath(path) {
    return String(path || '').replace(/\/$/, '') || '/';
  }

  function isRulesPath(gameId) {
    const g = GAMES[gameId];
    if (!g) return false;
    const path = normalizePath(location.pathname);
    if (path === normalizePath(g.rules)) return true;
    const q = new URLSearchParams(location.search);
    return q.get('rules') === '1' || (q.has('rules') && q.get('rules') !== '0');
  }

  function tabs(gameId, active) {
    const g = GAMES[gameId];
    if (!g) return '';
    const playOn = active === 'play' ? ' on' : '';
    const rulesOn = active === 'rules' ? ' on' : '';
    return `<nav class="top-tabs" aria-label="${g.title} sections">
      <a class="btn ghost sm top-tab${playOn}" href="${g.play}" ${active === 'play' ? 'aria-current="page"' : ''}>▶<span class="bt"> Play</span></a>
      <a class="btn ghost sm top-tab${rulesOn}" href="${g.rules}" ${active === 'rules' ? 'aria-current="page"' : ''}>📖<span class="bt"> Rules</span></a>
    </nav>`;
  }

  function shareUrl(gameId) {
    const g = GAMES[gameId];
    if (!g) return '';
    try {
      return new URL(g.rules, location.origin).href;
    } catch {
      return g.rules;
    }
  }

  window.GameRulesNav = { GAMES, gamePaths, isRulesPath, tabs, shareUrl };
})();