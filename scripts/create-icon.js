const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
const png = fs.readFileSync(path.join(root, "public", "logo.png"));
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0 || width !== height) {
  throw new Error("Expected a square, non-interlaced RGBA PNG");
}
const chunks = [];
for (let pos = 8; pos < png.length;) {
  const length = png.readUInt32BE(pos);
  if (png.toString("ascii", pos + 4, pos + 8) === "IDAT") chunks.push(png.subarray(pos + 8, pos + 8 + length));
  pos += length + 12;
}
const raw = zlib.inflateSync(Buffer.concat(chunks));
const stride = width * 4;
const pixels = Buffer.alloc(stride * height);
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
for (let y = 0; y < height; y++) {
  const filter = raw[y * (stride + 1)];
  if (filter > 4) throw new Error("Invalid PNG filter");
  for (let x = 0; x < stride; x++) {
    const i = y * stride + x;
    const a = x >= 4 ? pixels[i - 4] : 0;
    const b = y ? pixels[i - stride] : 0;
    const c = y && x >= 4 ? pixels[i - stride - 4] : 0;
    const predictor = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter];
    pixels[i] = (raw[y * (stride + 1) + 1 + x] + predictor) & 255;
  }
}
function makeBitmap(size) {
  const maskStride = Math.ceil(size / 32) * 4;
  const bitmap = Buffer.alloc(40 + size * size * 4 + maskStride * size);
  bitmap.writeUInt32LE(40, 0);
  bitmap.writeInt32LE(size, 4);
  bitmap.writeInt32LE(size * 2, 8);
  bitmap.writeUInt16LE(1, 12);
  bitmap.writeUInt16LE(32, 14);
  bitmap.writeUInt32LE(size * size * 4 + maskStride * size, 20);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x * width / size), x1 = Math.floor((x + 1) * width / size);
      const y0 = Math.floor(y * height / size), y1 = Math.floor((y + 1) * height / size);
      let r = 0, g = 0, b = 0, a = 0, count = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4, alpha = pixels[i + 3];
          r += pixels[i] * alpha; g += pixels[i + 1] * alpha; b += pixels[i + 2] * alpha;
          a += alpha; count++;
        }
      }
      const row = size - 1 - y;
      const i = 40 + (row * size + x) * 4;
      bitmap[i] = a ? Math.round(b / a) : 0;
      bitmap[i + 1] = a ? Math.round(g / a) : 0;
      bitmap[i + 2] = a ? Math.round(r / a) : 0;
      bitmap[i + 3] = Math.round(a / count);
      if (!a) bitmap[40 + size * size * 4 + row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return bitmap;
}
const sizes = [16, 32, 48, 64, 128, 256].filter(size => size <= width);
const images = sizes.map(makeBitmap);
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
for (let i = 0; i < sizes.length; i++) {
  const pos = 6 + i * 16;
  header[pos] = sizes[i] === 256 ? 0 : sizes[i];
  header[pos + 1] = header[pos];
  header.writeUInt16LE(1, pos + 4);
  header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(images[i].length, pos + 8);
  header.writeUInt32LE(offset, pos + 12);
  offset += images[i].length;
}
fs.writeFileSync(path.join(root, "public", "logo.ico"), Buffer.concat([header, ...images]));
