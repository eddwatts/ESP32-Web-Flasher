#!/usr/bin/env python3
"""Manual staging of the supported 4 MB flash / 2 MB QSPI PSRAM build; never publish or push."""
import argparse
import re
import hashlib
import json
from pathlib import Path
import tempfile
import os
from ipmi_single_layout import *

def manifest(board, mode, files, version=VERSION):
    if board != SUPPORTED_BOARD:
        raise ValueError("Only the 2 MB QSPI PSRAM IPMI board is published")
    if mode not in ("full", "update"):
        raise ValueError("Unsupported flash operation")
    return {"name":"PC Mini IPMI","version":version,"project":"ipmi","board":board,
            "layout":LAYOUT,"mode":mode,"new_install_prompt_erase":mode=="full",
            "builds":[{"chipFamily":"ESP32-S3","parts":[
                {"path":name,"offset":off,"byteLength":len(data),
                 "sha256":hashlib.sha256(data).hexdigest(),
                 "md5":hashlib.md5(data+b"\xff"*((-len(data))%4)).hexdigest()}
                for name,off,data in files]}]}

def stage(build, site, board=SUPPORTED_BOARD):
    if board not in BOARDS:
        raise ValueError("Only the 2 MB QSPI PSRAM IPMI board is published")
    # Require the Arduino CLI build metadata; don't mislabel a local custom build.
    options=build/"build.options.json"
    if not options.is_file():
        raise ValueError("Missing build.options.json; stage the complete Arduino CLI build directory")
    fqbn=json.loads(options.read_text(encoding="utf-8-sig")).get("fqbn")
    if not isinstance(fqbn,str) or "PSRAM=enabled" not in fqbn.split(":")[-1].split(","):
        raise ValueError("Build metadata must specify PSRAM=enabled (QSPI); compile the supported target")
    catalog = json.loads((site/"catalog.json").read_text(encoding="utf-8-sig"))
    version = catalog["ipmi"]["version"]
    if not isinstance(version,str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?",version) or [b["id"] for b in catalog["ipmi"]["boards"]] != [SUPPORTED_BOARD]:
        raise ValueError("Install the current Web Flasher overlay and set the reviewed catalog release version first")
    app,_,merged=load_build(build,version)
    parent=site/"firmware";parent.mkdir(exist_ok=True)
    dest=parent/("ipmi-"+board)
    if dest.exists():
        raise FileExistsError(f"{dest} already exists; move it aside before restaging")
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        p=Path(tmp)/dest.name;p.mkdir()
        a=("app.bin",APP,app);f=("full.bin",0,merged)
        for name,off,data in (a,f):
            (p/name).write_bytes(data)
        for mode,parts in (("full",[f]),("update",[a])):
            (p/(mode+".json")).write_text(json.dumps(manifest(board,mode,parts,version),indent=2)+"\n")
        os.rename(p,dest)
    print(f"Staged {board}: {len(app):,}/{APP_SIZE:,} bytes ({len(app)/APP_SIZE:.1%}); {APP_SIZE-len(app):,} bytes spare.")
    print(f"{dest}: full and app-only update manifests. Test before pushing to GitHub.")
    return dest

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-dir",required=True,type=Path)
    parser.add_argument("--site-dir",required=True,type=Path)
    parser.add_argument("--board",default=SUPPORTED_BOARD,choices=BOARDS,help="Supported target (default; optional)")
    args=parser.parse_args()
    try:stage(args.build_dir,args.site_dir,args.board)
    except (ValueError,OSError,KeyError) as e:parser.exit(1,f"STOP: {e}\n")
