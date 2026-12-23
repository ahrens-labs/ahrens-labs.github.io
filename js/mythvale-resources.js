// Mythvale — shared Wood, Stone, and Gold (all players; builds & many cards).
(function (root) {
  'use strict';

  const TYPES = ['wood', 'stone', 'gold'];

  const LABEL = { wood: 'Wood', stone: 'Stone', gold: 'Gold' };
  const PLURAL = { wood: 'Wood', stone: 'Stone', gold: 'Gold' };
  const RES_ICON_V = 1;
  const ICON_URL = {
    wood: `/img/mythvale/resources/wood.webp?v=${RES_ICON_V}`,
    stone: `/img/mythvale/resources/stone.webp?v=${RES_ICON_V}`,
    gold: `/img/mythvale/resources/gold.webp?v=${RES_ICON_V}`,
  };

  const START = { wood: 2, stone: 1, gold: 1 };
  /** Resources come mainly from Deeds gather actions on the map. */
  const OMEN_GAIN = { wood: 0, stone: 0, gold: 0 };
  const BUILD_COST = { wood: 1, stone: 1, gold: 1 };

  const EMPTY = () => ({ wood: 0, stone: 0, gold: 0 });

  const LEGACY_KEYS = [
    'materials', 'embers', 'stardust', 'sap', 'scrap', 'cinder', 'gust', 'brine', 'pollen', 'lore',
  ];

  function ensureWallet(p) {
    p.factionState = p.factionState || {};
    TYPES.forEach((t) => {
      if (p.factionState[t] == null) p.factionState[t] = START[t];
    });
  }

  function migrateLegacy(p) {
    p.factionState = p.factionState || {};
    let legacy = 0;
  LEGACY_KEYS.forEach((k) => {
      if (p.factionState[k] != null) {
        legacy += Number(p.factionState[k]) || 0;
        delete p.factionState[k];
      }
    });
    if (legacy <= 0) return;
    p.factionState.wood = (p.factionState.wood ?? START.wood) + Math.ceil(legacy / 3);
    p.factionState.stone = (p.factionState.stone ?? START.stone) + Math.floor(legacy / 3);
    p.factionState.gold = (p.factionState.gold ?? START.gold) + Math.floor(legacy / 3);
  }

  function initPlayer(p) {
    migrateLegacy(p);
    ensureWallet(p);
  }

  function amounts(p) {
    initPlayer(p);
    return { wood: p.factionState.wood, stone: p.factionState.stone, gold: p.factionState.gold };
  }

  function canAfford(p, cost) {
    const a = amounts(p);
    return TYPES.every((t) => a[t] >= (cost[t] || 0));
  }

  function omenRefresh(state, seat) {
    const p = state.players[seat];
    if (!p) return;
    initPlayer(p);
    TYPES.forEach((t) => {
      p.factionState[t] += OMEN_GAIN[t];
    });
  }

  function buildCost() {
    return { ...BUILD_COST };
  }

  function zero() {
    return EMPTY();
  }

  function add(a, b) {
    const out = EMPTY();
    TYPES.forEach((t) => { out[t] = (a[t] || 0) + (b[t] || 0); });
    return out;
  }

  function costEntries(cost) {
    return TYPES.filter((t) => (cost[t] || 0) > 0).map((t) => ({ type: t, n: cost[t] }));
  }

  /** @param {'short'|'long'|'glyph'} mode */
  function formatCost(cost, mode) {
    const short = mode === true || mode === 'short';
    const glyph = mode === 'glyph';
    const parts = costEntries(cost).map(({ type: t, n }) => {
      if (glyph) return `${n} ${LABEL[t]}`;
      const name = short ? t[0].toUpperCase() : (n === 1 ? LABEL[t] : PLURAL[t]);
      return short ? `${n}${name}` : `${n} ${name}`;
    });
    return parts.length ? parts.join(short && !glyph ? '' : ', ').replace(/,,/g, ',') : '';
  }

  function glyphUseHtml(type, size) {
    const href = ICON_URL[type];
    if (!href) return '';
    const sz = size || 16;
    const alt = LABEL[type] || type;
    return `<img class="mv-res-icon" src="${href}" width="${sz}" height="${sz}" alt="" title="${alt}" loading="lazy" decoding="async"/>`;
  }

  function costHtml(cost, wallet) {
    const items = costEntries(cost);
    if (!items.length) return '';
    return items.map(({ type: t, n }) => {
      const short = wallet != null && (wallet[t] || 0) < n;
      return `<span class="mv-res-cost-item${short ? ' short' : ''}" title="${LABEL[t]}"><span class="mv-res-need">${n}×</span>${glyphUseHtml(t, 15)}</span>`;
    }).join('');
  }

  function walletHtml(wallet, size) {
    return TYPES.map((t) => {
      const n = wallet[t] ?? 0;
      return `<span class="mv-res-wallet-item" title="${LABEL[t]}">${glyphUseHtml(t, size || 18)}<b>${n}</b></span>`;
    }).join('');
  }

  /** @deprecated single-number API */
  function amount(p) {
    const a = amounts(p);
    return a.wood + a.stone + a.gold;
  }

  function label(_factionId, _n) {
    return 'resources';
  }

  function def() {
    return { build: BUILD_COST, start: START, omen: OMEN_GAIN };
  }

  root.MythvaleResources = {
    TYPES,
    LABEL,
    PLURAL,
    START,
    OMEN_GAIN,
    BUILD_COST,
    initPlayer,
    amounts,
    canAfford,
    omenRefresh,
    buildCost,
    zero,
    add,
    RES_ICON_V,
    ICON_URL,
    costEntries,
    formatCost,
    glyphUseHtml,
    costHtml,
    walletHtml,
    amount,
    label,
    def,
  };
}(typeof globalThis !== 'undefined' ? globalThis : window));