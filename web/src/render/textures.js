// The photo-scanned materials (CC0: ambientCG and Poly Haven, see CREDITS.md): each a colour, an OpenGL normal map and an
// ORM map (R ambient occlusion, G roughness, B height), packed by tools/textures.mjs.
import * as THREE from 'three/webgpu';

const loader = new THREE.TextureLoader(), cache = new Map();
let wanted = 0, had = 0, onProgress = null;
export const textureProgress = fn => { onProgress = fn; };
export const loadedSet = name => cache.get(name);
export async function loadSet(name) {
  if (cache.has(name)) return cache.get(name);
  wanted += 3;
  const ld = async (file, srgb) => {
    const t = await loader.loadAsync(`./textures/${file}`); had++; onProgress?.(had / wanted);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
  };
  // (avg: the colour's mean, linear: what the texture looks like from far enough away that the shader need not sample it)
  const mean = img => { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace); };
  const p = Promise.all([ld(`${name}_color.jpg`, true), ld(`${name}_normal.jpg`, false), ld(`${name}_orm.jpg`, false)]).then(([color, normal, orm]) => ({ color, normal, orm, avg: mean(color.image) }));
  cache.set(name, p);
  const set = await p; cache.set(name, set); return set;
}
export const loadSets = names => Promise.all(names.map(loadSet));
