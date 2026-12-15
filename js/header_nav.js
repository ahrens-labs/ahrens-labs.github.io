// Site-wide header navigation — customizable from the account dashboard.
(function () {
  if (typeof window === 'undefined') return;

  const STORAGE_KEY = 'ahrenslabs_headerNav';
  const DEFAULT_NAV_IDS = ['home', 'labs', 'projects', 'chessEngine', 'account'];
  // Header links saved on this device before Projects became a default get it once; saving links again marks them current.
  const VERSION_KEY = 'ahrenslabs_headerNav_v';
  const NAV_VERSION = '2';

  /** @typedef {{ id: string, label: string, href: string, icon?: string, children?: Array<{ id: string, label: string, href: string, icon?: string }> }} NavEntry */

  /** @type {NavEntry[]} */
  const NAV_MENU = [
    { id: 'home', label: 'Home', href: 'index.html' },
    {
      id: 'chessEngine',
      label: 'Chess Engine',
      href: 'chess_engine.html',
      children: [
        { id: 'play', label: 'Play', href: 'chess_engine.html' },
        { id: 'trifangxDetails', label: 'TrifangX details', href: 'trifangx.html' },
        { id: 'seasonTrack', label: 'Season track', href: 'chess-season-track.html' },
        { id: 'leaderboard', label: 'Leaderboard', href: 'chess-leaderboard.html' },
        { id: 'gameHistory', label: 'Game history', href: 'chess_engine/game_history/' },
        { id: 'achievements', label: 'Achievements', href: 'achievements.html' },
        { id: 'chessShop', label: 'Chess shop', href: 'chess-shop.html' },
      ],
    },
    {
      id: 'labs',
      label: 'Labs',
      href: 'labs.html',
      children: [
        { id: 'labsOverview', label: 'All labs', href: 'labs.html' },
        { id: 'codingLab', label: 'Coding Lab', href: 'coding-lab.html' },
        { id: 'roboticsLab', label: 'Robotics Lab', href: 'robotics-lab.html' },
        { id: 'musicLab', label: 'Music Lab', href: 'music-lab.html' },
        { id: 'languageLab', label: 'Language Lab', href: 'language-lab.html' },
        { id: 'writingLab', label: 'Writing Lab', href: 'writing-lab.html' },
      ],
    },
    {
      id: 'projects',
      label: 'Projects',
      href: 'coding-lab.html',
      children: [
        { id: 'ahrensGames', label: 'Ahrens Games', href: 'https://ahrensgames.com/', icon: 'img/board-games-favicon-48.png?v=10' },
        { id: 'dungeonGame', label: 'Dungeon Game', href: 'dungeon_game.html' },
        { id: 'classify', label: 'Classify', href: '/classify', icon: 'img/classify-logo-128.png' },
        { id: 'tether', label: 'Tether', href: 'tether.html', icon: 'img/tether-favicon-48.png' },
        { id: 'link', label: 'Link', href: '/link/dashboard', icon: 'img/link-favicon-48.png' },
        { id: 'digest', label: 'Digest', href: 'digest.html', icon: 'img/digest-favicon-48.png' },
        { id: 'platter', label: 'Platter', href: 'platter.html', icon: 'img/platter-favicon-48.png' },
        { id: 'deck', label: 'Deck', href: 'deck.html', icon: 'img/deck-favicon-48.png' },
        { id: 'kyrachyng', label: 'Kyrachyng', href: 'kyrachyng.html' },
        { id: 'spud', label: 'Spud', href: 'spud.html' },
        { id: 'lotr', label: 'LOTR', href: 'lotr-quiz.html' },
      ],
    },
    { id: 'account', label: 'Account', href: 'account-dashboard.html' },
    { id: 'contact', label: 'Contact', href: 'contact.html' },
  ];

  const NAV_MENU_BY_ID = Object.fromEntries(NAV_MENU.map((entry) => [entry.id, entry]));

  const NAV_CATALOG = [
    { id: 'home', label: 'Home', group: 'Main' },
    { id: 'labs', label: 'Labs', group: 'Main' },
    { id: 'account', label: 'Account', group: 'Main' },
    { id: 'chessEngine', label: 'Chess Engine', group: 'Optional dropdowns' },
    { id: 'projects', label: 'Projects', group: 'Optional dropdowns' },
    { id: 'contact', label: 'Contact', group: 'Optional dropdowns' },
  ];

  const NAV_CATALOG_BY_ID = Object.fromEntries(NAV_CATALOG.map((item) => [item.id, item]));

  /** Maps stored preference ids and menu child ids to a top-level nav group. */
  const ID_TO_TOP_LEVEL = {
    home: 'home',
    account: 'account',
    contact: 'contact',
    labs: 'labs',
    codingLab: 'labs',
    roboticsLab: 'labs',
    musicLab: 'labs',
    languageLab: 'labs',
    writingLab: 'labs',
    chessEngine: 'chessEngine',
    chessShop: 'chessEngine',
    chessLeaderboard: 'chessEngine',
    chessSeasonTrack: 'chessEngine',
    achievements: 'chessEngine',
    trifangx: 'chessEngine',
    projects: 'projects',
    ahrensGames: 'projects',
    dungeonGame: 'projects',
    classify: 'projects',
    tether: 'projects',
    link: 'projects',
    sportsDigest: 'projects',
    platter: 'projects',
    deck: 'projects',
    spud: 'projects',
    lotr: 'projects',
    kyrachyng: 'projects',
  };

  const MENU_CHILD_CATALOG_ID = {
    play: 'chessEngine',
    trifangxDetails: 'trifangx',
    seasonTrack: 'chessSeasonTrack',
    leaderboard: 'chessLeaderboard',
    gameHistory: 'chessEngine',
    achievements: 'achievements',
    chessShop: 'chessShop',
    labsOverview: 'labs',
    codingLab: 'codingLab',
    roboticsLab: 'roboticsLab',
    musicLab: 'musicLab',
    languageLab: 'languageLab',
    writingLab: 'writingLab',
    ahrensGames: 'ahrensGames',
    dungeonGame: 'dungeonGame',
    classify: 'classify',
    tether: 'tether',
    link: 'link',
    digest: 'sportsDigest',
    platter: 'platter',
    deck: 'deck',
    kyrachyng: 'kyrachyng',
    spud: 'spud',
    lotr: 'lotr',
  };

  function normalizeNavIds(raw) {
    if (!Array.isArray(raw)) return DEFAULT_NAV_IDS.slice();
    const seen = new Set();
    const out = [];
    for (const id of raw) {
      if (typeof id !== 'string') continue;
      const top = ID_TO_TOP_LEVEL[id] || id;
      if (!NAV_MENU_BY_ID[top] && !NAV_CATALOG_BY_ID[id]) continue;
      const storeId = NAV_CATALOG_BY_ID[top] ? top : id;
      if (seen.has(storeId)) continue;
      seen.add(storeId);
      out.push(storeId);
    }
    return out.length ? out : DEFAULT_NAV_IDS.slice();
  }

  function catalogSelectionFromNavIds(raw) {
    const selected = new Set();
    for (const id of normalizeNavIds(raw)) {
      const top = ID_TO_TOP_LEVEL[id] || id;
      if (NAV_CATALOG_BY_ID[top]) selected.add(top);
      else if (NAV_CATALOG_BY_ID[id]) selected.add(id);
    }
    return selected;
  }

  function withProjects(ids) {
    if (ids.includes('projects')) return ids;
    const out = ids.slice();
    const at = out.indexOf('labs');
    out.splice(at >= 0 ? at + 1 : Math.min(1, out.length), 0, 'projects');
    return out;
  }

  function getStoredNavIds() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_NAV_IDS.slice();
      const ids = normalizeNavIds(JSON.parse(raw));
      if (localStorage.getItem(VERSION_KEY) === NAV_VERSION) return ids;
      return saveNavIdsToLocal(withProjects(ids));
    } catch {
      return DEFAULT_NAV_IDS.slice();
    }
  }

  function saveNavIdsToLocal(ids) {
    const normalized = normalizeNavIds(ids);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    localStorage.setItem(VERSION_KEY, NAV_VERSION);
    return normalized;
  }

  function getCurrentPageBasename() {
    const part = window.location.pathname.split('/').pop() || '';
    return part.toLowerCase();
  }

  function getCurrentPathLower() {
    return (window.location.pathname || '').toLowerCase();
  }

  function isLinkAppContext() {
    return getCurrentPathLower().startsWith('/link');
  }

  function resolveNavHref(href) {
    const raw = String(href || '');
    if (!isLinkAppContext()) return raw;
    const clean = raw.split('?')[0].split('#')[0];
    if (!clean || clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('/')) {
      return raw;
    }
    const suffix = raw.slice(clean.length);
    return '/' + clean.replace(/^\.\//, '') + suffix;
  }

  function resolveNavIconSrc(icon) {
    const raw = String(icon || '').trim();
    if (!raw) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('/')) return raw;
    if (isLinkAppContext()) return '/' + raw.replace(/^\.\//, '');
    return raw;
  }

  function appendNavLabel(el, entry) {
    const iconSrc = resolveNavIconSrc(entry && entry.icon);
    if (iconSrc) {
      const img = document.createElement('img');
      img.className = 'nav-app-icon' + (entry.iconClass ? ' ' + entry.iconClass : '');
      img.src = iconSrc;
      img.alt = '';
      img.width = 18;
      img.height = 18;
      img.decoding = 'async';
      img.loading = 'lazy';
      el.appendChild(img);
    }
    el.appendChild(document.createTextNode(entry.label || ''));
  }

  function hrefBasename(href) {
    const clean = String(href || '').split('?')[0].split('#')[0];
    const parts = clean.split('/').filter(Boolean);
    return (parts[parts.length - 1] || '').toLowerCase();
  }

  function isNavLinkActive(item, parentId) {
    const current = getCurrentPageBasename();
    const path = getCurrentPathLower();
    const target = String(item.href || '').toLowerCase();

    if (item.id === 'home' || target.endsWith('index.html')) {
      return !current || current === 'index.html';
    }

    if (item.id === 'gameHistory' || target.includes('game_history')) {
      return path.includes('game_history');
    }

    if (item.id === 'kyrachyng') {
      return current.startsWith('kyrachyng');
    }

    if (item.id === 'play' || (parentId === 'chessEngine' && target.endsWith('chess_engine.html'))) {
      return (
        current === 'chess_engine.html' ||
        current === 'trifangx_live.html' ||
        current === 'chess-replay.html'
      );
    }

    if (item.id === 'labsOverview' || (parentId === 'labs' && target.endsWith('labs.html'))) {
      return current === 'labs.html';
    }

    if (item.id === 'account') {
      return (
        current === 'account-dashboard.html' ||
        current === 'account.html' ||
        current === 'delete-account.html' ||
        current === 'reset-password.html'
      );
    }

    if (item.id === 'digest') {
      return current === 'digest.html' || current === 'sports-digest.html';
    }

    if (item.id === 'platter') {
      return current === 'platter.html' || current.startsWith('platter.html');
    }

    if (item.id === 'deck') {
      return path === '/deck' || path === '/deck/' || current === 'deck.html' || current.startsWith('deck.html');
    }

    if (item.id === 'link') {
      return path.includes('/link');
    }

    if (item.id === 'tether') {
      return path === '/tether' || path === '/tether/' || current === 'tether.html';
    }

    if (item.id === 'classify') {
      return (
        path === '/classify' ||
        path === '/classify/' ||
        path.startsWith('/classify/') ||
        current === 'classify.html' ||
        current === 'classify'
      );
    }

    const base = hrefBasename(item.href);
    if (!base) return false;
    return current === base;
  }

  function isNavGroupActive(entry) {
    if (entry.children && entry.children.length) {
      if (entry.children.some((child) => isNavLinkActive(child, entry.id))) return true;
    }
    return isNavLinkActive(entry, entry.id);
  }

  function selectedIdSet(selectedIds) {
    return new Set(normalizeNavIds(selectedIds));
  }

  function isTopLevelSelected(entry, selected) {
    if (selected.has(entry.id)) return true;
    if (!entry.children || !entry.children.length) return false;
    return entry.children.some((child) => {
      const catalogId = MENU_CHILD_CATALOG_ID[child.id] || child.id;
      return selected.has(catalogId) || selected.has(ID_TO_TOP_LEVEL[catalogId] || catalogId);
    });
  }

  function filterChildren(entry, selected) {
    if (!entry.children || !entry.children.length) return [];
    if (selected.has(entry.id)) return entry.children.slice();
    return entry.children.filter((child) => {
      const catalogId = MENU_CHILD_CATALOG_ID[child.id] || child.id;
      return selected.has(catalogId);
    });
  }

  function deriveVisibleEntries(selectedIds) {
    const selected = selectedIdSet(selectedIds);
    const seen = new Set();
    const out = [];

    for (const id of normalizeNavIds(selectedIds)) {
      const topId = ID_TO_TOP_LEVEL[id] || id;
      const entry = NAV_MENU_BY_ID[topId];
      if (!entry || seen.has(entry.id)) continue;
      if (!isTopLevelSelected(entry, selected)) continue;
      seen.add(entry.id);
      out.push(entry);
    }

    if (out.length) return out;
    return DEFAULT_NAV_IDS.map((id) => NAV_MENU_BY_ID[id]).filter(Boolean);
  }

  function renderNavEntry(ul, entry, selected) {
    const li = document.createElement('li');
    const children = filterChildren(entry, selected);
    const hasDropdown = children.length > 0;

    if (hasDropdown) {
      li.className = 'nav-dropdown';
      if (isNavGroupActive({ ...entry, children })) li.classList.add('nav-dropdown--active');

      const trigger = document.createElement('a');
      trigger.href = resolveNavHref(entry.href);
      trigger.className = 'nav-dropdown-trigger';
      if (isNavGroupActive({ ...entry, children })) trigger.classList.add('active');
      appendNavLabel(trigger, entry);
      const caret = document.createElement('span');
      caret.className = 'nav-caret';
      caret.setAttribute('aria-hidden', 'true');
      caret.textContent = '▾';
      trigger.appendChild(document.createTextNode(' '));
      trigger.appendChild(caret);
      li.appendChild(trigger);

      const menu = document.createElement('ul');
      menu.className = 'nav-dropdown-menu';
      for (const child of children) {
        const childLi = document.createElement('li');
        const childA = document.createElement('a');
        childA.href = resolveNavHref(child.href);
        appendNavLabel(childA, child);
        if (isNavLinkActive(child, entry.id)) childA.classList.add('active');
        childLi.appendChild(childA);
        menu.appendChild(childLi);
      }
      li.appendChild(menu);
    } else {
      const a = document.createElement('a');
      a.href = resolveNavHref(entry.href);
      appendNavLabel(a, entry);
      if (isNavLinkActive(entry, entry.id)) a.classList.add('active');
      li.appendChild(a);
    }

    ul.appendChild(li);
  }

  const DROPDOWN_CLOSE_DELAY_MS = 320;

  function closeOtherHeaderDropdowns(ul, keepLi) {
    ul.querySelectorAll('li.nav-dropdown').forEach((dropdown) => {
      if (dropdown === keepLi) return;
      if (dropdown._closeTimer) {
        clearTimeout(dropdown._closeTimer);
        dropdown._closeTimer = null;
      }
      dropdown.classList.remove('nav-dropdown--open');
    });
  }

  function wireHeaderDropdownHover() {
    const ul = document.querySelector('header nav ul');
    if (!ul || ul.dataset.dropdownHoverWired === '1') return;
    ul.dataset.dropdownHoverWired = '1';

    ul.addEventListener('mouseover', (ev) => {
      const li = ev.target.closest('li.nav-dropdown');
      if (!li || !ul.contains(li)) return;
      if (li._closeTimer) {
        clearTimeout(li._closeTimer);
        li._closeTimer = null;
      }
      closeOtherHeaderDropdowns(ul, li);
      li.classList.add('nav-dropdown--open');
    });

    ul.addEventListener('mouseout', (ev) => {
      const li = ev.target.closest('li.nav-dropdown');
      if (!li || !ul.contains(li)) return;
      const related = ev.relatedTarget;
      if (related && li.contains(related)) return;
      if (li._closeTimer) clearTimeout(li._closeTimer);
      li._closeTimer = setTimeout(() => {
        li.classList.remove('nav-dropdown--open');
        li._closeTimer = null;
      }, DROPDOWN_CLOSE_DELAY_MS);
    });

    ul.addEventListener('focusin', (ev) => {
      const li = ev.target.closest('li.nav-dropdown');
      if (!li || !ul.contains(li)) return;
      if (li._closeTimer) {
        clearTimeout(li._closeTimer);
        li._closeTimer = null;
      }
      closeOtherHeaderDropdowns(ul, li);
      li.classList.add('nav-dropdown--open');
    });

    ul.addEventListener('focusout', (ev) => {
      const li = ev.target.closest('li.nav-dropdown');
      if (!li || !ul.contains(li)) return;
      const related = ev.relatedTarget;
      if (related && li.contains(related)) return;
      if (li._closeTimer) clearTimeout(li._closeTimer);
      li._closeTimer = setTimeout(() => {
        li.classList.remove('nav-dropdown--open');
        li._closeTimer = null;
      }, DROPDOWN_CLOSE_DELAY_MS);
    });
  }

  function renderHeaderNav() {
    const uls = document.querySelectorAll('header nav ul, #th-site-menu nav ul');
    if (!uls.length) return;

    const selectedIds = getStoredNavIds();
    const entries = deriveVisibleEntries(selectedIds);
    const selected = selectedIdSet(selectedIds);

    uls.forEach((ul) => {
      ul.innerHTML = '';
      for (const entry of entries) {
        renderNavEntry(ul, entry, selected);
      }
    });
    wireHeaderDropdownHover();
  }

  function wireSiteMenu(config) {
    const btn = document.getElementById(config.buttonId);
    const menu = document.getElementById(config.menuId);
    const backdrop = config.backdropId ? document.getElementById(config.backdropId) : null;
    const closeBtn = config.closeId ? document.getElementById(config.closeId) : null;
    if (!btn || !menu || btn.dataset.siteMenuWired === '1') return;
    btn.dataset.siteMenuWired = '1';

    const bodyClass = config.bodyClass || 'al-site-menu-open';

    function closeMenu() {
      menu.classList.remove('open');
      menu.setAttribute('aria-hidden', 'true');
      btn.setAttribute('aria-expanded', 'false');
      if (backdrop) backdrop.hidden = true;
      document.body.classList.remove(bodyClass);
    }

    function openMenu() {
      menu.classList.add('open');
      menu.setAttribute('aria-hidden', 'false');
      btn.setAttribute('aria-expanded', 'true');
      if (backdrop) backdrop.hidden = false;
      document.body.classList.add(bodyClass);
    }

    btn.addEventListener('click', () => {
      if (menu.classList.contains('open')) closeMenu();
      else openMenu();
    });
    if (closeBtn) closeBtn.addEventListener('click', closeMenu);
    if (backdrop) backdrop.addEventListener('click', closeMenu);
    menu.querySelectorAll('nav a, .al-site-menu-signout').forEach((a) => {
      a.addEventListener('click', closeMenu);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.classList.contains('open')) closeMenu();
    });
  }

  function portalSiteMenuToBody() {
    const backdrop = document.getElementById('th-site-menu-backdrop');
    const menu = document.getElementById('th-site-menu');
    if (backdrop && backdrop.parentElement !== document.body) {
      document.body.appendChild(backdrop);
    }
    if (menu && menu.parentElement !== document.body) {
      document.body.appendChild(menu);
    }
  }

  function wireSiteMenus() {
    wireSiteMenu({
      buttonId: 'th-site-menu-btn',
      menuId: 'th-site-menu',
      backdropId: 'th-site-menu-backdrop',
      closeId: 'th-site-menu-close',
      bodyClass: 'th-site-menu-open',
    });
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function syncFromProfile(headerNavItems) {
    saveNavIdsToLocal(headerNavItems);
    renderHeaderNav();
  }

  window.AhrensHeaderNav = {
    MENU: NAV_MENU,
    CATALOG: NAV_CATALOG,
    DEFAULT_IDS: DEFAULT_NAV_IDS.slice(),
    normalizeNavIds,
    catalogSelectionFromNavIds,
    getNavIds: getStoredNavIds,
    saveNavIdsLocal: saveNavIdsToLocal,
    render: renderHeaderNav,
    syncFromProfile,
  };

  window.addEventListener('DOMContentLoaded', () => {
    portalSiteMenuToBody();
    renderHeaderNav();
    wireSiteMenus();
  });

  window.addEventListener('storage', (ev) => {
    if (ev.key === STORAGE_KEY) renderHeaderNav();
  });
})();
