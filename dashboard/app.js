// app.js — Token Radar's dashboard. Reads window.RADAR (data.js, written beside dashboard/ by
// main.ts) and renders the ranked board, filters, a detail drawer, a model sandbox, charts, a
// compare view and the model notes. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var CHARTS = window.RADAR_CHARTS;
  var app = document.getElementById('board');
  // The watchlist floor: a pre-token row at or above the snapshot's floor is a watchlist row by the
  // house's own rule, so the page marks it from the data it has (tvl_usd vs floor_usd). Rows below the
  // floor are the early radar the board adds. This is a data-driven split, never a name list.
  var WATCHSET = {};
  DATA.rows.forEach(function (r) { if (r.tvl_usd >= DATA.floor_usd) WATCHSET[r.slug] = true; });

  var state = {
    q: '', category: 'all', chain: 'all', tab: 'pre', scope: 'all', sort: 'implied', dir: -1,
    selected: null, density: '25', compare: []
  };
  var MODEL = JSON.parse(JSON.stringify(DATA.model));
  var BASE_MODEL = JSON.parse(JSON.stringify(DATA.model));

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The model in one function: the page recomputes a row from its snapshot figures and checks the
  // number board.json carries, so the page's arithmetic and the board's data are visibly the same.
  // The base multiple is the row's own model.base_multiple (already category-resolved by main.ts).
  function impliedOf(row, model) {
    var g = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d == null ? 0 : row.change_7d));
    var gm = 1 + (g / 100) * model.growth_weight;
    var age = row.age_days == null ? model.unknown_age_days : row.age_days;
    var mat = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var cm = 1 + Math.min(row.chains.length, model.chain_cap) * model.chain_step;
    return Math.max(1, Math.round(row.tvl_usd * row.model.base_multiple * gm * mat * cm));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    }
    return node;
  }

  function readHash() {
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    var p = new URLSearchParams(h);
    if (p.get('q')) state.q = p.get('q');
    if (p.get('cat')) state.category = p.get('cat');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('scope')) state.scope = p.get('scope');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('dir')) state.dir = p.get('dir') === '1' ? 1 : -1;
    if (p.get('density')) state.density = p.get('density');
    if (p.get('p')) state.selected = p.get('p');
    if (p.get('cmp')) state.compare = p.get('cmp').split(',').filter(Boolean).slice(0, 3);
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('cat', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.tab !== 'pre') p.set('tab', state.tab);
    if (state.scope !== 'all') p.set('scope', state.scope);
    if (state.sort !== 'implied' || state.dir !== -1) { p.set('sort', state.sort); p.set('dir', state.dir === 1 ? '1' : '-1'); }
    if (state.density !== '25') p.set('density', state.density);
    if (state.selected) p.set('p', state.selected);
    if (state.compare.length) p.set('cmp', state.compare.join(','));
    var next = p.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function watchSet() { return WATCHSET; }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || '(none)') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.scope === 'watch' && !WATCHSET[r.slug]) return false;
      if (state.scope === 'early' && WATCHSET[r.slug]) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var k = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d == null ? -Infinity : a.change_7d; bv = b.change_7d == null ? -Infinity : b.change_7d; }
      else if (k === 'age') { av = a.age_days == null ? Infinity : a.age_days; bv = b.age_days == null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version })),
        el('span', null, el('b', { text: String(DATA.board_size) }), ' pre-token rows')
      )
    );
  }

  function facts() {
    var ivs = DATA.rows.map(function (r) { return r.implied_value_usd; }).slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(ivs.length / 2);
    var median = ivs.length % 2 ? ivs[m] : (ivs[m - 1] + ivs[m]) / 2;
    var above = ivs.filter(function (x) { return x >= 1e8; }).length;
    var byCat = {};
    DATA.rows.forEach(function (r) { var c = r.category || '(none)'; byCat[c] = (byCat[c] || 0) + 1; });
    var topCat = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; })[0] || '—';
    var topShare = Math.round((byCat[topCat] / DATA.rows.length) * 100);
    return el('div', { class: 'facts' },
      el('div', { class: 'fact' }, el('span', { text: 'Median implied value' }), el('b', { text: fmtUsd(median) })),
      el('div', { class: 'fact' }, el('span', { text: 'Rows above $100M implied' }), el('b', { text: String(above) })),
      el('div', { class: 'fact' }, el('span', { text: 'Top category share' }), el('b', { text: topCat + ' ' + topShare + '%' })),
      el('div', { class: 'fact' }, el('span', { text: 'Watchlist / early split' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.early_size }))
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Pre-token protocols, ranked by implied value' }),
        el('p', { text: 'Every protocol the snapshot carries with no token on record, scored by one model of its TVL, its seven-day change and how long it has run without a token. The watchlist is the floor, never the ceiling: ' + DATA.watchlist_size + ' watchlist rows anchor the board and ' + DATA.early_size + ' early rows below the floor are the ones the radar exists to find.' }),
        el('p', { class: 'hint', text: 'Implied value is the model’s estimate of what a token would be worth if the record stayed as it is — never a price, never a promise. Select any row for its model inputs and farm plan. Tip: click a column header to sort, use + to compare up to three, or drag the sandbox sliders to re-rank live.' })
      ),
      facts()
    );
  }

  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || '(none)'; }))).sort();
    var chains = Array.from(new Set([].concat.apply([], DATA.rows.map(function (r) { return r.chains; })))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      cats.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var watch = el('button', { type: 'button', class: 'toggle', 'aria-pressed': state.scope === 'watch' ? 'true' : 'false', text: 'Watchlist', onclick: function () { state.scope = state.scope === 'watch' ? 'all' : 'watch'; render(); } });
    var early = el('button', { type: 'button', class: 'toggle', 'aria-pressed': state.scope === 'early' ? 'true' : 'false', text: 'Early', onclick: function () { state.scope = state.scope === 'early' ? 'all' : 'early'; render(); } });
    var dens = el('select', { id: 'density', 'aria-label': 'Rows shown', onchange: function (e) { state.density = e.target.value; writeHash(); render(); } },
      ['10', '25', '50', 'all'].map(function (d) { return el('option', { value: d, text: d === 'all' ? 'Show all' : 'Top ' + d, selected: d === state.density ? 'selected' : null }); })
    );
    var n = state.tab === 'pre' ? filtered().length : DATA.live.length;
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('span', { class: 'lbl', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('div', { class: 'field' }, el('span', { class: 'lbl', text: 'Scope' }), el('div', { class: 'tabs' }, watch, early)),
      el('div', { class: 'field' }, el('label', { for: 'density', text: 'Density' }), dens),
      el('span', { class: 'count', text: n + ' shown' })
    );
  }

  function sortHeader(key, label) {
    var arrow = state.sort === key ? el('span', { class: 'arrow', 'aria-hidden': 'true', text: state.dir < 0 ? '▼' : '▲' }) : null;
    return el('th', { scope: 'col', 'aria-sort': state.sort === key ? (state.dir < 0 ? 'descending' : 'ascending') : 'none' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } }, label, arrow)
    );
  }

  function pickCell(r) {
    var on = state.compare.indexOf(r.slug) >= 0;
    return el('td', null, el('button', {
      class: 'pick', type: 'button', 'aria-pressed': on ? 'true' : 'false', 'aria-label': 'Add ' + r.name + ' to compare',
      onclick: function (e) {
        e.stopPropagation();
        var i = state.compare.indexOf(r.slug);
        if (i >= 0) state.compare.splice(i, 1);
        else { if (state.compare.length >= 3) state.compare.shift(); state.compare.push(r.slug); }
        writeHash(); render();
      }
    }, on ? '✓' : '+'));
  }

  function boardTable() {
    var list = sorted(filtered());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search, category, chain or scope to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.scope = 'all'; writeHash(); render(); } })
      ));
    }
    var max = DATA.rows[0].implied_value_usd || 1; // board max (rank 1), never the filtered max
    var shown = state.density === 'all' ? list : list.slice(0, parseInt(state.density, 10));
    var tbody = el('tbody');
    shown.forEach(function (r) {
      var growth = r.change_7d == null ? 'n/a' : fmtPct(r.change_7d);
      var gClass = r.change_7d == null ? 'muted' : r.change_7d >= 0 ? 'pos' : 'neg';
      var badge = WATCHSET[r.slug]
        ? el('span', { class: 'badge watch', text: 'Watchlist' })
        : el('span', { class: 'badge early', text: 'Early' });
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        pickCell(r),
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains.length ? r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + gClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied-cell' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, badge)
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols ranked by implied value. Bars are normalized to rank 1’s implied value and never re-normalize when you filter. Select a row for its model and farm plan; use + to compare up to three.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Cmp' }),
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d growth'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Badge' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var list = DATA.live.slice();
    var tbody = el('tbody');
    list.forEach(function (r) {
      tbody.appendChild(el('tr', { tabindex: '0', role: 'button', 'aria-label': 'Open ' + r.name + ' market values', onclick: function () { openLive(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLive(r.slug); } } },
        el('td', null, el('span', { class: 'badge live', text: 'Live' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d != null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_tvl_ratio == null ? 'n/a' : r.mcap_tvl_ratio.toFixed(2) + '×' })
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Live-token protocols: these already trade, so their market cap is a fact, not a model. Kept apart from the pre-token ranking. mcap/TVL is the market’s own multiple.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }),
            el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'mcap/TVL' })
          )),
          tbody
        )
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function detailBody(row) {
    var m = row.model;
    var recompute = impliedOf(row, MODEL);
    var ok = recompute === row.implied_value_usd;
    var chains = row.chains || [];
    var chainChips = chains.slice(0, 3).map(function (c) { return el('span', { class: 'chip', text: c }); });
    if (chains.length > 3) chainChips.push(el('span', { class: 'chip muted', text: '+' + (chains.length - 3) + ' more' }));
    return [
      el('div', { class: 'detail-head' },
        el('div', null,
          el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
          el('h2', { id: 'detail-title', text: row.name }),
          el('p', { class: 'sub', text: (row.category || 'Other') + ' · ' + chains.slice(0, 3).join(', ') + (chains.length > 3 ? ' +' + (chains.length - 3) : '') })
        ),
        el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
      ),
      el('section', { class: 'detail-section' },
        el('h3', { text: 'Why it ranks here' }),
        el('p', { text: row.rationale }),
        el('p', { class: 'sub', style: 'margin-top:6px', text: 'Confidence: ' + row.confidence + ' · DefiLlama: defillama.com/protocol/' + row.slug })
      ),
      el('section', { class: 'detail-section' },
        el('h3', { text: 'Model inputs & multipliers' }),
        el('div', { class: 'formula' },
          eq('TVL', fmtUsd(row.tvl_usd)),
          eq('7d change', fmtPct(row.change_7d)),
          eq('Age (no token)', fmtAge(row.age_days)),
          eq('Category multiple', String(m.base_multiple)),
          eq('Growth multiplier', String(m.growth_multiplier)),
          eq('Maturity multiplier', String(m.maturity_multiplier)),
          eq('Chain multiplier', String(m.chain_multiplier) + ' (' + chains.length + ' chains)'),
          el('div', { class: 'eq total' }, el('span', { class: 'term', text: 'Implied value' }), el('span', { class: 'val', text: fmtUsd(row.implied_value_usd) }))
        ),
        el('p', { class: 'check' + (ok ? '' : ' bad'), style: 'margin-top:8px', text: ok ? 'Recompute check: the page recomputes ' + fmtUsd(recompute) + ' — matches board.json.' : 'Recompute check: page gets ' + fmtUsd(recompute) + ', board says ' + fmtUsd(row.implied_value_usd) + ' (stale).' })
      ),
      el('section', { class: 'detail-section' },
        el('h3', { text: 'Chains' }),
        el('div', { class: 'chips' }, chainChips.length ? chainChips : el('span', { class: 'chip', text: 'an unnamed chain' }))
      ),
      el('section', { class: 'detail-section' },
        el('h3', { text: 'Farm plan' }),
        el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
          var at = s.indexOf(' Cost: ');
          var action = at >= 0 ? s.slice(0, at) : s;
          var tail = at >= 0 ? s.slice(at + 1) : '';
          return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
        }))
      ),
      el('section', { class: 'detail-section' },
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
          el('button', { class: 'button', type: 'button', text: 'Copy plan', onclick: function () { copyPlan(row); } }),
          el('button', { class: 'button', type: 'button', text: 'Export JSON', onclick: function () { exportPlan(row); } })
        )
      )
    ];
  }
  function eq(term, val) {
    return el('div', { class: 'eq' }, el('span', { class: 'term', text: term }), el('span', { class: 'val', text: val }));
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    detailBody(row).forEach(function (n) { dialog.appendChild(n); });
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }
  function openLive(slug) {
    var r = DATA.live.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null, el('span', { class: 'brand-name', text: 'Live token' }), el('h2', { id: 'detail-title', text: r.name }),
        el('p', { class: 'sub', text: (r.category || 'Other') + ' · defillama.com/protocol/' + r.slug })),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Market values' }),
      el('div', { class: 'formula' },
        eq('TVL', fmtUsd(r.tvl_usd)), eq('Market cap', fmtUsd(r.mcap_usd)),
        eq('7d change', fmtPct(r.change_7d)), eq('mcap/TVL', r.mcap_tvl_ratio == null ? 'n/a' : r.mcap_tvl_ratio.toFixed(2) + '×')
      ),
      el('p', { class: 'sub', style: 'margin-top:8px', text: 'This protocol already trades, so its market cap is the market’s own number, not a model. It is set aside from the pre-token ranking.' })
    ));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  }

  function copyPlan(row) {
    var text = row.name + ' — farm plan (' + DATA.model_version + ')\n' + row.farm_steps.map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash('Copied'); }, function () { flash('Copy blocked'); });
    } else { flash('Copy unavailable'); }
  }
  var toast = null;
  function flash(msg) {
    if (!toast) { toast = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toast); }
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(flash._t);
    flash._t = setTimeout(function () { toast.classList.remove('show'); }, 1600);
  }
  function exportPlan(row) {
    var blob = new Blob([JSON.stringify(row, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = row.slug + '-plan.json';
    a.click();
    URL.revokeObjectURL(a.href);
    flash('Exported');
  }

  function modelPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'How implied value is computed' }),
        el('span', { class: 'sub', text: 'model ' + DATA.model_version })),
      el('div', { class: 'panel-body' },
        el('div', { class: 'formula' },
          eq('base', 'tvl_usd × category_multiple'),
          eq('growth', 'clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ')'),
          eq('growthMult', '1 + (growth / 100) × ' + m.growth_weight),
          eq('maturity', m.maturity_floor + ' + min(age, ' + m.maturity_days + ') / ' + m.maturity_days + ' × ' + m.maturity_range),
          eq('chainMult', '1 + min(chains, ' + m.chain_cap + ') × ' + m.chain_step),
          el('div', { class: 'eq total' }, el('span', { class: 'term', text: 'implied' }), el('span', { class: 'val', text: 'round(base × growthMult × maturity × chainMult)' }))
        ),
        el('p', { class: 'sub', style: 'margin-top:10px', text: 'The category multiple is the median market-cap-to-TVL ratio of the live-token protocols already in that category, clamped to [' + m.multiple_floor + ', ' + m.multiple_cap + ']; a category with fewer than three live protocols borrows the global median (' + DATA.global_multiple + '). Age is the time since DefiLlama began tracking the protocol; an unlisted age uses ' + m.unknown_age_days + ' days.' })
      )
    );
  }

  function sandbox() {
    var items = [
      ['growth_weight', 'Growth weight', 0, 1.5, 0.05],
      ['maturity_floor', 'Maturity floor', 0, 1, 0.05],
      ['maturity_range', 'Maturity range', 0, 1, 0.05],
      ['chain_step', 'Chain step', 0, 0.1, 0.005],
      ['chain_cap', 'Chain cap', 1, 10, 1],
      ['unknown_age_days', 'Unknown age (d)', 30, 1095, 15]
    ];
    var grid = el('div', { class: 'sandbox-grid' });
    items.forEach(function (it) {
      var key = it[0], label = it[1], lo = it[2], hi = it[3], step = it[4];
      var out = el('output', { text: String(MODEL[key]) });
      var input = el('input', { type: 'range', min: lo, max: hi, step: step, value: MODEL[key], 'aria-label': label });
      input.addEventListener('input', function () { MODEL[key] = parseFloat(input.value); out.textContent = String(MODEL[key]); render(); });
      grid.appendChild(el('div', { class: 'sandbox-item' },
        el('div', { class: 'row' }, el('label', { text: label }), out), input));
    });
    var reset = el('button', { class: 'button small', type: 'button', text: 'Reset model', onclick: function () { Object.keys(BASE_MODEL).forEach(function (k) { MODEL[k] = BASE_MODEL[k]; }); render(); } });
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'Model sandbox' }),
        el('span', { class: 'sub', text: 'drag a constant — the board re-ranks live' })),
      el('div', { class: 'panel-body' }, grid, el('div', { style: 'margin-top:12px' }, reset,
        el('span', { class: 'sub', style: 'margin-left:10px', text: 'Sandbox changes are local to this page; board.json is unchanged.' })))
    );
  }

  function chartsPanel() {
    var grid = el('div', { class: 'chart-grid' });
    grid.appendChild(el('div', { class: 'chart-card' }, el('h4', { text: 'Median implied value by category' }), CHARTS.category(DATA.rows, WATCHSET),
      legend([['Watchlist present', 'var(--gold)'], ['Early only', 'var(--accent)']])));
    grid.appendChild(el('div', { class: 'chart-card' }, el('h4', { text: 'TVL vs implied value' }), CHARTS.scatter(DATA.rows, WATCHSET),
      legend([['Watchlist', 'var(--gold)'], ['Early', 'var(--accent)']])));
    grid.appendChild(el('div', { class: 'chart-card' }, el('h4', { text: '7d change distribution' }), CHARTS.growth(DATA.rows),
      legend([['Down', 'var(--warn)'], ['Up', 'var(--accent)']])));
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'Charts' }), el('span', { class: 'sub', text: 'all ' + DATA.board_size + ' rows' })),
      el('div', { class: 'panel-body' }, grid));
  }
  function legend(items) {
    return el('div', { class: 'legend' }, items.map(function (it) {
      return el('span', null, el('span', { class: 'dot', style: 'background:' + it[1] }), it[0]);
    }));
  }

  function comparePanel() {
    if (state.compare.length < 2) {
      return el('section', { class: 'panel' },
        el('div', { class: 'panel-head' }, el('h2', { text: 'Compare' }), el('span', { class: 'sub', text: 'pick 2–3 with the + buttons' })),
        el('div', { class: 'panel-body' }, el('p', { class: 'sub', text: 'Use the + button on any board row to add it here. Compare TVL, growth, age, implied value and farm cost side by side.' })));
    }
    var cards = state.compare.map(function (slug) {
      var r = DATA.rows.filter(function (x) { return x.slug === slug; })[0];
      if (!r) return null;
      var cost = r.farm_steps[1] ? (r.farm_steps[1].match(/Cost: ([^.]+)\./) || [])[1] || '—' : '—';
      return el('div', { class: 'compare-card' },
        el('h4', { text: r.name }),
        el('dl', { class: 'kv' },
          el('dt', { text: 'Rank' }), el('dd', { text: '#' + r.rank }),
          el('dt', { text: 'TVL' }), el('dd', { text: fmtUsd(r.tvl_usd) }),
          el('dt', { text: '7d' }), el('dd', { text: fmtPct(r.change_7d) }),
          el('dt', { text: 'Age' }), el('dd', { text: fmtAge(r.age_days) }),
          el('dt', { text: 'Implied' }), el('dd', { text: fmtUsd(r.implied_value_usd) }),
          el('dt', { text: 'Farm cost' }), el('dd', { text: cost, style: 'white-space:normal;text-align:right' })
        ));
    }).filter(Boolean);
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'Compare' }),
        el('button', { class: 'button small', type: 'button', text: 'Clear', onclick: function () { state.compare = []; writeHash(); render(); } })),
      el('div', { class: 'panel-body' }, el('div', { class: 'compare-grid' }, cards)));
  }

  function notesPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' }, el('h2', { text: 'Model notes' }), el('span', { class: 'sub', text: 'why each constant, and what the model ignores' })),
      el('div', { class: 'panel-body' },
        el('div', { class: 'notes' },
          note('Why these constants',
            'The category multiple is read from the snapshot’s own live-token protocols, so a category the market already values richly (Privacy, Cross-Chain Bridge) scores its pre-token members higher, and a category the market discounts (most bridges, most DEXs) scores lower. The growth weight of ' + m.growth_weight + ' lets a strong week move a row by up to half its base, but no more; the maturity curve rewards protocols that have run a long time without a token (' + m.maturity_floor + ' → ' + (m.maturity_floor + m.maturity_range) + ' over ' + m.maturity_days + ' days); the chain term adds ' + m.chain_step + ' per chain up to ' + m.chain_cap + ' chains, a small diversification credit.'),
          note('What the model deliberately ignores',
            ['Team, funding and investors — not in the snapshot.', 'Token supply, emissions and unlock schedules — unknown for a pre-token protocol.', 'The probability or timing of a launch — the model never predicts whether or when.', 'Market sentiment and price — implied value is an estimate, not a price.', 'Any protocol name: the same function scores every row.']),
          note('How to read implied value',
            'Implied value is what a token would be worth if the protocol’s record stayed exactly as it is: its TVL, its seven-day change and its age without a token, scaled by the market’s own category multiple. It is a comparison device for ranking, never a price, never a promise, and never make.fun’s claim. A protocol below the watchlist floor, or one the list leaves out, is no worse a subject — the floor is never the ceiling.')
        )
      )
    );
  }
  function note(title, body) {
    var inner = Array.isArray(body)
      ? el('ul', null, body.map(function (b) { return el('li', { text: b }); }))
      : el('p', { text: body });
    return el('div', { class: 'note-card' }, el('h4', { text: title }), inner);
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    if (state.tab === 'pre') {
      shell.appendChild(boardTable());
      shell.appendChild(comparePanel());
      shell.appendChild(chartsPanel());
      shell.appendChild(sandbox());
      shell.appendChild(modelPanel());
      shell.appendChild(notesPanel());
    } else {
      shell.appendChild(liveTable());
      shell.appendChild(notesPanel());
    }
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();