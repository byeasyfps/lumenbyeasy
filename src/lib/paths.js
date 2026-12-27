'use strict';

const path = require('path');
const fs = require('fs');

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.jfif', '.png', '.bmp', '.webp']);
const PHONE_HINT = /(phone|mobile|iphone|android|portrait|lock[-_ ]?screen)/i;

function isImage(file) {
  return IMAGE_EXT.has(path.extname(file).toLowerCase());
}

function isInside(file, root) {
  if (!file || !root) return false;
  const f = path.resolve(file).toLowerCase();
  const r = path.resolve(root).toLowerCase();
  return f === r || f.startsWith(r + path.sep);
}

function classifyWallpaper(file, width, height) {
  const name = path.basename(file);
  const dir = path.dirname(file);
  if (PHONE_HINT.test(name) || PHONE_HINT.test(dir)) return 'phone';
  if (width && height && height > width * 1.15) return 'phone';
  return 'desktop';
}

function walkImages(root, depth = 0, out = []) {
  if (depth > 6 || !root || !fs.existsSync(root)) return out;
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(root, e.name);
    if (e.isDirectory()) walkImages(full, depth + 1, out);
    else if (isImage(full)) out.push(full);
  }
  return out;
}

module.exports = { IMAGE_EXT, isImage, isInside, classifyWallpaper, walkImages, PHONE_HINT };
