// The photo-scanned materials (CC0: ambientCG and Poly Haven, see CREDITS.md): each a colour, an OpenGL normal map and an
// ORM map (R ambient occlusion, G roughness, B height), packed by tools/textures.mjs.
import * as THREE from 'three/webgpu';
import { flattenImage } from 'daedala/nodes/ground';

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

// The same materials as two array textures, one layer each (colours, sRGB; normal maps): a shader that reads all of them
// needs two samplers, not sixteen (WebGPU allows sixteen a stage). Every image is drawn at size x size. Layers in the
// order of `names`; avg: each colour's mean (linear), as loadSet gives it.
export async function loadArrays(names, size = 1024) {
  const decode = async url => {
    const blob = await (await fetch(url)).blob(), bm = await createImageBitmap(blob);
    const c = new OffscreenCanvas(size, size), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, size, size); bm.close?.();
    had++; onProgress?.(had / wanted); return g.getImageData(0, 0, size, size).data;
  };
  wanted += names.length * 2;
  const [rawColors, normals] = await Promise.all([Promise.all(names.map(n => decode(`./textures/${n}_color.jpg`))), Promise.all(names.map(n => decode(`./textures/${n}_normal.jpg`)))]);
  // (each photo's slow blotches taken out: they are what shows a tile, and the ground's own noise gives the land its
  // larger variety)
  const colors = rawColors.map(c => flattenImage(c, size, { radius: size / 8 }));
  const make = (layers, srgb) => {
    const d = new Uint8Array(size * size * 4 * layers.length); layers.forEach((l, i) => d.set(l, i * size * size * 4));
    const t = new THREE.DataArrayTexture(d, size, size, layers.length);
    Object.assign(t, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    t.needsUpdate = true; return t;
  };
  const mean = px => { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < px.length; i += 4 * 37) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; } return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace); };
  return { color: make(colors, true), normal: make(normals, false), avg: Object.fromEntries(names.map((n, i) => [n, mean(colors[i])])), layer: Object.fromEntries(names.map((n, i) => [n, i])) };
}
