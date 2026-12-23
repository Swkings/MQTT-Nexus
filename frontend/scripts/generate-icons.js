import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from 'canvas';

const windowsSizes = [16, 24, 32, 48, 64, 128, 256];
const macSizes = [
  [16, 'icp4'], [32, 'icp5'], [64, 'icp6'], [128, 'icp7'],
  [256, 'icp8'], [512, 'icp9'], [1024, 'ic10'],
];

function renderPng(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const side = size * 0.8;
  const padding = (size - side) / 2;
  const gradient = ctx.createLinearGradient(padding, padding, size - padding, size - padding);
  gradient.addColorStop(0, '#06b6d4');
  gradient.addColorStop(1, '#9333ea');
  ctx.roundRect(padding, padding, side, side, size * 0.15);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowColor = 'rgba(6, 182, 212, 0.2)';
  ctx.shadowBlur = size * 0.12;
  ctx.shadowOffsetY = size * 0.06;
  ctx.fill();

  // Activity waveform in a 24 × 24 viewBox.
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'white';
  ctx.lineWidth = Math.max(1.5, size * 0.04);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const mark = size * 0.6;
  const start = (size - mark) / 2;
  const point = value => start + value * (mark / 24);
  ctx.beginPath();
  ctx.moveTo(point(22), point(12));
  for (const [x, y] of [
    [19.52, 12], [17.59, 13.46], [15.24, 21.82], [14.76, 21.82], [9.24, 2.18],
    [8.76, 2.18], [6.41, 10.54], [4.49, 12], [2, 12],
  ]) ctx.lineTo(point(x), point(y));
  ctx.stroke();
  return canvas.toBuffer('image/png');
}

function windowsIcon(png) {
  // ICO stores a six-byte header and a 16-byte directory entry per image.
  const header = Buffer.alloc(6 + windowsSizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(windowsSizes.length, 4);
  let offset = header.length;
  const images = windowsSizes.map((size, index) => {
    const entry = 6 + index * 16;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png[size].length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png[size].length;
    return png[size];
  });
  return Buffer.concat([header, ...images]);
}

function icnsBlock(type, data) {
  // Preserve the four-byte alignment of the original ICNS entries.
  const block = Buffer.alloc(8 + Math.ceil(data.length / 4) * 4);
  block.write(type, 0, 'ascii');
  block.writeUInt32BE(block.length, 4);
  data.copy(block, 8);
  return block;
}

const sizes = new Set([...windowsSizes, ...macSizes.map(([size]) => size)]);
const png = Object.fromEntries([...sizes].map(size => [size, renderPng(size)]));
const macImages = macSizes.map(([size, type]) => icnsBlock(type, png[size]));

const icons = new URL('../public/icons/', import.meta.url);
const build = new URL('../../build/', import.meta.url);
mkdirSync(icons, { recursive: true });
writeFileSync(new URL('32x32.png', icons), png[32]);
writeFileSync(new URL('appicon.png', build), png[512]);
writeFileSync(new URL('windows/icon.ico', build), windowsIcon(png));
writeFileSync(new URL('darwin/icons.icns', build), icnsBlock('icns', Buffer.concat(macImages)));
