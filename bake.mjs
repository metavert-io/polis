// Bake everything the page loads that is not made live:
//   1. the default world (deep time headless on the GPU through Dawn, then the pack): web/public/data/world-default.{json,bin}
//   2. the city's bake if it has one (scenes/city.bake.ts: its weathering tiles, web/public/data/city/)
//   2b. the fire's collapses (scenes/fire.bake.ts: fracture and rigid baked into VATs, web/public/data/fire/)
//   3. the trees (scenes/trees.ts: Daedala's conifer and colonize, web/public/data/trees/)
//   4. the ships (scenes/ships.ts: hulls from their lines, booleans, bevels, far levels remeshed; web/public/data/ships/)
// Each step is skipped when its output is newer than its sources, unless FORCE=1. Run: npm run bake
import { existsSync, statSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as daedala from 'daedala';

const ROOT = new URL('.', import.meta.url).pathname, DATA = ROOT + 'web/public/data/', cacheDir = ROOT + '.daedala/cache/';
mkdirSync(DATA, { recursive: true });
const newer = (out, srcs) => process.env.FORCE !== '1' && existsSync(out) && srcs.every(s => !existsSync(s) || statSync(s).mtimeMs < statSync(out).mtimeMs);
const t0 = performance.now();

// 1. the world
const worldSrc = ['web/src/world/seed.js', 'web/src/world/deeptime.js', 'web/src/world/build.js', 'web/src/world/params.js'].map(f => ROOT + f);
if (process.env.ONLY === 'ships' || newer(DATA + 'world-default.bin', worldSrc)) console.log('world: up to date');
else {
  console.log('world: deep time and the pack (about a minute)…');
  const r = spawnSync(process.execPath, ['--import', './tools/register.mjs', 'tools/worldpack.mjs'], { cwd: ROOT, stdio: 'inherit' });
  if (r.status) process.exit(r.status);
}
// 2. the city
if (process.env.ONLY !== 'ships' && existsSync(ROOT + 'scenes/city.bake.ts')) {
  console.log('city: its bake…');
  const { default: bakeCity } = await import(ROOT + 'scenes/city.bake.ts');
  await bakeCity({ out: DATA + 'city/', cacheDir, daedala });
}
// 2b. the fire's bake (scenes/fire.bake.ts: buildings falling in, fracture and rigid baked into VATs, web/public/data/fire/)
if (process.env.ONLY !== 'ships' && existsSync(ROOT + 'scenes/fire.bake.ts')) {
  console.log('fire: collapses (fracture, rigid, VAT)…');
  const { bakeFire } = await import(ROOT + 'scenes/fire.bake.ts');
  await bakeFire({ out: DATA + 'fire/', cacheDir, daedala });
}
// 3. the trees
if (process.env.ONLY !== 'ships' && existsSync(ROOT + 'scenes/trees.ts')) {
  console.log('trees: grown and packed…');
  const { bakeTrees } = await import(ROOT + 'scenes/trees.ts');
  await bakeTrees({ out: DATA + 'trees/', cacheDir, daedala });
}
// 4. the ships (SHIPS=cog,brig bakes only those; ONLY=ships skips the other steps)
if (existsSync(ROOT + 'scenes/ships.ts') && (process.env.FORCE === '1' || process.env.SHIPS || !newer(DATA + 'ships/manifest.json', ['scenes/ships.ts', 'web/src/city/ships/types.js'].map(f => ROOT + f)))) {
  console.log('ships: built and packed…');
  const { bakeShips } = await import(ROOT + 'scenes/ships.ts');
  await bakeShips({ out: DATA + 'ships/', cacheDir, daedala });
} else console.log('ships: up to date');
console.log(`baked in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
await daedala.closeGpu();
