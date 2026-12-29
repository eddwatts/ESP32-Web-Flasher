[CmdletBinding()]
param(
    [ValidateSet('stats','emoji','mini')][string[]]$Projects = @('stats','emoji','mini'),
    [string]$StatsRepo, [string]$EmojiRepo, [string]$MiniRepo,
    [string]$WebRepo = $PSScriptRoot, [string]$Output,
    [string]$Pio, [string]$ArduinoCli = 'arduino-cli', [string]$Python,
    [string]$MiniBuildDir,
    [switch]$PackageOnly, [switch]$WebFlash, [switch]$Publish
)
$ErrorActionPreference='Stop'
if($Publish -and -not $WebFlash -and $PSBoundParameters.ContainsKey('Projects')){throw '-Publish alone publishes ALL pending projects; omit -Projects.'}
if($PackageOnly -and $WebFlash){throw '-PackageOnly is for offline review only; build fresh for WebFlash.'}
if(-not $Python){$Python=if(Get-Command py -ErrorAction SilentlyContinue){'py'}else{'python'}}
$WebRepo=(Resolve-Path -LiteralPath $WebRepo).Path
$base=Split-Path $WebRepo -Parent
if(-not $StatsRepo){$StatsRepo=Join-Path $base 'PC-Stats-Display'}
if(-not $EmojiRepo){$EmojiRepo=Join-Path $base 'EmojiPad'}
if(-not $MiniRepo){$MiniRepo=Join-Path $base 'PC-Mini-IPMI'}
$script=Join-Path $WebRepo 'tools\build_web_firmware.py'
if(-not (Test-Path -LiteralPath $script -PathType Leaf)){throw 'Update ESP32-Web-Flasher publishing tools first.'}
$arguments=@('-B',$script,'--flasher',$WebRepo)
if(-not ($Publish -and -not $WebFlash)){
    $arguments+=@('--projects')+$Projects+@('--stats',$StatsRepo,'--emoji',$EmojiRepo,'--mini',$MiniRepo,'--arduino-cli',$ArduinoCli)
}
if($Output){$arguments+=@('--output',$Output)}
if($Pio){$arguments+=@('--pio',$Pio)}
if($MiniBuildDir){$arguments+=@('--mini-build-dir',$MiniBuildDir)}
if($PackageOnly){$arguments+='--package-only'}
if($WebFlash){$arguments+='--webflash'}
if($Publish){$arguments+='--publish'}
& $Python @arguments
if($LASTEXITCODE -ne 0){throw 'Firmware release stopped. Do not publish incomplete binaries. Review the tool output and Git status.'}
