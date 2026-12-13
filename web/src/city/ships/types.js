// The ships, by period: what each type is (its hull's lines for kit.hull, what stands on its deck for the bake in
// scenes/ships.ts), where its sails, lights and funnel smoke are for the page, how fast it goes, which years it sails in
// and what it does in the harbour (its role). Plain data: the bake, the page and the tests read the same table.
// Model frame: x along the ship (the bow at +L/2), y up (the design waterline at y = 0), z across (starboard +z).
export const PART = { hull: 0, deck: 1, house: 2, funnel: 3, funnelTop: 4, spar: 5, glass: 6, box: 7, dark: 8, boat: 9, rail: 10, wood: 11, canvas: 12, accent: 13, hatch: 14, white: 15 };
export const PARTS = Object.keys(PART);

// hull finishes: below the waterline / the topsides (the page's palette; the livery may change the topsides)
export const FINISH = { tar: 0, oak: 1, copper: 2, steelBlack: 3, steelGrey: 4, white: 5, red: 6, blue: 7, green: 8, grp: 9 };

// role: what it does in the harbour
//   fishing: out at dawn to the grounds, back at dusk, to its home berth (a beach, a mooring, a quay)
//   trade: comes in from the horizon, waits at anchor if no berth is free, berths, works its cargo, leaves
//   container, cruise: trade at their own berths; ferry: across the bay on a timetable; tug: meets the big ships and
//   pushes them in; lighter: between ships at anchor and the quay; yacht: in the marina, some out sailing by day
export const TYPES = {
  // ---------------------------------------------------------------- open boats
  rowboat: {
    label: 'Rowing boat', years: [1000, 2100], role: 'fishing', small: true, wood: true, speed: [1.6, 1.3],
    hull: { length: 5.6, beam: 1.7, depth: 0.78, draft: 0.26, cb: 0.42, sheer: [0.22, 0.3], bow: { run: 0.3, curve: 1.3 }, stern: { kind: 'pointed', run: 0.25 } },
    finish: [FINISH.tar, FINISH.oak], well: { inset: 0.06, from: -0.55 },
    parts: [['box', 0.6, 'deck-0.25', 0, 0.22, 0.05, 1.45, 'wood'], ['box', -0.9, 'deck-0.25', 0, 0.22, 0.05, 1.35, 'wood'], ['oars']],
    lights: { lantern: [-1.6, 1.2] },
  },
  lugger: {
    label: 'Lugger', years: [1000, 1920], role: 'fishing', small: true, wood: true, speed: [2.4, 1.6],
    hull: { length: 9.5, beam: 3.0, depth: 1.5, draft: 0.75, cb: 0.45, sheer: [0.35, 0.5], bow: { run: 0.22, curve: 1.2 }, stern: { kind: 'pointed', run: 0.18 } },
    finish: [FINISH.tar, FINISH.tar], well: { inset: 0.1, from: -0.9 },
    parts: [['mast', 1.4, 8.5, 0.12], ['yard', 1.4, 7.4, 5.2, 0.06, -0.25], ['box', 3.2, 'deck', 0, 1.4, 0.12, 2.0, 'deck'], ['nets']],
    sails: [['lug', 1.4, 7.4, 5.6, 6.2]],
    lights: { lantern: [1.4, 6.0] },
  },
  // ---------------------------------------------------------------- the walled town's
  cog: {
    label: 'Cog', years: [1150, 1480], role: 'trade', wood: true, speed: [2.6, 1.4],
    hull: { length: 22, beam: 7, depth: 4.2, draft: 2.2, cb: 0.5, sheer: [1.7, 1.5], tumblehome: 0.05, bow: { run: 0.2, curve: 1 }, stern: { kind: 'pointed', run: 0.1, curve: 1 } },
    finish: [FINISH.tar, FINISH.oak], well: { inset: 0.25, from: -1.1 },
    parts: [['castle', -11, -5.5, 2.6, 0.2], ['castle', 7.5, 11, 2.0, 0.25], ['mast', 1, 18, 0.32], ['yard', 1, 16.2, 11, 0.16], ['hatch', 1.5, 3.5, 2.6]],
    sails: [['square', 1, 16.2, 10.4, 10.5]],
    lights: { lantern: [-10, 6.2] },
  },
  carrack: {
    label: 'Carrack', years: [1400, 1660], role: 'trade', wood: true, speed: [3, 1.5],
    hull: { length: 30, beam: 8.8, depth: 5.8, draft: 3, cb: 0.5, sheer: [2.2, 1.8], tumblehome: 0.08, bow: { run: 0.16, curve: 0.9 }, stern: { kind: 'transom', width: 0.55, rise: 0.25, run: 0.12 } },
    finish: [FINISH.tar, FINISH.oak], well: { inset: 0.25, from: -1.1 },
    parts: [['castle', -15, -6.5, 2.4, 0.2], ['castle', -15, -10.5, 4.6, 0.6], ['castle', 9.5, 15.5, 2.6, 0.2], ['mast', 9.8, 17, 0.28], ['yard', 9.8, 15.6, 9, 0.14],
      ['mast', 0.5, 24, 0.4], ['yard', 0.5, 17.5, 14, 0.2], ['yard', 0.5, 23, 7.5, 0.12], ['mast', -9.5, 15.5, 0.22], ['lateen', -9.5, 12.5, 13, 0.12], ['bowsprit', 9, 0.25, 0.2], ['hatch', 2, 4, 3]],
    sails: [['square', 9.8, 15.6, 8.6, 7.5], ['square', 0.5, 17.5, 13.2, 10.5], ['square', 0.5, 23, 7, 5.2], ['lateen', -9.5, 15.8, 11, 9.5]],
    lights: { lantern: [-14.5, 9.6] },
  },
  // ---------------------------------------------------------------- the age of sail
  brig: {
    label: 'Brig', years: [1690, 1900], role: 'trade', wood: true, speed: [3.4, 1.6],
    hull: { length: 30, beam: 8, depth: 5.8, draft: 3.3, cb: 0.55, sheer: [1.0, 1.3], bow: { run: 0.12, curve: 1.3 }, stern: { kind: 'round', rise: 0.45 } },
    finish: [FINISH.copper, FINISH.tar], band: true, well: { inset: 0.22, from: -1.1 },
    parts: [['house', -9, 0, 4.5, 3.8, 1.4, 'wood'], ['mast', 6.5, 23, 0.3], ['yard', 6.5, 9.5, 13, 0.17], ['yard', 6.5, 15, 10, 0.13], ['yard', 6.5, 20, 7, 0.09],
      ['mast', -3, 24, 0.32], ['yard', -3, 10, 14, 0.18], ['yard', -3, 15.5, 10.5, 0.13], ['yard', -3, 20.5, 7.2, 0.09], ['boom', -3, 4.7, 12, 0.13], ['bowsprit', 11, 0.35, 0.22], ['hatch', 2, 3, 2.6]],
    sails: [['square', 6.5, 9.5, 12.4, 5.2], ['square', 6.5, 15, 9.6, 5], ['square', 6.5, 20, 6.6, 4.4], ['square', -3, 10, 13.4, 5.2], ['square', -3, 15.5, 10, 5], ['square', -3, 20.5, 7, 4.4], ['gaff', -3, 13.5, 10.5, 8.5], ['jib', 15, 13, 9, 11]],
    lights: { side: [4, 4.4], mast: [6.5, 17], stern: [-14.6, 3.8] },
  },
  schooner: {
    label: 'Schooner', years: [1720, 1940], role: 'trade', wood: true, speed: [3.8, 1.7],
    hull: { length: 27, beam: 6.6, depth: 4.8, draft: 2.9, cb: 0.48, sheer: [0.7, 1.1], bow: { run: 0.16, curve: 1.4 }, stern: { kind: 'transom', width: 0.5, rise: 0.25, run: 0.18 } },
    finish: [FINISH.copper, FINISH.white], well: { inset: 0.18, from: -0.9 },
    parts: [['house', -8.5, 0, 4, 3.2, 1.2, 'wood'], ['mast', 4.5, 22, 0.26, 0, 0.06], ['mast', -3.5, 23, 0.27, 0, 0.06], ['boom', -3.5, 4.2, 11, 0.13], ['boom', 4.5, 4.2, 7.2, 0.11], ['bowsprit', 9, 0.3, 0.18], ['hatch', 0.5, 2.6, 2.2]],
    sails: [['gaff', 4.5, 14, 7.4, 9.6], ['gaff', -3.5, 15, 10.8, 10.4], ['jib', 13, 12.5, 8, 10]],
    lights: { side: [3, 3.6], mast: [4.5, 14], stern: [-13.4, 3.2] },
  },
  fullrig: {
    label: 'Full-rigged ship', years: [1650, 1895], role: 'trade', wood: true, speed: [3.6, 1.5],
    hull: { length: 44, beam: 11, depth: 8, draft: 4.8, cb: 0.58, sheer: [1.3, 1.5], bow: { run: 0.11, curve: 1.3 }, stern: { kind: 'round', rise: 0.45 } },
    finish: [FINISH.copper, FINISH.tar], band: true, well: { inset: 0.28, from: -1.2 },
    parts: [['castle', -22, -12, 2.2, 0.25], ['sternwindows', -22, 2.6], ['mast', 13, 30, 0.42], ['yard', 13, 12, 18, 0.24], ['yard', 13, 19, 14, 0.18], ['yard', 13, 25.5, 9.5, 0.12],
      ['mast', 1.5, 34, 0.48], ['yard', 1.5, 13, 21, 0.27], ['yard', 1.5, 20.5, 16, 0.2], ['yard', 1.5, 27.5, 11, 0.13], ['mast', -11, 24, 0.33], ['yard', -11, 11.5, 13, 0.18], ['yard', -11, 17.5, 9.5, 0.13], ['boom', -11, 7.6, 10, 0.15],
      ['bowsprit', 15, 0.32, 0.3], ['hatch', 7, 3.4, 3], ['hatch', -4, 3.4, 3]],
    sails: [['square', 13, 12, 17.2, 6], ['square', 13, 19, 13.4, 6.2], ['square', 13, 25.5, 9, 5.6], ['square', 1.5, 13, 20.2, 6.6], ['square', 1.5, 20.5, 15.4, 6.6], ['square', 1.5, 27.5, 10.4, 6],
      ['square', -11, 11.5, 12.4, 3.8], ['square', -11, 17.5, 9, 5], ['gaff', -11, 15, 9.6, 7.5], ['jib', 22, 17, 11, 15]],
    lights: { side: [8, 6.2], mast: [13, 22], stern: [-21.5, 6.5] },
  },
  lighter: {
    label: 'Lighter', years: [1600, 1965], role: 'lighter', small: true, wood: true, speed: [1.6, 1.3],
    hull: { length: 16, beam: 5.2, depth: 1.7, draft: 1.0, cb: 0.78, deadrise: 0, sheer: [0.2, 0.25], bow: { run: 0.08, curve: 0.8 }, stern: { kind: 'transom', width: 0.85, rise: 0.2, run: 0.08 } },
    finish: [FINISH.tar, FINISH.tar], well: { inset: 0.2, from: -1.2 },
    parts: [['cargo', -4, 5, 3.4, 0.9], ['box', -6.5, 'deck', 0, 0.9, 0.2, 4.4, 'wood']],
    lights: { lantern: [-7, 2.2] },
  },
  // ---------------------------------------------------------------- steam
  paddle: {
    label: 'Paddle steamer', years: [1830, 1925], role: 'trade', speed: [5, 2],
    hull: { length: 56, beam: 7.6, depth: 4.2, draft: 1.8, cb: 0.55, sheer: [0.4, 0.9], bow: { run: 0.06, curve: 1.6 }, stern: { kind: 'round', rise: 0.5 } },
    finish: [FINISH.red, FINISH.steelBlack], well: { inset: 0.15, from: -1.0 },
    parts: [['paddles', 2, 3.2, 2.4], ['house', -6, 0, 26, 6.2, 2.4, 'house', { windows: { every: 1.6, h: 0.9, w: 0.8 } }], ['house', 6, 0, 3, 3, 1.6, 'house', { y: 'house' }], ['funnel', 3, 0.85, 9, 0.12], ['mast', 16, 16, 0.2], ['mast', -16, 13, 0.18], ['rail', -20, 22]],
    lights: { side: [8, 5.6], mast: [16, 13], stern: [-27.5, 3.2], deck: 6 }, smoke: [[3, 1]],
  },
  steamer: {
    label: 'Cargo steamer', years: [1865, 1965], role: 'trade', crane: true, speed: [5, 2],
    hull: { length: 86, beam: 12, depth: 9, draft: 5.6, cb: 0.7, sheer: [0.6, 1.4], bow: { run: 0.03, curve: 1 }, stern: { kind: 'round', rise: 0.3 } },
    finish: [FINISH.red, FINISH.steelBlack], well: { inset: 0.22, from: -1.1 }, boot: true,
    parts: [['castle', 36, 43, 2.4, 0.2], ['castle', -43, -35, 2.4, 0.2], ['house', 0, 0, 13, 9.5, 2.6, 'house', { windows: { every: 2.2, h: 0.9, w: 1.0 } }], ['house', 2, 0, 5, 10.5, 2.4, 'white', { y: 'house', windows: { every: 1.3, h: 1.1, w: 1.0 } }],
      ['funnel', -3.5, 1.3, 10.5, 0.08], ['mast', 22, 22, 0.3], ['mast', -22, 20, 0.28], ['derrick', 22, 4], ['derrick', -22, -4], ['hatch', 28, 8, 6], ['hatch', 16, 8, 6], ['hatch', -15, 8, 6], ['hatch', -27, 8, 6], ['boat', -1, 5.2], ['boat', -6, 5.2], ['vents', 5]],
    lights: { side: [3, 9.6], mast: [22, 20], stern: [-42.5, 4.8], deck: 10 }, smoke: [[-3.5, 1.3]],
  },
  steamtug: {
    label: 'Steam tug', years: [1860, 1965], role: 'tug', speed: [5, 3],
    hull: { length: 25, beam: 6.6, depth: 4.1, draft: 2.7, cb: 0.55, sheer: [0.3, 1.0], bow: { run: 0.05, curve: 1.5 }, stern: { kind: 'round', rise: 0.25 } },
    finish: [FINISH.red, FINISH.steelBlack], fender: true, well: { inset: 0.15, from: -0.9 },
    parts: [['house', 0.5, 0, 9, 4, 2.0, 'house', { windows: { every: 1.4, h: 0.7, w: 0.7 } }], ['house', 3.5, 0, 2.8, 3.4, 2.0, 'house', { y: 'house', windows: { every: 0.9, h: 0.9, w: 0.7 } }], ['funnel', -0.8, 0.8, 5.5, 0.1], ['mast', 6.5, 9, 0.14], ['towhook', -6]],
    lights: { side: [3.5, 5.4], mast: [6.5, 8.5], stern: [-12, 2.6], deck: 3 }, smoke: [[-0.8, 0.8]],
  },
  barque: {
    label: 'Barque', years: [1840, 1935], role: 'trade', speed: [4, 1.6],
    hull: { length: 66, beam: 11.5, depth: 9, draft: 5.6, cb: 0.62, sheer: [0.9, 1.4], bow: { run: 0.08, curve: 1.6 }, stern: { kind: 'round', rise: 0.4 } },
    finish: [FINISH.red, FINISH.steelBlack], band: true, well: { inset: 0.22, from: -1.2 },
    parts: [['castle', -33, -24, 2.4, 0.22], ['castle', 26, 33, 2.2, 0.22], ['house', 4, 0, 8, 4.5, 2.2, 'white'], ['mast', 18, 40, 0.5], ['yard', 18, 14, 21, 0.28], ['yard', 18, 20, 18, 0.22], ['yard', 18, 25.5, 16, 0.18], ['yard', 18, 31, 13, 0.14], ['yard', 18, 36, 10, 0.1],
      ['mast', 2, 42, 0.52], ['yard', 2, 14.5, 22, 0.29], ['yard', 2, 20.5, 19, 0.23], ['yard', 2, 26, 17, 0.19], ['yard', 2, 31.5, 14, 0.15], ['yard', 2, 37, 11, 0.11],
      ['mast', -16, 32, 0.4], ['boom', -16, 9, 14, 0.18], ['bowsprit', 20, 0.25, 0.35], ['hatch', 10, 4.5, 4], ['hatch', -8, 4.5, 4], ['boat', -20, 4.4]],
    sails: [['square', 18, 14, 20, 6], ['square', 18, 20, 17.4, 5.8], ['square', 18, 25.5, 15.4, 5.2], ['square', 18, 31, 12.4, 5], ['square', 18, 36, 9.6, 4.6],
      ['square', 2, 14.5, 21, 6.2], ['square', 2, 20.5, 18.4, 5.8], ['square', 2, 26, 16.4, 5.2], ['square', 2, 31.5, 13.4, 5], ['square', 2, 37, 10.4, 4.6], ['gaff', -16, 22, 13, 12.5], ['jib', 35, 24, 15, 20]],
    lights: { side: [10, 7.4], mast: [18, 26], stern: [-32.5, 7.6] },
  },
  steamferry: {
    label: 'Ferry', years: [1878, 1960], role: 'ferry', speed: [4.5, 2.2],
    hull: { length: 38, beam: 8, depth: 3.5, draft: 2.1, cb: 0.55, sheer: [0.4, 0.6], bow: { run: 0.06, curve: 1.4 }, stern: { kind: 'round', rise: 0.35 } },
    finish: [FINISH.red, FINISH.white], well: { inset: 0.15, from: -0.9 },
    parts: [['house', -1, 0, 24, 6.8, 2.4, 'house', { windows: { every: 1.3, h: 1.0, w: 0.9 } }], ['house', 6, 0, 3, 3.2, 1.8, 'house', { y: 'house', windows: { every: 0.9, h: 0.9, w: 0.7 } }], ['awning', -1, 22, 7.2], ['funnel', 1, 0.8, 6.5, 0.06], ['mast', 13, 11, 0.16], ['rail', -18, 18]],
    lights: { side: [6, 5], mast: [13, 10], stern: [-18.8, 3.2], deck: 8 }, smoke: [[1, 0.8]],
  },
  drifter: {
    label: 'Steam drifter', years: [1885, 1960], role: 'fishing', speed: [4.2, 2.2],
    hull: { length: 26, beam: 6.2, depth: 4.0, draft: 2.7, cb: 0.55, sheer: [0.5, 1.1], bow: { run: 0.05, curve: 1.6 }, stern: { kind: 'round', rise: 0.35 } },
    finish: [FINISH.red, FINISH.tar], well: { inset: 0.15, from: -0.9 },
    parts: [['house', -4.5, 0, 3.2, 3, 2.2, 'wood', { windows: { every: 0.8, h: 0.7, w: 0.6 } }], ['funnel', -1, 0.6, 5.2, 0.12], ['mast', 7.5, 12, 0.18], ['mast', -10, 9, 0.14], ['nets']],
    sails: [['gaff', -10, 7.5, 3.6, 4.2]],
    lights: { side: [-4.5, 4.4], mast: [7.5, 11], stern: [-12.5, 2.8] }, smoke: [[-1, 0.6]],
  },
  // ---------------------------------------------------------------- the modern port
  coaster: {
    label: 'General cargo ship', years: [1958, 2100], role: 'trade', crane: true, speed: [6, 2.4],
    hull: { length: 92, beam: 14.5, depth: 8.5, draft: 5.8, cb: 0.68, deadrise: 0.05, sheer: [0, 1.0], bow: { run: 0.05, curve: 1.3 }, stern: { kind: 'transom', width: 0.8, rise: 0.15, run: 0.14 } },
    finish: [FINISH.red, FINISH.green], boot: true, well: { inset: 0.22, from: -1.1 },
    parts: [['castle', 38, 46, 2.4, 0.22], ['house', -36, 0, 11, 13, 2.8, 'white', { windows: { every: 2.0, h: 1.0, w: 1.2 } }], ['house', -36, 0, 10, 12, 2.6, 'white', { y: 'house', windows: { every: 2.0, h: 1.0, w: 1.2 } }], ['house', -35.5, 0, 7, 14.5, 2.6, 'white', { y: 'house', windows: { every: 1.4, h: 1.3, w: 1.1 } }],
      ['funnel', -42, 1.6, 5, 0.05, { y: 'house', square: [4, 3] }], ['hatch', 22, 14, 10], ['hatch', 4, 14, 10], ['hatch', -14, 12, 10], ['mast', 13, 14, 0.35], ['mast', -5, 14, 0.35], ['derrick', 13, 5], ['derrick', -5, -5], ['mast', 40, 9, 0.2, 'deck+2.4'], ['boat', -40, 6.6, 'orange']],
    lights: { side: [-35.5, 15.4], mast: [40, 11], mast2: [-36, 20], stern: [-45.8, 4.2], deck: 10 },
  },
  container: {
    label: 'Container ship', years: [1968, 2100], role: 'container', crane: true, speed: [6.5, 2.4],
    hull: { length: 172, beam: 27, depth: 14.5, draft: 9, cb: 0.7, deadrise: 0, sheer: [0, 0.6], bow: { run: 0.045, curve: 1.2 }, stern: { kind: 'transom', width: 0.82, rise: 0.12, run: 0.14 } },
    finish: [FINISH.red, FINISH.blue], boot: true, well: { inset: 0.25, from: -1.3 },
    parts: [['castle', 74, 86, 2.6, 0.25], ['house', -66, 0, 14, 22, 3, 'white', { windows: { every: 2.2, h: 1.0, w: 1.4 } }], ['house', -66, 0, 13, 20, 3, 'white', { y: 'house', windows: { every: 2.2, h: 1.0, w: 1.4 } }],
      ['house', -66, 0, 12, 19, 3, 'white', { y: 'house', windows: { every: 2.2, h: 1.0, w: 1.4 } }], ['house', -65.5, 0, 9, 27, 2.8, 'white', { y: 'house', windows: { every: 1.6, h: 1.5, w: 1.2 } }],
      ['funnel', -75, 2.6, 8, 0, { y: 'deck+6', square: [7, 6] }], ['containers', -56, 70, 4, 9], ['mast', -66, 11, 0.25, 'house'], ['mast', 80, 8, 0.25, 'deck+2.6'], ['boat', -72, 13.2, 'orange']],
    lights: { side: [-65.5, 18.2], mast: [80, 10.5], mast2: [-66, 26], stern: [-85.8, 7], deck: 16 },
  },
  roro: {
    label: 'Ferry', years: [1962, 2100], role: 'ferry', speed: [7, 3],
    hull: { length: 108, beam: 19.5, depth: 9, draft: 4.8, cb: 0.6, sheer: [0, 0.8], bow: { run: 0.05, curve: 1.4 }, stern: { kind: 'transom', width: 0.9, rise: 0.1, run: 0.12 } },
    finish: [FINISH.red, FINISH.blue], boot: true, well: null,
    parts: [['house', -6, 0, 86, 19.5, 3.4, 'white', { windows: { every: 2.0, h: 1.4, w: 1.6 } }], ['house', -8, 0, 74, 19, 3, 'white', { y: 'house', windows: { every: 1.6, h: 1.4, w: 1.4 } }], ['house', -6, 0, 58, 18, 3, 'white', { y: 'house', windows: { every: 1.6, h: 1.3, w: 1.3 } }],
      ['house', 22, 0, 9, 22, 2.8, 'white', { y: 'house', windows: { every: 1.4, h: 1.4, w: 1.2 } }], ['funnel', -32, 1.8, 7, 0.05, { y: 'house', pair: 4.5, square: [5, 3] }], ['mast', 26, 8, 0.25, 'house'], ['boat', -10, 9.6, 'orange'], ['boat', 4, 9.6, 'orange']],
    lights: { side: [22, 19.2], mast: [26, 33], mast2: [-30, 29], stern: [-53.8, 9.5], deck: 24 },
  },
  tug: {
    label: 'Tug', years: [1955, 2100], role: 'tug', speed: [6, 3.5],
    hull: { length: 31, beam: 11, depth: 5.2, draft: 4.4, cb: 0.6, sheer: [0.2, 1.4], bow: { run: 0.06, curve: 1.8 }, stern: { kind: 'transom', width: 0.85, rise: 0.15, run: 0.12 } },
    finish: [FINISH.red, FINISH.red], fender: true, well: { inset: 0.25, from: -0.9 },
    parts: [['house', 4, 0, 10, 7.5, 2.6, 'white', { windows: { every: 1.4, h: 0.9, w: 1.0 } }], ['house', 5.5, 0, 5, 9, 2.6, 'white', { y: 'house', windows: { every: 1.0, h: 1.4, w: 0.9 }, wrap: true }], ['funnel', -0.5, 0.55, 4, 0, { y: 'house', pair: 2.4 }], ['mast', 6, 6, 0.16, 'house'], ['towhook', -8]],
    lights: { side: [5.5, 9.2], mast: [6, 14], stern: [-15.3, 3.4], deck: 4 },
  },
  cruise: {
    label: 'Cruise ship', years: [1990, 2100], role: 'cruise', speed: [6.5, 2.4],
    hull: { length: 142, beam: 21, depth: 10.5, draft: 5.6, cb: 0.62, sheer: [0, 0.6], bow: { run: 0.06, curve: 1.5 }, stern: { kind: 'transom', width: 0.85, rise: 0.12, run: 0.12 } },
    finish: [FINISH.red, FINISH.white], boot: true, well: null, portholes: true,
    parts: [['house', -6, 0, 118, 21, 3, 'white', { windows: { every: 1.6, h: 1.6, w: 1.4 }, balconies: true }], ['house', -8, 0, 108, 21, 3, 'white', { y: 'house', windows: { every: 1.6, h: 1.6, w: 1.4 }, balconies: true }],
      ['house', -10, 0, 100, 20, 3, 'white', { y: 'house', windows: { every: 1.6, h: 1.6, w: 1.4 }, balconies: true }], ['house', -6, 0, 84, 19, 3, 'white', { y: 'house', windows: { every: 1.6, h: 1.4, w: 1.4 } }],
      ['house', 38, 0, 10, 24, 2.8, 'white', { y: 'house', windows: { every: 1.3, h: 1.6, w: 1.2 } }], ['funnel', -44, 3.2, 8, 0.1, { y: 'house', square: [10, 6] }], ['boat', -20, 10.4, 'orange'], ['boat', -8, 10.4, 'orange'], ['boat', 4, 10.4, 'orange'], ['boat', 16, 10.4, 'orange'], ['mast', 40, 8, 0.25, 'house'], ['pool', -20, 'house']],
    lights: { side: [38, 24], mast: [40, 31], mast2: [-44, 30], stern: [-70.8, 7.5], deck: 40 },
  },
  yacht: {
    label: 'Sailing yacht', years: [1950, 2100], role: 'yacht', small: true, speed: [3, 1.8],
    hull: { length: 12, beam: 3.8, depth: 1.75, draft: 0.6, cb: 0.4, sheer: [0.05, 0.25], bow: { run: 0.26, curve: 1.5 }, stern: { kind: 'transom', width: 0.65, rise: 0.4, run: 0.22 } },
    finish: [FINISH.blue, FINISH.grp], well: null,
    parts: [['keel', 0, 1.5, 1.3], ['house', 0.5, 0, 3.6, 2.2, 0.55, 'white', { windows: { every: 0.9, h: 0.22, w: 0.5 } }], ['mast', 1.2, 16, 0.08], ['boom', 1.2, 2.3, 4.6, 0.06], ['cockpit', -3.2]],
    sails: [['bermuda', 1.2, 15.4, 4.6, 13], ['jib', 5.8, 14, 4.2, 12.5]],
    lights: { side: [5, 1.4], mast: [1.2, 16.1], stern: [-5.9, 1.2] },
  },
  motoryacht: {
    label: 'Motor yacht', years: [1960, 2100], role: 'yacht', small: true, speed: [6, 2.5],
    hull: { length: 17, beam: 4.9, depth: 2.6, draft: 1.15, cb: 0.45, sheer: [0, 0.6], bow: { run: 0.2, curve: 1.6 }, stern: { kind: 'transom', width: 0.85, rise: 0.05, run: 0.12 } },
    finish: [FINISH.blue, FINISH.grp], well: null,
    parts: [['house', -0.5, 0, 8, 4.4, 1.8, 'white', { windows: { every: 1.6, h: 0.8, w: 1.4 }, dark: true }], ['house', -1, 0, 4.5, 3.8, 1.2, 'white', { y: 'house' }], ['mast', -0.5, 2.2, 0.06, 'house']],
    lights: { side: [2, 2.6], mast: [-0.5, 7.4], stern: [-8.4, 1.6] },
  },
  trawler: {
    label: 'Trawler', years: [1950, 2100], role: 'fishing', speed: [5, 2.4],
    hull: { length: 24, beam: 7.6, depth: 4.6, draft: 3.2, cb: 0.58, sheer: [0.4, 1.4], bow: { run: 0.06, curve: 1.7 }, stern: { kind: 'transom', width: 0.8, rise: 0.15, run: 0.14 } },
    finish: [FINISH.red, FINISH.blue], fender: false, well: { inset: 0.18, from: -1.0 },
    parts: [['house', 4.5, 0, 6, 5.5, 2.4, 'white', { windows: { every: 1.2, h: 1.0, w: 0.9 } }], ['house', 5, 0, 3.4, 5, 2.2, 'white', { y: 'house', windows: { every: 0.9, h: 1.1, w: 0.8 }, wrap: true }], ['mast', 5.5, 6, 0.14, 'house'], ['gantry', -10, 6.5, 6.8], ['nets']],
    lights: { side: [5.5, 7.4], mast: [5.5, 13], stern: [-11.8, 3], deck: 4 },
  },
};

