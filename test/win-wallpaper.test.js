'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  WALLPAPER_STYLE_FILL,
  TILE_WALLPAPER_OFF,
  JPEG_IMPORT_QUALITY,
  DWPOS_FILL,
  SPI_SETDESKWALLPAPER,
  SPIF_UPDATE_AND_SEND,
  PS_SET,
  PS_COM,
  wallpaperApplySpec,
  matchMonitor,
} = require('../src/lib/win-wallpaper');

describe('Windows wallpaper apply parameters', () => {
  it('applies the original file with Fill and does not rewrite or crop it', () => {
    const file = 'C:\\Users\\me\\pro-drops\\drop01\\Lumen_Drop_01\\Desktop\\05_Fluted_Crimson_4K.png';
    const spec = wallpaperApplySpec(file);
    assert.equal(spec.file, file);
    assert.equal(spec.style, '10');
    assert.equal(spec.tile, '0');
    assert.equal(spec.position, 4);
    assert.equal(spec.jpegQuality, 100);
    assert.equal(spec.spiAction, 20);
    assert.equal(spec.spiFlags, 3);
    assert.equal(spec.rewriteImage, false);
    assert.equal(WALLPAPER_STYLE_FILL, '10');
    assert.equal(TILE_WALLPAPER_OFF, '0');
    assert.equal(DWPOS_FILL, 4);
    assert.equal(JPEG_IMPORT_QUALITY, 100);
    assert.equal(SPI_SETDESKWALLPAPER, 20);
    assert.equal(SPIF_UPDATE_AND_SEND, 3);
  });

  it('sets Fill through both SPI and IDesktopWallpaper and keeps the source path', () => {
    assert.match(PS_SET, /WallpaperStyle -Value '10'/);
    assert.match(PS_SET, /TileWallpaper -Value '0'/);
    assert.match(PS_SET, /JPEGImportQuality/);
    assert.match(PS_SET, /SystemParametersInfo\(20, 0, \$p, 3\)/);
    assert.match(PS_SET, /\$env:LUMEN_WALLPAPER/);
    assert.doesNotMatch(PS_SET, /resize|thumbnail|TranscodedWallpaper|\.jpg/i);
    assert.match(PS_COM, /api\.SetPosition\(4\)/);
    assert.match(PS_COM, /SetFill\(string file\)/);
    assert.match(PS_COM, /SetWallpaper\(null, file\)/);
    assert.match(PS_COM, /SetWallpaper\(monitorId, file\)/);
  });

  it('matches a scaled Electron display to the Win32 monitor rect', () => {
    const monitors = [
      { id: 'left', left: 0, top: 0, right: 1920, bottom: 1080 },
      { id: 'right', left: 1920, top: 0, right: 3840, bottom: 1080 },
    ];
    const match = matchMonitor(monitors, {
      bounds: { x: 1536, y: 0, width: 1536, height: 864 },
      scaleFactor: 1.25,
    });
    assert.equal(match.id, 'right');
  });
});
