// Sets the icon and version information of the Windows OpenDraw.exe (renamed electron.exe).
// Usage: node set-exe-info.mjs OpenDraw.exe opendraw.ico 4.7.3   (needs npm packages resedit, pe-library)
import * as ResEdit from 'resedit';
import * as PELibrary from 'pe-library';
import fs from 'fs';

const [exePath, icoPath, ver] = process.argv.slice(2);
const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exe);

const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map((i) => i.data));

const [a, b, c] = ver.split('.').map(Number);
for (const vi of ResEdit.Resource.VersionInfo.fromEntries(res.entries)) {
  for (const l of vi.getAllLanguagesForStringValues()) {
    vi.setFileVersion(a, b, c, 0, l.lang);
    vi.setProductVersion(a, b, c, 0, l.lang);
    vi.setStringValues(l, {
      CompanyName: 'OpenDraw', FileDescription: 'OpenDraw 化学绘图', FileVersion: ver, InternalName: 'OpenDraw',
      LegalCopyright: '', OriginalFilename: 'OpenDraw.exe', ProductName: 'OpenDraw', ProductVersion: ver,
    });
  }
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('OpenDraw.exe: icon and version ' + ver);
