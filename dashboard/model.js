/* Tokenless Radar value model and farm planner.
 * One file, run twice: main.ts runs it in Node to write board.json, and the page runs the same
 * file in the browser on the same snapshot rows, so every number on screen is computed by the
 * code below. No protocol name is special-cased anywhere: only the snapshot's own fields count.
 */
(function (root) {
  'use strict';

  var VERSION = 'peer-multiple v2';
  var DAY = 86400000;

  /* Categories, name markers and exchange prefixes the house watchlist rule leaves out. */
  var DERIVED_CATS = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];
  var VERSIONED = /\s(v\d+(\.\d+)?|\d+\.\d+)$/i;
  var WRAPPED = /\b(wrapped|staked|staking)\b/i;
  var EXCHANGE = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

  /* Model constants, all stated on the page. */
  var K = {
    shrink: 4,            // pseudo-count pulling a thin category toward the market-wide multiple
    ratioMin: 0.01,       // a comparable's mcap/TVL is clamped to [0.01, 20] before it is used
    ratioMax: 20,
    multMin: 0.03,        // the final peer multiple stays within [0.03, 3]
    multMax: 3,
    weeks: 4,             // momentum: half of this week's TVL change, repeated for four weeks
    carry: 0.5,
    momMin: 0.6,
    momMax: 1.6,
    seasonDays: 730,      // durability: a record earns full credit after two years with no token
    durFloor: 0.55,
    unknownAge: 365,
    community: 0.05,      // farm maths: share of the implied value assumed to reach depositors
    cash: 0.05            // farm maths: what idle stablecoins earn a year (opportunity cost)
  };

  function isTokenless(p) { return p.gecko_id === null && p.symbol === null && p.mcap_usd === null; }
  function isDerived(p) {
    return DERIVED_CATS.indexOf(p.category) >= 0 || VERSIONED.test(p.name) || WRAPPED.test(p.name) || EXCHANGE.test(p.name);
  }
  function ageDays(asOf, listed) {
    if (!listed) return null;
    var d = Math.floor((Date.parse(asOf + 'T00:00:00Z') - Date.parse(listed + 'T00:00:00Z')) / DAY);
    return isFinite(d) ? Math.max(0, d) : null;
  }
  function median(xs) {
    var a = xs.slice().sort(function (x, y) { return x - y; });
    var n = a.length;
    return n === 0 ? 0 : (n % 2 ? a[(n - 1) >> 1] : (a[n / 2 - 1] + a[n / 2]) / 2);
  }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }

  /* Peer multiples: what the market pays per dollar of TVL for protocols whose token trades,
   * read from the snapshot's own mcap_usd / tvl_usd, by category, shrunk toward the market median. */
  function peerTable(protocols) {
    var logs = [], byCat = {};
    protocols.forEach(function (p) {
      if (!(p.mcap_usd > 0) || !(p.tvl_usd > 0)) return;
      var l = Math.log(clamp(p.mcap_usd / p.tvl_usd, K.ratioMin, K.ratioMax));
      logs.push(l);
      var c = p.category || 'Uncategorised';
      (byCat[c] = byCat[c] || []).push(l);
    });
    var g = median(logs), cats = {};
    Object.keys(byCat).forEach(function (c) { cats[c] = { n: byCat[c].length, med: median(byCat[c]) }; });
    return { global: Math.exp(g), globalLog: g, n: logs.length, cats: cats };
  }
  function peerMultiple(table, category) {
    var c = table.cats[category || 'Uncategorised'];
    var n = c ? c.n : 0, w = n / (n + K.shrink);
    var lg = (c ? w * c.med : 0) + (1 - w) * table.globalLog;
    return { mult: clamp(Math.exp(lg), K.multMin, K.multMax), n: n, catMult: c ? Math.exp(c.med) : null, weight: w };
  }

  /* implied value = TVL x peer multiple x momentum x durability */
  function value(p, asOf, table) {
    var peer = peerMultiple(table, p.category);
    var g = typeof p.change_7d === 'number' && isFinite(p.change_7d) ? p.change_7d : 0;
    var mom = clamp(1 + K.weeks * K.carry * g / 100, K.momMin, K.momMax);
    var age = ageDays(asOf, p.listed_at);
    var a = age === null ? K.unknownAge : age;
    var dur = K.durFloor + (1 - K.durFloor) * Math.min(a, K.seasonDays) / K.seasonDays;
    var implied = Math.max(1, Math.round(p.tvl_usd * peer.mult * mom * dur));
    /* stages: Early under 180 days, Prime window 180 to 729 days, Long wait 730 days or more */
    var stage = age === null ? 'Unknown age' : age < 180 ? 'Early' : age < 730 ? 'Prime window' : 'Long wait';
    return { implied: implied, peer: peer, growth: g, mom: mom, age: age, dur: dur, stage: stage };
  }

  /* Gas per transaction, US dollars, on the cheapest chain a protocol runs on (rough estimates). */
  var GAS = { Ethereum: 3, Bitcoin: 2, Tron: 1, Binance: 0.1, Avalanche: 0.1, Polygon: 0.02, Solana: 0.01,
    Base: 0.03, Arbitrum: 0.03, Optimism: 0.03, Ink: 0.03, Mantle: 0.03, Plasma: 0.03, Morph: 0.03,
    Unichain: 0.03, 'Hyperliquid L1': 0.1, Sui: 0.02, Stellar: 0.01, TON: 0.05, Near: 0.01, Monad: 0.02, Flare: 0.02 };
  function cheapestChain(chains) {
    var best = null, cost = Infinity;
    (chains || []).forEach(function (c) {
      var g = GAS[c] === undefined ? 0.25 : GAS[c];
      if (g < cost) { cost = g; best = c; }
    });
    return best === null ? { chain: 'its main chain', gas: 0.25 } : { chain: best, gas: cost };
  }

  /* What a farm looks like for each kind of protocol: the opening move, the weekly move and its cost. */
  function playbook(cat) {
    var c = (cat || '').toLowerCase();
    if (/curator|allocator|yield|basis|options vault|leveraged|liquidity manager|farm|index/.test(c))
      return { kind: 'Vault', open: 'Deposit {cap} of USDC into its largest stablecoin vault on {chain}', weekly: 'Top up or rebalance once a week so the vault records fresh activity', fee: 0, asset: 'USDC' };
    if (/lend|cdp|collateral/.test(c))
      return { kind: 'Lend and borrow', open: 'Supply {cap} of USDC on {chain}, then borrow 25% of it in a second stablecoin', weekly: 'Repay and re-borrow once a week, staying under 30% loan-to-value', fee: 0, asset: 'USDC' };
    if (/dex/.test(c))
      return { kind: 'Liquidity', open: 'Add {cap} to its deepest stablecoin pair on {chain}', weekly: 'Make one swap of about $100 a week through its router (about $0.05 of fees)', fee: 0.05, asset: 'USDC and USDT' };
    if (/derivative|prediction|interest rate|options/.test(c))
      return { kind: 'Trading', open: 'Deposit {cap} of USDC as margin on {chain}', weekly: 'Open and close one $500 position at 1x a week (about $0.50 of trading fees)', fee: 0.5, asset: 'USDC' };
    if (/rwa|stable|cedefi|card|payments/.test(c))
      return { kind: 'Hold', open: 'Mint or buy {cap} of its yield asset on {chain}; some issuers ask for KYC first', weekly: 'Check the position and claim any yield once a week', fee: 0, asset: 'USDC' };
    if (/bridge/.test(c))
      return { kind: 'Bridge', open: 'Bridge {cap} of USDC to {chain} through it', weekly: 'Bridge $100 back and forth once a week (about $0.10 of fees each way)', fee: 0.2, asset: 'USDC' };
    if (/staking|restak|btc/.test(c))
      return { kind: 'Stake', open: 'Stake {cap} of the asset it accepts on {chain}', weekly: 'Restake or compound the rewards once a week', fee: 0, asset: 'the staking asset' };
    if (/chain/.test(c))
      return { kind: 'Ecosystem', open: 'Bridge {cap} to {chain} and use three of its native apps', weekly: 'Make one swap and one deposit on it a week', fee: 0.05, asset: 'USDC' };
    return { kind: 'Deposit', open: 'Deposit {cap} of USDC into its main product on {chain}', weekly: 'Make one qualifying action a week (a deposit, a swap or a vote)', fee: 0, asset: 'USDC' };
  }

  function money(x) {
    if (x >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
    if (x >= 1e6) return '$' + (x / 1e6).toFixed(1) + 'M';
    if (x >= 1e5) return '$' + (x / 1e3).toFixed(0) + 'k';
    if (x >= 10) return '$' + Math.round(x).toString().replace(/\B(?=(\d{3})+$)/g, ',');
    return '$' + x.toFixed(2);
  }

  /* A farm plan: concrete steps, each with its dollar cost and its time, plus the totals and the
   * plan's expected edge if the token launched at the implied value. */
  function farmPlan(p, v) {
    var cap = p.tvl_usd >= 1e9 ? 2000 : p.tvl_usd >= 25e7 ? 1000 : p.tvl_usd >= 5e7 ? 500 : 250;
    var hold = v.age === null ? 60 : v.age < 180 ? 90 : v.age < 730 ? 60 : 45;
    var weeks = Math.ceil(hold / 7);
    var ch = cheapestChain(p.chains), gas = ch.gas, pb = playbook(p.category);
    var fill = function (s) { return s.replace('{cap}', money(cap)).replace('{chain}', ch.chain); };
    var steps = [
      { act: 'Fund a fresh wallet on ' + ch.chain + ' with ' + money(cap) + ' of ' + pb.asset + ' plus ' + money(Math.max(1, gas * 10)) + ' for gas', cost: gas, time: '10 min' },
      { act: fill(pb.open) + ' (two transactions: approve, then deposit)', cost: gas * 2, time: '15 min' },
      { act: pb.weekly + ', for ' + weeks + ' weeks', cost: weeks * (gas * 2 + pb.fee), time: weeks * 10 + ' min over ' + hold + ' days' },
      { act: 'Hold the position ' + hold + ' days so it spans several points snapshots; idle ' + pb.asset + ' would earn about ' + money(cap * K.cash * hold / 365) + ' meanwhile', cost: cap * K.cash * hold / 365, time: hold + ' days' },
      { act: 'Check the points page in the app once a month and screenshot your balance for your records', cost: 0, time: Math.ceil(hold / 30) * 5 + ' min' },
      { act: 'Exit: withdraw (one transaction) and claim only through the link in the app itself, never a link sent to you', cost: gas * 2, time: '10 min' }
    ];
    var cost = 0;
    steps.forEach(function (s) { cost += s.cost; });
    var share = cap / p.tvl_usd;
    var reward = v.implied * K.community * share;
    return {
      kind: pb.kind, chain: ch.chain, gas: gas, capital: cap, hold: hold, steps: steps,
      cost: cost, minutes: 45 + weeks * 10 + Math.ceil(hold / 30) * 5,
      reward: reward, edge: reward - cost
    };
  }

  function stepLine(s) {
    return s.act + '. Cost: ' + (s.cost === 0 ? 'nothing' : 'about ' + money(s.cost)) + '. Time: ' + s.time + '.';
  }

  /* The whole radar from a snapshot: the ranked pre-token board and the trading set beside it. */
  function build(snap) {
    var table = peerTable(snap.protocols);
    var watch = {};
    snap.watchlist.forEach(function (s) { watch[s] = true; });
    var rows = [], live = [];
    snap.protocols.forEach(function (p) {
      if (!isTokenless(p)) {
        if (p.mcap_usd > 0 && p.tvl_usd >= snap.floor_usd) live.push({ p: p, ratio: p.mcap_usd / p.tvl_usd, peer: peerMultiple(table, p.category).mult });
        return;
      }
      if (!watch[p.slug] && isDerived(p)) return;
      var v = value(p, snap.as_of, table);
      rows.push({ p: p, v: v, plan: farmPlan(p, v), watch: !!watch[p.slug] });
    });
    rows.sort(function (a, b) { return b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : 1); });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    live.sort(function (a, b) { return b.p.mcap_usd - a.p.mcap_usd || (a.p.slug < b.p.slug ? -1 : 1); });
    return { version: VERSION, constants: K, table: table, rows: rows, live: live, as_of: snap.as_of, floor: snap.floor_usd };
  }

  /* The rows board.json carries, in the gate's shape. */
  function boardRows(radar) {
    return radar.rows.map(function (r) {
      return { slug: r.p.slug, name: r.p.name, rank: r.rank, implied_value_usd: r.v.implied,
        farm_steps: r.plan.steps.map(stepLine), watchlist: r.watch, tvl_usd: r.p.tvl_usd,
        peer_multiple: +r.v.peer.mult.toFixed(4), momentum: +r.v.mom.toFixed(4), durability: +r.v.dur.toFixed(4),
        farm_cost_usd: Math.round(r.plan.cost * 100) / 100, farm_capital_usd: r.plan.capital, farm_days: r.plan.hold };
    });
  }

  root.Radar = { VERSION: VERSION, K: K, build: build, boardRows: boardRows, stepLine: stepLine, money: money, isDerived: isDerived };
})(typeof window !== 'undefined' ? window : globalThis);