// The fleet each period draws from: the period's years, the types of each role (weights), how often trade comes in
export const PERIODS = [
  { from: -1e9, to: 1300, name: 'village', fishing: { rowboat: 2, lugger: 1 }, trade: {}, lighter: {}, ferry: {}, tug: {}, yacht: {}, tradeEvery: 0 },
  { from: 1300, to: 1680, name: 'walled town', fishing: { rowboat: 2, lugger: 2 }, trade: { cog: 3, carrack: 2 }, lighter: { lighter: 1 }, ferry: {}, tug: {}, yacht: {}, tradeEvery: 900, dwell: 1.5 },
  { from: 1680, to: 1860, name: 'age of sail', fishing: { lugger: 3, rowboat: 1 }, trade: { brig: 3, schooner: 3, fullrig: 2 }, lighter: { lighter: 1 }, ferry: {}, tug: {}, yacht: {}, tradeEvery: 620, dwell: 1.7 },
  { from: 1860, to: 1960, name: 'steam', fishing: { drifter: 2, lugger: 1 }, trade: { steamer: 4, paddle: 2, barque: 2, schooner: 1, coaster: 2 }, lighter: { lighter: 1 }, ferry: { steamferry: 1 }, tug: { steamtug: 1 }, yacht: {}, tradeEvery: 460, dwell: 2.4 },
  { from: 1960, to: 1e9, name: 'modern', fishing: { trawler: 3 }, trade: { coaster: 1 }, cruise: { cruise: 1 }, lighter: {}, ferry: { roro: 1 }, tug: { tug: 1 }, yacht: { yacht: 3, motoryacht: 2 }, tradeEvery: 1500, dwell: 1.8 },
];
export const periodOf = year => PERIODS.findIndex(p => year >= p.from && year < p.to);
export const typeFits = (name, year) => { const t = TYPES[name]; return !!t && year >= t.years[0] && year < t.years[1]; };

