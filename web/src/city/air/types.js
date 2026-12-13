// The aircraft by era (invented types, makers and airlines: no real models, liveries or brands). Each type: its years,
// its role, its airframe (Daedala's kit.airframe spec: model frame x forward, y up, z to starboard, the main wheels' contact
// at the origin), its performance for the flight tracks (daedala/city approachTrack, departureTrack), its sound power at
// take-off and approach power (dB(A) re 1 pW, for the noise), its seats, and how it looks (a palette by part, cabin
// windows). Liveries are invented lines named for the region's invented ports (the ships' PORTS).
const R = Math.PI / 180;
const tailY = (x, deg) => -x * Math.tan(deg * R);

// ---------------------------------------------------------------- airframes
const biplane = {
  fuselage: { x0: 1.9, length: 7.3, width: 0.9, height: 1.15, y: 1.45, nose: 0.1, tail: 0.55, tailR: 0.1, upsweep: 0.25, cockpit: 'open' },
  wings: [{ x: 1.25, y: 2.6, span: 9.8, root: 1.6, tip: 1.5, thick: 0.08, camber: 0.04, z0: 0 }, { x: 1.05, y: 0.95, span: 8.8, root: 1.45, tip: 1.35, thick: 0.08, camber: 0.04, z0: 0.4, dihedral: 2 }],
  htail: { x: -4.6, y: 1.65, span: 3.3, root: 1.15, tip: 0.8, thick: 0.06 }, vtail: { x: -4.75, y: 1.75, height: 1.05, root: 1.0, tip: 0.55, sweep: 35, thick: 0.06 },
  engines: [{ kind: 'radial', x: 2.0, y: 1.45, z: 0, r: 0.47, len: 0.6, propR: 1.3, blades: 2 }],
  gear: { kind: 'tail', main: [0, 0.75, 1.1], tail: -5.0, tailY: tailY(-5.0, 11), tailH: 0.5, wheelR: 0.36, fixed: true },
  struts: [...[-1, 1].flatMap(s => [[[1.0, 1.0, s * 3.4], [1.1, 2.55, s * 3.6], 0.04], [[0.0, 1.0, s * 3.3], [0.1, 2.55, s * 3.5], 0.04], [[1.1, 2.0, s * 0.3], [1.1, 2.6, s * 0.6], 0.035], [[0.1, 2.0, s * 0.3], [0.1, 2.6, s * 0.6], 0.035], [[1.0, 1.0, s * 0.5], [0.1, 2.55, s * 3.5], 0.012], [[0.0, 1.0, s * 0.5], [1.1, 2.55, s * 3.6], 0.012], [[0.0, 0.2, s * 0.75], [0.6, 1.05, s * 0.4], 0.04]])],
};
const lightplane = {
  fuselage: { x0: 2.4, length: 8.0, width: 1.1, height: 1.35, y: 1.25, nose: 0.12, tail: 0.5, tailR: 0.12, upsweep: 0.25 },
  wings: [{ x: 1.0, y: 2.05, span: 10.9, root: 1.6, tip: 1.3, thick: 0.13, dihedral: 1.5, z0: 0.3 }],
  htail: { x: -4.3, y: 1.55, span: 3.4, root: 1.1, tip: 0.8, thick: 0.08 }, vtail: { x: -4.4, y: 1.7, height: 1.25, root: 1.15, tip: 0.6, sweep: 35, thick: 0.08 },
  engines: [{ kind: 'prop', x: 2.5, y: 1.2, z: 0, r: 0.5, len: 1.1, propR: 0.95, blades: 2 }],
  gear: { kind: 'tricycle', main: [0, 1.15, 1.0], nose: 2.0, wheelR: 0.3, fixed: true },
  struts: [-1, 1].map(s => [[0.6, 0.9, s * 0.5], [0.7, 2.05, s * 2.6], 0.045]),
};
const trimotor = {
  fuselage: { x0: 4.2, length: 15.3, width: 1.7, height: 2.1, y: 2.55, nose: 0.08, tail: 0.5, tailR: 0.08, upsweep: 0.45 },
  wings: [{ x: 2.0, y: 3.6, span: 23.7, root: 4.0, tip: 2.1, thick: 0.17, dihedral: 0.5, z0: 0.6 }],
  htail: { x: -8.6, y: 3.1, span: 7.6, root: 2.1, tip: 1.4, thick: 0.08 }, vtail: { x: -8.9, y: 3.4, height: 2.6, root: 2.2, tip: 1.2, sweep: 25, thick: 0.08 },
  engines: [{ kind: 'radial', x: 4.5, y: 2.6, z: 0, r: 0.62, len: 1.0, propR: 1.4, blades: 2 }, { kind: 'radial', x: 2.55, y: 2.15, z: -3.4, r: 0.58, len: 1.2, propR: 1.35, blades: 2 }, { kind: 'radial', x: 2.55, y: 2.15, z: 3.4, r: 0.58, len: 1.2, propR: 1.35, blades: 2 }],
  gear: { kind: 'tail', main: [0, 2.7, 2.2], tail: -9.6, tailY: tailY(-9.6, 10), tailH: 0.9, wheelR: 0.6, fixed: true },
  struts: [-1, 1].flatMap(s => [[[1.6, 2.0, s * 0.8], [1.0, 3.55, s * 5.2], 0.07], [[1.6, 1.9, s * 0.8], [2.2, 2.15, s * 3.4], 0.07], [[0.0, 0.6, s * 2.7], [2.2, 2.0, s * 3.3], 0.08], [[0.0, 0.6, s * 2.7], [1.3, 1.6, s * 0.8], 0.07]]),
};
const twin = {
  fuselage: { x0: 5.9, length: 19.7, width: 2.4, height: 2.6, y: 2.75, nose: 0.1, tail: 0.5, tailR: 0.08, upsweep: 0.4 },
  wings: [{ x: 3.2, y: 1.9, span: 29.0, root: 4.8, tip: 1.9, thick: 0.16, dihedral: 6, sweep: 12, z0: 1.0 }],
  htail: { x: -10.9, y: 3.5, span: 9.5, root: 2.6, tip: 1.3, thick: 0.1, sweep: 12 }, vtail: { x: -11.0, y: 3.9, height: 3.0, root: 3.0, tip: 1.2, sweep: 35, thick: 0.1 },
  engines: [-1, 1].map(s => ({ kind: 'radial', x: 4.6, y: 2.25, z: s * 2.9, r: 0.75, len: 3.4, propR: 1.75, blades: 3 })),
  gear: { kind: 'tail', main: [0, 2.9, 2.3], tail: -11.8, tailY: tailY(-11.8, 11), tailH: 1.0, wheelR: 0.65 },
};
const flyingboat = {
  // (y = 0 is the waterline; the hull sweeps up to the tail, the tailplane on its top with twin fins at its tips)
  fuselage: { x0: 13.5, length: 27.5, width: 3.3, height: 4.6, y: 0.8, nose: 0.1, tail: 0.42, tailR: 0.24, upsweep: 0.75, hull: true },
  wings: [{ x: 4.3, y: 5.9, span: 34.7, root: 5.4, tip: 2.6, thick: 0.17, dihedral: 0.5, z0: 0 }],
  htail: { x: -10.6, y: 3.05, span: 10.0, root: 3.2, tip: 2.2, thick: 0.09 }, vtails: [-1, 1].map(s => ({ x: -10.8, y: 3.05, height: 3.1, root: 3.0, tip: 1.9, sweep: 15, thick: 0.08, z: s * 4.6 })),
  engines: [-6.6, -2.3, 2.3, 6.6].map(z => ({ kind: 'radial', x: 5.4, y: 5.95, z, r: 0.75, len: 2.6, propR: 1.9, blades: 3 })),
  floats: [-1, 1].map(s => ({ x: 2.2, y: -0.2, z: s * 13.5, len: 3.6, r: 0.55, strut: [1.0, 5.6, s * 13.0] })),
  gear: { kind: 'none' },
  struts: [-1, 1].flatMap(s => [[[2.0, 2.6, s * 0.9], [2.4, 5.6, s * 2.5], 0.09], [[3.6, 2.6, s * 0.9], [3.9, 5.6, s * 2.0], 0.09]]),
};
const propliner = {
  fuselage: { x0: 10.0, length: 32.4, width: 3.4, height: 3.6, y: 3.45, nose: 0.09, tail: 0.45, tailR: 0.1, upsweep: 0.3 },
  wings: [{ x: 4.4, y: 2.3, span: 37.5, root: 6.2, tip: 2.3, thick: 0.15, dihedral: 6, z0: 1.4 }],
  htail: { x: -17.1, y: 4.6, span: 13.5, root: 3.6, tip: 1.6, thick: 0.1 }, vtail: { x: -17.3, y: 5.0, height: 4.4, root: 4.4, tip: 1.7, sweep: 30, thick: 0.1 },
  engines: [-10.6, -5.0, 5.0, 10.6].map(z => ({ kind: 'radial', x: 6.4 - Math.abs(z) * 0.06, y: 2.35 + Math.abs(z) * 0.1, z, r: 0.82, len: 4.0, propR: 2.05, blades: 3 })),
  gear: { kind: 'tricycle', main: [0, 4.0, 3.0], nose: 8.0, wheelR: 0.7, twin: true },
};
const turboprop = {
  fuselage: { x0: 10.0, length: 25.6, width: 2.8, height: 2.9, y: 2.45, nose: 0.08, tail: 0.4, tailR: 0.1, upsweep: 0.55 },
  wings: [{ x: 2.6, y: 4.0, span: 27.1, root: 3.0, tip: 1.6, thick: 0.15, dihedral: 2, z0: 0.4 }],
  htail: { x: -13.6, y: 7.0, span: 7.3, root: 2.0, tip: 1.2, thick: 0.1, sweep: 15 }, vtail: { x: -12.4, y: 3.9, height: 3.4, root: 3.8, tip: 2.0, sweep: 38, thick: 0.11 },
  engines: [-1, 1].map(s => ({ kind: 'prop', x: 4.6, y: 3.65, z: s * 4.1, r: 0.6, len: 4.2, propR: 1.95, blades: 6 })),
  gear: { kind: 'tricycle', main: [0, 2.0, 1.6], nose: 9.0, wheelR: 0.45, twin: true },
};
const jet1 = {
  fuselage: { x0: 26.0, length: 46.6, width: 3.8, height: 4.1, y: 4.0, nose: 0.08, tail: 0.32, tailR: 0.08, upsweep: 0.4 },
  wings: [{ x: 9.6, y: 2.7, span: 44.4, root: 9.0, tip: 2.3, thick: 0.12, dihedral: 7, sweep: 36, z0: 1.8 }],
  htail: { x: -15.2, y: 4.9, span: 13.9, root: 4.6, tip: 1.6, thick: 0.09, sweep: 35, dihedral: 5 }, vtail: { x: -13.6, y: 5.6, height: 7.0, root: 7.4, tip: 2.2, sweep: 40, thick: 0.1 },
  engines: [-14.0, -7.4, 7.4, 14.0].map(z => ({ kind: 'jet', x: 9.6 - Math.abs(z) * 0.72 + 2.6, y: 1.25 + Math.abs(z) * 0.12, z, r: 0.75, len: 5.4, pylon: [7.4 - Math.abs(z) * 0.72, 2.6 + Math.abs(z) * 0.12] })),
  gear: { kind: 'tricycle', main: [0, 3.3, 3.3], nose: 17.0, wheelR: 0.65, twin: true },
};
const trijet = {
  fuselage: { x0: 31.0, length: 46.7, width: 3.8, height: 4.1, y: 3.9, nose: 0.08, tail: 0.3, tailR: 0.12, upsweep: 0.25 },
  wings: [{ x: 9.0, y: 2.6, span: 32.9, root: 8.6, tip: 2.0, thick: 0.12, dihedral: 3, sweep: 32, z0: 1.8 }],
  htail: { x: -17.0, y: 12.0, span: 10.9, root: 3.6, tip: 1.5, thick: 0.09, sweep: 35 }, vtail: { x: -9.5, y: 5.8, height: 6.4, root: 6.6, tip: 3.7, sweep: 45, thick: 0.1 },
  engines: [{ kind: 'jet', x: -6.3, y: 6.4, z: 0, r: 0.75, len: 5.2 }, ...[-1, 1].map(s => ({ kind: 'jet', x: -7.2, y: 5.0, z: s * 2.9, r: 0.72, len: 5.0, pylon: [-9.0, 5.0] }))],
  gear: { kind: 'tricycle', main: [0, 2.9, 3.0], nose: 19.0, wheelR: 0.6, twin: true },
};
const twinjet = {
  fuselage: { x0: 18.5, length: 37.6, width: 3.95, height: 4.15, y: 4.05, nose: 0.08, tail: 0.3, tailR: 0.08, upsweep: 0.4 },
  wings: [{ x: 6.0, y: 2.6, span: 35.8, root: 7.2, tip: 1.6, thick: 0.12, dihedral: 6, sweep: 26, z0: 1.9 }],
  htail: { x: -14.6, y: 5.1, span: 12.5, root: 3.7, tip: 1.3, thick: 0.09, sweep: 30, dihedral: 6 }, vtail: { x: -12.8, y: 5.9, height: 6.0, root: 5.9, tip: 1.9, sweep: 38, thick: 0.1 },
  engines: [-1, 1].map(s => ({ kind: 'jet', x: 9.4, y: 1.45, z: s * 5.75, r: 1.0, len: 4.4, pylon: [6.4, 2.55] })),
  gear: { kind: 'tricycle', main: [0, 3.8, 3.4], nose: 12.6, wheelR: 0.6, twin: true },
};
const regional = {
  fuselage: { x0: 13.5, length: 30.5, width: 2.75, height: 2.9, y: 2.8, nose: 0.08, tail: 0.3, tailR: 0.12, upsweep: 0.25 },
  wings: [{ x: 3.6, y: 1.9, span: 26.2, root: 5.0, tip: 1.3, thick: 0.12, dihedral: 4, sweep: 25, z0: 1.3 }],
  htail: { x: -17.6, y: 8.4, span: 8.5, root: 2.6, tip: 1.2, thick: 0.09, sweep: 32 }, vtail: { x: -12.7, y: 4.1, height: 4.4, root: 4.8, tip: 2.6, sweep: 42, thick: 0.1 },
  engines: [-1, 1].map(s => ({ kind: 'jet', x: -7.6, y: 4.0, z: s * 2.5, r: 0.62, len: 3.6, pylon: [-9.0, 3.6] })),
  gear: { kind: 'tricycle', main: [0, 2.1, 2.2], nose: 12.0, wheelR: 0.45, twin: true },
};
const jumbo = {
  fuselage: { x0: 38.0, length: 70.6, width: 6.5, height: 7.8, y: 6.2, nose: 0.06, tail: 0.3, tailR: 0.08, upsweep: 0.35 },
  wings: [{ x: 9.0, y: 4.0, span: 59.6, root: 14.5, tip: 4.0, thick: 0.11, dihedral: 7, sweep: 37, z0: 3.0 }],
  htail: { x: -24.5, y: 8.8, span: 22.2, root: 7.0, tip: 2.4, thick: 0.08, sweep: 35, dihedral: 7 }, vtail: { x: -22.5, y: 9.9, height: 10.3, root: 10.4, tip: 3.4, sweep: 42, thick: 0.1 },
  engines: [-21.0, -12.0, 12.0, 21.0].map(z => ({ kind: 'jet', x: 9.0 - Math.abs(z) * 0.72 + 5.0, y: 2.0 + Math.abs(z) * 0.12, z, r: 1.3, len: 6.2, pylon: [9.0 - Math.abs(z) * 0.72 + 1.0, 4.0 + Math.abs(z) * 0.12] })),
  gear: { kind: 'tricycle', main: [0, 5.5, 5.0], nose: 25.0, wheelR: 0.65, twin: true },
  hump: { x0: 33.5, length: 30.0, width: 4.0, height: 3.0, y: 9.6, nose: 0.25, tail: 0.5, tailR: 0.05, upsweep: -0.6 },
};
const widetwin = {
  fuselage: { x0: 31.0, length: 63.7, width: 6.2, height: 6.4, y: 5.5, nose: 0.065, tail: 0.3, tailR: 0.08, upsweep: 0.35 },
  wings: [{ x: 7.6, y: 3.6, span: 60.9, root: 12.8, tip: 3.0, thick: 0.11, dihedral: 6, sweep: 31, z0: 3.0 }],
  htail: { x: -23.0, y: 7.6, span: 21.5, root: 6.2, tip: 2.2, thick: 0.08, sweep: 32, dihedral: 6 }, vtail: { x: -21.0, y: 8.6, height: 9.2, root: 9.0, tip: 3.0, sweep: 40, thick: 0.1 },
  engines: [-1, 1].map(s => ({ kind: 'jet', x: 12.6, y: 1.9, z: s * 9.6, r: 1.75, len: 7.0, pylon: [8.5, 3.6] })),
  gear: { kind: 'tricycle', main: [0, 5.4, 4.6], nose: 25.0, wheelR: 0.7, twin: true },
};

