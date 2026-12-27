import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function inSparkle(x, y, cx, cy, r) {
  const dx = Math.abs(x - cx) / r;
  const dy = Math.abs(y - cy) / r;
  // 4-point star superellipse: |x|^0.55 + |y|^0.55 <= 1
  return Math.pow(dx, 0.58) + Math.pow(dy, 0.58) <= 1.0;
}

function samplePixel(u, v) {
  // Normalized coordinates u, v in [0, 1]
  // Rounded rectangle SDF
  const radius = 0.22;
  const qx = Math.max(Math.abs(u - 0.5) - (0.46 - radius), 0);
  const qy = Math.max(Math.abs(v - 0.5) - (0.46 - radius), 0);
  const outside = Math.hypot(qx, qy) - radius;
  if (outside > 0) return [0, 0, 0, 0];

  // Rich indigo -> purple -> cyan subtle gradient background
  const t = Math.min(1, Math.max(0, 0.55 * u + 0.45 * v));
  let r = Math.round(79 + (124 - 79) * t);   // #4f46e5 -> #7c3aed
  let g = Math.round(70 + (58 - 70) * t);
  let b = Math.round(229 + (237 - 229) * t);

  // Subtle glossy highlight at top-left
  const gloss = Math.max(0, 1 - Math.hypot(u - 0.25, v - 0.2) * 1.9);
  r = Math.min(255, Math.round(r + gloss * 42));
  g = Math.min(255, Math.round(g + gloss * 42));
  b = Math.min(255, Math.round(b + gloss * 30));

  // Magic wand stick from bottom-left (0.24, 0.76) to upper-right (0.64, 0.36)
  const dWand = distToSegment(u, v, 0.24, 0.76, 0.62, 0.38);
  if (dWand < 0.055) {
    // Golden tip near upper-right end, crisp white shaft below
    if (u > 0.52 && v < 0.48) {
      return [253, 224, 71, 255]; // warm gold
    }
    return [255, 255, 255, 255];
  }

  // Primary bright golden sparkle near wand tip (0.68, 0.30)
  if (inSparkle(u, v, 0.68, 0.30, 0.20)) {
    return [254, 240, 138, 255];
  }

  // Secondary smaller sparkles
  if (inSparkle(u, v, 0.35, 0.31, 0.10)) {
    return [224, 231, 255, 255];
  }
  if (inSparkle(u, v, 0.74, 0.63, 0.09)) {
    return [199, 210, 254, 255];
  }

  return [r, g, b, 255];
}

function generateIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 supersampling for crisp anti-aliased edges
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const [pr, pg, pb, pa] = samplePixel(u, v);
          sr += pr * pa;
          sg += pg * pa;
          sb += pb * pa;
          sa += pa;
        }
      }
      const idx = (y * size + x) * 4;
      const samples = ss * ss;
      const avgA = sa / samples;
      if (avgA > 0.5) {
        rgba[idx] = Math.round(sr / sa);
        rgba[idx + 1] = Math.round(sg / sa);
        rgba[idx + 2] = Math.round(sb / sa);
        rgba[idx + 3] = Math.round(avgA);
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }
  const png = encodePNG(size, size, rgba);
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath}`);
}

for (const size of [16, 32, 48, 128]) {
  generateIcon(size);
}
