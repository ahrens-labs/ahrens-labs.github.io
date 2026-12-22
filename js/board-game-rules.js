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
  const q = new URLSearchParams(location.search);
  q.set('rules', '1');
  const rest = q.toString();
  location.replace(`${g.play}?${rest}`);
})();