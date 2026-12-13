// The world pack to and from files (Node and the page alike): a JSON header with every typed array's place in one binary.
//   writePack(pack) -> { json (object), bin (Uint8Array) }      readPack(json, arrayBuffer) -> pack
// Typed arrays anywhere in the pack (fields, height, each river's points, Q, width, depth, each lake's ring, each coast's
// points) go into the binary; everything else stays in the JSON.
const TYPES = { Float32Array, Uint8Array, Int32Array, Uint32Array, Uint16Array };

export function writePack(pack) {
  const parts = []; let off = 0;
  const enc = v => {
    if (ArrayBuffer.isView(v)) {
      const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
      const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); parts.push(b);
      const ref = { $bin: v.constructor.name, offset: off, length: v.length }; off += b.byteLength; return ref;
    }
    if (Array.isArray(v)) return v.map(enc);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') o[k] = enc(x); return o; }
    return v;
  };
  const json = enc(pack), bin = new Uint8Array(off); let p = 0;
  for (const b of parts) { bin.set(b, p); p += b.byteLength; }
  return { json, bin };
}

export function readPack(json, buffer) {
  const dec = v => {
    if (v && typeof v === 'object' && v.$bin) { const T = TYPES[v.$bin]; return new T(buffer.slice(v.offset, v.offset + v.length * T.BYTES_PER_ELEMENT)); }
    if (Array.isArray(v)) return v.map(dec);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = dec(x); return o; }
    return v;
  };
  return dec(json);
}

// in the page: fetch base.json and base.bin
export async function fetchPack(base) {
  const [j, b] = await Promise.all([fetch(base + '.json').then(r => (r.ok ? r.json() : null)), fetch(base + '.bin').then(r => (r.ok ? r.arrayBuffer() : null))]);
  return j && b ? readPack(j, b) : null;
}
