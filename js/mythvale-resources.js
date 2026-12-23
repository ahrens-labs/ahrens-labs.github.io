// Mythvale — shared Materials (all players; spent on builds & many cards) besides AP.
(function (root) {
  'use strict';

  const KEY = 'materials';
  const LABEL = 'Material';
  const PLURAL = 'Materials';
  const START = 2;
  const OMEN_GAIN = 1;
  const BUILD_COST = 2;

  const LEGACY_KEYS = [
    'embers', 'stardust', 'sap', 'scrap', 'cinder', 'gust', 'brine', 'pollen', 'stone', 'lore',
  ];

  function migrateToMaterials(p) {
    if (!p.factionState) p.factionState = {};
    if (p.factionState[KEY] != null) return;
    let sum = 0;
    let found = false;
    LEGACY_KEYS.forEach((k) => {
      if (p.factionState[k] != null) {
        sum += Number(p.factionState[k]) || 0;
        delete p.factionState[k];
        found = true;
      }
    });
    p.factionState[KEY] = found ? sum : START;
  }

  /** @deprecated kept for API compat — same stock for every people */
  function def(_factionId) {
    return { key: KEY, label: LABEL, plural: PLURAL, start: START, omen: OMEN_GAIN, build: BUILD_COST };
  }

  function initPlayer(p) {
    migrateToMaterials(p);
  }

  function amount(p) {
    return p.factionState?.[KEY] ?? 0;
  }

  function omenRefresh(state, seat) {
    const p = state.players[seat];
    if (!p) return;
    migrateToMaterials(p);
    p.factionState[KEY] = amount(p) + OMEN_GAIN;
  }

  function buildCost(_factionId) {
    return BUILD_COST;
  }

  function label(_factionId, n) {
    return n === 1 ? LABEL : PLURAL;
  }

  root.MythvaleResources = {
    KEY,
    LABEL,
    PLURAL,
    START,
    OMEN_GAIN,
    BUILD_COST,
    def,
    initPlayer,
    amount,
    omenRefresh,
    buildCost,
    label,
  };
}(typeof globalThis !== 'undefined' ? globalThis : window));