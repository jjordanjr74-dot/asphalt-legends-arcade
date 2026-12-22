/* ============================================================================
 * Asphalt Legends Arcade — shareable result card (1200x630)
 * ----------------------------------------------------------------------------
 * Draws a golden-hour block postcard entirely from primitives: gradients,
 * rectangles, arcs and text. No external images, no web fonts, no fetch, so a
 * canvas drawn from file:// and from a static same-origin host is never CORS
 * tainted and toBlob()/toDataURL() always work.
 *
 * Layout is a pure function (headless-safe, no DOM) so the card contract can be
 * unit-tested in Node; only render/download/share touch a canvas.
 *
 *   AsphaltShareCard.layout(spec)    -> {width, height, texts, colors, type, filename}
 *   AsphaltShareCard.render(spec)    -> Promise<Blob> (browser only)
 *   AsphaltShareCard.download(spec)  -> triggers a PNG download
 *   AsphaltShareCard.share(spec)     -> navigator.share(files) or download
 * ==========================================================================*/
(function (root) {
  'use strict';

  var WIDTH = 1200;
  var HEIGHT = 630;

  var MODE_LABELS = {
    skully: 'Skully · 1-to-13',
    foursquare: 'Four Square · King Server',
    stoopball: 'Stoop Ball · 3-Sewer Derby',
    marbles: 'Ring Taw Marbles',
    jacks: 'Bodega Jacks'
  };
  var MODE_SHORT = {
    skully: 'Skully', foursquare: 'Four Square', stoopball: 'Stoop Ball',
    marbles: 'Marbles', jacks: 'Jacks'
  };

  var HOODS = {
    brooklyn: { label: "Brooklyn '84", sub: 'Bed-Stuy brownstones', sky: ['#FFE0A3', '#F2803C', '#2B1A4A'], accent: '#E04724' },
    chicago: { label: "Chicago '79", sky: ['#F6C87B', '#D9663E', '#231B3B'], accent: '#B23A1E' },
    la: { label: "Crenshaw '88", sub: 'Palm Blvd golden hour', sky: ['#FFD9A0', '#F07C50', '#3A1E4D'], accent: '#C93D6B' },
    pueblo: { label: "Pueblo '86", sub: 'Bessemer steel block', sky: ['#FFE9B8', '#E9913F', '#2A2036'], accent: '#A9552A' }
  };

  // The nostalgic one-liners. Deliberately specific, never a hard sell.
  var LINES = [
    'Streetlights came on. Nobody went home.',
    'Wax cap in your pocket, hose water on your sneakers.',
    'The stoop was the dugout and the curb was the plate.',
    'Two squares, one King, and a Spaldeen that never died.',
    'Chalk dust, Popsicle sticks, and a perfect summer evening.',
    'We did not have a scoreboard. We had older kids keeping score.',
    'Same block, same games, thirty years later.',
    'Pass it to your cousin. That is how it always worked.'
  ];

  var BADGES = {
    pb: 'NEW BLOCK BEST',
    duel: 'GHOST DUEL',
    party: 'BLOCK PARTY',
    card: 'BLOCK RECORD'
  };

  // ------------------------------------------------------------------ helpers
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function clampInt(v, min, max, fallback) {
    var n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n)) n = fallback === undefined ? min : fallback;
    n = Math.floor(n);
    return Math.max(min, Math.min(max, n));
  }

  function fmt(n) {
    return String(clampInt(n, 0, 99999999, 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function hash32(str) {
    var s = String(str);
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i) & 0xff;
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return h >>> 0;
  }

  function normHandle(raw) {
    var s = String(raw == null ? '' : raw).replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
    return s.slice(0, 16);
  }

  function normMode(raw) {
    var s = String(raw == null ? '' : raw).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (s === '4square' || s === 'four' || s === 'square') return 'foursquare';
    if (s === 'stoop') return 'stoopball';
    if (s === 'marble') return 'marbles';
    if (s === 'jack') return 'jacks';
    return MODE_LABELS[s] ? s : 'skully';
  }

  function normHood(raw) {
    var s = String(raw == null ? '' : raw).toLowerCase().replace(/[^a-z]/g, '');
    // Own-property check only: 'constructor' is inherited from Object.prototype and is truthy,
    // which used to pass the whitelist and then throw on hoodInfo.sky.
    return Object.prototype.hasOwnProperty.call(HOODS, s) ? s : 'brooklyn';
  }

  function dateLabel(ms) {
    var d = isNum(ms) ? new Date(ms) : new Date();
    var months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ' ' + d.getUTCFullYear();
  }

  function pickLine(spec) {
    var seed = hash32([spec.mode, spec.score, spec.hood, spec.badge].join('|'));
    return LINES[seed % LINES.length];
  }

  /**
   * Pure card contract. No canvas, no document: callable in Node, used by the
   * tests to pin the 1200x630 size, the text set and the filename.
   */
  function layout(spec) {
    var s = spec && typeof spec === 'object' ? spec : {};
    var mode = normMode(s.mode);
    var hood = normHood(s.hood !== undefined ? s.hood : s.neighborhood);
    var score = clampInt(s.score, 0, 99999999, 0);
    var streak = clampInt(s.streak, 0, 999, 0);
    var badgeKey = (s.badge && Object.prototype.hasOwnProperty.call(BADGES, s.badge)) ? s.badge : (s.best ? 'pb' : 'card');
    var hoodInfo = HOODS[hood];
    var line = typeof s.line === 'string' && s.line ? s.line.slice(0, 96) : pickLine({ mode: mode, score: score, hood: hood, badge: badgeKey });
    var handle = normHandle(s.handle) || 'A NEIGHBOR';

    return {
      width: WIDTH,
      height: HEIGHT,
      size: { width: WIDTH, height: HEIGHT, ratio: +(WIDTH / HEIGHT).toFixed(4) },
      mode: mode,
      modeLabel: MODE_LABELS[mode],
      modeShort: MODE_SHORT[mode],
      hood: hood,
      hoodLabel: hoodInfo.label,
      hoodSub: hoodInfo.sub || '',
      score: score,
      scoreText: fmt(score),
      streak: streak,
      streakText: streak > 0 ? streak + '🔥' : '',
      handle: handle,
      badge: BADGES[badgeKey],
      badgeKey: badgeKey,
      headline: line,
      dateLabel: dateLabel(s.ts),
      footer: 'ASPHALT LEGENDS · 5-IN-1 STREET ARCADE',
      subFooter: 'No accounts. No servers. Pass it down the block.',
      colors: {
        sky0: hoodInfo.sky[0],
        sky1: hoodInfo.sky[1],
        sky2: hoodInfo.sky[2],
        accent: hoodInfo.accent,
        paper: '#FFF8E1',
        ink: '#1C1613',
        sidewalk: '#E7D9BC',
        brownstone: '#7A3B2E',
        brownstoneLit: '#9C5140'
      },
      type: {
        scorePx: 168,
        scoreLabelPx: 26,
        headlinePx: 40,
        metaPx: 24,
        badgePx: 20,
        footerPx: 18
      },
      filename: 'asphalt-' + hood + '-' + mode + '-' + score + '.png'
    };
  }

  // ------------------------------------------------------------------- paint
  function roundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth, maxLines) {
    var words = String(text).split(/\s+/);
    var lines = [];
    var current = '';
    for (var i = 0; i < words.length; i++) {
      var next = current ? current + ' ' + words[i] : words[i];
      if (ctx.measureText(next).width <= maxWidth || !current) {
        current = next;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length === maxLines) break;
      }
    }
    if (lines.length < maxLines && current) lines.push(current);
    return lines.slice(0, maxLines);
  }

  function draw(ctx, spec) {
    var card = layout(spec);
    var c = card.colors;

    // sky
    var sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, c.sky0);
    sky.addColorStop(0.55, c.sky1);
    sky.addColorStop(1, c.sky2);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // sun + rings
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#FFF3C4';
    ctx.beginPath();
    ctx.arc(940, 250, 210, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#FFE9A8';
    ctx.beginPath();
    ctx.arc(940, 250, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // brownstone silhouette row
    var baseY = HEIGHT - 128;
    var heights = [190, 250, 210, 275, 225, 200, 245];
    var x = -20;
    for (var i = 0; i < heights.length; i++) {
      var w = 190;
      var h = heights[i];
      ctx.fillStyle = i % 2 === 0 ? c.brownstone : c.brownstoneLit;
      ctx.fillRect(x, baseY - h, w, h);
      // cornice
      ctx.fillStyle = 'rgba(28,22,19,0.35)';
      ctx.fillRect(x, baseY - h, w, 14);
      // windows
      ctx.fillStyle = 'rgba(255,233,168,0.55)';
      for (var wy = baseY - h + 36; wy < baseY - 30; wy += 48) {
        for (var wx = x + 22; wx < x + w - 30; wx += 46) {
          ctx.fillRect(wx, wy, 22, 28);
        }
      }
      x += w + 8;
    }

    // sidewalk
    ctx.fillStyle = c.sidewalk;
    ctx.fillRect(0, baseY, WIDTH, HEIGHT - baseY);
    ctx.strokeStyle = 'rgba(28,22,19,0.25)';
    ctx.lineWidth = 3;
    for (var sx = 0; sx < WIDTH; sx += 96) {
      ctx.beginPath();
      ctx.moveTo(sx, baseY);
      ctx.lineTo(sx - 24, HEIGHT);
      ctx.stroke();
    }

    // chalk skully board on the sidewalk (row of boxes)
    ctx.strokeStyle = 'rgba(28,23,20,0.55)';
    ctx.lineWidth = 3;
    var board = [3, 2, 3];
    var box = 26;
    for (var br = 0; br < board.length; br++) {
      for (var bc = 0; bc < board[br]; bc++) {
        ctx.strokeRect(96 + bc * (box + 4), baseY + 22 + br * (box + 4), box, box);
      }
    }

    // badge pill
    ctx.save();
    ctx.fillStyle = c.ink;
    roundRect(ctx, 64, 56, 22 + card.badge.length * 12, 42, 21);
    ctx.fill();
    ctx.fillStyle = '#FFE066';
    ctx.font = '800 ' + card.type.badgePx + 'px "Arial Black", Impact, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.badge, 80, 78);
    ctx.restore();

    // date + footer brand, top right
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,19,0.75)';
    ctx.font = '800 ' + card.type.metaPx + 'px "Plus Jakarta Sans", system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(card.dateLabel, WIDTH - 64, 62);
    ctx.restore();

    // score block
    ctx.save();
    ctx.fillStyle = c.ink;
    ctx.textBaseline = 'alphabetic';
    ctx.font = '900 ' + card.type.scorePx + 'px "Arial Black", Impact, system-ui, sans-serif';
    ctx.fillText(card.scoreText, 58, 330);
    ctx.font = '800 ' + card.type.scoreLabelPx + 'px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(28,22,19,0.72)';
    ctx.fillText('PTS ON THE BLOCK' + (card.streakText ? ' · ' + card.streakText : ''), 64, 372);
    ctx.restore();

    // headline (wrapped, max 2 lines)
    ctx.save();
    ctx.fillStyle = c.ink;
    ctx.font = 'italic 700 ' + card.type.headlinePx + 'px Georgia, "Times New Roman", serif';
    var lines = wrapText(ctx, card.headline, WIDTH - 140, 2);
    for (var li = 0; li < lines.length; li++) {
      ctx.fillText(lines[li], 64, 436 + li * 50);
    }
    ctx.restore();

    // bottom strip: neighborhood + handle
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,19,0.88)';
    ctx.fillRect(0, HEIGHT - 62, WIDTH, 62);
    ctx.fillStyle = '#FFF8E1';
    ctx.textBaseline = 'middle';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(card.hoodLabel + ' · ' + card.modeShort, 64, HEIGHT - 31);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFE066';
    ctx.fillText('@' + card.handle, WIDTH - 64, HEIGHT - 31);
    ctx.restore();

    // thin accent rule
    ctx.fillStyle = c.accent;
    ctx.fillRect(64, 392, 120, 6);

    return card;
  }

  // ------------------------------------------------------------------ output
  function createCanvas() {
    if (typeof document === 'undefined') return null;
    var canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    return canvas;
  }

  function dataUrlToBlob(dataUrl) {
    var parts = String(dataUrl).split(',');
    var mime = (parts[0].match(/:(.*?);/) || [null, 'image/png'])[1];
    var bin = root.atob ? root.atob(parts[1]) : '';
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) { resolve(blob || null); }, 'image/png');
      } else {
        try { resolve(dataUrlToBlob(canvas.toDataURL('image/png'))); } catch (e) { resolve(null); }
      }
    });
  }

  /**
   * Render the PNG. Resolves null when there is no DOM (headless), so callers
   * can feature-detect without a try/catch.
   */
  function render(spec) {
    var canvas = createCanvas();
    if (!canvas) return Promise.resolve(null);
    var ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    try {
      draw(ctx, spec);
    } catch (e) {
      return Promise.resolve(null);
    }
    return canvasToBlob(canvas);
  }

  function saveBlob(blob, filename) {
    if (!blob || typeof document === 'undefined') return false;
    try {
      var url = (root.URL || root.webkitURL).createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { a.parentNode.removeChild(a); } catch (e) {}
        try { (root.URL || root.webkitURL).revokeObjectURL(url); } catch (e) {}
      }, 4000);
      return true;
    } catch (e) {
      return false;
    }
  }

  function download(spec) {
    var card = layout(spec);
    return render(spec).then(function (blob) {
      return saveBlob(blob, card.filename);
    });
  }

  function share(spec) {
    var card = layout(spec);
    return render(spec).then(function (blob) {
      if (!blob) return { ok: false, reason: 'no_canvas' };
      var file = null;
      try {
        if (typeof File === 'function') file = new File([blob], card.filename, { type: 'image/png' });
      } catch (e) { file = null; }
      var nav = root.navigator || {};
      if (file && nav.canShare && nav.canShare({ files: [file] }) && nav.share) {
        return nav.share({
          files: [file],
          title: card.hoodLabel + ' · ' + card.scoreText + ' PTS',
          text: card.headline
        }).then(function () { return { ok: true, reason: 'shared', filename: card.filename }; })
          .catch(function () { return { ok: false, reason: 'share_aborted', filename: card.filename }; });
      }
      var saved = saveBlob(blob, card.filename);
      return { ok: saved, reason: saved ? 'downloaded' : 'download_blocked', filename: card.filename };
    });
  }

  // Share card spec straight from a duel run (keeps the two modules decoupled).
  function fromRun(run, extra) {
    var r = run && typeof run === 'object' ? run : {};
    var e = extra || {};
    return layout({
      mode: r.mode,
      score: r.score,
      streak: r.streak,
      hood: r.hood || e.hood,
      handle: e.handle || r.who,
      badge: e.badge || (e.duel ? 'duel' : 'card'),
      ts: e.ts
    });
  }

  var API = {
    WIDTH: WIDTH,
    HEIGHT: HEIGHT,
    MODE_LABELS: MODE_LABELS,
    HOODS: HOODS,
    LINES: LINES,
    BADGES: BADGES,
    layout: layout,
    draw: draw,
    render: render,
    download: download,
    share: share,
    fromRun: fromRun,
    fmt: fmt,
    hash32: hash32
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.AsphaltShareCard = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
