# PC Mini IPMI preview.7 web flasher overlay

Copy the overlay files into the root of your existing ESP32-Web-Flasher GitHub
Pages repository. Existing Stats Display and EmojiPad projects keep their
manifest paths. If their catalog entries changed since preview.6, merge only
the IPMI catalog entry rather than reverting those projects. No firmware
binaries are included. Existing preview.6 boards use **Update**, not Full flash. The partition table has not changed. Only the 4 MB flash / 2 MB QSPI PSRAM
IPMI target is published. No-PSRAM builds are custom/local only; the firmware
retains its internal-RAM fallback. Links selecting the retired board are refused.

The updater still verifies chip/flash size/security and the exact single-app
partition table, app offset/hash, and preserved NVS/history. It now compares
manifest version to the selected project's catalog version, so future catalog
updates no longer require editing a hard-coded JS version. Full flash erases
data. The one-time migration mode has been retired; Update refuses any other
partition layout. Only full.json/full.bin and update.json/app.bin are staged.
Remove old migrate.json and partitions.bin from previously staged IPMI folders
when replacing them; the full image already includes the partition table.

## Stage the single supported build after successful compile

From the Mini IPMI repository, compile only the PSRAM-enabled preview.7 build
(`$buildPSRAM`). The following commands move the existing staged PSRAM folder
and retired no-PSRAM folder to private temporary storage outside Git before
staging the one supported build. Adjust the site repo path:

```powershell
$site = "C:\pc-mini-ipmi\github\ESP32-Web-Flasher"
$backup = Join-Path $env:TEMP ("ipmi-web-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
foreach ($board in @("ipmi-s3-4m-psram2","ipmi-s3-4m")) {
    $old = Join-Path "$site\firmware" $board
    if (Test-Path $old) { Move-Item $old $backup -ErrorAction Stop }
}
py "$site\tools\stage_ipmi_single.py" --build-dir "$buildPSRAM" --site-dir "$site"
if ($LASTEXITCODE -ne 0) { throw "PSRAM staging failed; do not publish" }
```

If staging fails, keep the old directories backed up and restore them before
publishing any change. The staging tool requires the Arduino CLI build.options.json
with PSRAM=enabled; keep the complete build directory rather than copying only
the .bin files. Missing or mismatching build metadata stops staging. Test locally:

```powershell
py -m http.server 8000 --bind 127.0.0.1 --directory "$site"
```

Open http://localhost:8000/?project=ipmi&board=s3-4m-psram2&mode=update in desktop
Chrome/Edge. Close other serial programs; make the PC safe. Select Update.
After the single PSRAM variant stages and testing succeeds, commit the changed
overlay, the new ipmi-s3-4m-psram2 firmware folder and removal of the obsolete
ipmi-s3-4m folder (force-add .bin only inside the verified directory if ignored); push the Pages publishing branch using your normal
Git workflow. Do not commit private backups, credentials or partial binaries.

Local tests: `node flasher-tests.mjs`, `node flasher-ui-tests.mjs`. The esptool-js 0.5.7 vendor bundle is
unchanged from preview.6 (Apache-2.0). See vendor/license for attribution.