// ---------------------------------------------------------------- invented names (no real ship, place or line)
const ADJ = ['Grey', 'Swift', 'Patient', 'Bright', 'Merry', 'Silver', 'Bold', 'Quiet', 'Faithful', 'Wandering', 'Northern', 'Gentle', 'Restless', 'Golden', 'Honest', 'Little', 'Steadfast', 'Morning', 'Evening', 'Second', 'Lucky', 'Careful'];
const NOUN = ['Heron', 'Wren', 'Gull', 'Tide', 'Lantern', 'Meadow', 'Anchor', 'Plover', 'Comet', 'Orchard', 'Harvest', 'Shepherd', 'Ember', 'Willow', 'Thistle', 'Cormorant', 'Petrel', 'Kestrel', 'Bramble', 'Furrow', 'Beacon', 'Sparrow'];
const SYL = ['ar', 'vel', 'ost', 'mira', 'tal', 'ren', 'cas', 'dor', 'eth', 'lun', 'mar', 'nor', 'pel', 'quen', 'sar', 'tor', 'val', 'wyn', 'is', 'an', 'el', 'ora'];
const MODERN = ['Trader', 'Bay', 'Spirit', 'Express', 'Venture', 'Horizon', 'Star', 'Crest', 'Pioneer', 'Arrow'];
const LINES = ['Orvane Line', 'Halcy Shipping', 'Brenmoor & Daughters', 'Tessevale Lines', 'Coastwise Carriers of the Bay', 'Marrow Steam Packet Company', 'Quenlin Freight', 'Saltvale Cruises'];
const PORTS = ['Polis', 'Varrow', 'Elsmoor', 'Quenhallow', 'Tamberlin', 'Ostra Vey', 'Calvessa', 'Dunmarrow', 'Pellwick'];
const hashN = (s, k = 0) => { let h = 2166136261 ^ k; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];
export function word(seed) { const n = 2 + Math.floor(hashN('w', seed) * 2); let w = ''; for (let i = 0; i < n; i++) w += pick(SYL, hashN('s' + i, seed)); return w[0].toUpperCase() + w.slice(1); }
// a ship's name, owner and home port from its type, the year and a number of its own
export function shipName(type, year, id) {
  const t = TYPES[type], r = k => hashN(`${type}:${id}`, k);
  let name;
  if (year < 1700) name = `${pick(ADJ, r(1))} ${pick(NOUN, r(2))}`;
  else if (year < 1960 || t.small) name = r(3) < 0.5 ? `${pick(ADJ, r(1))} ${pick(NOUN, r(2))}` : `${word(Math.floor(r(4) * 1e6))}`;
  else name = `${word(Math.floor(r(4) * 1e6))} ${pick(MODERN, r(5))}`;
  if (t.small && t.role === 'fishing' && year < 1900) name = `${pick(NOUN, r(2))}`;
  const owner = t.small || year < 1800 ? null : pick(LINES, r(6));
  const port = pick(PORTS, r(7));
  const built = Math.max(t.years[0], Math.round(year - 2 - r(8) * Math.min(40, year - t.years[0])));
  return { name, owner, port, built };
}
