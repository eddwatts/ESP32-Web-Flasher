# ESP32 Web Flasher: verified display update reset

This is a source-only overlay for the already installed **no-erase Update
fix**. It does not change binaries, catalog, manifests or the release
builder. Never use the earlier unsafe application-only ESP Web Tools path.

PC Stats Display and EmojiPad application-only updates retain the same
verification of app and protected flash regions. Only after all checks pass
does the updater select the reset method. On native S3 ROM USB
(303a:1001 USB-Serial/JTAG or 303a:0009 USB-OTG), clear the force-download
bit and request an RTC watchdog full chip reset, using the documented
Espressif esptool 5.3.1 S3 register configuration. USB bridge ports continue
using their normal RTS reset. This changes neither the Mini IPMI update
path nor the third-party ESP Web Tools Full flash path.

An interrupted reset response does not mean the verified flash failed.
The browser reports that the reset was requested, or that its response
was interrupted, not that firmware boot was independently confirmed.
Do not repeat a write just because the USB device disconnected during reset.
Confirm the normal display screen and COM port have returned. If needed
power-cycle with BOOT released, or close Web Serial and use the installed
esptool 5.x against the ROM COM port:

    py -m esptool --chip esp32s3 --port COM11 --before no-reset --after watchdog-reset flash-id

Replace COM11 with the actual bootloader port. This reads flash ID and
requests a reset without programming flash.

Regression tests (Node.js):

    node s3-reset-tests.mjs
    node display-usb-tests.mjs
    node flasher-tests.mjs
    node flasher-ui-tests.mjs

The register sequence, native port selection, non-native fallback,
interrupted response, chip guard, app-only verification and no-erase
routing pass host-side tests. Actual USB re-enumeration and restart must
be validated with the board, Chrome/Edge and the locally served site.