// ---------------------------------------------------------------- the types
// perf for daedala/city's tracks (SI); lw: [take-off, approach] dB(A) sound power; years in service here; seats
export const TYPES = {
  biplane: { label: 'Linnet two-seat biplane', maker: 'Harwick', years: [1909, 1936], role: 'club', seats: 2, frame: biplane, length: 7.3, span: 9.8, lw: [116, 108],
    perf: { vApp: 24, glide: 5, tch: 6, flareH: 2.2, sinkTD: 0.5, decel: 1.1, vExit: 6, vTaxi: 4, vR: 19, vLOF: 21, a0: 1.6, k: 9e-4, climb: 0.08, vClimb: 30, climbAccel: 0.3, turnAlt: 90, bank: 25, alphaApp: 6, alphaClimb: 7, tailwheel: true, groundPitch: 11 } },
  lightplane: { label: 'Swift four-seat monoplane', maker: 'Harwick', years: [1946, 2025], role: 'club', seats: 4, frame: lightplane, length: 8.0, span: 10.9, lw: [122, 114],
    perf: { vApp: 32, glide: 3.5, tch: 8, flareH: 3, sinkTD: 0.6, decel: 1.5, vExit: 8, vTaxi: 5, vR: 28, vLOF: 31, a0: 2.0, k: 8e-4, climb: 0.1, vClimb: 40, turnAlt: 120, bank: 25, alphaApp: 5, alphaClimb: 7 } },
  trimotor: { label: 'Corvel C.3 three-engine airliner', maker: 'Corvel', years: [1926, 1942], role: 'airliner', seats: 14, frame: trimotor, length: 15.3, span: 23.7, lw: [130, 122],
    perf: { vApp: 32, glide: 4, tch: 10, flareH: 4, sinkTD: 0.6, decel: 1.3, vExit: 8, vTaxi: 5, vR: 28, vLOF: 31, a0: 1.8, k: 9e-4, climb: 0.065, vClimb: 42, turnAlt: 120, bank: 20, alphaApp: 6, alphaClimb: 7, tailwheel: true, groundPitch: 10 } },
  twin: { label: 'Aster A-21 twin-engine airliner', maker: 'Aster', years: [1935, 1968], role: 'airliner', seats: 28, frame: twin, length: 19.7, span: 29.0, lw: [135, 126],
    perf: { vApp: 40, glide: 3, tch: 12, flareH: 5, sinkTD: 0.7, decel: 1.6, vExit: 10, vTaxi: 6, vR: 35, vLOF: 38, a0: 2.2, k: 7e-4, climb: 0.07, vClimb: 60, turnAlt: 150, bank: 20, alphaApp: 5, alphaClimb: 7, tailwheel: true, groundPitch: 11 } },
  flyingboat: { label: 'Brannock B-34 flying boat', maker: 'Brannock', years: [1923, 1951], role: 'flyingboat', seats: 30, frame: flyingboat, length: 27.5, span: 34.7, lw: [140, 130], water: true,
    perf: { vApp: 42, glide: 3, tch: 10, flareH: 5, sinkTD: 0.6, decel: 1.0, vExit: 6, vTaxi: 4, vR: 38, vLOF: 42, a0: 1.4, k: 5e-4, climb: 0.05, vClimb: 60, turnAlt: 120, bank: 18, alphaApp: 5, alphaClimb: 6 } },
  propliner: { label: 'Harrow H-49 four-engine propliner', maker: 'Harrow', years: [1946, 1973], role: 'airliner', seats: 64, frame: propliner, length: 32.4, span: 37.5, lw: [143, 133],
    perf: { vApp: 55, glide: 3, tch: 15, flareH: 7, sinkTD: 0.8, decel: 1.8, vExit: 12, vTaxi: 7, vR: 52, vLOF: 56, a0: 2.2, k: 4e-4, climb: 0.065, vClimb: 80, turnAlt: 150, bank: 20, alphaApp: 5, alphaClimb: 7 } },
  turboprop: { label: 'Kestrel K-50 turboprop', maker: 'Kestrel', years: [1958, 2025], role: 'regional', seats: 52, frame: turboprop, length: 25.6, span: 27.1, lw: [139, 130],
    perf: { vApp: 55, glide: 3, tch: 15, flareH: 6, sinkTD: 0.8, decel: 2.0, vExit: 12, vTaxi: 7, vR: 52, vLOF: 56, a0: 2.4, k: 3.5e-4, climb: 0.085, vClimb: 80, turnAlt: 150, bank: 20, alphaApp: 5, alphaClimb: 7 } },
  jet1: { label: 'Corvel C-70 four-engine jet', maker: 'Corvel', years: [1959, 1986], role: 'airliner', seats: 140, frame: jet1, length: 46.6, span: 44.4, lw: [161, 149],
    perf: { vApp: 72, glide: 3, tch: 15, flareH: 9, sinkTD: 0.9, decel: 2.0, vExit: 15, vTaxi: 9, vR: 78, vLOF: 84, a0: 1.9, k: 8e-5, climb: 0.06, vClimb: 105, turnAlt: 180, bank: 20, alphaApp: 6, alphaClimb: 8 } },
  trijet: { label: 'Aster A-72 tri-jet', maker: 'Aster', years: [1965, 1998], role: 'airliner', seats: 130, frame: trijet, length: 46.7, span: 32.9, lw: [156, 147],
    perf: { vApp: 68, glide: 3, tch: 15, flareH: 9, sinkTD: 0.9, decel: 2.2, vExit: 15, vTaxi: 9, vR: 74, vLOF: 79, a0: 2.2, k: 9e-5, climb: 0.075, vClimb: 100, turnAlt: 180, bank: 22, alphaApp: 5.5, alphaClimb: 8 } },
  twinjet: { label: 'Harrow H-320 twinjet', maker: 'Harrow', years: [1985, 2025], role: 'airliner', seats: 170, frame: twinjet, length: 37.6, span: 35.8, lw: [148, 140],
    perf: { vApp: 70, glide: 3, tch: 15, flareH: 9, sinkTD: 0.9, decel: 2.0, vExit: 15, vTaxi: 9, vR: 76, vLOF: 81, a0: 2.3, k: 9e-5, climb: 0.09, vClimb: 100, turnAlt: 180, bank: 22, alphaApp: 5.5, alphaClimb: 8 } },
  regional: { label: 'Kestrel K-90 regional jet', maker: 'Kestrel', years: [1995, 2025], role: 'regional', seats: 90, frame: regional, length: 30.5, span: 26.2, lw: [144, 137],
    perf: { vApp: 65, glide: 3, tch: 15, flareH: 8, sinkTD: 0.9, decel: 2.2, vExit: 15, vTaxi: 9, vR: 70, vLOF: 75, a0: 2.5, k: 1e-4, climb: 0.1, vClimb: 95, turnAlt: 180, bank: 22, alphaApp: 5.5, alphaClimb: 8 } },
  jumbo: { label: 'Brannock BW-4 four-engine wide-body', maker: 'Brannock', years: [1970, 2017], role: 'long', seats: 400, frame: jumbo, length: 70.6, span: 59.6, lw: [157, 148],
    perf: { vApp: 74, glide: 3, tch: 16, flareH: 11, sinkTD: 0.9, decel: 1.9, vExit: 15, vTaxi: 9, vR: 82, vLOF: 88, a0: 1.8, k: 6e-5, climb: 0.065, vClimb: 105, turnAlt: 200, bank: 20, alphaApp: 5, alphaClimb: 8 } },
  widetwin: { label: 'Aster A-78 wide-body twin', maker: 'Aster', years: [1996, 2025], role: 'long', seats: 330, frame: widetwin, length: 63.7, span: 60.9, lw: [151, 142],
    perf: { vApp: 72, glide: 3, tch: 16, flareH: 10, sinkTD: 0.9, decel: 1.9, vExit: 15, vTaxi: 9, vR: 80, vLOF: 86, a0: 2.0, k: 6e-5, climb: 0.075, vClimb: 105, turnAlt: 200, bank: 20, alphaApp: 5, alphaClimb: 8 } },
};
export const NAMES = Object.keys(TYPES);
export const typeIndex = Object.fromEntries(NAMES.map((n, i) => [n, i]));

