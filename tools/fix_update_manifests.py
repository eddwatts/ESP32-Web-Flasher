#!/usr/bin/env python3
"""Repair erase policy and add upload checksums without rebuilding any firmware.
Validates every published pair first. No USB operations, git operations, or push.
"""
import argparse
import copy
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
sys.dont_write_bytecode = True
import build_web_firmware as b


def repair(site):
    site = Path(site).resolve()
    b.ordinary(site)
    c = json.loads(b.read(site/'catalog.json'))
    b.validate_catalog(c, list(b.KEYS))
    rewritten = {}
    originals = {}
    with tempfile.TemporaryDirectory(prefix='noerase-validation-') as temporary:
        root = Path(temporary)
        for project, keys in b.KEYS.items():
            ver = c[b.CAT[project]]['version']
            for key in keys:
                src = site/'firmware'/key
                b.ordinary(src)
                if set(p.name for p in src.iterdir()) != set(b.pair_files(key)):
                    raise ValueError('Incomplete or unexpected release files: '+key)
                dest = root/key
                dest.mkdir()
                for filename in b.pair_files(key):
                    p = src/filename
                    b.ordinary(p)
                    if not p.is_file():
                        raise ValueError('Not a regular release file: '+str(p))
                    shutil.copyfile(p,dest/filename)
                app = b.read(dest/('app.bin' if key==b.MINI else 'update.bin'))
                expected = b.manifest(key,ver,'update',app)
                legacy = copy.deepcopy(expected)
                legacy['new_install_prompt_erase'] = False
                if key != b.MINI:
                    legacy['builds'][0]['parts'][0].pop('md5')
                path = src/'update.json'
                original = b.read(path)
                if json.loads(original) not in (expected,legacy):
                    raise ValueError('Existing update metadata does not match the release: '+key)
                b.write_json(dest/'update.json',expected)
                b.validate_pair(dest,ver,key)
                if json.loads(original) != expected:
                    originals[path] = original
                    rewritten[path] = (dest/'update.json').read_bytes()
                print('Validated '+key+' '+ver)
    # Do not touch a single manifest before all pairs pass validation.
    changed = []
    def replace(path,data):
        with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
            name = f.name
            f.write(data)
        try:
            os.replace(name,path)
        finally:
            if os.path.exists(name):
                os.unlink(name)
    try:
        for path, data in rewritten.items():
            if b.read(path) != originals[path]:
                raise ValueError('Manifest changed during validation: '+str(path))
            replace(path,data)
            changed.append(path)
    except BaseException:
        for path in reversed(changed):
            replace(path,originals[path])
        raise
    print(f'Updated {len(changed)} manifest(s); all nine image pairs validated. No binary or catalog changes.')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--site',type=Path,default=b.DEFAULT_SITE)
    args=p.parse_args()
    try:
        repair(args.site)
    except Exception as e:
        print('STOP: '+str(e)+'; do not publish incomplete binaries.',file=sys.stderr)
        sys.exit(1)
