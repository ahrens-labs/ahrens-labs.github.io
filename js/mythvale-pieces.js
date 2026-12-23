// Mythvale — illustrated warrior / structure tokens on the map (no emoji pieces).
(function (root) {
  'use strict';

  const BASE = '/img/mythvale/pieces';
  const V = 11;
  const EXT = 'png';
  const FACTIONS = [
    'dragon', 'unicorn', 'elf', 'goblin', 'phoenix',
    'griffin', 'kraken', 'fairy', 'troll', 'sphinx',
  ];

  function warriorUrl(factionId) {
    return `${BASE}/${factionId}-warrior.${EXT}?v=${V}`;
  }

  function structureUrl(factionId) {
    return `${BASE}/${factionId}-structure.${EXT}?v=${V}`;
  }

  root.MythvalePieces = { BASE, V, FACTIONS, warriorUrl, structureUrl };
}(typeof globalThis !== 'undefined' ? globalThis : window));