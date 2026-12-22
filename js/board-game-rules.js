// Shared rules page for board games (URL: /board-game-rules?game=… or /{game}/rules redirect).
(() => {
  'use strict';
  const U = window.AhrensGameUrls;
  const app = document.querySelector('#app');
  if (!app || !U) return;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const params = new URLSearchParams(location.search);
  let gameId = params.get('game');
  if (!gameId) gameId = U.gameIdFromPath(location.pathname);

  const g = gameId ? U.get(gameId) : null;
  if (!g) {
    app.innerHTML = `<div class="setup gh"><div class="setup-card gh-card panel"><h2>Rules</h2><p>Pick a game from the <a href="/">lobby</a>.</p></div></div>`;
    return;
  }
  if (g.rulesInApp && g.rules) {
    location.replace(`${g.rules}${location.search}`);
    return;
  }

  const sections = (g.rulesSections || []).map((s) => `<section class="mv-rules-section"><h4>${esc(s.title)}</h4><p>${esc(s.body)}</p></section>`).join('');
  const fullShare = (() => {
    try { return new URL(g.rules, location.origin).href; } catch { return g.rules; }
  })();

  const tabs = window.GameRulesNav ? window.GameRulesNav.tabs(gameId, 'rules') : '';

  app.innerHTML = `<header class="topbar">
    <div class="brand">
      <img src="/img/board-games-favicon-96.png?v=10" alt="" class="brand-logo" width="46" height="46">
      <div><h1 class="display">${esc(g.title)}</h1><small>Rules reference</small></div>
    </div>
    <div class="top-mid"><div class="top-chips"><span class="chip">General rules</span></div></div>
    <div class="top-actions">
      ${tabs}
      <a class="btn ghost sm" href="/">Lobby</a>
    </div>
  </header>
  <div class="mv-app mv-rules-page">
    <div class="panel mv-rules-doc gh-card">
      <h2 class="display">How to play ${esc(g.title)}</h2>
      <p class="mv-rules-share">Rules URL: <code>${esc(fullShare)}</code></p>
      ${sections || '<p>Full rules are in the game — use Play to start a match.</p>'}
      <div class="mv-actions" style="margin-top:1rem">
        <a class="btn big" href="${esc(g.play)}?home">▶ Play ${esc(g.title)}</a>
      </div>
    </div>
  </div>`;
})();