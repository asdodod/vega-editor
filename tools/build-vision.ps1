param([switch]$Check)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'
$source=@()
if(Test-Path -LiteralPath (Join-Path $root '.packages\microsoft.windows.sdk.net.ref')){
    $env:NUGET_PACKAGES = (Resolve-Path -LiteralPath (Join-Path $root '.packages')).Path
    $source=@('--source',$env:NUGET_PACKAGES)
}
$out = Join-Path $PSScriptRoot 'VegaVision\release'
$project = Join-Path $PSScriptRoot 'VegaVision\VegaVision.csproj'
dotnet build $project --configuration Release @source -o $out --nologo
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($Check) { return }
$bin = Join-Path $root 'bin'
New-Item -ItemType Directory -Path $bin -Force | Out-Null
foreach ($file in @('VegaVision.dll','VegaVision.deps.json','VegaVision.runtimeconfig.json','WinRT.Runtime.dll','Microsoft.Windows.SDK.NET.dll')) {
    $src = Join-Path $out $file
    $dest = Join-Path $bin $file
    if ((Test-Path -LiteralPath $src) -and ($file.StartsWith('VegaVision.') -or -not (Test-Path -LiteralPath $dest))) {
        Copy-Item -LiteralPath $src -Destination $dest -Force
    }
}
