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
    const pose = Math.abs(h >> 7) % 5;
    return { posY: [26, 34, 42, 50, 38][pose] };
  }

  /** gender: 'b' boys sports only, 'g' girls sports only; portrait = art file id (same gender). */
  function p(id, name, strength, sports, ability, title, gender, portrait) {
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
      portrait: portrait || id,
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
  function e(id, name, sports, ability, person) {
    return { id, type: 'event', name, person: person || null, sports: sports || null, ability };
  }
  function g(id, name, sports, ability, person) {
    return { id, type: 'gear', name, person: person || null, sports: sports || null, ability };
  }
  function c(id, name, title, sports, ability) {
    return { id, type: 'coach', name, title: title || null, sports: sports || null, ability };
  }

  const PLAYERS = [
    p('pl_fb_qb', 'Marcus Reed', 8, ['football_b'], { k: 'clutch', v: 2, text: '+2 strength in rounds 4–5.' }, 'Quarterback', 'b'),
    p('pl_fb_rb', 'Dante Brooks', 7, ['football_b'], { k: 'power_run', v: 1, text: '+1 per point you lead in week score.' }, 'Running back', 'b'),
    p('pl_fb_wr', 'Jaylen Hart', 6, ['football_b'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5 or 6.' }, 'Wide receiver', 'b'),
    p('pl_fb_lb', 'Cole Menendez', 7, ['football_b'], { k: 'stop_gear', text: 'If you win, cancel opponent gear bonus.' }, 'Linebacker', 'b'),
    p('pl_fb_ol', 'Tyler Nash', 6, ['football_b'], { k: 'wall', v: 2, text: '+2 when opponent has no Gear.' }, 'Offensive line', 'b'),
    p('pl_bbb_pg', 'Jordan Ellis', 7, ['basketball_b'], { k: 'wall', v: 2, text: '+2 if opponent has no Gear.' }, 'Point guard', 'b'),
    p('pl_bbb_sg2', 'Kai Preston', 6, ['basketball_b'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5+.' }, 'Shooting guard', 'b'),
    p('pl_bbb_c', 'Malik Owens', 8, ['basketball_b'], { k: 'paint', v: 2, text: '+2 vs opponents with strength ≤6.' }, 'Center', 'b'),
    p('pl_bbg_pg', 'Tessa Moore', 7, ['basketball_g'], { k: 'paint', v: 2, text: '+2 vs opponents with strength 6 or less.' }, 'Point guard', 'g'),
    p('pl_bbb_sg', 'Ava Chen', 6, ['basketball_g'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5+.' }, 'Shooting guard', 'g'),
    p('pl_bbg_c', 'Zara Ndiaye', 8, ['basketball_g'], { k: 'paint', v: 2, text: '+2 vs opponents with strength ≤6.' }, 'Center', 'g'),
    p('pl_bbg_f', 'Priya Sharma', 6, ['basketball_g'], { k: 'tie', text: 'Win tied contests.' }, 'Forward', 'g'),
    p('pl_soc_fw', 'Leo Martinez', 8, ['soccer_b'], { k: 'save', v: 2, text: '+2 if opponent played an Event.' }, 'Striker', 'b'),
    p('pl_soc_mid_b', 'Ben Okonkwo', 7, ['soccer_b'], { k: 'tie', text: 'Win ties on total strength.' }, 'Midfielder', 'b'),
    p('pl_soc_gk', 'Noah Granger', 6, ['soccer_b'], { k: 'save', v: 2, text: '+2 if opponent played an Event.' }, 'Goalkeeper', 'b'),
    p('pl_soc_wing_b', 'Tristan Cole', 6, ['soccer_b'], { k: 'anti_event', v: 2, text: '+2 vs opponent Events.' }, 'Winger', 'b'),
    p('pl_soc_fw_g', 'Elena Morris', 8, ['soccer_g'], { k: 'with_gear', v: 2, text: '+2 when you attach Gear.' }, 'Striker', 'g'),
    p('pl_soc_mid', 'Emma Falk', 7, ['soccer_g'], { k: 'tie', text: 'Win ties on total strength.' }, 'Midfielder', 'g'),
    p('pl_soc_gk_g', 'Zoe Granger', 6, ['soccer_g'], { k: 'save', v: 2, text: '+2 if opponent played an Event.' }, 'Goalkeeper', 'g'),
    p('pl_soc_wing', 'Sofia Ruiz', 6, ['soccer_g'], { k: 'power_run', v: 1, text: '+1 while you lead the week scoreboard.' }, 'Winger', 'g'),
    p('pl_vb_set', 'Hannah Kline', 7, ['volleyball_g'], { k: 'round_even', v: 1, text: '+1 on even-numbered rounds.' }, 'Setter', 'g'),
    p('pl_vb_ace', 'Chloe Park', 6, ['volleyball_g'], { k: 'd6_high', v: 2, text: '+2 when your d6 is 6.' }, 'Outside hitter', 'g'),
    p('pl_vb_lib', 'Mia Torres', 7, ['volleyball_g'], { k: 'dig', v: 1, text: '+1 if you lost last round.' }, 'Libero', 'g'),
    p('pl_flag_qb', 'Riley Nguyen', 7, ['flag_g'], { k: 'clutch', v: 2, text: '+2 in rounds 4–5.' }, 'Flag QB', 'g'),
    p('pl_wres_hw', 'Ethan Vogel', 9, ['wrestling_b'], { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Heavyweight', 'b'),
    p('pl_wres_tech', 'Caleb Moss', 7, ['wrestling_b'], { k: 'low_roll', text: 'Opponent d6 counts as 1 lower (min 1).' }, 'Wrestler', 'b'),
    p('pl_bb_pitch', 'Jack Sullivan', 8, ['baseball_b'], { k: 'dig', v: 1, text: '+1 if you lost last round.' }, 'Pitcher', 'b'),
    p('pl_bb_bat', 'Ryan Cooper', 7, ['baseball_b'], { k: 'win_bonus', text: 'If you win, +1 run on score roll step.' }, 'Designated hitter', 'b'),
    p('pl_bb_1b', 'Owen Blake', 6, ['baseball_b'], { k: 'ground', v: 1, text: '+1 vs low-strength foes.' }, 'First base', 'b'),
    p('pl_sb_slap', 'Taylor Brooks', 7, ['softball_g'], { k: 'ground', v: 1, text: '+1 vs low-strength opponents.' }, 'Slapper', 'g'),
    p('pl_sb_catch', 'Casey Lin', 6, ['softball_g'], { k: 'anti_event', v: 2, text: '+2 vs Events.' }, 'Catcher', 'g'),
    p('pl_sb_1b', 'Lily Blake', 6, ['softball_g'], { k: 'ground', v: 1, text: '+1 vs low-strength foes.' }, 'First base', 'g'),
    p('pl_trk_spr', 'Andre Wallace', 8, ['track_b'], { k: 'upset', v: 2, text: '+2 vs strength 8+ opponents.' }, 'Sprinter', 'b'),
    p('pl_trk_hur_b', 'Connor Price', 6, ['track_b'], { k: 'round_even', v: 1, text: '+1 on even rounds.' }, 'Hurdler', 'b'),
    p('pl_trk_spr_g', 'Maya Fields', 8, ['track_g'], { k: 'perfect', v: 1, text: '+1 if your printed strength is 8+.' }, 'Sprinter', 'g'),
    p('pl_trk_hur', 'Jasmine Ortiz', 6, ['track_g'], { k: 'round_even', v: 1, text: '+1 on even rounds.' }, 'Hurdler', 'g'),
    p('pl_xc_cap', 'Luke Harmon', 7, ['xc_b'], { k: 'd6_high', v: 1, text: '+1 when your d6 is 5 or 6.' }, 'Cross country captain', 'b'),
    p('pl_xc_cap_g', 'Nora Whitfield', 7, ['xc_g'], { k: 'random', v: 2, text: '+0–2 random before the roll.' }, 'Cross country captain', 'g'),
    p('pl_gym_vault', 'Natalie Cross', 8, ['gymnastics_g'], { k: 'grit', v: 1, text: '+1 always.' }, 'Vaulter', 'g'),
    p('pl_gym_beam', 'Isabella Cruz', 7, ['gymnastics_g'], { k: 'perfect', v: 2, text: '+2 if strength ≥8.' }, 'Beam specialist', 'g'),
    p('pl_chr_cap', 'Madison Lowe', 8, ['cheer_g'], { k: 'win_bonus', text: '+1 scoring step if you win.' }, 'Cheer captain', 'g'),
    p('pl_chr_fly', 'Avery Dunn', 7, ['cheer_g'], { k: 'd6_high', v: 1, text: '+1 when d6 ≥5.' }, 'Flyer', 'g'),
    p('pl_chr_base', 'Brianna Shaw', 6, ['cheer_g'], { k: 'with_gear', v: 2, text: '+2 when paired with Gear.' }, 'Base', 'g'),
    p('pl_chr_dance', 'Kayla Pierce', 7, ['cheer_g'], { k: 'spirit', text: 'Win ties; +5 spirit on score if you win.' }, 'Dance captain', 'g'),
    p('pl_util_a', 'Sam Ortiz', 5, null, { k: 'grit', v: 1, text: '+1 always.' }, 'Multi-sport', 'b'),
    p('pl_util_b', 'Chris Palmer', 6, null, null, 'Reserve', 'b'),
    p('pl_util_c', 'Derek Shaw', 7, null, { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Sixth man', 'b'),
    p('pl_util_d', 'Morgan Ellis', 4, null, { k: 'upset', v: 3, text: '+3 if opponent strength ≥8.' }, 'Underdog', 'g'),
    p('pl_util_e', 'Jamie Wu', 5, null, { k: 'random', v: 2, text: '+0–2 random before roll.' }, 'Wildcard', 'g'),
    p('pl_util_f', 'Riley Brooks', 5, null, { k: 'grit', v: 1, text: '+1 always.' }, 'Practice squad', 'g'),
    p('pl_util_g', 'Evan Clarke', 6, null, null, 'JV call-up', 'b'),
    p('pl_fb_db', 'Jalen Fox', 6, ['football_b'], { k: 'low_roll', text: 'Opponent d6 counts as 1 lower (min 1).' }, 'Defensive back', 'b'),
    p('pl_fb_k', 'Miles Turner', 5, ['football_b'], { k: 'clutch', v: 1, text: '+1 in rounds 4–5.' }, 'Kicker', 'b'),
    p('pl_fb_te', 'Grant Ellis', 7, ['football_b'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5 or 6.' }, 'Tight end', 'b'),
    p('pl_fb_dl', 'Nasir Cole', 7, ['football_b'], { k: 'wall', v: 1, text: '+1 when opponent has no Gear.' }, 'Defensive line', 'b'),
    p('pl_fb_cb', 'Wyatt Frost', 6, ['football_b'], { k: 'grit', v: 1, text: '+1 always.' }, 'Cornerback', 'b'),
    p('pl_bbb_pf', 'DeShawn Carter', 7, ['basketball_b'], { k: 'wall', v: 2, text: '+2 if opponent has no Gear.' }, 'Power forward', 'b'),
    p('pl_bbb_sf', 'Eli Brooks', 6, ['basketball_b'], { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Small forward', 'b'),
    p('pl_bbg_sg3', 'Nina Patel', 6, ['basketball_g'], { k: 'paint', v: 2, text: '+2 vs opponents with strength 6 or less.' }, 'Shooting guard', 'g'),
    p('pl_bbg_pf', 'Amara Lewis', 7, ['basketball_g'], { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Power forward', 'g'),
    p('pl_soc_def_b', 'Ian Hughes', 6, ['soccer_b'], { k: 'grit', v: 1, text: '+1 always.' }, 'Center back', 'b'),
    p('pl_soc_def_g', 'Valentina Reyes', 6, ['soccer_g'], { k: 'tie', text: 'Win tied contests.' }, 'Center back', 'g'),
    p('pl_soc_stu_b', 'Rafael Mendez', 5, ['soccer_b'], { k: 'random', v: 1, text: '+0–1 random before roll.' }, 'Substitute', 'b'),
    p('pl_soc_stu_g', 'Abby Lawson', 5, ['soccer_g'], { k: 'random', v: 1, text: '+0–1 random before roll.' }, 'Substitute', 'g'),
    p('pl_vb_mid', 'Grace Kim', 7, ['volleyball_g'], { k: 'save', v: 2, text: '+2 if opponent played an Event.' }, 'Middle blocker', 'g'),
    p('pl_vb_opp', 'Serena Cole', 6, ['volleyball_g'], { k: 'd6_high', v: 1, text: '+1 when d6 ≥5.' }, 'Opposite hitter', 'g'),
    p('pl_vb_pin', 'Paige North', 6, ['volleyball_g'], { k: 'dig', v: 1, text: '+1 if you lost last round.' }, 'Pin hitter', 'g'),
    p('pl_flag_rb', 'Jade Soto', 6, ['flag_g'], { k: 'grit', v: 1, text: '+1 always.' }, 'Flag running back', 'g'),
    p('pl_flag_wr', 'Megan Vu', 6, ['flag_g'], { k: 'hot_hand', v: 1, text: '+1 if your d6 is 5+.' }, 'Flag receiver', 'g'),
    p('pl_wres_mw', 'Adrian Hall', 8, ['wrestling_b'], { k: 'anti_event', v: 2, text: '+2 vs opponent Events.' }, 'Middleweight', 'b'),
    p('pl_wres_lw', 'Felix Ortiz', 6, ['wrestling_b'], { k: 'with_gear', v: 2, text: '+2 when you attach Gear.' }, 'Lightweight', 'b'),
    p('pl_bb_c', 'Cameron Steele', 7, ['baseball_b'], { k: 'anti_event', v: 1, text: '+1 vs Events.' }, 'Catcher', 'b'),
    p('pl_bb_cf', 'Parker Dunn', 6, ['baseball_b'], { k: 'power_run', v: 1, text: '+1 while you lead the week scoreboard.' }, 'Center fielder', 'b'),
    p('pl_bb_util', 'Isaac Rowan', 5, ['baseball_b'], { k: 'grit', v: 1, text: '+1 always.' }, 'Utility', 'b'),
    p('pl_sb_p', 'Hailey Tran', 8, ['softball_g'], { k: 'round_even', v: 1, text: '+1 on even-numbered rounds.' }, 'Pitcher', 'g'),
    p('pl_sb_rf', 'Destiny Moss', 6, ['softball_g'], { k: 'clutch', v: 2, text: '+2 in rounds 4–5.' }, 'Right field', 'g'),
    p('pl_sb_util', 'Kendall Price', 5, ['softball_g'], { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Utility', 'g'),
    p('pl_trk_long_b', 'Marco Silva', 7, ['track_b'], { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Long jumper', 'b'),
    p('pl_trk_long_g', 'Keira Olsen', 7, ['track_g'], { k: 'dig', v: 1, text: '+1 if you lost last round.' }, 'Long jumper', 'g'),
    p('pl_trk_disc_b', 'Victor Nair', 6, ['track_b'], { k: 'round_even', v: 1, text: '+1 on even rounds.' }, 'Discus', 'b'),
    p('pl_xc_mid_b', 'Sean Murphy', 6, ['xc_b'], { k: 'grit', v: 1, text: '+1 always.' }, 'Cross country runner', 'b'),
    p('pl_xc_mid_g', 'Lila Fontaine', 6, ['xc_g'], { k: 'ground', v: 1, text: '+1 vs low-strength opponents.' }, 'Cross country runner', 'g'),
    p('pl_gym_floor', 'Ruby Sutton', 7, ['gymnastics_g'], { k: 'upset', v: 2, text: '+2 vs strength 8+ opponents.' }, 'Floor', 'g'),
    p('pl_gym_bars', 'Elena Park', 6, ['gymnastics_g'], { k: 'perfect', v: 1, text: '+1 if strength ≥8.' }, 'Uneven bars', 'g'),
    p('pl_gym_util', 'Mila Rosen', 5, ['gymnastics_g'], { k: 'grit', v: 1, text: '+1 always.' }, 'All-around', 'g'),
    p('pl_chr_tumb', 'Skylar James', 7, ['cheer_g'], { k: 'd6_high', v: 1, text: '+1 when d6 ≥5.' }, 'Tumbler', 'g'),
    p('pl_chr_stunt', 'Naomi Hart', 6, ['cheer_g'], { k: 'with_gear', v: 1, text: '+1 when paired with Gear.' }, 'Stunt flyer', 'g'),
    p('pl_chr_util', 'Destiny Park', 5, ['cheer_g'], { k: 'grit', v: 1, text: '+1 always.' }, 'Sideline', 'g'),
    p('pl_util_h', 'Theo Nguyen', 5, null, { k: 'grit', v: 1, text: '+1 always.' }, 'Walk-on', 'b'),
    p('pl_util_i', 'Bruno Cates', 6, null, { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Captain', 'b'),
    p('pl_util_j', 'Oscar Kim', 5, null, { k: 'random', v: 2, text: '+0–2 random before roll.' }, 'Spark plug', 'b'),
    p('pl_util_k', 'Micah Bell', 4, null, { k: 'upset', v: 2, text: '+2 if opponent strength ≥8.' }, 'Underclassman', 'b'),
    p('pl_util_l', 'Jonah Price', 6, null, null, 'Tryout', 'b'),
    p('pl_util_m', 'Tiana Reed', 5, null, { k: 'grit', v: 1, text: '+1 always.' }, 'Walk-on', 'g'),
    p('pl_util_n', 'Sofia Nakamura', 6, null, { k: 'late', v: 1, text: '+1 in rounds 3–5.' }, 'Captain', 'g'),
    p('pl_util_o', 'Willow Chang', 5, null, { k: 'random', v: 2, text: '+0–2 random before roll.' }, 'Spark plug', 'g'),
    p('pl_util_p', 'Carmen Delgado', 4, null, { k: 'upset', v: 2, text: '+2 if opponent strength ≥8.' }, 'Underclassman', 'g'),
    p('pl_util_q', 'Harper Quinn', 6, null, null, 'Tryout', 'g'),
  ];

  /** Planning cards — invest in next build / season, not this round's matchup. */
  const EVENTS = [
    e('ev_injury', 'Training Room Block', null, { k: 'next_stash', v: 1, text: 'Next build: +1 stash slot this week.' }),
    e('ev_hype', 'Booster Night', null, { k: 'season_top2', v: 1, text: 'Finish top 2 this week: +1 season point.' }),
    e('ev_rain', 'Schedule Watch', null, { k: 'scout_week', text: 'See next week\'s sport in the season log.' }),
    e('ev_tech', 'Film Archive', null, { k: 'next_discard', v: 1, text: 'Next build: discard up to 3 cards.' }),
    e('ev_protest', 'Transfer Portal Peek', null, { k: 'next_recover', text: 'Next build: add 1 card from the discard pile.' }),
    e('ev_band', 'Halftime Plan', null, { k: 'next_draw', text: 'After this round: draw 1 (hand max 5).' }),
    e('ev_rival', 'Long Game', null, { k: 'next_train', v: 1, text: 'This week: +1 STR on players you play.' }),
    e('ev_steal', 'Gear Locker', null, { k: 'next_recover_gear', text: 'Next build: reclaim 1 Gear from discard if any.' }),
    e('ev_substitute', 'Fresh Legs', null, { k: 'next_draw', text: 'After this round: draw 1 (hand max 5).' }),
    e('ev_lockdown', 'Roster Depth', null, { k: 'next_stash', v: 1, text: 'Next build: +1 stash slot this week.' }),
    e('ev_curve', 'Batting Cage Rental', null, { k: 'next_train', v: 1, text: 'This week: +1 STR on players you play.' }),
    e('ev_net', 'Net Practice', null, { k: 'next_stash', v: 1, text: 'Next build: +1 stash slot this week.' }),
    e('ev_pin', 'Mat Room Key', null, { k: 'next_coach_draw', text: 'Next Coach you play: draw 1 card.' }),
    e('ev_spike', 'Spirit Camp', null, { k: 'next_coach_draw', text: 'Next Coach you play: draw 1 card.' }),
    e('ev_trail', 'Course Walk', null, { k: 'scout_week', text: 'See next week\'s sport in the log.' }),
    e('ev_beam', 'Open Gym Slot', null, { k: 'next_peek', text: 'Next build: peek top deck card (logged).' }),
    e('ev_home', 'Facility Upgrade', null, { k: 'next_market', text: 'Next build: refills market when you discard.' }),
    e('ev_fumble', 'Two-a-Day', null, { k: 'next_discard', v: 1, text: 'Next build: discard up to 3 cards.' }),
    e('ev_timeout', 'Whiteboard Week', null, { k: 'next_peek', text: 'Next build: peek top deck card (logged).' }),
    e('ev_dismiss', 'Compliance Audit', null, { k: 'rival_coach_out', text: 'Remove newest rival Coach in play.' }),
    e('ev_double', 'Double Enrollment', null, { k: 'next_draw', v: 2, text: 'After this round: draw 2 (hand max 5).' }),
    e('ev_media', 'Press Coverage', null, { k: 'season_top2', v: 1, text: 'Top 2 this week: +1 season point.' }),
    e('ev_slump', 'Mental Reset', null, { k: 'next_recover', text: 'Next build: add 1 card from discard.' }),
    e('ev_mirror', 'Alumni Clinic', null, { k: 'next_train', v: 1, text: 'This week: +1 STR on players you play.' }),
    e('ev_grass', 'Turf Care', null, { k: 'next_recover_gear', text: 'Next build: reclaim 1 Gear from discard if any.' }),
    e('ev_rally', 'Pep Club Drive', null, { k: 'next_market', text: 'Next build: refills market when you discard.' }),
    e('ev_snow', 'Indoor Plan B', null, { k: 'next_peek', text: 'Next build: peek top deck card.' }),
    e('ev_scout', 'Recruiting Board', null, { k: 'scout_week', text: 'See next week\'s sport.' }),
    e('ev_announcer', 'Sports Media Class', null, { k: 'next_discard', v: 1, text: 'Next build: discard up to 3.' }),
    e('ev_delay', 'Late Bus', null, { k: 'next_draw', text: 'After this round: draw 1.' }),
  ];

  /** Generic equipment — situational contest tricks (no sport gate on +STR). */
  const GEARS = [
    g('ge_cleats', 'Broken-in Cleats', null, { k: 'str', v: 1, text: '+1 strength.' }),
    g('ge_tape', 'Pre-wrap Tape', null, { k: 'd6', v: 1, text: 'Your d6 +1.' }),
    g('ge_gloves', 'Sticky Grip Gloves', null, { k: 'd6_high', v: 1, text: 'If d6 ≥ 4, +1 strength.' }),
    g('ge_shoes', 'Lucky Laces', null, { k: 'boost_self', v: 1, text: '+1 strength this round.' }),
    g('ge_shin', 'Borrowed Braces', null, { k: 'ground', v: 1, text: '+1 vs opponents with strength ≤6.' }),
    g('ge_knee', 'Ice Wrap', null, { k: 'weaken', v: 2, text: 'Opponent player −2 strength.' }),
    g('ge_bat', 'Weighted Bat', null, { k: 'score_chart', v: 1, text: '+1 scoring step if you win.' }),
    g('ge_singlet', 'Lucky Singlet', null, { k: 'tie_win', text: 'Win tied contests.' }),
    g('ge_spikes', 'Worn Spikes', null, { k: 'foe_weak', v: 1, text: 'Foe −1 if they won last round.' }),
    g('ge_chalk', 'Pocket Chalk', null, { k: 'str', v: 1, text: '+1 strength.' }),
    g('ge_poms', 'Team Bracelet', null, { k: 'home', v: 1, text: '+1 for home seat (low index).' }),
    g('ge_mouth', 'Mouthguard', null, { k: 'floor', text: 'Opponent d6 counts as at least 3.' }),
    g('ge_wrap', 'Compression Wrap', null, { k: 'cap', text: 'Opponent player strength max 7.' }),
    g('ge_headband', 'Captain\'s Headband', null, { k: 'win_tie', v: 1, text: '+1 strength; win ties.' }),
    g('ge_goggles', 'Fog-free Goggles', null, { k: 'intel', v: 1, text: 'Opponent d6 −1 (min 1).' }),
    g('ge_visor', 'Tinted Visor', null, { k: 'intel', v: 1, text: 'Opponent d6 −1 (min 1).' }),
    g('ge_sleeve', 'Shooting Sleeve', null, { k: 'd6_high', v: 1, text: 'If d6 ≥ 4, +1 strength.' }),
    g('ge_ankle', 'Ankle Brace', null, { k: 'score_chart', v: 1, text: '+1 scoring step if you win.' }),
    g('ge_warmup', 'Warm-up Jacket', null, { k: 'boost_self', v: 2, text: '+2 strength this round.' }),
    g('ge_belt', 'Lifting Belt', null, { k: 'weaken', v: 1, text: 'Opponent player −1 strength.' }),
    g('ge_rosin', 'Rosin Bag', null, { k: 'steal_gear', text: 'Ignore opponent gear; you +1 strength.' }),
    g('ge_flag', 'Team Pennant', null, { k: 'd6', v: 1, text: 'Your d6 +1.' }),
    g('ge_net', 'Gear Jammer', null, { k: 'skip_gear', text: 'Neither gear bonus applies.' }),
    g('ge_compass', 'Scout\'s Clipboard', null, { k: 'focus', v: 2, text: 'If their total leads, they −2 strength.' }),
    g('ge_beam_grip', 'Coin in Pocket', null, { k: 'random', v: 1, text: 'Attached player gains +0–1 random strength.' }),
    g('ge_hoodie', 'Rally Hoodie', null, { k: 'boost_self', v: 2, text: '+2 strength this round.' }),
    g('ge_bottle', 'Recovery Bottle', null, { k: 'heal', text: 'Next build: +1 stash slot.' }),
    g('ge_scarf', 'Home Scarf', null, { k: 'home', v: 1, text: '+1 for home seat (low index).' }),
    g('ge_pins', 'Rival Scouting Clips', null, { k: 'foe_weak', v: 2, text: 'Foe −2 if they won last round.' }),
    g('ge_whistle', 'Film Clicker', null, { k: 'cancel_event', text: 'Cancel opponent Event (no effect).' }),
  ];

  const COACHES = [
    c('co_hc', 'Victor Hale', 'Head coach', null, { k: 'all_str', v: 1, text: 'Your players +1 strength every round.' }),
    c('co_off', 'Darnell Reese', 'Offensive coordinator', null, { k: 'round3', v: 1, text: 'Rounds 3–5: your players +1.' }),
    c('co_hoops', 'Lena Cho', 'Basketball coach', null, { k: 'team_d6', v: 1, text: 'Your team\'s d6 rolls +1.' }),
    c('co_pitch', 'Tom Giordano', 'Pitching coach', null, { k: 'score_step', v: 1, text: '+1 scoring step when you win contests.' }),
    c('co_soc', 'Ana Marquez', 'Soccer coach', null, { k: 'all_str', v: 1, text: 'Your players +1 strength every round.' }),
    c('co_vb', 'Heather Pike', 'Volleyball coach', null, { k: 'round3', v: 1, text: 'Rounds 3–5: your players +1.' }),
    c('co_track', 'Marcus Yee', 'Sprint coach', null, { k: 'team_d6', v: 1, text: 'Your team\'s d6 rolls +1.' }),
    c('co_xc', 'Irene Falk', 'Cross country coach', null, { k: 'all_str', v: 1, text: 'Your players +1 strength every round.' }),
    c('co_mat', 'Bruno Kaczmarek', 'Wrestling coach', null, { k: 'round3', v: 2, text: 'Rounds 3–5: your players +2.' }),
    c('co_gym', 'Sylvia Tran', 'Gymnastics coach', null, { k: 'score_step', v: 1, text: '+1 scoring step when you win contests.' }),
    c('co_cheer', 'Jess Monroe', 'Spirit director', ['cheer_g'], { k: 'spirit_boost', v: 5, text: 'Cheer weeks: spirit scoring +5 when you win.' }),
    c('co_rival', 'Pat Nolan', 'Rival analyst', null, { k: 'rival_weak', v: 1, text: 'Rivals\' players −1 strength.' }),
    c('co_recruit', 'Dana Ortiz', 'Recruiting coordinator', null, { k: 'market', text: 'Refill market when you discard in build.' }),
    c('co_ad', 'Frank Calder', 'Athletic director', null, { k: 'stash', text: 'Stash limit +1 this week (3 max).' }),
    c('co_trainer', 'Dr. Kim Park', 'Sports medicine', null, { k: 'event_draw', text: 'Planning Events draw 1 extra card when played.' }),
    c('co_scout', 'Ray Delgado', 'Video scout', null, { k: 'peek_market', text: 'See extra face-up market card each build.' }),
    c('co_captain', 'Aiden Cruz', 'Player captain', null, { k: 'all_str', v: 1, text: 'Your players +1 strength every round.' }),
    c('co_halftime', 'Mo Watkins', 'Halftime coach', null, { k: 'round3', v: 2, text: 'Rounds 3–5: your players +2.' }),
    c('co_legacy', 'Gloria Marsh', 'Legacy builder', null, { k: 'season', text: 'Season points +1 when you place top 2 weekly.' }),
    c('co_youth', 'Tyler James', 'JV pipeline', null, { k: 'weak_buff', text: 'Strength ≤5 players count as 7.' }),
  ];

  const CARD_PEOPLE = {
    ev_injury: 'Athletic trainers',
    ev_hype: 'Booster club',
    ev_rain: 'Athletics office',
    ev_tech: 'Video staff',
    ev_protest: 'Compliance office',
    ev_band: 'Athletic department',
    ev_rival: 'Senior captains',
    ev_steal: 'Equipment manager',
    ev_substitute: 'JV call-ups',
    ev_lockdown: 'Roster coordinator',
    ev_curve: 'Diamond sports staff',
    ev_net: 'Volleyball program',
    ev_pin: 'Wrestling room',
    ev_spike: 'Spirit squad',
    ev_trail: 'Distance coaches',
    ev_beam: 'Gymnastics staff',
    ev_home: 'Facilities crew',
    ev_fumble: 'Strength staff',
    ev_timeout: 'Coaching staff',
    ev_dismiss: 'League office',
    ev_double: 'Registrar',
    ev_media: 'Student media',
    ev_slump: 'Sports psych',
    ev_mirror: 'Alumni network',
    ev_grass: 'Grounds crew',
    ev_rally: 'Pep club',
    ev_snow: 'Facilities',
    ev_scout: 'Recruiting office',
    ev_announcer: 'Broadcast club',
    ev_delay: 'Transportation',
  };

  const ALL_DEFS = [...PLAYERS, ...EVENTS, ...GEARS, ...COACHES];
  ALL_DEFS.forEach((d) => {
    if (d.type === 'gear') return;
    if (!d.person && CARD_PEOPLE[d.id]) d.person = CARD_PEOPLE[d.id];
  });
  const BY_ID = Object.create(null);
  ALL_DEFS.forEach((d) => { BY_ID[d.id] = d; });

  /** One copy per player; events/gear/coaches stay singleton too. */
  const RECIPE = [];
  PLAYERS.forEach((pl) => RECIPE.push([pl.id, 1]));
  EVENTS.forEach((ev) => RECIPE.push([ev.id, 1]));
  GEARS.forEach((ge) => RECIPE.push([ge.id, 1]));
  COACHES.forEach((co) => RECIPE.push([co.id, 1]));

  function buildDeckList() {
    const out = [];
    RECIPE.forEach(([id, n]) => {
      if (!BY_ID[id]) return;
      for (let i = 0; i < n; i++) out.push(id);
    });
    return out;
  }

  const CARD_IMG_V = 14;

  function cardArtUrl(defId) {
    const def = BY_ID[defId];
    const file = (def && def.portrait) || defId;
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