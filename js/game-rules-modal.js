// In-game rules pop-up (no separate rules tab). Games register rich rulebooks; registry fills summaries.
(() => {
  'use strict';

  const handlers = new Map();
  let openEl = null;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);

  const U = () => window.AhrensGameUrls;

  function close() {
    if (!openEl) return;
    openEl.remove();
    openEl = null;
    document.body.classList.remove('agr-rules-open');
  }

  function sectionsHtml(sections) {
    return (sections || []).map((s) =>
      `<section class="mv-rules-section"><h4>${esc(s.title)}</h4><p>${esc(s.body)}</p></section>`).join('');
  }

  function openPanel({ gameId, title, bodyHtml, footHtml }) {
    close();
    const g = gameId ? U()?.get(gameId) : null;
    const share = gameId && window.GameRulesNav ? window.GameRulesNav.shareUrl(gameId) : '';
    const play = g?.play || '';
    const wrap = document.createElement('div');
    wrap.className = 'agr-rules-overlay mv-modal-overlay';
    wrap.setAttribute('role', 'presentation');
    wrap.innerHTML = `<div class="agr-rules-modal panel mv-modal" role="dialog" aria-modal="true" aria-labelledby="agr-rules-title">
      <header class="mv-modal-head agr-rules-head">
        <h2 id="agr-rules-title" class="display">${esc(title || (g ? `How to play ${g.title}` : 'Rules'))}</h2>
        <button type="button" class="btn sm ghost" data-agr-rules-close>Close</button>
      </header>
      <div class="agr-rules-scroll mv-modal-body mv-modal-body-one">${bodyHtml || ''}</div>
      ${footHtml != null ? `<footer class="agr-rules-foot">${footHtml}</footer>` : (play ? `<footer class="agr-rules-foot"><a class="btn big" href="${esc(play)}?home">▶ Play</a></footer>` : '')}
      ${share ? `<p class="agr-rules-share hint">Bookmarkable rules link: <code>${esc(share)}</code></p>` : ''}
    </div>`;
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-agr-rules-close]')) close();
    });
    document.body.appendChild(wrap);
    openEl = wrap;
    document.body.classList.add('agr-rules-open');
    wrap.querySelector('[data-agr-rules-close]')?.focus();
  }

  function openRegistry(gameId) {
    const g = U()?.get(gameId);
    if (!g) return false;
    openPanel({
      gameId,
      title: `How to play ${g.title}`,
      bodyHtml: sectionsHtml(g.rulesSections) || '<p>Full rules are in the game — use Play to start a match.</p>',
    });
    return true;
  }

  function open(gameId) {
    if (!gameId) return false;
    const fn = handlers.get(gameId);
    if (fn) {
      fn();
      return true;
    }
    return openRegistry(gameId);
  }

  function register(gameId, opener) {
    if (gameId && typeof opener === 'function') handlers.set(gameId, opener);
  }

  function stripRulesQuery() {
    const params = new URLSearchParams(location.search);
    if (params.get('rules') !== '1') return null;
    const gameId = U()?.gameIdFromPath(location.pathname);
    params.delete('rules');
    const rest = params.toString();
    const url = location.pathname + (rest ? `?${rest}` : '') + location.hash;
    try { history.replaceState(null, '', url); } catch { /* ignore */ }
    return gameId;
  }

  function maybeOpenFromQuery() {
    const gameId = stripRulesQuery();
    if (!gameId) return false;
    setTimeout(() => open(gameId), 0);
    return true;
  }

  function onDocClick(e) {
    const btn = e.target.closest('[data-game-rules-open]');
    if (!btn) return;
    e.preventDefault();
    open(btn.getAttribute('data-game-rules-open') || btn.dataset.gameId || '');
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openEl) close();
  });
  document.addEventListener('click', onDocClick);

  window.AhrensGameRules = {
    register,
    open,
    openPanel,
    close,
    maybeOpenFromQuery,
    stripRulesQuery,
  };
})();