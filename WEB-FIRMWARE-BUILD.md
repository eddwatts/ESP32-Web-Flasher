# Shared firmware build, stage and publish

Supported release targets (9 builds, 18 full/app-only manifests):
- PC Stats Display: N/R/C, each normal and flipped.
- EmojiPad: C/R.
- PC Mini IPMI: ESP32-S3 4 MB flash / 2 MB QSPI PSRAM; single-app layout
  ipmi-single-v1. No second published no-PSRAM build, no migration mode.

Existing flasher web assets, catalog and published binaries are retained.
This is a tools-only overlay for the preview.7 website; it expects the
existing catalog to have the above board sets and version fields.

## Requirements

Windows PowerShell, Python 3, esptool (use the same Python interpreter as the
build script), Git; pinned Arduino-ESP32 3.3.12 for IPMI, and PlatformIO for
display projects. The resolver checks PATH and the usual PlatformIO virtual
environment. Specify -Pio/-PlatformIO or -ArduinoCli if needed. A current
working release checkout for each project is required. Never publish a
local Mini IPMI build containing personal credentials or experimental output
control defaults. Review source changes before releasing.

The Display overlay adds its own factory_inputs PlatformIO target, capturing
the actual upload segments for that environment. EmojiPad already has this
target. Both are cleaned and rebuilt for a release. The IPMI builder uses a
fresh private build directory and requires build.options.json, the exact
single-app partition table and the expected QSPI PSRAM target.

## Usage (PowerShell)

From ESP32-Web-Flasher:

```powershell
.\Build-All-WebFirmware.ps1
.\Build-All-WebFirmware.ps1 -Projects stats,emoji
.\Build-All-WebFirmware.ps1 -WebFlash
.\Build-All-WebFirmware.ps1 -Publish
.\Build-All-WebFirmware.ps1 -WebFlash -Publish
.\Build-All-WebFirmware.ps1 -Projects mini -WebFlash -Publish
```

No switches: build an **offline preview**, normally
WebFlasher-Build-Preview-<timestamp>/site-preview outside the checkout. Select
an alternative fresh -Output path if desired. Only the selected freshly built
firmware is in that preview. An offline preview is not ready for deployment;
you can host it locally to test. Its sibling SHA256SUMS.txt records the
catalog and all staged file hashes.

-WebFlash: validate all required variants, then copy only their firmware
directories and updated catalog entries into the local Git working tree.
Other projects' binaries and entries are kept, including complete pending
releases from earlier -WebFlash runs. It performs no git add,
commit or push. The old retired IPMI directories are removed if present
only when the mini project is selected. Local staged release directories
contain full.bin/full.json plus update.bin/update.json (display and EmojiPad)
or app.bin/update.json (IPMI).

-Publish alone: validate all complete pending project releases and publish
them together in ONE commit, with no compilation or rebuilding. Only the
validated firmware paths and catalog.json are added to Git. Git blob bytes
are verified (rejects LFS pointers). This is an explicit approval to release
ALL pending projects, so test them first. Omit -Projects in this mode.
-WebFlash -Publish still works as a build-and-publish shortcut from a clean
checkout; it refuses existing pending releases rather than silently releasing
untested earlier builds. Neither mode pushes the individual device repos.
No implicit pull, force-push or branch switch. GitHub Pages deployment can
take time and is not monitored by this command.

-PackageOnly: offline preview only; use the existing project factory-inputs
directories. Mini requires -MiniBuildDir pointing to the complete verified
Arduino output from a prior local build. This deliberately cannot be used
with -WebFlash or -Publish. The former standalone manual manifest generator
is retired to prevent single-variant/single-mode publishing by mistake.

## Source versions

