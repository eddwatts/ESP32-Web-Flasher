"""Portable synthetic-byte / local-Git tests. No ESP32 firmware or network."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import build_web_firmware as b
import fix_update_manifests as repair


def image(app=True,tag=b''):
    text=((b'\x32\x54\xcd\xab' if app else b'boot')+tag+b'\0'*4096)[:4096]
    h=bytearray(24)
    h[0]=0xe9;h[1]=1;h[12:14]=b'\x09\0';h[23]=1
    blob=bytes(h)+struct.pack('<II',0x3c000020,len(text))+text
    chk=0xef
    for x in text: chk^=x
    blob=blob.ljust((len(blob)+16)//16*16-1,b'\0')+bytes([chk])
    return blob+hashlib.sha256(blob).digest()


def pair(project,tag=b''):
    app=image(tag=tag)
    boot=image(False)
    layout=b.SINGLE if project=='mini' else b.DISPLAY_LAYOUT
    if project=='emoji':
        layout=[*b.DISPLAY_LAYOUT[:-1],('spiffs',1,0x82,0x310000,0xf0000,0)]
    table=b.table_bytes(layout,0xc00)
    initial=None if project=='mini' else b'\0'*0x2000
    full=bytearray(b'\xff'*b.FLASH)
    full[:len(boot)]=boot
    full[b.TABLE:b.TABLE+len(table)]=table
    full[b.APP:b.APP+len(app)]=app
    if initial: full[0xe000:b.APP]=initial
    return app,bytes(full),table,initial


def release_pair(project,key,ver):
    tag=ver.encode()+b'\0'
    if project=='emoji':
        tag+=('EMOJIPAD_BOARD:JC4827W543'+key[-1].upper()).encode()+b'\0'
    return pair(project,tag)


def catalog():
    return {'stats':dict(version='0.6.3-preview.1',boards=[dict(id=x) for x in 'nrc'],flipped=True),
            'emoji':dict(version='10.17.3',boards=[dict(id=x) for x in 'cr'],flipped=False),
            'ipmi':dict(version='0.4.8-matter-preview.7',boards=[dict(id=b.SUPPORTED_BOARD)],flipped=False)}


def setup_git(site):
    site.mkdir()
    b.git(site,'init','-b','main')
    b.git(site,'config','user.email','test@example.invalid')
    b.git(site,'config','user.name','Local test')
    b.write_json(site/'catalog.json',catalog())
    for project in b.KEYS:
        for key in b.KEYS[project]:
            ver=catalog()[b.CAT[project]]['version']
            app,full,*_=release_pair(project,key,ver)
            b.stage_pair(site/'firmware',key,ver,app,full)
    # Deliberately include a retired board to test targeted removal.
    old=site/'firmware'/b.RETIRED[0]
    old.mkdir()
    (old/'obsolete.bin').write_bytes(b'old')
    b.git(site,'add','-A')
    b.git(site,'commit','-m','Initial synthetic test fixtures')


def make_stage(site, stage, projects, versions):
    c=json.loads((site/'catalog.json').read_text())
    for project in projects:
        c[b.CAT[project]]['version']=versions[project]
        for key in b.KEYS[project]:
            app,full,*_=release_pair(project,key,versions[project])
            b.stage_pair(stage/'firmware',key,versions[project],app,full)
    b.write_json(stage/'catalog.json',c)


class TestRelease(unittest.TestCase):
    def test_repair_noerase_metadata_only(self):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td)/'site';setup_git(site)
            old={}
            for key in b.expected_keys(list(b.KEYS)):
                path=site/'firmware'/key/'update.json'
                m=json.loads(path.read_text())
                self.assertTrue(m['new_install_prompt_erase'])
                self.assertIn('md5',m['builds'][0]['parts'][0])
                m['new_install_prompt_erase']=False
                if key!=b.MINI:
                    m['builds'][0]['parts'][0].pop('md5')
                b.write_json(path,m)
                old[path]=path.read_bytes()
            bins={p:b.sha(p.read_bytes()) for p in (site/'firmware').rglob('*.bin')}
            catalog_bytes=(site/'catalog.json').read_bytes()
            # An invalid final pair must not change even the first manifest.
            app=site/'firmware'/b.MINI/'app.bin'
            original=app.read_bytes()
            app.write_bytes(b'broken')
            with self.assertRaises(ValueError):repair.repair(site)
            self.assertTrue(all(p.read_bytes()==v for p,v in old.items()))
            app.write_bytes(original)
            repair.repair(site)
            repair.repair(site) # idempotent
            for project,keys in b.KEYS.items():
                for key in keys:
                    b.validate_pair(site/'firmware'/key,catalog()[b.CAT[project]]['version'],key)
            self.assertEqual(bins,{p:b.sha(p.read_bytes()) for p in bins})
            self.assertEqual(catalog_bytes,(site/'catalog.json').read_bytes())

    def test_image_validation(self):
        app,full,table,initial=pair('stats')
        self.assertEqual(b.verify_merge(full,app,table,initial),full)
        b.validate_display_table(table,'stats')
        with self.assertRaises(ValueError):
            b.validate_display_table(table,'emoji')
        data=bytearray(full);data[0x9000]=0
        with self.assertRaises(ValueError):
            b.verify_merge(bytes(data),app,table,initial)
        with self.assertRaises(ValueError):
            b.image_length(app[:-1])
        with self.assertRaises(ValueError):
            b.image_length(app[:40])
        with self.assertRaises(ValueError):
            b.verify_merge(full,app[:-4],table,initial)
        corrupt=bytearray(table);corrupt[12]^=1
        with self.assertRaises(ValueError):
            b.validate_display_table(bytes(corrupt),'stats')

    def test_variant_counts_catalog_and_full_update(self):
        self.assertEqual(len(b.KEYS['stats']),6)
        self.assertEqual(len(b.KEYS['emoji']),2)
        self.assertEqual(len(b.KEYS['mini']),1)
        b.validate_catalog(catalog(),list(b.KEYS))
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)
            app,full,*_=release_pair('mini',b.MINI,'0.4.8-matter-preview.8')
            b.stage_pair(p,b.MINI,'0.4.8-matter-preview.8',app,full)
            b.validate_pair(p/b.MINI,'0.4.8-matter-preview.8',b.MINI)
            (p/b.MINI/'app.bin').write_bytes(b'broken')
            with self.assertRaises(ValueError):
                b.validate_pair(p/b.MINI,'0.4.8-matter-preview.8',b.MINI)

    def test_stage_rollback_and_selected_commit(self):
        with tempfile.TemporaryDirectory() as td:
            base=Path(td)
            site=base/'site';stage=base/'stage'
            setup_git(site)
            initial=b.repo_state(site,['mini'])
            old_catalog=(site/'catalog.json').read_bytes()
            stats_hash=b.sha((site/'firmware/stats-n/full.bin').read_bytes())
            emoji_hash=b.sha((site/'firmware/emoji-c/full.bin').read_bytes())
            versions={'mini':'0.4.8-matter-preview.8'}
            make_stage(site,stage,['mini'],versions)
            actual=b.copy_release
            def fail_catalog(source,dest):
                if dest.name=='catalog.json': raise OSError('injected copy failure')
                actual(source,dest)
            with patch.object(b,'copy_release',side_effect=fail_catalog):
                with self.assertRaises(OSError):
                    b.install_stage(site,stage,['mini'],versions)
            self.assertEqual(b.git(site,'status','--porcelain'),'')
            self.assertEqual((site/'catalog.json').read_bytes(),old_catalog)
            self.assertTrue((site/'firmware'/b.RETIRED[0]).exists())
            self.assertEqual(b.repo_state(site,['mini']),initial)
            b.install_stage(site,stage,['mini'],versions)
            self.assertEqual(b.sha((site/'firmware/stats-n/full.bin').read_bytes()),stats_hash)
            self.assertEqual(b.sha((site/'firmware/emoji-c/full.bin').read_bytes()),emoji_hash)
            self.assertFalse((site/'firmware'/b.RETIRED[0]).exists())
            self.assertEqual(b.git(site,'diff','--cached','--name-only'),'')
            self.assertEqual(b.git(site,'rev-parse','HEAD'),initial['head'])
            self.assertEqual(b.repo_state(site,['mini'])['versions'],versions)
            # Actual push to a LOCAL bare Git repo. The production remote URL
            # guard is deliberately bypassed for this isolated function test.
            remote=base/'local-remote.git'
            subprocess.run(['git','init','--bare',str(remote)],check=True,stdout=subprocess.DEVNULL)
            b.git(site,'remote','add','origin',str(remote))
            b.git(site,'push','-u','origin','main')
            b.commit_push(site,['mini'],versions,initial['head'])
            self.assertEqual(b.git(site,'status','--porcelain'),'')
            self.assertEqual(b.git(site,'rev-parse','HEAD'),b.git(remote,'rev-parse','refs/heads/main'))
            self.assertNotEqual(b.git(site,'rev-parse','HEAD'),initial['head'])
            changed=b.git(site,'diff','--name-only',initial['head'],'HEAD')
            self.assertTrue(all(x=='catalog.json' or x.startswith('firmware/ipmi-') for x in changed.splitlines()))

    def test_dirty_and_ignored_guard(self):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td)/'site'
            setup_git(site)
            (site/'unrelated.txt').write_text('must not publish')
            with self.assertRaises(ValueError): b.repo_state(site,['stats'])
            (site/'unrelated.txt').unlink()
            (site/'.gitignore').write_text('secret.tmp\n')
            b.git(site,'add','.gitignore');b.git(site,'commit','-m','ignore test')
            (site/'firmware/stats-n/secret.tmp').write_text('private')
            with self.assertRaises(ValueError): b.repo_state(site,['stats'])

    def test_failed_build_does_not_touch_web_checkout_or_lock(self):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td)/'site';setup_git(site)
            initial=b.git(site,'rev-parse','HEAD')
            argv=['build_web_firmware.py','--projects','stats','--flasher',str(site),'--webflash']
            lock=site.parent/('.'+site.name+'-webflash.lock')
            lock.write_text('another process owns this')
            with patch.object(sys,'argv',argv):
                with self.assertRaises(FileExistsError): b.main()
            self.assertEqual(lock.read_text(),'another process owns this')
            lock.unlink()
            with patch.object(sys,'argv',argv),patch.object(b,'build_release',side_effect=ValueError('injected build failure')):
                with self.assertRaisesRegex(ValueError,'injected build failure'): b.main()
            self.assertFalse(lock.exists())
            self.assertEqual(b.git(site,'status','--porcelain'),'')
            self.assertEqual(b.git(site,'rev-parse','HEAD'),initial)

    def test_ipmi_build_options_and_private_data(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td);source=root/'src';source.mkdir()
            ver='0.4.8-matter-preview.8'
            (source/'Config.h').write_text(
                'constexpr char FIRMWARE_VERSION[] = "'+ver+'";\n'+
                'constexpr char WIFI_SSID[] = "CHANGE_ME";\n'+
                'constexpr char WIFI_PASSWORD[] = "CHANGE_ME";\n'+
                'constexpr char WEB_USERNAME[] = "admin";\n'+
                'constexpr char WEB_PASSWORD[] = "CHANGE_ME";\n'+
                'constexpr bool ENABLE_POWER_CONTROL = false;\n'+
                'constexpr bool ENABLE_MATTER_POWER_CONTROL = false;\n')
            built=root/'build';built.mkdir()
            app,full,table,_=pair('mini',ver.encode()+b'\0')
            (built/'MiniIPMIMatter.ino.bin').write_bytes(app)
            (built/'MiniIPMIMatter.ino.merged.bin').write_bytes(full)
            (built/'MiniIPMIMatter.ino.partitions.bin').write_bytes(table)
            options=built/'build.options.json'
            b.write_json(options,{'fqbn':b.MINI_FQBN})
            from argparse import Namespace
            args=Namespace(package_only=True,mini_build_dir=built)
            self.assertEqual(b.build_mini(args,source,root),(ver,app,full))
            # Simulate the Arduino merge adding an obsolete OTA initialiser
            # to the gap outside every partition. Only canonical output,
            # not the compiler's input, is changed.
            raw=bytearray(full)
            raw[0xe000:0xe020]=b'\x01\0\0\0'+b'\xff'*24+b'\x12\x34\x56\x78'
            merged=built/'MiniIPMIMatter.ino.merged.bin'
            merged.write_bytes(raw)
            with self.assertRaisesRegex(ValueError,'Unexpected IPMI data before app'):
                b.verify_merge(bytes(raw),app,table)
            self.assertEqual(b.build_mini(args,source,root),(ver,app,full))
            self.assertEqual(merged.read_bytes(),bytes(raw))
            # The publish-time validator rejects raw images even with matching
            # hashes. Staging only accepts the newly canonicalised image.
            stage=root/'canonical'
            b.stage_pair(stage,b.MINI,ver,app,full)
            b.validate_pair(stage/b.MINI,ver,b.MINI)
            (stage/b.MINI/'full.bin').write_bytes(raw)
            b.write_json(stage/b.MINI/'full.json',b.manifest(b.MINI,ver,'full',raw))
            with self.assertRaisesRegex(ValueError,'Unexpected IPMI data before app'):
                b.validate_pair(stage/b.MINI,ver,b.MINI)
            # Do not hide any corruption or private data outside the gap:
            # verify history, NVS, partition table, bootloader, app and padding.
            for offset in (0x9000,0xdfff,0x3f0000,0x3fffff,b.TABLE+100,
                           32,b.APP+40,b.APP+len(app)):
                damaged=bytearray(raw);damaged[offset]^=1
                merged.write_bytes(damaged)
                with self.subTest(offset=hex(offset)), self.assertRaises(ValueError):
                    b.build_mini(args,source,root)
            merged.write_bytes(full)
            b.write_json(options,{'fqbn':b.MINI_FQBN.replace('PSRAM=enabled','PSRAM=disabled')})
            with self.assertRaises(ValueError): b.build_mini(args,source,root)
            b.write_json(options,{'fqbn':b.MINI_FQBN})
            private=bytearray(full);private[-1]=0
            (built/'MiniIPMIMatter.ino.merged.bin').write_bytes(private)
            with self.assertRaises(ValueError): b.build_mini(args,source,root)
            cfg=source/'Config.h'
            cfg.write_text(cfg.read_text().replace('WIFI_SSID[] = "CHANGE_ME"','WIFI_SSID[] = "example-private"'))
            with self.assertRaisesRegex(ValueError,'public credential defaults'): b.build_mini(args,source,root)

    def test_sequential_staging_publish_only_and_failed_build(self):
        with tempfile.TemporaryDirectory() as td:
            base=Path(td);site=base/'site'
            setup_git(site)
            head=b.git(site,'rev-parse','HEAD')
            remote=base/'remote.git'
            subprocess.run(['git','init','--bare',str(remote)],check=True,stdout=subprocess.DEVNULL)
            b.git(site,'remote','add','origin',str(remote))
            b.git(site,'push','-u','origin','main')
            versions={'stats':'0.6.3-preview.2','emoji':'10.17.4','mini':'0.4.8-matter-preview.8'}
            args=['build_web_firmware.py','--flasher',str(site)]
            def fake_build(opts,stage,scratch,c):
                chosen={p:versions[p] for p in opts.projects}
                make_stage(site,stage,opts.projects,chosen)
                return chosen,''
            for proj in ('stats','emoji','mini'):
                before=b.repo_state(site)
                with patch.object(sys,'argv',args+['--projects',proj,'--webflash']),patch.object(b,'build_release',side_effect=fake_build):
                    b.main()
                after=b.repo_state(site)
                self.assertEqual(after['versions'],{**before['versions'],proj:versions[proj]})
                for path,digest in before['hashes'].items():
                    self.assertEqual(after['hashes'][path],digest)
                self.assertEqual(b.git(site,'rev-parse','HEAD'),head)
                self.assertEqual(b.git(remote,'rev-parse','refs/heads/main'),head)
                self.assertEqual(b.git(site,'diff','--cached','--name-only'),'')
            pending=b.repo_state(site)
            with patch.object(sys,'argv',args+['--projects','emoji','--webflash']),patch.object(b,'build_release',side_effect=ValueError('build failed')):
                with self.assertRaisesRegex(ValueError,'build failed'): b.main()
            self.assertEqual(b.repo_state(site),pending)
            # Bypass only canonical remote URL guard for a real local Git push.
            with patch.object(b,'check_publish_remote'),patch.object(b,'build_release',side_effect=AssertionError('must not rebuild')):
                with patch.object(sys,'argv',args+['--projects','mini','--webflash','--publish']):
                    with self.assertRaisesRegex(ValueError,'Pending releases exist'): b.main()
                with patch.object(sys,'argv',args+['--publish']):
                    b.main()
                    published=b.git(site,'rev-parse','HEAD')
                    self.assertNotEqual(head,published)
                    self.assertEqual(b.git(site,'rev-parse','HEAD^'),head)
                    self.assertEqual(b.git(remote,'rev-parse','refs/heads/main'),published)
                    self.assertEqual(b.repo_state(site)['versions'],{})
                    b.main()  # no pending; no commit
                    self.assertEqual(b.git(site,'rev-parse','HEAD'),published)

    def test_reject_incomplete_pending_or_unrelated_catalog(self):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td)/'site';setup_git(site)
            stage=Path(td)/'stage'
            versions={'stats':'0.6.3-preview.2'}
            make_stage(site,stage,['stats'],versions)
            b.install_stage(site,stage,['stats'],versions,b.repo_state(site))
            self.assertEqual(b.repo_state(site)['versions'],versions)
            pending=site/'firmware/stats-r-flipped/update.bin'
            original=pending.read_bytes()
            pending.write_bytes(b'incomplete')
            with self.assertRaises(ValueError): b.repo_state(site)
            pending.write_bytes(original)
            c=json.loads((site/'catalog.json').read_bytes())
            c['stats']['flipped']=False
            b.write_json(site/'catalog.json',c)
            with self.assertRaises(ValueError): b.repo_state(site)
            c['stats']['flipped']=True
            b.write_json(site/'catalog.json',c)
            b.git(site,'add','catalog.json')
            with self.assertRaisesRegex(ValueError,'Git index'): b.repo_state(site)

    def test_production_remote_guard(self):
        with tempfile.TemporaryDirectory() as td:
            site=Path(td)/'site';setup_git(site)
            b.git(site,'remote','add','origin',str(Path(td)/'not-the-public-repo'))
            with self.assertRaisesRegex(ValueError,'unexpected origin'):
                b.repo_state(site,['mini'],publish=True)

if __name__=='__main__': unittest.main()
