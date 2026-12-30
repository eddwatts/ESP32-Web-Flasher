// ESP32-S3 only. Register definitions and reset configuration checked against
// Espressif esptool 5.3.1, targets/esp32s3.py (watchdog_reset and hard_reset).
// https://github.com/espressif/esptool/tree/v5.3.1
// https://docs.espressif.com/projects/esptool/en/latest/esp32s3/esptool/advanced-options.html
// Called ONLY after the entire preserving update has been verified.
const FORCE_DOWNLOAD=0x6000812c;
const WDT_PROTECT=0x600080b0, WDT_HOLD=0x6000809c, WDT_CONFIG=0x60008098;
const WDT_KEY=0x50d83aa1, WDT_CHIP_RESET=0xd0000102;
export async function resetVerifiedS3(loader,port,log,wait=ms=>new Promise(r=>setTimeout(r,ms))){
  if(loader.chip.CHIP_NAME!=='ESP32-S3')throw Error('S3 reset requires ESP32-S3');
  const info=port.getInfo?.()||{};
  // ESP32-S3 USB-Serial/JTAG PID 1001 and USB-OTG ROM PID 0009.
  const native=info.usbVendorId===0x303a&&[0x1001,0x0009].includes(info.usbProductId);
  if(!native){
    await loader.after('hard_reset');
    return 'Serial reset requested.';
  }
  log('Native ESP32-S3 USB: clearing forced-download flag and requesting full watchdog reset.\n');
  // Clear only the software-download bit. This avoids immediately returning
  // to the ROM after a software-initiated bootloader entry.
  await loader.writeReg(FORCE_DOWNLOAD,0,1);
  await loader.writeReg(WDT_PROTECT,WDT_KEY);
  await loader.writeReg(WDT_HOLD,2000);
  // Once armed, disconnect is normal. Do not retry a write on the app port.
  try{
    await loader.writeReg(WDT_CONFIG,WDT_CHIP_RESET);
    await loader.writeReg(WDT_PROTECT,0);
  }catch(e){
    log('Reset register response interrupted (USB may have re-enumerated): '+e.message+'\n');
    await wait(500);
    return 'Reset response interrupted; check the display.';
  }
  await wait(500);
  return 'Full watchdog reset requested.';
}
