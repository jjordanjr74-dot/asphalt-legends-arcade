/* ============================================================================
 * Street Classics — NOSTALGIA CONTENT RUNTIME
 * ----------------------------------------------------------------------------
 * Loads the period packs in ./data/nostalgia/<pack>.json (same-origin only,
 * zero third-party requests, zero dependencies) and turns them into:
 *   • the 3D billboard set + era props the engine hangs on the buildings
 *   • the block switcher / outfit locker / Top & Marble cabinet panels
 *   • the era announcer (studio mp3 when a pack names one, else local TTS)
 *   • a deterministic, day-scoped collectible reward rule
 *
 * A pack that is missing, unreadable or half-written degrades to a built-in
 * period default for that block — the cabinet, locker and billboards keep
 * working, and the block still switches. Nothing here throws into the page.
 *
 * Exposes: window.AsphaltNostalgia
 * ==========================================================================*/
(function (root) {
  'use strict';

  var VERSION = 1;
  var NS = 'asphalt.v1';
  var STORE_KEY = NS + '.nostalgia';
  var DROP_CAP_PER_DAY = 2;
  var BEST_DROP_FLOOR = 400;      // a "personal best" must actually be a run
  var STREAK_DROP_EVERY = 3;      // 3-in-a-row, then every 3rd again
  var SLANG_GAP_MS = 6000;        // don't machine-gun the announcer

  var HOODS = [
    { hood: 'brooklyn', pack: 'brooklyn_84', label: "Brooklyn '84", emoji: '🗽', short: 'Brooklyn' },
    { hood: 'chicago', pack: 'chicago_79', label: "Chicago '79", emoji: '🎷', short: 'Chicago' },
    { hood: 'la', pack: 'crenshaw_88', label: "Crenshaw '88", emoji: '🌴', short: 'Crenshaw' },
    { hood: 'pueblo', pack: 'pueblo_86', label: "Pueblo '86", emoji: '☀️', short: 'Pueblo' }
  ];

  // ------------------------------------------------------------------ defaults
  // Period-true stand-ins, used when a pack file is absent or unreadable.
  var FALLBACK = {
    brooklyn_84: {
      pack: 'brooklyn_84', city: 'Brooklyn', era: 1984,
      palette: { asphalt: '#3b3f45', sky: '#f0b27a', accent: '#d94f30' },
      billboards: [
        { id: 'fb_bk_1', text: 'ICE COLD · TAKE THE TRAIN HOME', brand: 'Kingsboro Cola', era: 1984, colors: ['#a51c1c', '#f7ecd8'], tilt_deg: 0 },
        { id: 'fb_bk_2', text: '90-MINUTE TAPES · TWO FOR FIVE', brand: 'Fulton Tapes', era: 1984, colors: ['#20242b', '#e8c547'], tilt_deg: -3 },
        { id: 'fb_bk_3', text: 'COLD SODA · NO CREDIT', brand: "Papi's Bodega", era: 1984, colors: ['#1f6b3a', '#f4e6b8'], tilt_deg: 2 },
        { id: 'fb_bk_4', text: 'RUN THE COURT · ALL SIZES', brand: 'Sneaker Rack', era: 1984, colors: ['#1c3f74', '#f2f0e6'], tilt_deg: 0 }
      ],
      outfits: [
        { id: 'fb_of_bk_1', name: 'Stoop Regular', desc: 'Tank top, rolled jeans, high-tops by the door.', era: 1984, parts: { top: 'Tank top', bottom: 'Rolled jeans', shoes: 'High-tops', accessory: 'Barrettes' }, culturally_from: 'Bed-Stuy stoop crews' },
        { id: 'fb_of_bk_2', name: 'Double-Dutch Ready', desc: 'Sneakers laced tight for the rope.', era: 1984, parts: { top: 'Windbreaker', bottom: 'Jeans', shoes: 'Canvas sneakers', accessory: 'Rope in a crate' }, culturally_from: 'Double-dutch teams' },
        { id: 'fb_of_bk_3', name: 'Sunday Best', desc: 'Pressed shirt, polished shoes, church corner.', era: 1984, parts: { top: 'Pressed shirt', bottom: 'Slacks', shoes: 'Loafers', accessory: 'Pocket square' }, culturally_from: 'Sunday church walk' }
      ],
      collectibles: {
        marbles: [
          { id: 'fb_mb_bk_1', name: "Bed-Stuy Cat's-Eye", style: "cat's-eye", era: 1984 },
          { id: 'fb_mb_bk_2', name: 'Carnival Swirl', style: 'swirl', era: 1984 },
          { id: 'fb_mb_bk_3', name: 'Bumblebee', style: 'bumblebee', era: 1984 }
        ],
        tops: [
          { id: 'fb_tp_bk_1', name: 'Peg Top', material: 'wood', era: 1978 },
          { id: 'fb_tp_bk_2', name: 'Whip Top', material: 'wood', era: 1978 }
        ]
      },
      slang: [
        { id: 'fb_sl_bk_1', line: 'Word is bond.', meaning: 'My word is my guarantee.', audio_key: '' },
        { id: 'fb_sl_bk_2', line: 'Fresh.', meaning: 'Sharp, new, well put together.', audio_key: '' },
        { id: 'fb_sl_bk_3', line: "Son, you buggin'.", meaning: 'You are not thinking straight.', audio_key: '' }
      ],
      props: [{ id: 'fb_pr_bk_1', name: 'Boombox on the stoop rail', era: 1984, placement: 'stoop' }],
      homes: [{ id: 'fb_hm_bk_1', style: 'brownstone', era: 1892, detail: 'Iron rail worn smooth.' }]
    },
    chicago_79: {
      pack: 'chicago_79', city: 'Chicago', era: 1979,
      palette: { asphalt: '#33373b', sky: '#9fb3c4', accent: '#c2452c' },
      billboards: [
        { id: 'fb_ch_1', text: 'SOUL ALL DAY · 1450 ON YOUR DIAL', brand: 'WVON-style soul', era: 1979, colors: ['#c8102e', '#f2e3c4'], tilt_deg: 0 },
        { id: 'fb_ch_2', text: '45s · LPS · CUTOUT BIN · 99 CENTS', brand: 'Record Bin', era: 1979, colors: ['#2b1b4d', '#f2d34a'], tilt_deg: 3 },
        { id: 'fb_ch_3', text: 'RIB TIPS · MILD SAUCE · TILL TWO', brand: 'South Side Pit', era: 1979, colors: ['#6b1f12', '#f0c46a'], tilt_deg: 0 },
        { id: 'fb_ch_4', text: 'GYM SHOES · LAYAWAY OK', brand: 'Shoe Rack', era: 1979, colors: ['#1b4d3e', '#f4f1e6'], tilt_deg: -4 }
      ],
      outfits: [
        { id: 'fb_of_ch_1', name: "Steppers' Set", desc: 'Pressed slacks, two-tone shoes, hat cocked.', era: 1979, parts: { top: 'Silk shirt', bottom: 'Pressed slacks', shoes: 'Two-tone oxfords', accessory: 'Brim hat' }, culturally_from: 'South Side steppers' },
        { id: 'fb_of_ch_2', name: 'Playground Gray', desc: 'Sweats and a ball under one arm.', era: 1979, parts: { top: 'Gray sweatshirt', bottom: 'Sweatpants', shoes: 'High-tops', accessory: 'Ball bag' }, culturally_from: 'Playground runs' },
        { id: 'fb_of_ch_3', name: 'Mill-Gate Layers', desc: 'Work coat, cap, lunch pail.', era: 1979, parts: { top: 'Work coat', bottom: 'Denim', shoes: 'Steel toes', accessory: 'Lunch pail' }, culturally_from: 'Mill-gate shift change' }
      ],
      collectibles: {
        marbles: [
          { id: 'fb_mb_ch_1', name: "Lake Effect Cat's-Eye", style: "cat's-eye", era: 1979 },
          { id: 'fb_mb_ch_2', name: 'Maxwell Street Clearie', style: 'clearie', era: 1979 },
          { id: 'fb_mb_ch_3', name: 'Ball-Bearing Steelie', style: 'steelie', era: 1979 }
        ],
        tops: [
          { id: 'fb_tp_ch_1', name: 'Lithographed Tin Top', material: 'tin', era: 1979 },
          { id: 'fb_tp_ch_2', name: 'Humming Top', material: 'metal', era: 1979 }
        ]
      },
      slang: [
        { id: 'fb_sl_ch_1', line: 'The Hawk is out today.', meaning: 'Bitter cold wind off the lake.', audio_key: '' },
        { id: 'fb_sl_ch_2', line: 'Dy-no-mite!', meaning: 'That is excellent.', audio_key: '' },
        { id: 'fb_sl_ch_3', line: 'You dig?', meaning: 'Do you understand?', audio_key: '' }
      ],
      props: [{ id: 'fb_pr_ch_1', name: 'Folding chairs out for the parade', era: 1979, placement: 'street' }],
      homes: [{ id: 'fb_hm_ch_1', style: 'greystone two-flat', era: 1925, detail: 'Limestone front, coal chute in the gangway.' }]
    },
    crenshaw_88: {
      pack: 'crenshaw_88', city: 'South Central Los Angeles', era: 1988,
      palette: { asphalt: '#3a3733', sky: '#f5c98a', accent: '#2f7d8c' },
      billboards: [
        { id: 'fb_la_1', text: 'DAYTON WIRE · HYDRAULICS · SATURDAYS', brand: 'Crenshaw Custom', era: 1988, colors: ['#111827', '#ffd166'], tilt_deg: 0 },
        { id: 'fb_la_2', text: 'ROLLER RINK · BOOGIE NIGHTS · $3', brand: 'Slauson Skate', era: 1988, colors: ['#44107a', '#ffe066'], tilt_deg: -3 },
        { id: 'fb_la_3', text: 'TACOS & DONUTS · OPEN 24 HRS', brand: 'Corner Stand', era: 1988, colors: ['#fb8500', '#2b2118'], tilt_deg: 2 },
        { id: 'fb_la_4', text: 'NOW SHOWING · ONE WEEK ONLY', brand: 'Vision Theater', era: 1988, colors: ['#4d1220', '#e9d59a'], tilt_deg: 0 }
      ],
      outfits: [
        { id: 'fb_of_la_1', name: 'Khaki & Lowrider', desc: 'Pressed khakis, white tee, creased cap.', era: 1988, parts: { top: 'White tee', bottom: 'Pressed khakis', shoes: 'Chucks', accessory: 'Creased cap' }, culturally_from: 'Crenshaw lowrider clubs' },
        { id: 'fb_of_la_2', name: 'Rink Fit', desc: 'Windbreaker zipped, wheels over the shoulder.', era: 1988, parts: { top: 'Windbreaker', bottom: 'Joggers', shoes: 'Roller skates', accessory: 'Towel' }, culturally_from: 'Roller rink regulars' },
        { id: 'fb_of_la_3', name: 'Schoolyard Fit', desc: 'Jersey, shorts, laced high.', era: 1988, parts: { top: 'Mesh jersey', bottom: 'Shorts', shoes: 'High-tops', accessory: 'Sweatband' }, culturally_from: 'Schoolyard pickup games' }
      ],
      collectibles: {
        marbles: [
          { id: 'fb_mb_la_1', name: "Leimert Cat's-Eye", style: "cat's-eye", era: 1988 },
          { id: 'fb_mb_la_2', name: 'Slauson Swirl', style: 'swirl', era: 1988 },
          { id: 'fb_mb_la_3', name: 'Toothpaste Twister', style: 'toothpaste', era: 1988 }
        ],
        tops: [
          { id: 'fb_tp_la_1', name: 'Bodega Rack Top', material: 'plastic', era: 1988 },
          { id: 'fb_tp_la_2', name: 'Maple Fighter Top', material: 'wood', era: 1988 }
        ]
      },
      slang: [
        { id: 'fb_sl_la_1', line: 'That ride is clean.', meaning: 'That car is immaculate.', audio_key: '' },
        { id: 'fb_sl_la_2', line: 'Gimme some.', meaning: 'Show me some love.', audio_key: '' },
        { id: 'fb_sl_la_3', line: 'Straight trippin.', meaning: 'Acting foolish.', audio_key: '' }
      ],
      props: [{ id: 'fb_pr_la_1', name: 'Lowrider idling at the curb', era: 1988, placement: 'street' }],
      homes: [{ id: 'fb_hm_la_1', style: 'stucco bungalow', era: 1925, detail: 'Bougainvillea over the porch, chain-link gate.' }]
    },
    pueblo_86: {
      pack: 'pueblo_86', city: 'Pueblo', era: 1986,
      palette: { asphalt: '#3d3a37', sky: '#ffd166', accent: '#b5471f' },
      billboards: [
        { id: 'fb_pb_1', text: 'ROASTED GREEN CHILE · PUEBLO GROWN', brand: 'Sloper Diner', era: 1986, colors: ['#38b000', '#fefae0'], tilt_deg: 0 },
        { id: 'fb_pb_2', text: 'STEEL CITY PRIDE · UNION MADE', brand: 'Bessemer Club', era: 1986, colors: ['#0077b6', '#ffd166'], tilt_deg: -2 },
        { id: 'fb_pb_3', text: 'DEPOT CAFE · PIE BY THE SLICE', brand: 'Union Ave Depot', era: 1986, colors: ['#d90429', '#f2e8cf'], tilt_deg: 0 },
        { id: 'fb_pb_4', text: 'HIGH DESERT SUN · SWIM ALL DAY', brand: 'City Pool', era: 1986, colors: ['#0096c7', '#ffe066'], tilt_deg: 3 }
      ],
      outfits: [
        { id: 'fb_of_pb_1', name: 'Mill Shift', desc: 'Denim jacket, work boots, cap creased flat.', era: 1986, parts: { top: 'Denim jacket', bottom: 'Work jeans', shoes: 'Work boots', accessory: 'Mill cap' }, culturally_from: 'Bessemer mill families' },
        { id: 'fb_of_pb_2', name: 'Pool Day', desc: 'Towel roll, flip-flops, sunscreen nose.', era: 1986, parts: { top: 'Sun tee', bottom: 'Swim trunks', shoes: 'Flip-flops', accessory: 'Towel roll' }, culturally_from: 'City pool summers' },
        { id: 'fb_of_pb_3', name: 'Fair Fit', desc: 'Boots, hat, prize rabbit under one arm.', era: 1986, parts: { top: 'Flannel', bottom: 'Jeans', shoes: 'Ropers', accessory: 'Straw hat' }, culturally_from: 'County fair week' }
      ],
      collectibles: {
        marbles: [
          { id: 'fb_mb_pb_1', name: 'Arkansas River Agate', style: 'agate', era: 1986 },
          { id: 'fb_mb_pb_2', name: 'Fairground Swirl', style: 'swirl', era: 1986 },
          { id: 'fb_mb_pb_3', name: 'Pee-Wee Shooter', style: 'peewee', era: 1986 }
        ],
        tops: [
          { id: 'fb_tp_pb_1', name: 'Chalkware Top', material: 'clay', era: 1986 },
          { id: 'fb_tp_pb_2', name: 'Whip Top', material: 'wood', era: 1986 }
        ]
      },
      slang: [
        { id: 'fb_sl_pb_1', line: 'Right on.', meaning: 'Agreed, that is good.', audio_key: '' },
        { id: 'fb_sl_pb_2', line: "Let's blow this pop stand.", meaning: 'Time to leave.', audio_key: '' },
        { id: 'fb_sl_pb_3', line: 'Chillin\u2019 like a villain.', meaning: 'Relaxing with style.', audio_key: '' }
      ],
      props: [{ id: 'fb_pr_pb_1', name: 'Charcoal grill on the driveway', era: 1986, placement: 'street' }],
      homes: [{ id: 'fb_hm_pb_1', style: 'brick bungalow', era: 1948, detail: 'Swamp cooler in the window, chile ristras on the porch.' }]
    }
  };

  // Studio recordings that actually exist in assets/voice/ (keys of its manifest).
  // A pack slang line may name one of these in audio_key; anything else uses TTS.
  var VOICE_KEYS = {
    box_hit: 1, brooklyn_84: 1, car_on_block: 1, chicago_79: 1, combo_fire: 1, crenshaw_88: 1,
    double_hit: 1, foursquare_mode: 1, fs_ace: 1, fs_king: 1, fs_out: 1, hood_brooklyn: 1,
    hood_chicago: 1, hood_la: 1, hood_pueblo: 1, hydrant_splash: 1, intro_block: 1,
    jacks_fumble: 1, jacks_mode: 1, jacks_sweep: 1, jacks_win: 1, king_crowned: 1,
    marble_knockout: 1, marbles_clear: 1, marbles_knock: 1, marbles_miss: 1, marbles_mode: 1,
    mode_foursquare: 1, mode_jacks: 1, mode_marbles: 1, mode_skully: 1, mode_stoopball: 1,
    pueblo_86: 1, rival_turn: 1, sewer_homer: 1, skully_bump: 1, skully_hit: 1,
    skully_killer: 1, skully_mode: 1, skully_skull: 1, skully_win: 1, stoop_double: 1,
    stoop_homer: 1, stoop_out: 1, stoop_single: 1, stoop_triple: 1, stoopball_mode: 1,
    victory: 1, welcome: 1
  };

  // Marble styles we can render as a CSS orb without shipping an image.
  var MARBLE_GRAD = {
    "cat's-eye": 'radial-gradient(circle at 34% 30%, #fff7d6 0 16%, #f5a623 16% 34%, #2e8b57 34% 55%, #f5f5f0 55%)',
    swirl: 'radial-gradient(circle at 32% 28%, #ffffff 0 12%, #ff4d8d 12% 34%, #4d6bff 34% 58%, #ffd166 58%)',
    clearie: 'radial-gradient(circle at 34% 30%, #ffffff 0 22%, #bfe6f2 22% 60%, #7fb7c9 60%)',
    solid: 'radial-gradient(circle at 34% 30%, #ffd1d1 0 14%, #e63946 14% 70%, #8d1c26 70%)',
    bumblebee: 'radial-gradient(circle at 32% 28%, #fff3b0 0 14%, #ffd166 14% 40%, #2b2b2b 40% 62%, #ffd166 62%)',
    'onion skin': 'radial-gradient(circle at 34% 30%, #fdfff5 0 18%, #e9e7d4 18% 48%, #c8c4a8 48%)',
    toothpaste: 'radial-gradient(circle at 32% 28%, #ffffff 0 14%, #9be7ff 14% 38%, #ffffff 38% 62%, #46c2e0 62%)',
    steelie: 'radial-gradient(circle at 34% 30%, #f2f5f8 0 16%, #aab4c0 16% 52%, #5c6672 52%)',
    peewee: 'radial-gradient(circle at 34% 30%, #fff6d6 0 18%, #ffb703 18% 60%, #b5651d 60%)',
    agate: 'radial-gradient(circle at 34% 30%, #f3e0c5 0 16%, #b07d4a 16% 44%, #6b4423 44% 72%, #d9c3a5 72%)'
  };

  var TOP_MATERIAL_MARK = { wood: '🪵', tin: '🥫', metal: '⚙️', plastic: '🧴', clay: '🏺' };

  var CAP_COLORS = ['#F4C430', '#FF5E7E', '#2EC4B6', '#1B9AAA', '#E4572E', '#7B2CBF', '#38B000', '#FF9F1C', '#00B4D8', '#BC4749'];

  // ------------------------------------------------------------------ helpers
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function str(v, fb) { return (typeof v === 'string' && v.trim()) ? v : fb; }
  function clampInt(v, lo, hi, fb) {
    var n = typeof v === 'number' && isFinite(v) ? Math.round(v) : fb;
    return Math.max(lo, Math.min(hi, n));
  }
  function isHex(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v); }
  function hash(text) {
    var h = 2166136261;
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function utcDay(ms) {
    var d = new Date(typeof ms === 'number' ? ms : Date.now());
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  function luminance(hex) {
    if (!isHex(hex)) return 0.5;
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16) / 255;
    var g = parseInt(h.slice(2, 4), 16) / 255;
    var b = parseInt(h.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrastPair(seed) {
    var wax = CAP_COLORS[hash(seed) % CAP_COLORS.length];
    var rim = luminance(wax) > 0.55 ? '#1C1613' : '#FFFDF7';
    return { fill: wax, stroke: rim };
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  // ------------------------------------------------------------------ storage
  function makeStore() {
    var sys = root.AsphaltSystems;
    if (sys && sys.store && typeof sys.store.get === 'function' && typeof sys.store.set === 'function') {
      return {
        kind: 'systems',
        get: function (k) { try { return sys.store.get(k); } catch (e) { return null; } },
        set: function (k, v) { try { return sys.store.set(k, v); } catch (e) { return false; } }
      };
    }
    try {
      var ls = root.localStorage;
      if (ls) {
        var probe = STORE_KEY + '.probe';
        ls.setItem(probe, '1');
        ls.removeItem(probe);
        return {
          kind: 'localStorage',
          get: function (k) { try { return ls.getItem(k); } catch (e) { return null; } },
          set: function (k, v) { try { ls.setItem(k, v); return true; } catch (e) { return false; } }
        };
      }
    } catch (e) { /* private mode / blocked */ }
    var mem = {};
    return {
      kind: 'memory',
      get: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      set: function (k, v) { mem[k] = String(v); return false; }
    };
  }

  var store = makeStore();

  function loadState() {
    var raw = null;
    try { raw = store.get(STORE_KEY); } catch (e) { raw = null; }
    var s = null;
    try { s = raw ? JSON.parse(raw) : null; } catch (e) { s = null; }
    if (!isObj(s)) s = {};
    return {
      v: VERSION,
      current: typeof s.current === 'string' ? s.current : 'brooklyn_84',
      equipped: isObj(s.equipped) ? s.equipped : {},
      owned: isObj(s.owned) ? s.owned : {},
      progress: isObj(s.progress) ? s.progress : {},
      daily: isObj(s.daily) ? s.daily : {}
    };
  }

  var state = loadState();
  var saveOk = true;
  function save() {
    try {
      saveOk = store.set(STORE_KEY, JSON.stringify(state)) !== false;
    } catch (e) { saveOk = false; }
    return saveOk;
  }

  // ------------------------------------------------------------------ packs
  var packs = {};            // packId -> normalized pack
  var packStatus = {};       // packId -> 'pack' | 'fallback' | 'loading'
  var listeners = [];
  var version = 0;
  var lastLoadedAt = 0;

  function hoodEntry(key) {
    for (var i = 0; i < HOODS.length; i++) {
      if (HOODS[i].hood === key || HOODS[i].pack === key) return HOODS[i];
    }
    return HOODS[0];
  }
  function hoodForPack(packId) { return hoodEntry(packId).hood; }
  function packForHood(hoodKey) { return hoodEntry(hoodKey).pack; }

  function normalizeItems(list, required, extra) {
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!isObj(it)) continue;
      var ok = true;
      for (var r = 0; r < required.length; r++) {
        if (!(required[r] in it)) { ok = false; break; }
      }
      if (!ok || typeof it.id !== 'string' || !it.id) continue;
      var copy = {};
      for (var k in it) if (Object.prototype.hasOwnProperty.call(it, k)) copy[k] = it[k];
      if (extra) extra(copy);
      out.push(copy);
    }
    return out;
  }

  function normalizePack(raw, id) {
    var fb = FALLBACK[packIdSafe(id)] || FALLBACK.brooklyn_84;
    if (!isObj(raw)) return null;
    var pal = isObj(raw.palette) ? raw.palette : {};
    var pack = {
      pack: typeof raw.pack === 'string' ? raw.pack : id,
      city: str(raw.city, fb.city),
      era: clampInt(raw.era, 1900, 1999, fb.era),
      palette: {
        asphalt: isHex(pal.asphalt) ? pal.asphalt : fb.palette.asphalt,
        sky: isHex(pal.sky) ? pal.sky : fb.palette.sky,
        accent: isHex(pal.accent) ? pal.accent : fb.palette.accent
      },
      billboards: normalizeItems(raw.billboards, ['id', 'text'], function (b) {
        b.text = str(b.text, '');
        b.brand = str(b.brand, '');
        b.colors = Array.isArray(b.colors) ? b.colors.filter(isHex) : [];
        b.tilt_deg = typeof b.tilt_deg === 'number' && isFinite(b.tilt_deg) ? Math.max(-20, Math.min(20, b.tilt_deg)) : 0;
      }).filter(function (b) { return !!b.text; }),
      outfits: normalizeItems(raw.outfits, ['id', 'name'], function (o) {
        o.parts = isObj(o.parts) ? o.parts : {};
        o.desc = str(o.desc, '');
        o.culturally_from = str(o.culturally_from, '');
      }),
      cars: Array.isArray(raw.cars) ? raw.cars.filter(isObj) : [],
      slang: normalizeItems(raw.slang, ['id', 'line'], function (s) {
        s.audio_key = typeof s.audio_key === 'string' ? s.audio_key : '';
        s.meaning = str(s.meaning, '');
      }),
      props: normalizeItems(raw.props, ['id', 'name'], function (p) {
        p.placement = typeof p.placement === 'string' ? p.placement : 'street';
      }),
      homes: Array.isArray(raw.homes) ? raw.homes.filter(isObj) : [],
      collectibles: { marbles: [], tops: [] }
    };

    var col = isObj(raw.collectibles) ? raw.collectibles : {};
    pack.collectibles.marbles = normalizeItems(col.marbles, ['id', 'name'], function (m) {
      m.style = typeof m.style === 'string' ? m.style : 'swirl';
    });
    pack.collectibles.tops = normalizeItems(col.tops, ['id', 'name'], function (t) {
      t.material = typeof t.material === 'string' ? t.material : 'wood';
    });

    // Section-level degradation: a pack may still be mid-write.
    if (!pack.billboards.length) pack.billboards = fb.billboards.slice();
    if (!pack.outfits.length) pack.outfits = fb.outfits.slice();
    if (!pack.slang.length) pack.slang = fb.slang.slice();
    if (!pack.collectibles.marbles.length) pack.collectibles.marbles = fb.collectibles.marbles.slice();
    if (!pack.collectibles.tops.length) pack.collectibles.tops = fb.collectibles.tops.slice();
    if (!pack.props.length) pack.props = (fb.props || []).slice();
    return pack;
  }

  function packIdSafe(id) { return FALLBACK[id] ? id : 'brooklyn_84'; }

  function useFallback(id, reason) {
    var fb = FALLBACK[id];
    if (!fb) return;
    packs[id] = normalizePack(fb, id) || fb;
    packStatus[id] = reason || 'fallback';
  }

  function fetchDirect(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  /**
   * Fetch the pack files from a throwaway worker when the platform allows it.
   * Rationale: an absent optional pack is a normal state (pack authors work in
   * parallel), and a worker keeps that best-effort probe from surfacing as a
   * console error on the page. Everything still falls back to plain fetch.
   */
  function fetchViaWorker(urls) {
    return new Promise(function (resolve, reject) {
      if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || !root.URL || !root.URL.createObjectURL) {
        reject(new Error('no worker'));
        return;
      }
      var src = 'self.onmessage=function(e){var out=[];var ps=e.data.map(function(u){' +
        "return fetch(u,{cache:'no-store'}).then(function(r){return {url:u,ok:r.ok,status:r.status,text:r.ok?null:''}}).catch(function(err){return {url:u,error:String(err)};});" +
        '});Promise.all(ps).then(function(r){self.postMessage(r);});};';
      var worker = null;
      var url = null;
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { worker && worker.terminate(); } catch (e) {}
        reject(new Error('timeout'));
      }, 2500);
      try {
        url = root.URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        worker = new Worker(url);
      } catch (e) {
        clearTimeout(timer);
        reject(e);
        return;
      }
      worker.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { worker.terminate(); } catch (e) {}
        reject(new Error('worker error'));
      };
      worker.onmessage = function (ev) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { worker.terminate(); } catch (e) {}
        try { root.URL.revokeObjectURL(url); } catch (e) {}
        resolve(Array.isArray(ev.data) ? ev.data : null);
      };
      try {
        worker.postMessage(urls.map(function (u) { return new root.URL(u, root.location.href).href; }));
      } catch (e) {
        done = true;
        clearTimeout(timer);
        try { worker.terminate(); } catch (e2) {}
        reject(e);
      }
    });
  }

  function loadPacks() {
    var ids = HOODS.map(function (h) { return h.pack; });
    ids.forEach(function (id) {
      if (!packs[id]) {
        useFallback(id, 'loading');
      }
      packStatus[id] = 'loading';
    });
    var urls = ids.map(function (id) { return './data/nostalgia/' + id + '.json'; });

    var viaWorker = fetchViaWorker(urls).then(function (list) {
      if (!list) throw new Error('no list');
      return Promise.all(list.map(function (res, i) {
        if (!res || res.error || !res.ok) return Promise.resolve(null);
        return fetchDirect(urls[i]).catch(function () { return null; });
      }));
    });

    return viaWorker.catch(function () {
      // No worker path available: plain same-origin fetch, still guarded.
      return Promise.all(urls.map(function (u) {
        return fetchDirect(u).catch(function () { return null; });
      }));
    }).then(function (raws) {
      ids.forEach(function (id, i) {
        var raw = raws[i];
        var norm = raw ? normalizePack(raw, id) : null;
        if (norm) {
          packs[id] = norm;
          packStatus[id] = 'pack';
        } else {
          useFallback(id, 'fallback');
        }
      });
      lastLoadedAt = Date.now();
      version++;
      save();
      emit({ type: 'packs' });
      return packs;
    }).catch(function () {
      ids.forEach(function (id) { useFallback(id, 'fallback'); });
      version++;
      emit({ type: 'packs' });
      return packs;
    });
  }

  // ------------------------------------------------------------------ queries
  function current() { return state.current; }
  function currentPack() { return packs[state.current] || packs.brooklyn_84 || FALLBACK.brooklyn_84; }

  function billboardSet() {
    var p = currentPack();
    return (p.billboards || []).slice(0, 8);
  }
  function slangList() { return (currentPack().slang || []).slice(); }
  function outfitList() { return (currentPack().outfits || []).slice(); }
  function marbleList() { return (currentPack().collectibles && currentPack().collectibles.marbles) || []; }
  function topList() { return (currentPack().collectibles && currentPack().collectibles.tops) || []; }
  function palette() {
    var p = currentPack();
    return p.palette || FALLBACK.brooklyn_84.palette;
  }
  function propList() { return (currentPack().props || []).slice(); }

  function equippedOutfit() {
    var p = currentPack();
    var id = state.equipped[state.current];
    var list = p.outfits || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function capColors() {
    var o = equippedOutfit();
    if (!o) return contrastPair('default|' + state.current);
    return contrastPair(o.id + '|' + (o.name || ''));
  }

  function ownedSet(packId, kind) {
    var bucket = state.owned[packId];
    if (!isObj(bucket)) return {};
    var arr = bucket[kind];
    var out = {};
    if (Array.isArray(arr)) for (var i = 0; i < arr.length; i++) out[arr[i]] = 1;
    return out;
  }
  function isOwned(kind, id) { return !!ownedSet(state.current, kind)[id]; }
  function ownedCount() {
    var m = ownedSet(state.current, 'marbles');
    var t = ownedSet(state.current, 'tops');
    return { marbles: Object.keys(m).length, tops: Object.keys(t).length };
  }

  function dailyFor(packId, day) {
    var d = state.daily[packId];
    if (!isObj(d) || d.day !== day) {
      d = { day: day, drops: 0, lastStreak: 0 };
      state.daily[packId] = d;
    }
    if (typeof d.drops !== 'number') d.drops = 0;
    if (typeof d.lastStreak !== 'number') d.lastStreak = 0;
    return d;
  }

  /**
   * Deterministic collectible drop.
   * The item is a pure function of (UTC day, pack, kind, run mode, drop number),
   * so the same day always yields the same award for the same trigger — no
   * randomness the player can farm by reloading.
   */
  function awardDrop(kind, reason, mode) {
    var day = utcDay();
    var d = dailyFor(state.current, day);
    if (d.drops >= DROP_CAP_PER_DAY) return null;
    var pool = (kind === 'tops' ? topList() : marbleList()).slice();
    var own = ownedSet(state.current, kind);
    var fresh = pool.filter(function (it) { return !own[it.id]; });
    if (!fresh.length) return null;
    var idx = hash([day, state.current, kind, mode || '-', d.drops, reason || ''].join('|')) % fresh.length;
    var item = fresh[idx];
    state.owned[state.current] = state.owned[state.current] || {};
    var arr = state.owned[state.current][kind];
    if (!Array.isArray(arr)) arr = [];
    if (arr.indexOf(item.id) === -1) arr.push(item.id);
    state.owned[state.current][kind] = arr;
    d.drops += 1;
    save();
    version++;
    emit({ type: 'drop', kind: kind, item: item, reason: reason });
    return { kind: kind, item: item, reason: reason };
  }

  /**
   * Called from the HUD tick. Cheap: only reacts on a threshold crossing.
   * Returns { drop, best } when something actually happened.
   */
  function notePlay(mode, score, streak) {
    var s = typeof score === 'number' && isFinite(score) ? Math.max(0, Math.round(score)) : 0;
    var k = typeof streak === 'number' && isFinite(streak) ? Math.max(0, Math.round(streak)) : 0;
    var packId = state.current;
    var prog = isObj(state.progress[packId]) ? state.progress[packId] : (state.progress[packId] = { best: {}, lastStreakDrop: 0 });
    if (!isObj(prog.best)) prog.best = {};
    if (typeof prog.lastStreakDrop !== 'number') prog.lastStreakDrop = 0;
    var m = typeof mode === 'string' ? mode : 'skully';
    var prevBest = typeof prog.best[m] === 'number' ? prog.best[m] : 0;

    var isBest = s > prevBest && s >= BEST_DROP_FLOOR;
    var streakHit = k >= STREAK_DROP_EVERY && k % STREAK_DROP_EVERY === 0 && k !== prog.lastStreakDrop;

    if (!isBest && !streakHit) return null;

    if (isBest) prog.best[m] = s;
    if (streakHit) prog.lastStreakDrop = k;

    var reason = isBest ? 'best' : 'streak';
    var kind = (hash([utcDay(), packId, m, reason].join('|')) % 2) === 0 ? 'marbles' : 'tops';
    var drop = awardDrop(kind, reason, m);
    if (!drop) {
      save();
      return { drop: null, best: isBest };
    }
    return { drop: drop, best: isBest };
  }

  // ------------------------------------------------------------------ announcer
  var lastSpokenAt = 0;

  function speak(line, clip) {
    if (!line) return false;
    if (typeof root.__asphaltAnnounce === 'function') {
      try { root.__asphaltAnnounce(line, clip || ''); return true; } catch (e) { /* fall through */ }
    }
    var cap = document.getElementById('announcerCaption');
    if (cap) {
      cap.textContent = line;
      cap.hidden = false;
      clearTimeout(cap._nostT);
      cap._nostT = setTimeout(function () { cap.hidden = true; }, 4200);
    }
    return true;
  }

  function slangLine(seed) {
    var list = slangList();
    if (!list.length) return null;
    return list[hash(seed) % list.length];
  }

  /** Speak a line from the pack for this block. reason: 'entry' | 'drop' | 'best' | 'streak'. */
  function speakSlang(reason) {
    var now = Date.now();
    if (reason !== 'entry' && now - lastSpokenAt < SLANG_GAP_MS) return null;
    var seed = [utcDay(), state.current, reason || 'entry', Math.floor(now / 60000)].join('|');
    var item = slangLine(seed);
    if (!item) return null;
    lastSpokenAt = now;
    var clip = WORD_CLIP(item.audio_key);
    speak(item.line, clip);
    return item;
  }

  /** Only map an audio_key to a clip when that recording really exists. */
  function WORD_CLIP(key) {
    if (typeof key !== 'string' || !key) return '';
    var bare = key.replace(/^.*\//, '').replace(/\.mp3$/i, '');
    return VOICE_KEYS[bare] ? bare : '';
  }

  // ------------------------------------------------------------------ UI
  var ui = { mounted: false };

  function byId(id) { return document.getElementById(id); }

  function renderBlockPicker() {
    var sel = byId('blockSwitcher');
    if (sel) {
      var html = HOODS.map(function (h) {
        return '<option value="' + esc(h.pack) + '">' + esc(h.emoji + ' ' + h.label) + '</option>';
      }).join('');
      if (sel.getAttribute('data-built') !== 'v1') {
        sel.innerHTML = html;
        sel.setAttribute('data-built', 'v1');
      }
      if (sel.value !== state.current) sel.value = state.current;
    }
    var legend = byId('blockPickerMeta');
    if (legend) {
      var p = currentPack();
      var status = packStatus[state.current];
      legend.textContent = (p.city || '') + ' · ' + (p.era || '') +
        (status === 'pack' ? ' · pack loaded' : ' · offline default');
    }
  }

  function outfitSwatches(o) {
    var c = contrastPair(o.id + '|' + (o.name || ''));
    return '<span class="nost-cap" style="--cap-fill:' + esc(c.fill) + ';--cap-rim:' + esc(c.stroke) + '" aria-hidden="true"></span>';
  }

  function renderLocker() {
    var grid = byId('lockerGrid');
    if (!grid) return;
    var list = outfitList();
    var equipped = state.equipped[state.current];
    var html = list.map(function (o) {
      var on = o.id === equipped;
      var parts = o.parts || {};
      var sub = [parts.top, parts.bottom, parts.shoes, parts.accessory].filter(Boolean).slice(0, 3).join(' · ');
      return '<button type="button" class="nost-card' + (on ? ' selected' : '') + '"' +
        ' data-outfit="' + esc(o.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
        ' aria-label="' + esc((on ? 'Equipped: ' : 'Equip ') + o.name) + '">' +
        '<span class="nost-card-head">' + outfitSwatches(o) +
        '<span class="nost-card-name">' + esc(o.name) + '</span></span>' +
        '<span class="nost-card-sub">' + esc(sub || o.desc || '') + '</span>' +
        '<span class="nost-card-meta">' + esc(o.culturally_from || ('Era ' + (o.era || currentPack().era))) + '</span>' +
        '</button>';
    }).join('');
    grid.innerHTML = html;

    var meta = byId('lockerMeta');
    if (meta) {
      var cur = equippedOutfit();
      meta.textContent = cur ? cur.name : 'street clothes';
    }
    var note = byId('lockerNote');
    if (note) {
      var cur2 = equippedOutfit();
      note.textContent = cur2
        ? (cur2.desc || '') + (cur2.culturally_from ? ' — ' + cur2.culturally_from : '')
        : 'Pick a fit — your bottlecap token takes its colors onto the street.';
    }
  }

  function marbleOrb(style) {
    var bg = MARBLE_GRAD[style] || MARBLE_GRAD.swirl;
    return '<span class="nost-orb" style="--orb:' + esc(bg) + '" aria-hidden="true"></span>';
  }

  function renderCabinet() {
    var grid = byId('cabinetGrid');
    if (!grid) return;
    var ownM = ownedSet(state.current, 'marbles');
    var ownT = ownedSet(state.current, 'tops');
    var cards = [];

    marbleList().forEach(function (m) {
      var on = !!ownM[m.id];
      cards.push('<li class="nost-card collectible' + (on ? ' owned' : ' locked') + '">' +
        marbleOrb(m.style) +
        '<span class="nost-card-name">' + esc(m.name) + '</span>' +
        '<span class="nost-card-sub">' + esc((m.style || 'marble') + ' · ' + (m.era || '')) + '</span>' +
        '<span class="nost-state">' + (on ? '★ Owned' : '🔒 Locked') + '</span>' +
        '</li>');
    });
    topList().forEach(function (t) {
      var on = !!ownT[t.id];
      cards.push('<li class="nost-card collectible top' + (on ? ' owned' : ' locked') + '">' +
        '<span class="nost-orb top" style="--orb:radial-gradient(circle at 34% 30%, #fff4cf 0 22%, #c98b3a 22% 62%, #6b4423 62%)" aria-hidden="true">' +
        esc(TOP_MATERIAL_MARK[t.material] || '🔩') + '</span>' +
        '<span class="nost-card-name">' + esc(t.name) + '</span>' +
        '<span class="nost-card-sub">' + esc((t.material || 'wood') + ' · ' + (t.era || '')) + '</span>' +
        '<span class="nost-state">' + (on ? '★ Owned' : '🔒 Locked') + '</span>' +
        '</li>');
    });
    grid.innerHTML = cards.join('');

    var counts = ownedCount();
    var meta = byId('cabinetMeta');
    if (meta) meta.textContent = (counts.marbles + counts.tops) + ' owned · ' + (marbleList().length + topList().length) + ' in this block';
    var note = byId('cabinetNote');
    if (note) {
      var d = dailyFor(state.current, utcDay());
      var left = Math.max(0, DROP_CAP_PER_DAY - d.drops);
      var dl = byId('cabinetDropLine');
      if (dl) dl.textContent = left + ' drop' + (left === 1 ? '' : 's') + ' left today · personal best or ' + STREAK_DROP_EVERY + '-in-a-row';
      note.textContent = 'A personal best (400+ pts) or a ' + STREAK_DROP_EVERY +
        '-in-a-row streak turns over one marble or top from this block. The pick is fixed per day, so nothing is re-rolled.';
    }
  }

  function renderAll() {
    renderBlockPicker();
    renderLocker();
    renderCabinet();
    applyTheme();
  }

  function applyTheme() {
    var pal = palette();
    var el = document.documentElement;
    if (!el || !el.style || !el.style.setProperty) return;
    el.style.setProperty('--nostalgia-accent', pal.accent);
    el.style.setProperty('--nostalgia-asphalt', pal.asphalt);
    el.style.setProperty('--nostalgia-sky', pal.sky);
    el.setAttribute('data-block', state.current);
  }

  function equipOutfit(id) {
    var list = outfitList();
    var found = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) found = list[i];
    if (!found) return null;
    state.equipped[state.current] = id;
    save();
    version++;
    emit({ type: 'outfit', outfit: found });
    var c = capColors();
    try {
      root.dispatchEvent(new CustomEvent('asphalt:outfit', { detail: { fill: c.fill, stroke: c.stroke, name: found.name, id: found.id } }));
    } catch (e) { /* CustomEvent unsupported: colors still flow through capColors() */ }
    renderLocker();
    return found;
  }

  function setNeighborhood(key, opts) {
    var entry = hoodEntry(key);
    var changed = state.current !== entry.pack;
    state.current = entry.pack;
    if (changed || (opts && opts.force)) {
      save();
      version++;
      emit({ type: 'block', pack: entry.pack, hood: entry.hood });
      renderAll();
      if (!opts || opts.silent !== true) speakSlang('entry');
    }
    return entry;
  }

  /** Mirror the game's own hood switch into the nostalgia layer (never loops).
   *  Silent: the caller (switchHood) owns the announcement so a block change is
   *  never doubled up. */
  function setHood(hoodKey) {
    if (hoodForPack(state.current) === hoodKey) return state.current;
    return setNeighborhood(hoodKey, { silent: true });
  }

  function on(cb) {
    if (typeof cb !== 'function') return function () {};
    listeners.push(cb);
    return function () {
      var i = listeners.indexOf(cb);
      if (i !== -1) listeners.splice(i, 1);
    };
  }
  function emit(change) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](change); } catch (e) { /* a bad listener can't break the game */ }
    }
  }

  // ------------------------------------------------------------------ wiring
  function wirePanels() {
    var lockerGrid = byId('lockerGrid');
    if (lockerGrid && !lockerGrid.__wired) {
      lockerGrid.__wired = true;
      lockerGrid.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-outfit]') : null;
        if (!btn || !lockerGrid.contains(btn)) return;
        var id = btn.getAttribute('data-outfit');
        if (equipOutfit(id)) {
          if (typeof root.flashMessage === 'function') root.flashMessage('LOCKER: ' + (equippedOutfit() || {}).name);
          speakSlang('outfit');
        }
      });
      lockerGrid.addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
        var cards = Array.prototype.slice.call(lockerGrid.querySelectorAll('[data-outfit]'));
        var i = cards.indexOf(document.activeElement);
        if (i === -1) return;
        ev.preventDefault();
        var next = cards[(i + (ev.key === 'ArrowRight' ? 1 : cards.length - 1)) % cards.length];
        if (next) next.focus();
      });
    }

    var sel = byId('blockSwitcher');
    if (sel && !sel.__wired) {
      sel.__wired = true;
      sel.addEventListener('change', function () {
        var entry = hoodEntry(sel.value);
        if (typeof root.switchHood === 'function') {
          var btn = document.querySelector('.hood-btn[data-hood="' + entry.hood + '"]');
          if (entry.pack === state.current) return;
          root.switchHood(entry.hood, btn || null);
        } else {
          setNeighborhood(entry.hood);
        }
      });
    }

    ['lockerToggle', 'cabinetToggle'].forEach(function (id) {
      var btn = byId(id);
      if (!btn || btn.__wired) return;
      btn.__wired = true;
      btn.addEventListener('click', function () {
        var body = byId(btn.getAttribute('aria-controls'));
        if (!body) return;
        var open = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!open));
        body.hidden = open;
        btn.classList.toggle('collapsed', open);
      });
    });
  }

  function mount() {
    if (ui.mounted) return;
    ui.mounted = true;
    wirePanels();
    renderAll();
    on(function (change) {
      if (change.type === 'packs') renderAll();
      if (change.type === 'block') renderAll();
      if (change.type === 'drop') { renderCabinet(); }
    });
  }

  // ------------------------------------------------------------------ public API
  var API = {
    version: 0,
    get packs() { return packs; },
    get current() { return state.current; },
    get status() { return { kind: store.kind, persistent: store.kind !== 'memory', loadedAt: lastLoadedAt, saveOk: saveOk }; },
    HOODS: HOODS,
    packStatus: function () {
      var out = {};
      HOODS.forEach(function (h) { out[h.pack] = packStatus[h.pack] || 'unknown'; });
      return out;
    },
    packForHood: packForHood,
    hoodForPack: hoodForPack,
    setNeighborhood: setNeighborhood,
    setHood: setHood,
    currentPack: currentPack,
    currentBillboards: billboardSet,
    currentSlang: slangList,
    currentOutfits: outfitList,
    currentCars: function () { return (currentPack().cars || []).slice(); },
    currentProps: propList,
    collectibles: function () { return { marbles: marbleList().slice(), tops: topList().slice() }; },
    palette: palette,
    billboardSet: billboardSet,
    capColors: capColors,
    equippedOutfit: equippedOutfit,
    equipOutfit: equipOutfit,
    isOwned: isOwned,
    ownedCount: ownedCount,
    notePlay: notePlay,
    awardDrop: awardDrop,
    speakSlang: speakSlang,
    // Read-only snapshot for the release/UI gates.
    debug: function () {
      var c = ownedCount();
      return {
        current: state.current,
        status: packStatus[state.current] || 'unknown',
        loaded: HOODS.filter(function (h) { return packStatus[h.pack] === 'pack'; }).map(function (h) { return h.pack; }),
        billboards: billboardSet().map(function (b) { return b.id + ':' + b.text; }),
        billboardCount: billboardSet().length,
        outfits: outfitList().length,
        equipped: state.equipped[state.current] || null,
        cap: capColors(),
        marbles: marbleList().length,
        tops: topList().length,
        owned: c,
        slang: slangList().length,
        storage: store.kind
      };
    },
    mount: mount,
    on: on
  };

  // version is a live counter for the 3D engine's cheap change check
  Object.defineProperty(API, 'version', { get: function () { return version; }, enumerable: true });
  Object.defineProperty(API, 'state', { get: function () { return state; }, enumerable: true });

  root.AsphaltNostalgia = API;

  function boot() {
    mount();
    loadPacks().then(function () {
      if (typeof root.__asphaltAfterPacks === 'function') {
        try { root.__asphaltAfterPacks(); } catch (e) {}
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : this);
