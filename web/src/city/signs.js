// Shop signs for the fascias, drawn once into an atlas: 24 trades, each in three periods' manners (painted gilt serif
// letters on a dark board before 1900; enamel and sans letters to 1950; lit boxes after). Trades only, no names or brands.
// Cells of 8:1, four across, six rows per period.
import * as THREE from 'three/webgpu';

export const TRADES = ['BAKER', 'BOOKS', 'TAILOR', 'CAFE', 'HARDWARE', 'PHARMACY', 'FLOWERS', 'BUTCHER', 'GROCER', 'SHOES', 'HATTER', 'CHEESE',
  'WINE', 'BARBER', 'TOYS', 'CLOCKS', 'DRAPER', 'FISH', 'TEA ROOM', 'PRINTER', 'SADDLER', 'BANK', 'HOTEL', 'TAVERN'];
const BOARDS = [['#123526', '#d8b45a'], ['#3a0e0c', '#e2c36c'], ['#0f1a33', '#d9c07a'], ['#151515', '#e9d28a'], ['#2b2a26', '#d7cfb4'], ['#4a2a10', '#efe0b0']];
const ENAMEL = [['#e9e3d2', '#1b2a4a'], ['#1d4a7a', '#f2efe6'], ['#7a1d1d', '#f2efe6'], ['#2f5a2f', '#f2efe6'], ['#e8c547', '#222'], ['#f2efe6', '#7a1d1d']];
const LIT = [['#f7f7f4', '#c0262d'], ['#1f5fa8', '#ffffff'], ['#222428', '#f2c230'], ['#f7f7f4', '#1d6a3a'], ['#d8402a', '#ffffff'], ['#3b2a68', '#f4e9ff']];

export function signAtlas() {
  const CW = 512, CH = 64, c = document.createElement('canvas'); c.width = CW * 4; c.height = CH * 18;
  const g = c.getContext('2d');
  for (let era = 0; era < 3; era++) for (let k = 0; k < 24; k++) {
    const x = (k % 4) * CW, y = (Math.floor(k / 4) + era * 6) * CH, [bg, fg] = [BOARDS, ENAMEL, LIT][era][k % 6];
    g.fillStyle = bg; g.fillRect(x, y, CW, CH);
    if (era === 0) { g.strokeStyle = fg; g.globalAlpha = 0.55; g.lineWidth = 2; g.strokeRect(x + 6, y + 6, CW - 12, CH - 12); g.globalAlpha = 1; }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = era === 0 ? 'bold 38px Georgia, "Times New Roman", serif' : era === 1 ? 'bold 36px "Gill Sans", "Trebuchet MS", sans-serif' : '600 38px "Helvetica Neue", Arial, sans-serif';
    if (era === 0) { g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowOffsetX = 2; g.shadowOffsetY = 2; }
    g.fillText(TRADES[k], x + CW / 2, y + CH / 2 + 2, CW - 40);
    g.shadowColor = 'transparent';
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
