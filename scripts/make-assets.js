'use strict';

/**
 * Makes assets/logo.png and assets/banner.png with no outside library.
 * Dark teal, a pulsing line, the word PULSE.
 *
 * Run: npm run assets
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

/* --------------------------------------------------------------- PNG writer */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------- canvas */

class Canvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pixels = Buffer.alloc(width * height * 3);
  }

  set(x, y, [r, g, b]) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    this.pixels[i] = r;
    this.pixels[i + 1] = g;
    this.pixels[i + 2] = b;
  }

  gradient(top, bottom) {
    for (let y = 0; y < this.height; y++) {
      const t = y / Math.max(1, this.height - 1);
      const color = [0, 1, 2].map((c) => Math.round(top[c] + (bottom[c] - top[c]) * t));
      for (let x = 0; x < this.width; x++) this.set(x, y, color);
    }
  }

  rect(x, y, width, height, color) {
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) this.set(x + i, y + j, color);
    }
  }

  circle(cx, cy, radius, color, thickness = 1) {
    const inner = radius - thickness;
    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius; x <= radius; x++) {
        const distance = Math.sqrt(x * x + y * y);
        if (distance <= radius && distance >= inner) this.set(Math.round(cx + x), Math.round(cy + y), color);
      }
    }
  }

  /** Thick line, drawn as a row of small filled circles. */
  line(x0, y0, x1, y1, color, thickness = 2) {
    const distance = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(distance));
    const radius = Math.max(1, thickness / 2);
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      for (let y = -Math.ceil(radius); y <= Math.ceil(radius); y++) {
        for (let x = -Math.ceil(radius); x <= Math.ceil(radius); x++) {
          if (x * x + y * y <= radius * radius + 0.5) this.set(Math.round(cx + x), Math.round(cy + y), color);
        }
      }
    }
  }

  polyline(points, color, thickness) {
    for (let i = 0; i < points.length - 1; i++) {
      this.line(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], color, thickness);
    }
  }

  /** Blocky 5x7 font: clean and readable at any scale. */
  text(text, x, y, scale, color, gapCells = 1) {
    for (const char of text.toUpperCase()) {
      const glyph = FONT[char] || FONT[' '];
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[row][col] === '1') {
            this.rect(x + col * scale, y + row * scale, scale, scale, color);
          }
        }
      }
      x += (5 + gapCells) * scale;
    }
    return x;
  }

  save(file) {
    fs.writeFileSync(file, encodePng(this.width, this.height, this.pixels));
    console.log(`  wrote ${path.relative(process.cwd(), file)}`);
  }
}

/* --------------------------------------------------------------------- font */

const FONT = {
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  '4': ['10010', '10010', '10010', '11111', '00010', '00010', '00010'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

/** Width of a text line in pixels, for centering. */
function textWidth(text, scale, gapCells = 1) {
  return text.length * (5 + gapCells) * scale - gapCells * scale;
}

/* ------------------------------------------------------------------- colours */

const DEEP = [10, 32, 36]; // #0a2024
const DARK = [14, 47, 51]; // #0e2f33
const ACCENT = [46, 230, 197]; // #2ee6c5
const SOFT = [29, 74, 78]; // #1d4a4e
const WHITE = [234, 255, 251]; // #eafffb

/* --------------------------------------------------------------------- logo */

function makeLogo(file) {
  const size = 512;
  const canvas = new Canvas(size, size);
  canvas.gradient(DEEP, DARK);

  // Subtle ring, so the mark sits in a frame.
  canvas.circle(size / 2, size / 2, 214, SOFT, 2);
  canvas.circle(size / 2, size / 2, 208, [18, 59, 58], 1);

  // The pulse.
  const pulse = [
    [96, 300],
    [178, 300],
    [208, 236],
    [246, 366],
    [280, 300],
    [322, 300],
    [338, 276],
    [354, 300],
    [416, 300],
  ];
  canvas.polyline(pulse, [18, 70, 66], 18); // soft glow
  canvas.polyline(pulse, ACCENT, 6);

  // The word.
  const wordScale = 8;
  const wordWidth = textWidth('PULSE', wordScale);
  canvas.text('PULSE', Math.round((size - wordWidth) / 2), 398, wordScale, WHITE);

  // Accent line under the word.
  canvas.rect(Math.round((size - wordWidth) / 2), 462, wordWidth, 3, ACCENT);

  canvas.save(file);
}

/* ------------------------------------------------------------------- banner */

function makeBanner(file) {
  const width = 1280;
  const height = 400;
  const canvas = new Canvas(width, height);
  canvas.gradient(DEEP, DARK);

  // A thin accent edge on the left.
  canvas.rect(0, 0, 6, height, ACCENT);

  const wordScale = 14;
  const wordWidth = textWidth('PULSE', wordScale);
  canvas.text('PULSE', Math.round((width - wordWidth) / 2), 74, wordScale, WHITE);

  const subScale = 4;
  const sub = '4VILL LABS';
  const subWidth = textWidth(sub, subScale);
  canvas.text(sub, Math.round((width - subWidth) / 2), 208, subScale, ACCENT);

  // The pulse, full width.
  const pulse = [
    [0, 318],
    [286, 318],
    [348, 250],
    [404, 360],
    [458, 318],
    [742, 318],
    [790, 282],
    [838, 318],
    [width, 318],
  ];
  canvas.polyline(pulse, [18, 70, 66], 16);
  canvas.polyline(pulse, ACCENT, 5);

  canvas.save(file);
}

/* --------------------------------------------------------------------- main */

const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

console.log('Making the Pulse assets…');
makeLogo(path.join(assetsDir, 'logo.png'));
makeBanner(path.join(assetsDir, 'banner.png'));
console.log('Done.');
