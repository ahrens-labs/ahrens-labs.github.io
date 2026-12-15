// Centered confirm dialog for Ahrens Games (no native confirm()).
(function () {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function root() {
    let el = document.getElementById('games-confirm-root');
    if (!el) {
      el = document.createElement('div');
      el.id = 'games-confirm-root';
      document.body.appendChild(el);
    }
    return el;
  }

  /** @returns {Promise<boolean>} */
  function ask(opts) {
    const o = opts || {};
    const title = o.title || 'Are you sure?';
    const message = o.message || '';
    const okLabel = o.okLabel || 'OK';
    const cancelLabel = o.cancelLabel || 'Cancel';
    const mount = root();
    return new Promise((resolve) => {
      mount.innerHTML = `<div class="gc-back" role="presentation"><div class="gc-modal" role="dialog" aria-modal="true" aria-labelledby="gc-title">
        <h2 class="display" id="gc-title">${esc(title)}</h2>
        ${message ? `<p class="gc-msg">${esc(message)}</p>` : ''}
        <div class="gc-actions">
          <button type="button" class="btn ghost sm" data-gc="no">${esc(cancelLabel)}</button>
          <button type="button" class="btn sm" data-gc="yes">${esc(okLabel)}</button>
        </div>
      </div></div>`;
      const back = mount.firstElementChild;
      const finish = (yes) => {
        mount.innerHTML = '';
        document.removeEventListener('keydown', onKey);
        resolve(!!yes);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') finish(false);
      };
      document.addEventListener('keydown', onKey);
      back.querySelector('[data-gc="no"]').addEventListener('click', () => finish(false));
      back.querySelector('[data-gc="yes"]').addEventListener('click', () => finish(true));
      back.addEventListener('click', (e) => {
        if (e.target === back) finish(false);
      });
      back.querySelector('[data-gc="yes"]').focus();
    });
  }

  window.GamesConfirm = { ask };
})();