# ESP32 Web Flasher — no-erase Update fix (30 December 2026)

**Stop using Update on the old page.** ESP Web Tools v10 can classify an
existing device as a "new installation" (for example without Improv).
Its `new_install_prompt_erase: false` configuration disables the question,
not the erase. An application-only image cannot restore an erased bootloader,
partition table or settings.

Official manifest documentation:
https://esphome.github.io/esp-web-tools/

## Apply the overlay

Extract the files in this zip into
`C:\pc-mini-ipmi\github\rel\ESP32-Web-Flasher-Live`, preserving the
subdirectories, and replacing the named files. This overlay assumes the
previous single-app IPMI flasher and current release builder are installed.
It intentionally contains no catalog, firmware binary, vendor bundle or
replacement IPMI USB module. Those existing files must remain in place.

Open PowerShell in that checkout. Close flashers/serial monitors and do not
build firmware concurrently with the repair. First check `git status` and
ensure no pending binary/catalog changes, or review/test and commit those
separately. Do not commit an update manifest which describes binaries you
are not publishing.

```powershell
cd C:\pc-mini-ipmi\github\rel\ESP32-Web-Flasher-Live
git status --short
git diff HEAD --name-only -- '*.bin' catalog.json
py -B .\tools\fix_update_manifests.py
if ($LASTEXITCODE -ne 0) { throw 'Manifest repair failed; stop and investigate' }
py -B -m unittest discover -s tests
```

The repair verifies the current nine full/application pairs, checks hashes,
versions, and existing partition geometry, then rewrites only the update
manifests. It is idempotent. It does not build, flash, commit or publish.
If any pair is missing, malformed or inconsistent it refuses the repair.
The updated UI refuses old display update manifests; do not bypass that
validation. If you cannot repair the metadata yet, publishing only the new
UI files is a way to block unsafe display updates while you fix the release.
Check the local working tree and existing staged changes before committing.

If Node.js is available, run:
```powershell
node .\display-usb-tests.mjs
node .\flasher-tests.mjs
node .\flasher-ui-tests.mjs
```

Run the local site (localhost is a secure context for Web Serial):
```powershell
py -m http.server 8000
```
Open http://localhost:8000/ in Chrome or Edge. Close existing flasher tabs;
use Ctrl+F5. For Update after checking the acknowledgement, the UI must say
'no full-chip erase', and present 'Connect & update over USB'. The custom
ESP Web Tools installer must appear only for Full flash.

## What Update does

- PC Stats Display (all six variants) and EmojiPad (both variants) now use
  the existing local pinned esptool-js 0.5.7 bundle instead of ESP Web Tools.
- The matching full binary is fetched for verification only, never written
  by Update. SHA-256, full/app agreement, project, board and version are
  checked. On the device, the table must exactly match the release table.
- Only the application at 0x10000 is written. Explicit `eraseAll: false`.
  The app's sectors are erased as needed for programming; the rest of the
  flash is not erased. Flash size, chip and security configuration are checked.
- A confirmation is displayed before writing. Flash checksums verify the
  application and the protected regions 0x000000–0x00ffff and
  0x310000–0x3fffff (bootloader, partitions, settings, logs/files) before
  reboot. Checksums stay in the browser; private contents are not uploaded.
- Mini IPMI remains on its previous preserving single-app USB update path.
- Full flash still uses ESP Web Tools with the existing erase-choice dialog.
- A mismatched flash layout (including older layouts) is refused. Use a
  supported migration, or back up and do a Full flash if a layout change is
  genuinely necessary. The chip ID cannot identify a particular display or
  orientation, so select it manually.
- After a successful reboot, the firmware itself may migrate its own settings
  and files. This protection verifies raw flash preservation during flashing,
  not firmware-level migration compatibility.

## Publish the validated fix

Only continue if all nine pairs validated, the binaries/catalog are unchanged
from HEAD, and the staged changes are exactly your intended release.

```powershell
git add -- index.html main.js display-usb.mjs display-usb-tests.mjs flasher-ui-tests.mjs README_NO_ERASE.md tools/build_web_firmware.py tools/stage_ipmi_single.py tools/fix_update_manifests.py tests/test_web_release.py 'firmware/*/update.json'
git diff --cached --name-only
git diff --cached --stat
git commit -m "Fix destructive update erase policy; use application-only USB flashing"
git push
```

Wait for the GitHub Pages deployment, then close old tabs and hard refresh.
No rebuild of the current firmware is required. Do not use the old UI.
If testing, start on a backed-up test display with known Wi-Fi and calibration
settings and saved logs. Confirm those remain after Update, then test EmojiPad
and IPMI. The tests supplied are synthetic flash/Git tests; a physical USB
device has not been tested here.

## Recovery if previously erased

If Update erased the device and only installed the application, it cannot
boot without the bootloader and partition table. Full flash of the exact
board variant restores the whole firmware layout. This is destructive;
if any data may still be recoverable, make a raw flash backup before
using Full flash. Already erased internal flash data cannot be recovered
by flashing again. Remove/back up any removable SD card if appropriate.
Reconfigure Wi-Fi/calibration and restore backups as necessary.
