#!/usr/bin/env python3
"""Fetches the semi-empirical programs bundled with the OpenDraw desktop app and keeps only the files they need.

  xtb 6.8.0   (LGPL-3.0, https://github.com/grimme-lab/xtb)      GFN-FF, GFN0/1/2-xTB
  MOPAC 23.3.0 (Apache-2.0, https://github.com/openmopac/mopac)   PM7, PM6, PM6-D3H4, AM1, RM1, PM3, MNDO

Both come as conda-forge builds (OpenBLAS on Windows, Apple Accelerate on macOS); micromamba resolves them for the target platform.
Result: <out>/bin (xtb, mopac), <out>/lib (macOS/Linux), <out>/share/xtb and <out>/licenses.
Usage: scripts/fetch-qm.py <win-64|osx-arm64|osx-64|linux-64> <outdir>     (needs: pip install pefile macholib)
"""
import json, os, shutil, subprocess, sys, tarfile, tempfile, urllib.request

PKGS = {'xtb': 'xtb=6.8.0', 'mopac': 'mopac=23.3.0'}
MICROMAMBA = 'https://conda.anaconda.org/conda-forge/linux-64/micromamba-2.10.0-1.tar.bz2'


def micromamba(work):
    exe = os.path.join(work, 'mm', 'bin', 'micromamba')
    if not os.path.exists(exe):
        p = os.path.join(work, 'mm.tar.bz2')
        urllib.request.urlretrieve(MICROMAMBA, p)
        with tarfile.open(p) as t:
            t.extractall(os.path.join(work, 'mm'), filter='data')
    return exe


def create(work, plat, name):
    prefix = os.path.join(work, f'{name}-{plat}')
    env = dict(os.environ, MAMBA_ROOT_PREFIX=os.path.join(work, 'root'), CONDA_OVERRIDE_OSX='12.0', CONDA_OVERRIDE_GLIBC='2.28')
    subprocess.run([micromamba(work), 'create', '-y', '-q', '-p', prefix, '--platform', plat, '-c', 'conda-forge', '--override-channels',
                    PKGS[name], 'libblas=*=*accelerate' if plat.startswith('osx') else 'libblas=*=*openblas'], check=True, env=env)
    return prefix


def closure_pe(start, dirs):
    import pefile
    have = {}
    for d in dirs:
        if os.path.isdir(d):
            for f in os.listdir(d):
                if f.lower().endswith('.dll'):
                    have.setdefault(f.lower(), os.path.join(d, f))
    seen, todo = set(), [start]
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        pe = pefile.PE(f, fast_load=True)
        pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY['IMAGE_DIRECTORY_ENTRY_IMPORT']])
        for imp in getattr(pe, 'DIRECTORY_ENTRY_IMPORT', []):
            n = imp.dll.decode().lower()
            if n in have and have[n] not in seen and not n.startswith('api-ms-'):
                todo.append(have[n])
    return sorted(seen - {start})


def closure_macho(start, libdir):
    from macholib.MachO import MachO
    seen, todo = set(), [start]
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        for h in MachO(f).headers:
            for _, _, other in h.walkRelocatables():
                if other.startswith('@rpath/') or other.startswith('@loader_path/'):
                    p = os.path.join(libdir, os.path.basename(other))
                    if os.path.exists(p) and p not in seen:
                        todo.append(os.path.realpath(p) if os.path.islink(p) else p)
                        if os.path.islink(p):
                            seen.add(p)
    return sorted(seen - {start})


def closure_elf(start, libdir):
    out = subprocess.run(['ldd', start], capture_output=True, text=True).stdout
    res = []
    for line in out.splitlines():
        if '=>' in line:
            soname = line.split('=>')[0].strip()
            p = line.split('=>')[1].split('(')[0].strip()
            if os.path.realpath(p).startswith(os.path.realpath(libdir)):
                res.append(os.path.join(os.path.dirname(p), soname))
    return res


def prune(prefix, plat, name, out):
    dest = out  # one tree for both programs, so shared libraries are kept once
    os.makedirs(os.path.join(dest, 'bin'), exist_ok=True)
    win = plat.startswith('win')
    if win:
        bindir = os.path.join(prefix, 'Library', 'bin')
        exe = os.path.join(bindir, name + '.exe')
        deps = closure_pe(exe, [bindir, prefix, os.path.join(prefix, 'Library', 'mingw-w64', 'bin')])
        for f in [exe] + deps:
            shutil.copy2(f, os.path.join(dest, 'bin'))
        share = os.path.join(prefix, 'Library', 'share', 'xtb')
    else:
        exe = os.path.join(prefix, 'bin', name)
        libdir = os.path.join(prefix, 'lib')
        deps = closure_macho(exe, libdir) if plat.startswith('osx') else closure_elf(exe, libdir)
        os.makedirs(os.path.join(dest, 'lib'), exist_ok=True)
        shutil.copy2(exe, os.path.join(dest, 'bin'))
        for f in deps:
            t = os.path.join(dest, 'lib', os.path.basename(f))
            # real files only (zips and code signing do not like links)
            if not os.path.exists(t):
                shutil.copy2(os.path.realpath(f), t)
        share = os.path.join(prefix, 'share', 'xtb')
    if name == 'xtb' and os.path.isdir(share):
        shutil.copytree(share, os.path.join(dest, 'share', 'xtb'), dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns('config_env.*'))
    # licences of every conda package that was kept
    lic = os.path.join(dest, 'licenses', name)
    os.makedirs(lic, exist_ok=True)
    kept = {os.path.basename(f) for f in [exe] + deps}
    for meta in os.listdir(os.path.join(prefix, 'conda-meta')):
        if not meta.endswith('.json'):
            continue
        m = json.load(open(os.path.join(prefix, 'conda-meta', meta)))
        files = {os.path.basename(f) for f in m.get('files', [])}
        if not files & kept:
            continue
        info = os.path.join(m.get('extracted_package_dir', ''), 'info', 'licenses')
        if os.path.isdir(info):
            shutil.copytree(info, os.path.join(lic, m['name']), dirs_exist_ok=True)
        with open(os.path.join(lic, 'PACKAGES.txt'), 'a') as fh:
            fh.write(f"{m['name']} {m['version']} {m.get('license', '')}\n")
    return dest


def main():
    plat, out = sys.argv[1], os.path.abspath(sys.argv[2])
    work = os.environ.get('QM_WORK') or tempfile.mkdtemp(prefix='odqm-')
    os.makedirs(out, exist_ok=True)
    for name in PKGS:
        prefix = create(work, plat, name)
        d = prune(prefix, plat, name, out)
    size = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(out) for f in fs if not os.path.islink(os.path.join(r, f)))
    print(f'{plat}: {size / 1e6:.1f} MB -> {out}')


if __name__ == '__main__':
    main()
