// Incrusta el ícono y los datos de versión en Lumen.exe sin necesitar Wine.
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const PE = await import('pe-library');
  const { NtExecutable, NtExecutableResource, Resource, Data } = { ...ResEdit, ...PE };

  const exePath = path.join(ctx.appOutDir, 'Lumen.exe');
  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);

  const ico = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  const lang = groups.length ? groups[0].lang : 1033;
  const id = groups.length ? groups[0].id : 1;
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries, id, lang, ico.icons.map((i) => i.data)
  );

  const vi = Resource.VersionInfo.fromEntries(res.entries)[0];
  if (vi) {
    const version = ctx.packager.appInfo.version.split('.').map(Number);
    const langs = vi.getAllLanguagesForStringValues();
    vi.setStringValues(langs[0] || { lang: 1033, codepage: 1200 }, {
      ProductName: 'Lumen by easy',
      FileDescription: 'Lumen by easy',
      CompanyName: 'byeasy.tech',
      OriginalFilename: 'Lumen.exe',
      InternalName: 'Lumen',
      LegalCopyright: 'byeasy.tech',
    });
    vi.setFileVersion(...version, 0, 1033);
    vi.setProductVersion(...version, 0, 1033);
    vi.outputToResourceEntries(res.entries);
  }

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log('  • icono incrustado en', path.basename(exePath));

  const localesDir = path.join(ctx.appOutDir, 'locales');
  const keepLocales = new Set(['en-US.pak', 'es.pak', 'es-419.pak']);
  if (fs.existsSync(localesDir)) {
    let removed = 0;
    for (const name of fs.readdirSync(localesDir)) {
      if (!name.endsWith('.pak') || keepLocales.has(name)) continue;
      fs.unlinkSync(path.join(localesDir, name));
      removed += 1;
    }
    console.log('  • locales recortados:', removed, 'sin tocar', [...keepLocales].join(', '));
  }
};
