// charts.js — the dashboard's own SVG charts. No network, no library: every chart is a small
// function that takes the radar data and returns an SVG element. Loaded before app.js.
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  // The SVG namespace string above is a JS string literal, never an import or an HTML attribute.

  function svgEl(tag, attrs) {
    var node = document.createElementNS(NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'text') node.textContent = attrs[k];
        else node.setAttribute(k, attrs[k]);
      });
    }
    return node;
  }

  // A short dollar figure for an axis or a bar label.
  function usdShort(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(0) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }

  // Trim a category name to fit a chart label without splitting it mid-word where avoidable.
  function trim(s, n) {
    if (s.length <= n) return s;
    var cut = s.slice(0, n - 1);
    var sp = cut.lastIndexOf(' ');
    if (sp > n - 6) cut = cut.slice(0, sp);
    return cut + '…';
  }

  // Implied value by category: a horizontal bar chart of the median implied value per category,
  // for the categories with at least two rows. Watchlist rows are gold, early rows green.
  function categoryChart(rows, watchSet) {
    var byCat = {};
    rows.forEach(function (r) {
      var c = r.category || '(none)';
      (byCat[c] = byCat[c] || []).push(r);
    });
    var entries = Object.keys(byCat).map(function (c) {
      var list = byCat[c];
      var sorted = list.map(function (r) { return r.implied_value_usd; }).sort(function (a, b) { return a - b; });
      var m = Math.floor(sorted.length / 2);
      var med = sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
      var watchN = list.filter(function (r) { return watchSet[r.slug]; }).length;
      return { cat: c, med: med, n: list.length, watch: watchN };
    }).filter(function (e) { return e.n >= 2; })
      .sort(function (a, b) { return b.med - a.med; })
      .slice(0, 10);

    var W = 460, rowH = 26, padL = 130, padR = 70, padT = 8, padB = 8;
    var H = padT + padB + entries.length * rowH;
    var max = entries.length ? entries[0].med : 1;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Median implied value by category' });
    entries.forEach(function (e, i) {
      var y = padT + i * rowH;
      var w = Math.max(2, Math.round((e.med / max) * (W - padL - padR)));
      var color = e.watch > 0 ? 'var(--gold)' : 'var(--accent)';
      svg.appendChild(svgEl('text', { x: 0, y: y + 16, 'font-size': 11, fill: 'var(--ink-soft)' }));
      svg.lastChild.textContent = trim(e.cat, 21);
      svg.appendChild(svgEl('rect', { x: padL, y: y + 4, width: W - padL - padR, height: 14, rx: 3, fill: 'var(--line-soft)' }));
      svg.appendChild(svgEl('rect', { x: padL, y: y + 4, width: w, height: 14, rx: 3, fill: color }));
      var t = svgEl('text', { x: W - padR + 6, y: y + 16, 'font-size': 11, fill: 'var(--muted)', 'text-anchor': 'start' });
      t.textContent = usdShort(e.med);
      svg.appendChild(t);
    });
    return svg;
  }

  // TVL-vs-implied scatter: x = TVL (log), y = implied (log), watchlist gold, early green.
  function scatterChart(rows, watchSet) {
    var W = 460, H = 300, padL = 52, padR = 14, padT = 14, padB = 34;
    var xs = rows.map(function (r) { return Math.max(1, r.tvl_usd); });
    var ys = rows.map(function (r) { return Math.max(1, r.implied_value_usd); });
    var xmin = Math.log10(Math.min.apply(null, xs)), xmax = Math.log10(Math.max.apply(null, xs));
    var ymin = Math.log10(Math.min.apply(null, ys)), ymax = Math.log10(Math.max.apply(null, ys));
    if (xmax === xmin) xmax = xmin + 1;
    if (ymax === ymin) ymax = ymin + 1;
    var sx = function (v) { return padL + ((Math.log10(Math.max(1, v)) - xmin) / (xmax - xmin)) * (W - padL - padR); };
    var sy = function (v) { return H - padB - ((Math.log10(Math.max(1, v)) - ymin) / (ymax - ymin)) * (H - padT - padB); };
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'TVL versus implied value, watchlist and early' });
    // gridlines
    [0, 0.5, 1].forEach(function (f) {
      var y = padT + f * (H - padT - padB);
      svg.appendChild(svgEl('line', { x1: padL, y1: y, x2: W - padR, y2: y, stroke: 'var(--line-soft)', 'stroke-width': 1 }));
    });
    rows.forEach(function (r) {
      var watch = !!watchSet[r.slug];
      var c = svgEl('circle', {
        cx: sx(r.tvl_usd).toFixed(1), cy: sy(r.implied_value_usd).toFixed(1), r: watch ? 3.6 : 2.6,
        fill: watch ? 'var(--gold)' : 'var(--accent)', 'fill-opacity': watch ? 0.9 : 0.55
      });
      var t = svgEl('title');
      t.textContent = r.name + ' — TVL ' + usdShort(r.tvl_usd) + ', implied ' + usdShort(r.implied_value_usd) + (watch ? ' (watchlist)' : ' (early)');
      c.appendChild(t);
      svg.appendChild(c);
    });
    // axis labels
    var xl = svgEl('text', { x: padL, y: H - 8, 'font-size': 10, fill: 'var(--muted)' });
    xl.textContent = usdShort(Math.pow(10, xmin)) + ' TVL';
    svg.appendChild(xl);
    var xr = svgEl('text', { x: W - padR, y: H - 8, 'font-size': 10, fill: 'var(--muted)', 'text-anchor': 'end' });
    xr.textContent = usdShort(Math.pow(10, xmax));
    svg.appendChild(xr);
    var yt = svgEl('text', { x: 4, y: padT + 4, 'font-size': 10, fill: 'var(--muted)' });
    yt.textContent = usdShort(Math.pow(10, ymax)) + ' implied';
    svg.appendChild(yt);
    return svg;
  }

  // Growth histogram: buckets of 7d change across the board.
  function growthChart(rows) {
    var buckets = [
      { label: '<-20%', lo: -Infinity, hi: -20 },
      { label: '-20..0', lo: -20, hi: 0 },
      { label: '0..20', lo: 0, hi: 20 },
      { label: '20..60', lo: 20, hi: 60 },
      { label: '60..120', lo: 60, hi: 120 },
      { label: '>120', lo: 120, hi: Infinity }
    ];
    var counts = buckets.map(function () { return 0; });
    rows.forEach(function (r) {
      var g = r.change_7d;
      if (g === null || g === undefined) return;
      for (var i = 0; i < buckets.length; i++) {
        if (g >= buckets[i].lo && g < buckets[i].hi) { counts[i]++; return; }
      }
    });
    var W = 460, H = 220, padL = 40, padR = 12, padT = 12, padB = 30;
    var max = Math.max.apply(null, counts.concat([1]));
    var bw = (W - padL - padR) / buckets.length;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Distribution of seven-day TVL change' });
    buckets.forEach(function (b, i) {
      var h = Math.round((counts[i] / max) * (H - padT - padB));
      var x = padL + i * bw + 6;
      svg.appendChild(svgEl('rect', { x: x, y: H - padB - h, width: bw - 12, height: h, rx: 3, fill: i < 2 ? 'var(--warn)' : 'var(--accent)', 'fill-opacity': 0.85 }));
      var t = svgEl('text', { x: x + (bw - 12) / 2, y: H - padB - h - 4, 'font-size': 10, fill: 'var(--ink-soft)', 'text-anchor': 'middle' });
      t.textContent = String(counts[i]);
      svg.appendChild(t);
      var l = svgEl('text', { x: x + (bw - 12) / 2, y: H - 10, 'font-size': 9.5, fill: 'var(--muted)', 'text-anchor': 'middle' });
      l.textContent = b.label;
      svg.appendChild(l);
      var t2 = svgEl('title');
      t2.textContent = b.label + ': ' + counts[i] + ' protocols';
      svg.lastChild.appendChild(t2);
    });
    return svg;
  }

  window.RADAR_CHARTS = { category: categoryChart, scatter: scatterChart, growth: growthChart, usdShort: usdShort };
})();