// ---------------------------------------------------------------- airlines and places (invented)
export const PLACES = ['Varrow', 'Elsmoor', 'Quenhallow', 'Tamberlin', 'Ostra Vey', 'Calvessa', 'Dunmarrow', 'Pellwick', 'Marenne', 'Holtby Cross', 'Sarrant', 'Ivelmoor'];
// livery colours: body, cheatline, tail, belly (linear RGB); from-to years; code (two letters)
export const AIRLINES = [
  { name: 'Polis Aero Club', code: 'PC', years: [1910, 2025], club: true, body: [0.75, 0.7, 0.55], line: [0.5, 0.08, 0.06], tail: [0.5, 0.08, 0.06], belly: [0.75, 0.7, 0.55] },
  { name: 'Polis Aerial Transport', code: 'PT', years: [1924, 1947], body: [0.62, 0.63, 0.64], line: [0.08, 0.12, 0.32], tail: [0.08, 0.12, 0.32], belly: [0.62, 0.63, 0.64] },
  { name: 'Varrow Airways', code: 'VA', years: [1930, 2025], body: [0.66, 0.67, 0.68], line: [0.55, 0.05, 0.04], tail: [0.55, 0.05, 0.04], belly: [0.66, 0.67, 0.68] },
  { name: 'Polis Air', code: 'PA', years: [1947, 2025], body: [0.86, 0.86, 0.84], line: [0.05, 0.12, 0.36], tail: [0.05, 0.12, 0.36], belly: [0.55, 0.57, 0.6], gold: true },
  { name: 'Elsmoor Air', code: 'EA', years: [1952, 2025], body: [0.86, 0.86, 0.84], line: [0.06, 0.3, 0.14], tail: [0.06, 0.3, 0.14], belly: [0.86, 0.86, 0.84] },
  { name: 'Quenhallow Aero', code: 'QH', years: [1958, 2025], body: [0.6, 0.61, 0.62], line: [0.75, 0.32, 0.04], tail: [0.75, 0.32, 0.04], belly: [0.6, 0.61, 0.62] },
  { name: 'Tamberlin International', code: 'TI', years: [1965, 2025], body: [0.86, 0.86, 0.84], line: [0.6, 0.06, 0.06], tail: [0.04, 0.06, 0.2], belly: [0.04, 0.06, 0.2] },
  { name: 'Calvessa Airlines', code: 'CV', years: [1975, 2025], body: [0.86, 0.86, 0.84], line: [0.04, 0.38, 0.4], tail: [0.04, 0.38, 0.4], belly: [0.86, 0.86, 0.84] },
  { name: 'Ostra Vey Air', code: 'OV', years: [1990, 2025], body: [0.86, 0.86, 0.84], line: [0.85, 0.65, 0.05], tail: [0.85, 0.65, 0.05], belly: [0.3, 0.32, 0.34] },
  { name: 'Dunmarrow Air Cargo', code: 'DC', years: [1975, 2025], cargo: true, body: [0.3, 0.32, 0.34], line: [0.85, 0.65, 0.05], tail: [0.85, 0.65, 0.05], belly: [0.3, 0.32, 0.34] },
  { name: 'Northern Air Mail', code: 'NM', years: [1919, 1950], mail: true, body: [0.55, 0.06, 0.05], line: [0.06, 0.06, 0.06], tail: [0.06, 0.06, 0.06], belly: [0.55, 0.06, 0.05] },
];
// the club's biplanes in doped linen of several colours
export const CLUB_COLOURS = [[0.72, 0.66, 0.5], [0.55, 0.08, 0.06], [0.7, 0.55, 0.08], [0.55, 0.57, 0.58], [0.15, 0.25, 0.4], [0.18, 0.32, 0.16]];
export const hashN = (s, k = 0) => { let h = 2166136261 ^ k; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
