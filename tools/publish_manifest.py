#!/usr/bin/env python3
"""Stage a PREBUILT, reviewed ESP32-S3 binary for ESP Web Tools / GitHub Pages.

Example:
  python tools/publish_manifest.py --key stats-r --mode full \
      --version 0.6.3-preview.1 --binary ../build/merged.bin
  python tools/publish_manifest.py --key stats-r --mode update \
      --version 0.6.3-preview.1 --binary ../build/firmware.bin

This does NOT build, merge, validate a binary's actual chip family, or erase flash.
Do not publish binaries that have not passed the project's real build/test procedure.
"""
import argparse, json, shutil, hashlib, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
KEYS = {'ipmi-s3-zero','stats-n','stats-r','stats-c','stats-n-flipped','stats-r-flipped','stats-c-flipped','emoji-c','emoji-r'}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--key', choices=sorted(KEYS), required=True)
parser.add_argument('--mode', choices=('full','update'), required=True)
parser.add_argument('--version',required=True)
parser.add_argument('--binary',type=pathlib.Path,required=True)
args=parser.parse_args()
if args.key.startswith('ipmi-') and args.mode=='update': parser.error('Mini IPMI USB updates are disabled; use its authenticated device OTA updater.')
if not args.binary.is_file(): parser.error('Binary file not found.')
data=args.binary.read_bytes()
if len(data)<4096 or len(data)>4*1024*1024: parser.error('Image has implausible size for the supported 4 MB module.')
if data[0]!=0xE9: parser.error('Expected ESP image header 0xE9. Full mode requires a merged binary beginning with the bootloader at 0x0; update requires a standalone app binary.')
out=ROOT/'firmware'/args.key
out.mkdir(parents=True,exist_ok=True)
filename=f'{args.mode}.bin'
(out/filename).write_bytes(data)
name= {'ipmi':'PC Mini IPMI', 'stats':'PC Stats Display','emoji':'EmojiPad'}[args.key.split('-')[0]]
manifest={'name':f'{name} {args.key}', 'version':args.version,
          'new_install_prompt_erase': True, 'new_install_improv_wait_time':0,
          'builds':[{'chipFamily':'ESP32-S3','parts':[{'path':filename,'offset':0 if args.mode=='full' else 65536}]}]}
(out/f'{args.mode}.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(f'Staged {args.key}/{filename} ({len(data)} bytes, SHA256={hashlib.sha256(data).hexdigest()})')
print('WARNING: check binary target, bootloader flash settings, and partition compatibility manually before publishing.')