- EmojiPad: EMOJIPAD_BASE_VERSION in firmware-source/firmware/include/firmware_build.h.
- Mini IPMI: FIRMWARE_VERSION in firmware/MiniIPMIMatter/Config.h.
- PC Stats Display: firmware/web-release.version. Bump this file for a new
  release, including preview suffix; its numeric base must match the version
  comment at the top of firmware/src/main.cpp. It starts at 0.6.3-preview.1
  to preserve the existing catalog version.

The catalog is updated automatically from these sources. Bump the source
version when the firmware changes; don't manually edit the website's version
to guess it.

## Safety and test workflow

Commit the tools update to the Web Flasher repository first, explicitly adding
only the tool/documentation files if firmware is already pending. Staging
requires the exact Git repo root and no manually staged index changes.
Uncommitted complete firmware releases are accepted; any unrelated tracked or
untracked change, unexpected file in a release directory, inconsistent
manifest/version, corrupt or incomplete image fails validation. Catalog changes
may only update the version of a complete supported project. Earlier releases
staged by the previous builder are accepted if they validate. Auto publish
further requires
main tracking origin/main at the current remote tip, with origin's sole fetch
and push URLs referring to eddwatts/ESP32-Web-Flasher. If behind/ahead, review
and synchronise yourself. No unrelated or ignored files in affected release
paths can be overwritten. A temporary sibling lock prevents simultaneous
runs. If a process crashes abruptly, verify no release process is running
and review any sibling webflash-rollback-* backup before removing its lock.
Ordinary copy failure restores original files. Hard process termination or
power loss may need manual recovery; never commit a partially written tree.

The script compares ESP32-S3 images, segment checksums and image SHA where
present, expected partition layout, app segment offsets, merged/app-only
match, release versions/board markers where present, and SHA256 per file.
It refuses custom IPMI credentials and requires blank data partition space.
The Mini IPMI Arduino merged build can contain an obsolete OTA initialiser
at 0xE000–0xFFFF. After verifying the exact single-app partition table,
original app and erased history/NVS, the builder leaves only that unallocated
gap erased in the canonical full image. It validates the complete resulting
image; neither pending-release validation nor the app-only update is changed.
The original compiler output is preserved.
The display has no embedded semantic version marker; its release pin and
fresh selected PlatformIO environment establish the label. The web flasher
still uses its existing runtime safety checks. Mini IPMI Update verifies its
installed single-app layout before writing. Display/EmojiPad Update is only
for a matching existing project/hardware/partition layout; it is not a
conversion tool. Full images are padded to the entire 4 MiB flash. Treat Full flash as destructive: it can erase existing settings, pairing, logs and files.

For example, from ESP32-Web-Flasher:

```powershell
.\Build-All-WebFirmware.ps1 -Projects stats -WebFlash
.\Build-All-WebFirmware.ps1 -Projects emoji -WebFlash
.\Build-All-WebFirmware.ps1 -Projects mini -WebFlash
git status
# Test the complete local releases on the appropriate hardware, then:
.\Build-All-WebFirmware.ps1 -Publish
```

You may also use the existing individual project scripts with -WebFlash to
accumulate the same set. Rebuilding a pending project replaces only that
project after a successful build; test the replacement. A failed build or
ordinary copy failure preserves the pending releases. Publish-only checks
the files again but does not attest to hardware testing, nor can it prove
source provenance or compile-time credential defaults from binaries alone
(the fresh build checks source credentials). Use it with your own trusted
locally staged release output, not manually supplied or downloaded images.
Alternatively, use -WebFlash -Publish from a clean checkout for a subsequent
approved build. If a push fails after a commit, your new
commit remains local; check git status and resolve it rather than rebuilding
over it. Do not publish any partial binaries. Recheck the actual Pages site
after deployment.

Portable tests (no real firmware):
```powershell
py -B .\tests\test_web_release.py
node .\flasher-tests.mjs
node .\flasher-ui-tests.mjs
```

The Python tests use synthetic ESP image fixtures and isolated temporary
local Git repositories. The real Windows compile, native PowerShell and
physical flash operations require testing with your installed tools/boards.
