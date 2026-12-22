// Per-game Rules / Play tabs (uses AhrensGameUrls).
(() => {
  'use strict';

  const U = () => window.AhrensGameUrls;

  function gamePaths(gameId) {
    const reg = U()?.get(gameId);
    if (!reg) return null;
    return { rules: reg.rules, play: reg.play, title: reg.title };
  }

  function normalizePath(path) {
    return String(path || '').replace(/\/$/, '') || '/';
  }

  function isRulesPath(gameId) {
    const g = gamePaths(gameId);
    if (!g) return false;
    const path = normalizePath(location.pathname);
    if (path === normalizePath(g.rules)) return true;
    const q = new URLSearchParams(location.search);
    if (q.get('rules') === '1' || (q.has('rules') && q.get('rules') !== '0')) {
      const reg = U()?.get(gameId);
      return !!reg?.rulesInApp;
    }
    return false;
  }

  function tabs(gameId, active) {
    const g = gamePaths(gameId);
    if (!g) return '';
    const playOn = active === 'play' ? ' on' : '';
    const rulesOn = active === 'rules' ? ' on' : '';
    return `<nav class="top-tabs" aria-label="${g.title} sections">
      <a class="btn ghost sm top-tab${playOn}" href="${g.play}" ${active === 'play' ? 'aria-current="page"' : ''}>▶<span class="bt"> Play</span></a>
      <a class="btn ghost sm top-tab${rulesOn}" href="${g.rules}" ${active === 'rules' ? 'aria-current="page"' : ''}>📖<span class="bt"> Rules</span></a>
    </nav>`;
  }

  function shareUrl(gameId) {
    const g = gamePaths(gameId);
    if (!g) return '';
    try {
      return new URL(g.rules, location.origin).href;
    } catch {
      return g.rules;
    }
  }

  window.GameRulesNav = {
    get GAMES() {
      const reg = U()?.REGISTRY || {};
      const out = {};
      Object.keys(reg).forEach((k) => {
        const r = reg[k];
        out[k] = { rules: r.rules, play: r.play, title: r.title };
      });
      return out;
    },
    gamePaths,
    isRulesPath,
    tabs,
    shareUrl,
  };
})();