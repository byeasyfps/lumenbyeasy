'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  classifyWallpaper,
  isDesktopWallpaper,
  isPhoneDirectoryName,
  readImageSize,
  walkDesktopImages,
  walkImages,
} = require('../src/lib/paths');

function fakePng(width, height) {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('drop pack desktop/mobile filtering', () => {
  let dir;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-drop-'));
    const desktop = path.join(dir, 'Lumen_Drop_01', 'Desktop');
    const mobile = path.join(dir, 'Lumen_Drop_01', 'Mobile');
    fs.mkdirSync(desktop, { recursive: true });
    fs.mkdirSync(mobile, { recursive: true });
    fs.writeFileSync(path.join(desktop, '05_Fluted_Crimson_4K.png'), fakePng(3840, 2160));
    fs.writeFileSync(path.join(desktop, '01_Fluted_Obsidian_4K.png'), fakePng(3840, 2160));
    fs.writeFileSync(path.join(mobile, '05_Fluted_Crimson_Mobile.png'), fakePng(1440, 3120));
    fs.writeFileSync(path.join(dir, 'loose_City_Mobile.png'), fakePng(1440, 3120));
    fs.writeFileSync(path.join(dir, 'holiday.jpg'), fakePng(1920, 1080));
  });

  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads PNG headers for 4K desktop and portrait mobile sizes', () => {
    const desktop = path.join(dir, 'Lumen_Drop_01', 'Desktop', '05_Fluted_Crimson_4K.png');
    const mobile = path.join(dir, 'Lumen_Drop_01', 'Mobile', '05_Fluted_Crimson_Mobile.png');
    assert.deepEqual(readImageSize(desktop), { width: 3840, height: 2160 });
    assert.deepEqual(readImageSize(mobile), { width: 1440, height: 3120 });
  });

  it('classifies Drop 01 Desktop 4K files as desktop and Mobile files as phone', () => {
    const desktop = path.join(dir, 'Lumen_Drop_01', 'Desktop', '05_Fluted_Crimson_4K.png');
    const mobile = path.join(dir, 'Lumen_Drop_01', 'Mobile', '05_Fluted_Crimson_Mobile.png');
    assert.equal(classifyWallpaper(desktop, 3840, 2160), 'desktop');
    assert.equal(classifyWallpaper(mobile, 1440, 3120), 'phone');
    assert.equal(isDesktopWallpaper(desktop), true);
    assert.equal(isDesktopWallpaper(mobile), false);
  });

  it('treats Mobile folders and *_Mobile filenames as phone assets', () => {
    assert.equal(isPhoneDirectoryName('Mobile'), true);
    assert.equal(isPhoneDirectoryName('Desktop'), false);
    assert.equal(classifyWallpaper('C:/packs/05_Fluted_Crimson_Mobile.png', 1440, 3120), 'phone');
    assert.equal(classifyWallpaper('/home/me/Mobile/shot.png', 800, 600), 'phone');
  });

  it('does not treat a username or unrelated folder as a phone hint', () => {
    assert.equal(classifyWallpaper('C:/Users/mobilefan/Wallpapers/Lake_4K.png', 3840, 2160), 'desktop');
  });

  it('keeps already-extracted Mobile files on disk but out of the desktop library walk', () => {
    const all = walkImages(dir).map((f) => path.basename(f)).sort();
    const desktop = walkDesktopImages(dir).map((f) => path.basename(f)).sort();
    assert.deepEqual(all, [
      '01_Fluted_Obsidian_4K.png',
      '05_Fluted_Crimson_4K.png',
      '05_Fluted_Crimson_Mobile.png',
      'holiday.jpg',
      'loose_City_Mobile.png',
    ]);
    assert.deepEqual(desktop, ['01_Fluted_Obsidian_4K.png', '05_Fluted_Crimson_4K.png', 'holiday.jpg']);
    assert.equal(fs.existsSync(path.join(dir, 'Lumen_Drop_01', 'Mobile', '05_Fluted_Crimson_Mobile.png')), true);
  });

  it('classifies unnamed portrait images as phone so Fill cannot super-zoom them', () => {
    assert.equal(classifyWallpaper('C:/walls/vertical-art.png', 1440, 3120), 'phone');
    assert.equal(classifyWallpaper('C:/walls/ultrawide.png', 3440, 1440), 'desktop');
  });
});
