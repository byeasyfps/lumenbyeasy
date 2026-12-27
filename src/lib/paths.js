'use strict';

const path = require('path');
const fs = require('fs');

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.jfif', '.png', '.bmp', '.webp']);
const PHONE_HINT = /(phone|mobile|iphone|android|portrait|lock[-_ ]?screen)/i;
const PHONE_DIR = /^(phone|mobile|iphone|android|portrait|lock[-_ ]?screens?)$/i;

function isImage(file) {
  return IMAGE_EXT.has(path.extname(file).toLowerCase());
}

function isInside(file, root) {
  if (!file || !root) return false;
  const f = path.resolve(file).toLowerCase();
  const r = path.resolve(root).toLowerCase();
  return f === r || f.startsWith(r + path.sep);
}

function pathSegments(file) {
  return String(file || '')
    .split(/[\\/]+/)
    .filter(Boolean);
}

function isPhoneDirectoryName(name) {
  const n = String(name || '');
  return PHONE_DIR.test(n) || PHONE_HINT.test(n);
}

function hasPhonePathHint(file) {
  if (PHONE_HINT.test(path.basename(file || ''))) return true;
  const parent = path.basename(path.dirname(file || ''));
  if (isPhoneDirectoryName(parent)) return true;
  return pathSegments(file).some((seg) => PHONE_DIR.test(seg));
}

function isPortraitSize(width, height) {
  return !!(width && height && height > width * 1.15);
}

function readUInt24LE(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16);
}

function sizeFromPng(buf) {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function sizeFromGif(buf) {
  if (buf.length < 10) return null;
  const sig = buf.toString('ascii', 0, 6);
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return null;
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
}

function sizeFromBmp(buf) {
  if (buf.length < 26) return null;
  if (buf.toString('ascii', 0, 2) !== 'BM') return null;
  const width = buf.readInt32LE(18);
  const height = Math.abs(buf.readInt32LE(22));
  if (!width || !height) return null;
  return { width: Math.abs(width), height };
}

function sizeFromWebp(buf) {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    return { width: 1 + readUInt24LE(buf, 24), height: 1 + readUInt24LE(buf, 27) };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

function sizeFromJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 8) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    if (marker === 0xda) break;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    const sof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (sof && i + 8 < buf.length) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function readImageSize(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const slice = buf.subarray(0, n);
    return (
      sizeFromPng(slice) ||
      sizeFromJpeg(slice) ||
      sizeFromWebp(slice) ||
      sizeFromBmp(slice) ||
      sizeFromGif(slice) || { width: 0, height: 0 }
    );
  } catch {
    return { width: 0, height: 0 };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function classifyWallpaper(file, width, height) {
  if (hasPhonePathHint(file)) return 'phone';
  if (isPortraitSize(width, height)) return 'phone';
  return 'desktop';
}

function isDesktopWallpaper(file, width, height) {
  let w = width;
  let h = height;
  if ((!w || !h) && file && fs.existsSync(file)) {
    const size = readImageSize(file);
    w = size.width;
    h = size.height;
  }
  return classifyWallpaper(file, w, h) === 'desktop';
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

function walkDesktopImages(root, depth = 0, out = []) {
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
    if (e.isDirectory()) {
      if (isPhoneDirectoryName(e.name)) continue;
      walkDesktopImages(full, depth + 1, out);
    } else if (isImage(full) && isDesktopWallpaper(full)) {
      out.push(full);
    }
  }
  return out;
}

module.exports = {
  IMAGE_EXT,
  isImage,
  isInside,
  classifyWallpaper,
  walkImages,
  walkDesktopImages,
  PHONE_HINT,
  isPhoneDirectoryName,
  hasPhonePathHint,
  isPortraitSize,
  readImageSize,
  isDesktopWallpaper,
};
