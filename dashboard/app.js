/* Tokenless Radar page: renders what dashboard/model.js computes from the snapshot rows in data.js.
 * Sorting, filters and the detail drawer all work on those computed rows; the URL hash keeps the view. */
(function () {
  'use strict';
  var R = window.Radar, S = window.SNAPSHOT;
  var radar = R.build(S), money = R.money;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var pct = function (x) { return (x > 0 ? '+' : '') + x.toFixed(2) + '%'; };
  var times = function (x) { return x.toFixed(x < 1 ? 3 : 2) + '\u00d7'; };
  var age = function (d) { return d === null ? 'n/a' : d < 365 ? d + 'd' : (d / 365).toFixed(1) + 'y'; };

  var STAGES = ['Early', 'Prime window', 'Long wait', 'Unknown age'];
  var STAGE_LABEL = { Early: 'Early <6 mo', 'Prime window': 'Prime 6-24 mo', 'Long wait': 'Long wait 2 y+', 'Unknown age': 'No date' };
  var cats = {}, chains = {};
  radar.rows.forEach(function (r) {
    cats[r.p.category || 'Uncategorised'] = (cats[r.p.category || 'Uncategorised'] || 0) + 1;
    r.p.chains.forEach(function (c) { chains[c] = (chains[c] || 0) + 1; });
  });
  var byCount = function (o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a] || (a < b ? -1 : 1); }); };

  var state = { tab: 'board', q: '', cat: '', chain: '', stage: '', watch: false, sort: 'rank', dir: 1, sel: '' };
  function readHash() {
    location.hash.replace(/^#/, '').split('&').forEach(function (kv) {
      var i = kv.indexOf('='); if (i < 0) return;
      var k = kv.slice(0, i), v = decodeURIComponent(kv.slice(i + 1));
      if (k in state) state[k] = k === 'watch' ? v === '1' : k === 'dir' ? +v : v;
    });
  }
  function writeHash() {
    var parts = [];
    Object.keys(state).forEach(function (k) {
      var v = state[k];
      if (v === '' || v === false || (k === 'tab' && v === 'board') || (k === 'sort' && v === 'rank') || (k === 'dir' && v === 1)) return;
      parts.push(k + '=' + encodeURIComponent(v === true ? '1' : v));
    });
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname);
  }

  function header() {
    var t = radar.table, total = 0, watch = 0;
    radar.rows.forEach(function (r) { total += r.v.implied; if (r.watch) watch++; });
    $('meta').innerHTML = '<span>Snapshot ' + esc(S.as_of) + '</span><span>DefiLlama protocols, ' + S.protocols.length + ' records</span><span>' + esc(radar.version) + '</span>';
    $('lede').textContent = 'Every protocol on the watchlist (TVL of ' + money(S.floor_usd) + ' or more, no token recorded) plus ' +
      (radar.rows.length - watch) + ' smaller pre-token protocols. Each is priced the way the market prices its peers whose token already trades. ' +
      'An implied value is this model\'s claim, not a forecast of a launch.';
    $('formula').innerHTML = '<b>Implied value</b> = TVL <i>\u00d7</i> <b>peer multiple</b> (median market cap / TVL of trading peers in its category, ' + t.n +
      ' comparables, market-wide ' + times(t.global) + ') <i>\u00d7</i> <b>momentum</b> (half its 7-day TVL change, carried 4 weeks) <i>\u00d7</i> <b>durability</b> (0.55 rising to 1.0 over 2 years with no token)';
    $('stats').innerHTML = [
      ['Watchlist covered', watch + ' / ' + S.watchlist.length],
      ['Pre-token ranked', radar.rows.length],
      ['Trading, set aside', radar.live.length],
      ['Implied value, all rows', money(total)]
    ].map(function (s) { return '<div><dt>' + s[0] + '</dt><dd>' + s[1] + '</dd></div>'; }).join('');
  }

  function tabs() {
    $('tabs').innerHTML = [['board', 'Pre-token board', radar.rows.length], ['live', 'Token trades', radar.live.length]].map(function (t) {
      return '<button role="tab" data-tab="' + t[0] + '" aria-selected="' + (state.tab === t[0]) + '">' + t[1] + ' <span>' + t[2] + '</span></button>';
    }).join('');
  }

  function filters() {
    var opt = function (list, cur, all) {
      return '<option value="">' + all + '</option>' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
    };
    $('filters').innerHTML =
      '<label class="grow">Search<input id="q" type="search" placeholder="Name, category or chain" value="' + esc(state.q) + '"></label>' +
      '<label>Category<select id="cat">' + opt(byCount(cats), state.cat, 'All categories') + '</select></label>' +
      '<label>Chain<select id="chain">' + opt(byCount(chains).slice(0, 40), state.chain, 'All chains') + '</select></label>' +
      '<div class="chips" role="group" aria-label="Time without a token">' + [''].concat(STAGES).map(function (s) {
        return '<button data-stage="' + s + '" aria-pressed="' + (state.stage === s) + '">' + (s ? STAGE_LABEL[s] : 'Any age') + '</button>';
      }).join('') + '</div>' +
      '<label class="check"><input id="watch" type="checkbox"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>' +
      '<p class="count" id="count"></p>';
    $('filters').hidden = state.tab !== 'board';
  }

  function visible() {
    var q = state.q.toLowerCase();
    var rows = radar.rows.filter(function (r) {
      if (state.cat && (r.p.category || 'Uncategorised') !== state.cat) return false;
      if (state.chain && r.p.chains.indexOf(state.chain) < 0) return false;
      if (state.stage && r.v.stage !== state.stage) return false;
      if (state.watch && !r.watch) return false;
      return !q || (r.p.name + ' ' + r.p.category + ' ' + r.p.chains.join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    var key = {
      rank: function (r) { return r.rank; }, name: function (r) { return r.p.name.toLowerCase(); }, tvl: function (r) { return -r.p.tvl_usd; },
      growth: function (r) { return -r.v.growth; }, age: function (r) { return -(r.v.age === null ? -1 : r.v.age); },
      peer: function (r) { return -r.v.peer.mult; }, edge: function (r) { return -r.plan.edge; }
    }[state.sort] || function (r) { return r.rank; };
    return rows.sort(function (a, b) { var x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : a.rank - b.rank) * state.dir; });
  }

  function th(id, label, cls) {
    var on = state.sort === id;
    return '<th class="' + (cls || '') + '" aria-sort="' + (on ? (state.dir > 0 ? 'ascending' : 'descending') : 'none') + '"><button data-sort="' + id + '">' + label + (on ? (state.dir > 0 ? ' \u2193' : ' \u2191') : '') + '</button></th>';
  }

  function board() {
    var rows = visible(), top = radar.rows[0].v.implied;
    var head = '<thead><tr>' + th('rank', 'Rank', 'num') + th('name', 'Protocol') + th('tvl', 'TVL', 'num') + th('growth', '7d', 'num') +
      th('age', 'No token for', 'num') + th('peer', 'Peer \u00b7 mom \u00b7 dur', 'num') + '<th>Implied value</th>' + th('edge', 'Farm plan') + '</tr></thead>';
    var body = rows.map(function (r) {
      var w = Math.max(2, Math.round(100 * Math.sqrt(r.v.implied / top)));
      return '<tr data-slug="' + esc(r.p.slug) + '" tabindex="0"' + (state.sel === r.p.slug ? ' class="sel"' : '') + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><div class="pname">' + esc(r.p.name) + (r.watch ? ' <span class="tag">watchlist</span>' : '') + '</div><div class="sub">' + esc(r.p.category || 'Uncategorised') + ' \u00b7 ' + esc(r.p.chains.slice(0, 3).join(', ')) + '</div></td>' +
        '<td class="num">' + money(r.p.tvl_usd) + '</td>' +
        '<td class="num ' + (r.v.growth > 0 ? 'up' : r.v.growth < 0 ? 'down' : '') + '">' + pct(r.v.growth) + '</td>' +
        '<td class="num"><span class="stage s' + STAGES.indexOf(r.v.stage) + '">' + age(r.v.age) + '</span></td>' +
        '<td class="num mult">' + r.v.peer.mult.toFixed(3) + '<i>\u00b7</i>' + r.v.mom.toFixed(2) + '<i>\u00b7</i>' + r.v.dur.toFixed(2) + '</td>' +
        '<td class="val"><span class="bar"><i style="width:' + w + '%"></i></span><b>' + money(r.v.implied) + '</b></td>' +
        '<td class="plan"><b>' + r.plan.kind + '</b> on ' + esc(r.plan.chain) + '<div class="sub">' + money(r.plan.capital) + ' for ' + r.plan.hold + 'd \u00b7 costs ' + money(r.plan.cost) + ' \u00b7 est. ' + money(r.plan.reward) + '</div></td></tr>';
    }).join('');
    if ($('count')) $('count').innerHTML = '<b>' + rows.length + '</b> of ' + radar.rows.length + ' shown' + (rows.length < radar.rows.length ? ' <button data-reset="1">Clear filters</button>' : '');
    $('board').innerHTML = head + '<tbody>' + (body || '<tr><td colspan="8" class="empty">No protocol matches these filters.</td></tr>') + '</tbody>';
    $('foot').textContent = rows.length + ' of ' + radar.rows.length + ' pre-token rows shown. Est. = 5% of the implied value shared pro rata by TVL, a farm\'s share of it at its capital. A protocol records no token on DefiLlama; that is not proof it has none.';
  }

  function live() {
    var head = '<thead><tr><th class="num">#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th><th class="num">Its category\'s peer \u00d7</th><th>Token</th></tr></thead>';
    var body = radar.live.map(function (l, i) {
      return '<tr><td class="num rank">' + (i + 1) + '</td><td><div class="pname">' + esc(l.p.name) + '</div><div class="sub">' + esc(l.p.category || 'Uncategorised') + '</div></td>' +
        '<td class="num">' + money(l.p.tvl_usd) + '</td><td class="num">' + money(l.p.mcap_usd) + '</td><td class="num">' + times(l.ratio) + '</td><td class="num">' + times(l.peer) + '</td>' +
        '<td><span class="tag live">' + esc(l.p.symbol || l.p.gecko_id || 'trades') + '</span></td></tr>';
    }).join('');
    $('board').innerHTML = head + '<tbody>' + body + '</tbody>';
    $('foot').textContent = 'Protocols over the floor whose token already trades, by market cap. They are not ranked: their market caps are the comparables the peer multiples are read from.';
  }

  function drawer() {
    var r = null;
    radar.rows.forEach(function (x) { if (x.p.slug === state.sel) r = x; });
    var d = $('drawer');
    document.body.classList.toggle('open', !!r);
    d.setAttribute('aria-hidden', r ? 'false' : 'true');
    if (!r) { d.innerHTML = ''; return; }
    var v = r.v, pk = v.peer, plan = r.plan, step = 0;
    var chain = [
      ['TVL', money(r.p.tvl_usd), 'snapshot tvl_usd'],
      ['\u00d7 peer multiple', times(pk.mult), pk.n ? pk.n + ' trading ' + esc(r.p.category) + (pk.n === 1 ? ' peer at ' : ' peers at median ') + times(pk.catMult) + ', weight ' + Math.round(pk.weight * 100) + '% vs market ' + times(radar.table.global) : 'no trading peers in its category: market-wide multiple'],
      ['\u00d7 momentum', times(v.mom), '7-day TVL change ' + pct(v.growth) + ', half of it carried 4 weeks'],
      ['\u00d7 durability', times(v.dur), (v.age === null ? 'no listing date, read as 1 year' : age(v.age) + ' since listed_at ' + esc(r.p.listed_at) + ', no token') + ' \u00b7 ' + v.stage],
      ['= implied value', money(v.implied), 'rank ' + r.rank + ' of ' + radar.rows.length]
    ].map(function (c) { return '<li><span>' + c[0] + '</span><b>' + c[1] + '</b><em>' + c[2] + '</em></li>'; }).join('');
    var steps = plan.steps.map(function (s) {
      step++;
      return '<li><span class="n">' + step + '</span><p>' + esc(s.act) + '</p><b>' + (s.cost === 0 ? 'free' : money(s.cost)) + '</b><em>' + esc(s.time) + '</em></li>';
    }).join('');
    d.innerHTML = '<button class="close" id="close" aria-label="Close">Close</button>' +
      '<p class="kicker">Rank ' + r.rank + (r.watch ? ' \u00b7 watchlist' : ' \u00b7 below the floor') + '</p><h2>' + esc(r.p.name) + '</h2>' +
      '<p class="sub">' + esc(r.p.category || 'Uncategorised') + ' \u00b7 ' + esc(r.p.chains.join(', ')) + ' \u00b7 tracked since ' + esc(r.p.listed_at || 'unknown') + '</p>' +
      '<h3>How the value is built</h3><ol class="chain">' + chain + '</ol>' +
      '<h3>Farm plan: ' + plan.kind.toLowerCase() + ' on ' + esc(plan.chain) + ' <span class="sub">gas about ' + money(plan.gas) + ' a transaction</span></h3>' +
      '<dl class="totals"><div><dt>Gas a transaction</dt><dd>' + money(plan.gas) + '</dd></div><div><dt>Pool share</dt><dd>' + (plan.capital / r.p.tvl_usd * 1e6).toFixed(2) + ' ppm</dd></div><div><dt>Capital</dt><dd>' + money(plan.capital) + '</dd></div><div><dt>All-in cost</dt><dd>' + money(plan.cost) + '</dd></div>' +
      '<div><dt>Hands-on time</dt><dd>' + Math.round(plan.minutes / 6) / 10 + ' h</dd></div><div><dt>Held</dt><dd>' + plan.hold + ' days</dd></div>' +
      '<div><dt>Est. reward</dt><dd>' + money(plan.reward) + '</dd></div><div><dt>Edge</dt><dd class="' + (plan.edge >= 0 ? 'up' : 'down') + '">' + (plan.edge >= 0 ? '+' : '\u2212') + money(Math.abs(plan.edge)) + '</dd></div></dl>' +
      '<ol class="steps">' + steps + '</ol>' +
      '<p class="note">Est. reward assumes 5% of the implied value goes to depositors pro rata. DefiLlama records no token for ' + esc(r.p.name) + '; check the protocol\'s own site before you deposit.</p>';
  }

  function render() {
    tabs(); filters();
    if (state.tab === 'live') live(); else board();
    drawer(); writeHash();
    $('app').setAttribute('aria-busy', 'false');
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button,tr[data-slug],#scrim');
    if (!t) return;
    if (t.id === 'scrim' || t.id === 'close') state.sel = '';
    else if (t.dataset.reset) { state.q = state.cat = state.chain = state.stage = ''; state.watch = false; }
    else if (t.dataset.tab) { state.tab = t.dataset.tab; state.sel = ''; }
    else if (t.dataset.sort) { state.dir = state.sort === t.dataset.sort ? -state.dir : 1; state.sort = t.dataset.sort; }
    else if (t.dataset.stage !== undefined) state.stage = t.dataset.stage;
    else if (t.dataset.slug) state.sel = t.dataset.slug;
    else return;
    render();
  });
  document.addEventListener('input', function (e) {
    var id = e.target.id;
    if (id === 'q') { state.q = e.target.value; board(); writeHash(); return; }
    if (id === 'cat' || id === 'chain') state[id] = e.target.value;
    if (id === 'watch') state.watch = e.target.checked;
    render();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.sel) { state.sel = ''; render(); }
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.slug) { state.sel = e.target.dataset.slug; render(); }
  });

  readHash(); header(); render();
})();
