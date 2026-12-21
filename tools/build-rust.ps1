param([switch]$Check,[switch]$Debug,[switch]$Test,[switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$ErrorActionPreference = 'Stop'
if(Test-Path -LiteralPath '.packages\cargo\bin\cargo.exe'){
    $env:RUSTUP_HOME=Join-Path (Get-Location) '.packages\rustup'
    $env:CARGO_HOME=Join-Path (Get-Location) '.packages\cargo'
    $env:PATH = (Join-Path $env:CARGO_HOME 'bin') + ';' + $env:PATH
}
$env:CARGO_TARGET_DIR = Join-Path (Get-Location) '.packages\rust-target'
$env:CARGO_BUILD_JOBS = '3'
$toolchain=rustc --print sysroot
$env:PATH = (Join-Path $toolchain 'lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained') + ';' + $env:PATH
[Diagnostics.Process]::GetCurrentProcess().PriorityClass='BelowNormal'
$env:PATH = (Join-Path (Get-Location) '.packages\w64devkit\bin') + ';' + $env:PATH
$env:RUSTFLAGS='-C link-self-contained=yes'
if ($Offline) { $env:CARGO_NET_OFFLINE='true' }
& node 'tools/native-index.mjs'
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$command = if ($Test) {'test'} elseif($Check) {'check'} else {'build'}
$parameters = @($command,'--manifest-path','native/Cargo.toml','--quiet')
if (-not $Debug) { $parameters += '--release' }
& cargo @parameters
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if (-not $Check -and -not $Test) {
    $mode = if($Debug){'debug'}else{'release'}
    $file = Join-Path $env:CARGO_TARGET_DIR "$mode\Vega.exe"
    Copy-Item -LiteralPath $file -Destination (Join-Path (Get-Location) 'native\Vega.exe') -Force
    $loader='desktop\runtimes\win-x64\native\WebView2Loader.dll'
    if(!(Test-Path -LiteralPath $loader)){$loader='desktop\WebView2Loader.dll'}
    Copy-Item -LiteralPath $loader -Destination 'native\WebView2Loader.dll' -Force
    Get-Item -LiteralPath 'native\Vega.exe' | Select-Object Name,Length,LastWriteTime
}
