# PC Mini IPMI preview.6 web flasher overlay

Copy these files into the **root** of your existing ESP32-Web-Flasher GitHub Pages repository (where index.html and catalog.json are). Do not delete the existing firmware directory. The existing PC Stats Display and EmojiPad manifest paths and catalog versions are retained. No published image is included or removed.

The dashboard can deep-link to:

- `?project=ipmi&board=s3-4m-psram2&mode=update`
- `?project=ipmi&board=s3-4m&mode=update`
- `?project=ipmi&board=s3-4m-psram2&mode=migrate`

Select the physical board accurately. The site never bypasses acknowledgement. Update and Migrate use a pinned local esptool-js 0.5.7 bundle; no full erase. Migration reads the actual dual/MD5 table, checks chip/size/eFuse state, verifies data via repeated reads, downloads a private backup, then writes application before table, and verifies both data partitions before attempting reset. Update accepts only the exact single layout and writes just app. Full remains a deliberate clean/recovery install with ESP Web Tools; it erases settings.

The public flasher cannot identify all board wiring or verify the physical PC is safe. Close other serial programs and isolate the controller from PC control wiring for tests. Use Chrome/Edge with Web Serial over HTTPS. USB serial re-enumeration may require a manual reset. The browser preserving-flash path is mocked-tested, not tested on physical hardware; the CLI in the firmware source is the fallback.

## Stage the firmware

Compile preview.6 for each supported variant and stage via the included `tools/stage_ipmi_single.py` (identical to the firmware source utility):

```powershell
py .\tools\stage_ipmi_single.py --build-dir "$build" --site-dir . --board s3-4m-psram2
```

A separate PSRAM-disabled build can be staged with `--board s3-4m`. The script checks full app checksums, image SHA where present, release version, exact partition table, merged consistency, and empty NVS/history in the public full image. It will not overwrite an existing target directory. It does not publish. Do not stage build outputs unless compilation succeeded and the chosen variant matches.

Test on hardware before committing. Once happy, git add the overlay and the new `firmware/ipmi-s3-4m-*` directory/directories, commit and push using your usual GitHub Pages procedure. Other projects remain unchanged. The old build-all kit's Mini IPMI publishing logic predates the single-app layout; use this dedicated staging command for IPMI. Do not run old IPMI staging over this layout.

The migration backup JSON contains private credentials and history: do not add it to the repo. The backup encodes the table, NVS and history with SHA256 per region, and is not a full firmware rollback. If migration cannot complete, use the separate CLI migration and recovery guidance in the preview.6 firmware notes. Do not full-flash an already configured board to recover if preserving its settings is required.

Local tests: `node flasher-tests.mjs`. Serve through localhost or Pages to exercise the front end (do not use file://).

Vendor: esptool-js 0.5.7, Apache-2.0, bundled pako MIT/zlib. Unmodified distribution from https://unpkg.com/esptool-js@0.5.7/bundle.js ; sources https://github.com/espressif/esptool-js/tree/v0.5.7 . License included under vendor/.
