// Varsity Cup — shared card catalog (Players, Events, Gears, Coaches).
(function (root) {
  'use strict';

  const SPORT_TAGS = [
    'football_b', 'basketball_b', 'basketball_g', 'soccer_b', 'soccer_g',
    'volleyball_g', 'flag_g', 'wrestling_b', 'baseball_b', 'softball_g',
    'track_b', 'track_g', 'xc_b', 'xc_g', 'gymnastics_g', 'cheer_g',
  ];

  function playerLook(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = ((h << 5) - h + id.charCodeAt(i)) | 0;
    const hue = Math.abs(h) % 360;
    const pose = Math.abs(h >> 7) % 5;
    const posY = [26, 34, 42, 50, 38][pose];
    return { hue, posY, sat: 0.72 + (Math.abs(h) % 28) / 100 };
  }

  /** gender: 'b' boys sports only, 'g' girls sports only */
  function p(id, name, strength, sports, ability, title, gender) {
    const g = gender || 'b';
    const sportList = sports && sports.length
      ? sports.filter((sid) => sid.endsWith(`_${g}`))
      : null;
    return {
      id,
      type: 'player',
      name,
      title: title || null,
      strength,
      sports: sportList && sportList.length ? sportList : null,
      ability,
      gender: g,
      look: playerLook(id),
    };
  }

  function sportGender(sportId) {
    if (!sportId) return null;
    if (sportId.endsWith('_g')) return 'g';
    if (sportId.endsWith('_b')) return 'b';
    return null;
  }

  function playerEligibleForSport(def, sportId) {
    if (!def || def.type !== 'player') return true;
    const sg = sportGender(sportId);
    if (!sg) return true;
    return def.gender === sg;
  }
  function e(id, name, sports, ability) {
    return { id, type: 'event', name, sports: sports || null, ability };
  }
  function g(id, name, sports, ability) {
    return { id, type: 'gear', name, sports: sports || null, ability };
  }
  function c(id, name, sports, ability) {
    return { id, type: 'coach', name, sports: sports || null, ability };
  }

  const PLAYERS = [
    p('pl_fb_qb', 'Marcus Reed', 8, ['football_b'], { k: 'clutch', v: 2, text: '+2 strength in rounds 4–5.' }, 'Quarterback', 'b'),
    p('pl_fb_rb', 'Dante Brooks', 7, ['football_b'], { k: 'power_run', v: 1, text: '+1 per point you lead in week score.' }, 'Running back', 'b'),
    p('pl_fb_wr', 'Jaylen Hart', 6, ['football_b'], { k: 'sport', v: 2, text: '+2 in boys football.' }, 'Wide receiver', 'b'),
    p('pl_fb_lb', 'Cole Menendez', 7, ['football_b'], { k: 'stop_gear', text: 'If you win, cancel opponent gear bonus.' }, 'Linebacker', 'b'),
    p('pl_fb_ol', 'Tyler Nash', 6, ['football_b'], { k: 'wall', v: 2, text: '+2 when opponent has no Gear.' }, 'Offensive line', 'b'),
    p('pl_bbb_pg', 'Jordan Ellis', 7, ['basketball_b'], { k: 'sport', v: 2, text: '+2 in boys basketball.' }, 'Point guard', 'b'),
    p('pl_bbb_sg2', 'Kai Preston', 6, ['basketball_b'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5+.' }, 'Shooting guard', 'b'),
    p('pl_bbb_c', 'Malik Owens', 8, ['basketball_b'], { k: 'paint', v: 2, text: '+2 vs opponents with strength ≤6.' }, 'Center', 'b'),
    p('pl_bbg_pg', 'Tessa Moore', 7, ['basketball_g'], { k: 'sport', v: 2, text: '+2 in girls basketball.' }, 'Point guard', 'g'),
    p('pl_bbb_sg', 'Ava Chen', 6, ['basketball_g'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5+.' }, 'Shooting guard', 'g'),
    p('pl_bbg_c', 'Zara Ndiaye', 8, ['basketball_g'], { k: 'paint', v: 2, text: '+2 vs opponents with strength ≤6.' }, 'Center', 'g'),
    p('pl_bbg_f', 'Priya Sharma', 6, ['basketball_g'], { k: 'sport', v: 2, text: '+2 in girls basketball.' }, 'Forward', 'g'),
    p('pl_soc_fw', 'Leo Martinez', 8, ['soccer_b'], { k: 'sport', v: 2, text: '+2 in boys soccer.' }, 'Striker', 'b'),
    p('pl_soc_mid_b', 'Ben Okonkwo', 7, ['soccer_b'], { k: 'tie', text: 'Win ties on total strength.' }, 'Midfielder', 'b'),
    p('pl_soc_gk', 'Noah Granger', 6, ['soccer_b'], { k: 'save', v: 2, text: '+2 if opponent played an Event.' }, 'Goalkeeper', 'b'),
    p('pl_soc_wing_b', 'Tristan Cole', 6, ['soccer_b'], { k: 'sport', v: 1, text: '+1 in boys soccer.' }, 'Winger', 'b'),
    p('pl_soc_fw_g', 'Elena Morris', 8, ['soccer_g'], { k: 'sport', v: 2, text: '+2 in girls soccer.' }, 'Striker', 'g'),
    p('pl_soc_mid', 'Emma Falk', 7, ['soccer_g'], { k: 'tie', text: 'Win ties on total strength.' }, 'Midfielder', 'g'),
    p('pl_soc_gk_g', 'Zoe Granger', 6, ['soccer_g'], { k: 'save', v: 2, text: '+2 if opponent played an Event.' }, 'Goalkeeper', 'g'),
    p('pl_soc_wing', 'Sofia Ruiz', 6, ['soccer_g'], { k: 'sport', v: 1, text: '+1 in girls soccer.' }, 'Winger', 'g'),
    p('pl_vb_set', 'Hannah Kline', 7, ['volleyball_g'], { k: 'sport', v: 2, text: '+2 in volleyball.' }, 'Setter', 'g'),
    p('pl_vb_ace', 'Chloe Park', 6, ['volleyball_g'], { k: 'd6_high', v: 2, text: '+2 when your d6 is 6.' }, 'Outside hitter', 'g'),
    p('pl_vb_lib', 'Mia Torres', 7, ['volleyball_g'], { k: 'dig', v: 1, text: '+1 if you lost last round.' }, 'Libero', 'g'),
    p('pl_flag_qb', 'Riley Nguyen', 7, ['flag_g'], { k: 'sport', v: 2, text: '+2 in flag football.' }, 'Flag QB', 'g'),
    p('pl_wres_hw', 'Ethan Vogel', 9, ['wrestling_b'], { k: 'sport', v: 2, text: '+2 in wrestling.' }, 'Heavyweight', 'b'),
    p('pl_wres_tech', 'Caleb Moss', 7, ['wrestling_b'], { k: 'low_roll', text: 'Opponent d6 counts as 1 lower (min 1).' }, 'Wrestler', 'b'),
    p('pl_bb_pitch', 'Jack Sullivan', 8, ['baseball_b'], { k: 'sport', v: 2, text: '+2 in baseball.' }, 'Pitcher', 'b'),
    p('pl_bb_bat', 'Ryan Cooper', 7, ['baseball_b'], { k: 'win_bonus', text: 'If you win, +1 run on score roll step.' }, 'Designated hitter', 'b'),
    p('pl_bb_1b', 'Owen Blake', 6, ['baseball_b'], { k: 'ground', v: 1, text: '+1 vs low-strength foes.' }, 'First base', 'b'),
    p('pl_sb_slap', 'Taylor Brooks', 7, ['softball_g'], { k: 'sport', v: 2, text: '+2 in softball.' }, 'Slapper', 'g'),
    p('pl_sb_catch', 'Casey Lin', 6, ['softball_g'], { k: 'anti_event', v: 2, text: '+2 vs Events.' }, 'Catcher', 'g'),
    p('pl_sb_1b', 'Lily Blake', 6, ['softball_g'], { k: 'ground', v: 1, text: '+1 vs low-strength foes.' }, 'First base', 'g'),
    p('pl_trk_spr', 'Andre Wallace', 8, ['track_b'], { k: 'sport', v: 2, text: '+2 in boys track.' }, 'Sprinter', 'b'),
    p('pl_trk_hur_b', 'Connor Price', 6, ['track_b'], { k: 'round_even', v: 1, text: '+1 on even rounds.' }, 'Hurdler', 'b'),
    p('pl_trk_spr_g', 'Maya Fields', 8, ['track_g'], { k: 'sport', v: 2, text: '+2 in girls track.' }, 'Sprinter', 'g'),
    p('pl_trk_hur', 'Jasmine Ortiz', 6, ['track_g'], { k: 'round_even', v: 1, text: '+1 on even rounds.' }, 'Hurdler', 'g'),
    p('pl_xc_cap', 'Luke Harmon', 7, ['xc_b'], { k: 'sport', v: 2, text: '+2 in boys cross country.' }, 'XC captain', 'b'),
    p('pl_xc_cap_g', 'Nora Whitfield', 7, ['xc_g'], { k: 'sport', v: 2, text: '+2 in girls cross country.' }, 'XC captain', 'g'),
    p('pl_gym_vault', 'Natalie Cross', 8, ['gymnastics_g'], { k: 'sport', v: 2, text: '+2 in gymnastics.' }, 'Vaulter', 'g'),
    p('pl_gym_beam', 'Isabella Cruz', 7, ['gymnastics_g'], { k: 'perfect', v: 2, text: '+2 if strength ≥8.' }, 'Beam specialist', 'g'),
    p('pl_chr_cap', 'Madison Lowe', 8, ['cheer_g'], { k: 'sport', v: 2, text: '+2 in cheerleading.' }, 'Cheer captain', 'g'),
    p('pl_chr_fly', 'Avery Dunn', 7, ['cheer_g'], { k: 'd6_high', v: 1, text: '+1 when d6 ≥5.' }, 'Flyer', 'g'),
    p('pl_chr_base', 'Brianna Shaw', 6, ['cheer_g'], { k: 'with_gear', v: 2, text: '+2 when paired with Gear.' }, 'Base', 'g'),
    p('pl_chr_dance', 'Kayla Pierce', 7, ['cheer_g'], { k: 'spirit', text: 'Win ties; +5 spirit on score if you win.' }, 'Dance captain', 'g'),
    p('pl_util_a', 'Sam Ortiz', 5, null, { k: 'grit', v: 1, text: '+1 always.' }, 'Utility', 'b'),
    p('pl_util_b', 'Chris Palmer', 6, null, null, 'Utility', 'b'),
    p('pl_util_c', 'Derek Shaw', 7, null, { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Utility', 'b'),
    p('pl_util_d', 'Morgan Ellis', 4, null, { k: 'upset', v: 3, text: '+3 if opponent strength ≥8.' }, 'Utility', 'g'),
    p('pl_util_e', 'Jamie Wu', 5, null, { k: 'random', v: 2, text: '+0–2 random before roll.' }, 'Utility', 'g'),
    p('pl_util_f', 'Riley Brooks', 5, null, { k: 'grit', v: 1, text: '+1 always.' }, 'Utility', 'g'),
    p('pl_util_g', 'Evan Clarke', 6, null, null, 'Utility', 'b'),
  ];

  const EVENTS = [
    e('ev_injury', 'Trainer Rush', null, { k: 'weaken', v: 2, text: 'Opponent Player −2 this round.' }),
    e('ev_hype', 'Pep Rally Wave', null, { k: 'boost_self', v: 2, text: 'Your side +2 this round.' }),
    e('ev_rain', 'Weather Delay', ['soccer_b', 'soccer_g', 'xc_b', 'xc_g'], { k: 'reroll_lose', text: 'Loser rerolls d6, must keep lower.' }),
    e('ev_tech', 'Film Study', null, { k: 'cancel_event', text: 'Negate opponent Event if they played one.' }),
    e('ev_protest', 'Coach\'s Challenge', null, { k: 'reroll_win', text: 'If you lose, reroll your d6 once.' }),
    e('ev_band', 'Marching Band', ['football_b', 'flag_g', 'cheer_g'], { k: 'boost_self', v: 3, text: '+3 in football, flag, or cheer.' }),
    e('ev_rival', 'Buzzer Beater', ['basketball_b', 'basketball_g'], { k: 'round5', v: 4, text: 'Round 5 only: +4 basketball.' }),
    e('ev_steal', 'Pickpocket Play', null, { k: 'steal_gear', text: 'Ignore opponent Gear; you +1.' }),
    e('ev_substitute', 'Fresh Legs', null, { k: 'draw', text: 'After round, draw 1 card (max 5 hand next build).' }),
    e('ev_lockdown', 'Full-Court Press', ['basketball_b', 'basketball_g'], { k: 'cap', text: 'Cap opponent Player at strength 7.' }),
    e('ev_curve', 'Curveball Mindgame', ['baseball_b', 'softball_g'], { k: 'boost_self', v: 3, text: '+3 baseball/softball.' }),
    e('ev_net', 'Net Violation Call', ['volleyball_g'], { k: 'boost_self', v: 3, text: '+3 volleyball.' }),
    e('ev_pin', 'Sudden Pin Threat', ['wrestling_b'], { k: 'win_tie', v: 1, text: 'Wrestling: +1 and win ties.' }),
    e('ev_spike', 'Spirit Stick', ['cheer_g'], { k: 'boost_self', v: 4, text: '+4 cheer this round.' }),
    e('ev_trail', 'Trail Shortcut', ['xc_b', 'xc_g', 'track_b', 'track_g'], { k: 'boost_self', v: 2, text: '+2 distance sports.' }),
    e('ev_beam', 'Perfect 10 Setup', ['gymnastics_g'], { k: 'boost_self', v: 4, text: '+4 gymnastics.' }),
    e('ev_home', 'Home Crowd', null, { k: 'home', v: 1, text: '+1 (seat order low index).' }),
    e('ev_fumble', 'Loose Ball', ['football_b', 'flag_g'], { k: 'both_reroll', text: 'Both reroll d6; lower variance favors higher str.' }),
    e('ev_timeout', 'Strategic Timeout', null, { k: 'peek', text: 'See market top; swap 1 market card after round.' }),
    e('ev_dismiss', 'Dismiss Coach', null, { k: 'dismiss_coach', text: 'Remove one rival Coach effect.' }),
    e('ev_double', 'Double Team', null, { k: 'focus', text: 'If paired vs higher total, they −2.' }),
    e('ev_media', 'Viral Highlight', null, { k: 'score_bonus', v: 1, text: '+1 step on your score chart if you win.' }),
    e('ev_slump', 'Cold Streak', null, { k: 'foe_weak', v: 2, text: 'Opponent −2 if they won last round.' }),
    e('ev_mirror', 'Mirror Match', null, { k: 'copy', text: 'Copy opponent Player strength (not abilities).' }),
    e('ev_grass', 'Turf Burn', ['soccer_b', 'soccer_g'], { k: 'weaken', v: 1, text: 'Soccer foe −1.' }),
    e('ev_rally', 'Comeback Chant', ['cheer_g', 'volleyball_g'], { k: 'behind', v: 3, text: '+3 if trailing week score.' }),
    e('ev_snow', 'Indoor Relocate', null, { k: 'neutral', text: 'Cancel sport-only bonuses this round.' }),
    e('ev_scout', 'Scouting Report', null, { k: 'intel', text: 'Opponent d6 −1 (min 1).' }),
    e('ev_announcer', 'Hype PA', null, { k: 'boost_self', v: 1, text: '+1; draw market card if empty slot.' }),
    e('ev_delay', 'Bus Breakdown', null, { k: 'skip_gear', text: 'Neither Gear applies this round.' }),
  ];

  const GEARS = [
    g('ge_cleats', 'Speed Cleats', null, { k: 'str', v: 1, text: 'Player +1 strength.' }),
    g('ge_tape', 'Lucky Tape', null, { k: 'd6', v: 1, text: 'd6 +1.' }),
    g('ge_gloves', 'Sticky Gloves', ['football_b', 'flag_g'], { k: 'str', v: 2, text: '+2 football/flag.' }),
    g('ge_shoes', 'Court Shoes', ['basketball_b', 'basketball_g'], { k: 'str', v: 2, text: '+2 basketball.' }),
    g('ge_shin', 'Carbon Shinguards', ['soccer_b', 'soccer_g'], { k: 'str', v: 2, text: '+2 soccer.' }),
    g('ge_knee', 'Knee Pads', ['volleyball_g'], { k: 'str', v: 2, text: '+2 volleyball.' }),
    g('ge_bat', 'Composite Bat', ['baseball_b', 'softball_g'], { k: 'str', v: 2, text: '+2 baseball/softball.' }),
    g('ge_singlet', 'Tight Singlet', ['wrestling_b'], { k: 'str', v: 2, text: '+2 wrestling.' }),
    g('ge_spikes', 'Track Spikes', ['track_b', 'track_g', 'xc_b', 'xc_g'], { k: 'str', v: 2, text: '+2 track or XC.' }),
    g('ge_chalk', 'Gym Chalk', ['gymnastics_g'], { k: 'str', v: 2, text: '+2 gymnastics.' }),
    g('ge_poms', 'Metallic Poms', ['cheer_g'], { k: 'str', v: 2, text: '+2 cheer.' }),
    g('ge_mouth', 'Mouthguard', null, { k: 'floor', text: 'Opponent d6 min 3.' }),
    g('ge_wrap', 'Wrist Wrap', null, { k: 'str', v: 2, text: 'Player +2.' }),
    g('ge_headband', 'Captain Headband', null, { k: 'tie_win', text: 'Win round ties.' }),
    g('ge_goggles', 'Tinted Goggles', ['swim'], { k: 'str', v: 1, text: '+1 any sport.' }),
    g('ge_visor', 'Tinted Visor', ['football_b'], { k: 'd6', v: 2, text: 'd6 +2 football.' }),
    g('ge_sleeve', 'Shooter Sleeve', ['basketball_b', 'basketball_g'], { k: 'd6_high', v: 1, text: 'If d6≥4, +1 strength.' }),
    g('ge_ankle', 'Ankle Brace', null, { k: 'save_loss', text: 'If you lose, score chart −1 step min 0.' }),
    g('ge_warmup', 'Sparkly Warmups', ['cheer_g', 'gymnastics_g'], { k: 'str', v: 2, text: '+2 cheer/gym.' }),
    g('ge_belt', 'Lifting Belt', ['wrestling_b', 'football_b'], { k: 'str', v: 2, text: '+2 power sports.' }),
    g('ge_rosin', 'Rosin Bag', ['baseball_b', 'softball_g'], { k: 'd6', v: 1, text: 'd6 +1 diamond sports.' }),
    g('ge_flag', 'Premium Flags', ['flag_g'], { k: 'str', v: 2, text: '+2 flag.' }),
    g('ge_net', 'Practice Net', ['volleyball_g'], { k: 'd6', v: 1, text: 'd6 +1 volleyball.' }),
    g('ge_compass', 'Course Compass', ['xc_b', 'xc_g'], { k: 'str', v: 2, text: '+2 XC.' }),
    g('ge_beam_grip', 'Beam Grips', ['gymnastics_g'], { k: 'str', v: 2, text: '+2 gymnastics.' }),
    g('ge_hoodie', 'Sideline Hoodie', null, { k: 'str', v: 1, text: '+1 strength.' }),
    g('ge_bottle', 'Electrolyte Bottle', null, { k: 'heal', text: 'Recover 1 stash slot next build (flag).' }),
    g('ge_scarf', 'School Scarf', null, { k: 'school', v: 1, text: '+1 if Coach active.' }),
    g('ge_pins', 'Hair Pins', ['cheer_g', 'volleyball_g'], { k: 'str', v: 1, text: '+1 cheer/volleyball.' }),
    g('ge_whistle', 'Backup Whistle', null, { k: 'coach_boost', v: 1, text: '+1 if you have a Coach in play.' }),
  ];

  const COACHES = [
    c('co_hc', 'Head Coach', null, { k: 'all_str', v: 1, text: 'Your Players +1 in every sport.' }),
    c('co_off', 'Offensive Coordinator', ['football_b', 'flag_g'], { k: 'sport_str', v: 2, text: '+2 Player str football/flag.' }),
    c('co_hoops', 'Basketball Guru', ['basketball_b', 'basketball_g'], { k: 'sport_str', v: 2, text: '+2 basketball Players.' }),
    c('co_pitch', 'Pitching Coach', ['baseball_b', 'softball_g'], { k: 'score_step', v: 1, text: '+1 run/point step baseball/softball.' }),
    c('co_soc', 'Soccer Tactician', ['soccer_b', 'soccer_g'], { k: 'sport_str', v: 2, text: '+2 soccer Players.' }),
    c('co_vb', 'Volleyball Whisperer', ['volleyball_g'], { k: 'sport_str', v: 2, text: '+2 volleyball.' }),
    c('co_track', 'Sprint Mentor', ['track_b', 'track_g'], { k: 'sport_d6', v: 1, text: 'Track d6 +1.' }),
    c('co_xc', 'Distance Sage', ['xc_b', 'xc_g'], { k: 'sport_str', v: 2, text: '+2 XC.' }),
    c('co_mat', 'Mat Boss', ['wrestling_b'], { k: 'sport_str', v: 3, text: '+3 wrestling.' }),
    c('co_gym', 'Beam Mentor', ['gymnastics_g'], { k: 'sport_str', v: 2, text: '+2 gymnastics.' }),
    c('co_cheer', 'Spirit Director', ['cheer_g'], { k: 'sport_str', v: 2, text: '+2 cheer; spirit scores +5.' }),
    c('co_rival', 'Rival Playbook Thief', null, { k: 'rival_weak', v: 1, text: 'Rivals −1 Player str all sports.' }),
    c('co_recruit', 'Recruiting Coordinator', null, { k: 'market', text: 'Refill market when you discard in build.' }),
    c('co_ad', 'AD Fundraiser', null, { k: 'stash', text: 'Stash limit +1 (3 cards).' }),
    c('co_trainer', 'Sports Med Trainer', null, { k: 'events', text: 'Your Events +1 power.' }),
    c('co_scout', 'Video Scout', null, { k: 'peek_market', text: 'See extra face-up card each build.' }),
    c('co_captain', 'Player Captain', null, { k: 'util', v: 1, text: 'Players without sport tag +2 instead of +1 bonuses.' }),
    c('co_halftime', 'Halftime Wizard', null, { k: 'round3', v: 2, text: 'Rounds 3–5: +2 strength.' }),
    c('co_legacy', 'Legacy Builder', null, { k: 'season', text: 'Season points +1 when you place top 2 weekly.' }),
    c('co_youth', 'JV Pipeline', null, { k: 'weak_buff', text: 'Strength ≤5 Players count as 7.' }),
  ];

  const ALL_DEFS = [...PLAYERS, ...EVENTS, ...GEARS, ...COACHES];
  const BY_ID = Object.create(null);
  ALL_DEFS.forEach((d) => { BY_ID[d.id] = d; });

  /** One copy per player; events/gear/coaches stay singleton too. */
  const RECIPE = [];
  PLAYERS.forEach((pl) => RECIPE.push([pl.id, 1]));
  EVENTS.forEach((ev) => RECIPE.push([ev.id, 1]));
  GEARS.forEach((ge) => RECIPE.push([ge.id, 1]));
  COACHES.forEach((co) => RECIPE.push([co.id, 1]));

  /** Portrait art for new roster ids (reuse closest pose until dedicated art exists). */
  const ART_ALIAS = {
    pl_bbb_sg2: 'pl_bbb_sg',
    pl_bbg_pg: 'pl_bbb_pg',
    pl_bbg_c: 'pl_bbb_c',
    pl_soc_fw_g: 'pl_soc_fw',
    pl_soc_mid_b: 'pl_soc_mid',
    pl_soc_gk_g: 'pl_soc_gk',
    pl_soc_wing_b: 'pl_soc_wing',
    pl_trk_spr_g: 'pl_trk_spr',
    pl_trk_hur_b: 'pl_trk_hur',
    pl_xc_cap_g: 'pl_xc_cap',
    pl_sb_1b: 'pl_bb_1b',
    pl_util_f: 'pl_util_d',
    pl_util_g: 'pl_util_b',
  };

  function buildDeckList() {
    const out = [];
    RECIPE.forEach(([id, n]) => {
      if (!BY_ID[id]) return;
      for (let i = 0; i < n; i++) out.push(id);
    });
    return out;
  }

  const CARD_IMG_V = 6;

  function cardArtUrl(defId) {
    const file = ART_ALIAS[defId] || defId;
    return `/img/varsity/cards/${file}.webp?v=${CARD_IMG_V}`;
  }

  const api = {
    SPORT_TAGS,
    ALL_DEFS,
    BY_ID,
    buildDeckList,
    cardDef: (id) => BY_ID[id] || null,
    cardArtUrl,
    CARD_IMG_V,
    sportGender,
    playerEligibleForSport,
  };
  root.VarsityCards = api;
})(typeof window !== 'undefined' ? window : globalThis);