# ESP32-S3 Web Flasher — GitHub Pages starter

One static page for PC Mini IPMI, PC Stats Display, and EmojiPad. This source-only starter contains **NO compiled firmware images**. The flash button deliberately stays unavailable until you publish pre-built binary files and manifests.

## Deploy

1. Create a new public repository, e.g. `eddwatts/ESP32-Web-Flasher`, and upload these files to its root.
2. In the repository's **Settings → Pages**, select **GitHub Actions** as the deployment source.
3. Push to `main`. The Pages workflow deploys the static page over HTTPS.
4. Build and test the project's correct firmware variant, then publish full and/or update binaries as described below.
5. Link the Pages URL from each project's README. There is no need for separate pages/links per board.

## Firmware selection

| Project | Choices | Browser update | Full flash |
|---|---|---|---|
| PC Mini IPMI | ESP32-S3 Zero 4 MB | **Not offered** — use device dashboard authenticated OTA, because an active OTA app1 slot makes a fixed 0x10000 USB update unsafe | merged binary, offset `0x0` |
| PC Stats Display | JC4827W543N/R/C; normal or rotated 180° | app binary at `0x10000` **only when same partitions and product are already installed** | merged binary, offset `0x0` |
| EmojiPad | JC4827W543C/R | app binary at `0x10000` **only when same partitions and product are already installed** | merged binary, offset `0x0` |

All builds use ESP32-S3, but chip auto-detection does NOT distinguish touch controllers, board wiring, PSRAM or storage layout. The user must choose the correct project and variant.

### Make a release binary available

First create the firmware with the project's prescribed toolchain. The `full.bin` MUST be a valid, **merged** ESP32-S3 bootloader + partition table + boot_app0 + application image, built for the actual flash/PSRAM configuration. A raw app file at offset zero will not boot. The `update.bin` must be an app-only binary, intended for offset `0x10000` with the same partition layout as the installed firmware.

Use `esptool --chip esp32s3 merge-bin ...` with correct offsets and flash settings to create full merged images from the actual build outputs (do not copy ESP32 classic offsets to ESP32-S3 by assumption). For reference, current PC Stats and EmojiPad builds are 4MB/8MB PSRAM; PC Stats uses an app at `0x10000` and a private log partition from `0x310000`.

Then run (example):

```sh
python tools/publish_manifest.py --key stats-r --mode full --version 0.6.3-preview.1 --binary /path/to/merged.bin
python tools/publish_manifest.py --key stats-r --mode update --version 0.6.3-preview.1 --binary /path/to/firmware.bin
```

This creates `firmware/stats-r/full.json`, `full.bin`, `update.json`, and `update.bin`. Publish them to the Pages repository with `git add`, `git commit`, `git push`.

The script verifies only superficial image properties. It does **not** know whether the binary targets the right board or matches its partition table; review these manually and test on sacrificial hardware before enabling a public flasher.

## Important safeguards / limitations

- Full flash can reset NVS/Wi-Fi credentials/Matter pairing, EmojiPad macros and audio cache, and PC Stats logs. The ESP Web Tools dialog may ask separately whether to erase data: choose the appropriate option; the website cannot override or guarantee this selection.
- A PC Stats firmware update cannot repair a missing/wrong log partition. If converting from EmojiPad or an earlier partition layout, back up your data and use a compatible full installation with the appropriate erase operation.
- Mini IPMI normal OTA updates should use its own authenticated updater, which chooses the inactive app slot. The page does not offer fixed-offset USB updates for Mini IPMI.
- Firmware binary contents and flash-size/PSRAM settings are **not** automatically verified by this site. Never flash merely because the device answers "ESP32-S3".
- The full firmware source remains in its original project repositories; this small static site is only a flashing front-end.
- No PHP/backend is needed. A browser supporting Web Serial must access the page via HTTPS.

## Local preview

Run `python -m http.server 8000` in the repository folder and open `http://localhost:8000` for layout review. Actual USB flashing should be tested via HTTPS GitHub Pages with published, reviewed binaries.

References: https://esphome.github.io/esp-web-tools/ and https://espressif.github.io/esptool-js/docs/.
