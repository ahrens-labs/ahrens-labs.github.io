// Varsity Cup — general rules reference (rules page only).
(function (root) {
  'use strict';

  const SHARED_RULES = [
    {
      title: 'Goal',
      body: 'Run a rival high school through a full varsity calendar. Build the best five-card hand each week, score points in weekly matchups, and finish with the best season win–loss record.',
    },
    {
      title: 'Ways to play',
      body: 'Computer: you run one school against CPU rivals (2 or 4 schools total). Same device: 2 or 4 human players pass the device — no computers. Online: invite rivals from the lobby (quick seasons use a turn clock; long seasons do not). Resume offline seasons from Your games.',
    },
    {
      title: 'Schools',
      body: 'Two or four schools per season. Each week every school faces one weekly opponent (same opponent for all four rounds that week). Odd counts are not supported — use 2 or 4 schools.',
    },
    {
      title: 'Build phase',
      body: 'Before each week’s contests, every school builds their hand: optionally discard, optionally stash up to two cards, then draw back to five cards from the deck and market.',
    },
    {
      title: 'Weekly contests',
      body: 'Each week highlights one sport. Schools play four scoring rounds against the same weekly opponent. Card stats and coaches drive a scoring roll — round totals add to the weekly matchup score.',
    },
    {
      title: 'Season record',
      body: 'Only the weekly matchup matters for wins and losses (not individual round wins). Win the week if your matchup total beats your opponent’s. After sixteen weeks, most season wins takes the cup. When the season ends, a cup ceremony reveals the champion and a full standings scorecard (skip if you like).',
    },
    {
      title: 'Cards',
      body: 'The season deck is roughly two-thirds athletes (player cards) — each athlete appears once, with no duplicate names in the pile; the rest is gear and coaches. Player cards carry sport stats used in contests. Gear and coach cards modify your lineup. Coaches sit on your sideline and can boost specific sports. After contests, played athletes and gear go to the recycle pile (not your stash).',
    },
  ];

  root.VarsityRules = { SHARED_RULES };
}(typeof globalThis !== 'undefined' ? globalThis : window));