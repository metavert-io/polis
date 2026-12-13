// node --import ./tools/register.mjs <script>: resolve 'daedala' through tools/hooks.mjs (DAEDALA_DIR, by default
// node_modules/daedala), and plan with Daedala's deterministic math: its transcendental functions are the same as the
// city worker's (daedala/math/dmath; see web/src/city/worker.js), so what the checks and tools plan in Node is the city
// the page shows.
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
import { pathToFileURL } from 'node:url';
import { daedalaFile } from './daedala-dir.mjs';
const { installDeterministicMath } = await import(pathToFileURL(daedalaFile('daedala/math/dmath')).href);
installDeterministicMath();
