// Tokenless Radar: a token-radar-01 entry (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), runs the value model in
// dashboard/model.js (the same file the page runs), and writes to /output (or MAKEFUN_OUTPUT_DIR):
//   board.json   the ranked pre-token board in the gate's shape
//   data.js      the snapshot rows the page feeds to the same model
//   dashboard/   the page, copied as is
//   screenshots/ the three captures, copied as is
//   dossier.json written last, with buildDossier from vendor/makefun-board.ts
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 && at + 1 < process.argv.length ? process.argv[at + 1]! : fallback;
}

function fail(message: string, code = 1): never {
  process.stderr.write(`tokenless radar: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}`, 2);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

interface Protocol {
  slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number;
  change_7d: number | null; mcap_usd: number | null; listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[] }

const snap = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;
if (!Array.isArray(snap.protocols) || !Array.isArray(snap.watchlist)) fail('the snapshot has no protocols or watchlist');

// The model is the page's own file: run it here in a bare context so the board and the page agree.
const sandbox: { Radar?: any } = {};
runInNewContext(readFileSync(join(here, 'dashboard', 'model.js'), 'utf8'), sandbox, { filename: 'model.js' });
const Radar = sandbox.Radar;
if (!Radar) fail('dashboard/model.js did not define Radar');

const radar = Radar.build(snap);
const rows = Radar.boardRows(radar) as { slug: string; rank: number; implied_value_usd: number; farm_steps: string[] }[];

// Hold the board to the gate before anything is written.
const known = new Set(snap.protocols.map((p) => p.slug));
const onBoard = new Set(rows.map((r) => r.slug));
const missing = snap.watchlist.filter((s) => !onBoard.has(s));
if (missing.length > 0) fail(`watchlist not covered: ${missing.join(', ')}`);
if (rows.length < 100 || rows.length > 4000) fail(`${rows.length} rows; the gate takes 100 to 4000`);
rows.forEach((r, i) => {
  if (!known.has(r.slug)) fail(`unknown slug ${r.slug}`);
  if (r.rank !== i + 1) fail(`rank ${r.rank} at position ${i + 1}`);
  if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) fail(`value rises at rank ${r.rank}`);
  if (r.farm_steps.length < 3 || r.farm_steps.length > 12) fail(`${r.slug}: ${r.farm_steps.length} farm steps`);
  for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) fail(`${r.slug}: a farm step of ${s.length} characters`);
});
if (new Set(rows.map((r) => r.implied_value_usd)).size < 2) fail('every implied value is the same');

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model: radar.version, as_of: snap.as_of, rows })}\n`);

// The page reads the snapshot's own rows and runs the model itself.
const page = {
  as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd, watchlist: snap.watchlist,
  protocols: snap.protocols.map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd,
    change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at, gecko_id: p.gecko_id, symbol: p.symbol })),
};
writeFileSync(join(out, 'data.js'), `window.SNAPSHOT = ${JSON.stringify(page)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images: hand in 3`);

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(`tokenless radar: ${rows.length} rows (${snap.watchlist.length}/${snap.watchlist.length} watchlist), ${radar.live.length} trading set aside, ${radar.table.n} comparables\n`);
