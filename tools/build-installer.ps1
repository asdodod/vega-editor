param([string]$ISCC)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$kit=Join-Path (Get-Location) '.packages\installer-tools'
if(!$ISCC){$ISCC=Join-Path $kit 'compiler\ISCC.exe'}
if(!(Test-Path -LiteralPath $ISCC)){$ISCC=(Get-Command ISCC.exe).Source}
$dotnet=Split-Path (Get-Command dotnet.exe).Source
$net=(Get-ChildItem "$dotnet\shared\Microsoft.WindowsDesktop.App" -Directory -Filter '10.*' |
    Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1).Name
$node=(Get-Command node.exe).Source
$ff=(Get-Command ffmpeg.exe).Source
$probe=(Get-Command ffprobe.exe).Source
foreach($file in @('native\Vega.exe','bin\Capture.exe','bin\VegaVision.dll','.runtime\speech\model.bin','.runtime\yunet.onnx',
    '.runtime\py\faster_whisper\__init__.py','.runtime\hyperframes\node_modules\hyperframes\package.json')){
    if(!(Test-Path -LiteralPath $file)){throw "Missing build input $file"}
}
$notices=New-Item -ItemType Directory -Force -Path "$kit\notices"
$nodeVersion=& $node --version
if(!(Test-Path -LiteralPath "$notices\Node-$nodeVersion.txt")){
    Invoke-WebRequest "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -OutFile "$notices\Node-$nodeVersion.txt"
}
Copy-Item -LiteralPath (Join-Path (Split-Path (Split-Path $ff)) 'LICENSE') -Destination "$notices\FFmpeg.txt"
if(!(Test-Path -LiteralPath "$kit\python\python.exe")){
    $zip="$kit\python-3.11.9-embed-amd64.zip"
    Invoke-WebRequest 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip' -OutFile $zip
    if((Get-FileHash -LiteralPath $zip).Hash -ne '009D6BF7E3B2DDCA3D784FA09F90FE54336D5B60F0E0F305C37F400BF83CFD3B'){throw 'Invalid Python archive'}
    Expand-Archive -LiteralPath $zip -DestinationPath "$kit\python" -Force
}
[Diagnostics.Process]::GetCurrentProcess().PriorityClass='BelowNormal'
& $ISCC /Qp "/DNodePath=$node" "/DFFmpegPath=$ff" "/DFFprobePath=$probe" "/DDotNet=$dotnet" "/DNetVersion=$net" 'installer\Vega.iss'
if($LASTEXITCODE){exit $LASTEXITCODE}
Get-FileHash -LiteralPath 'dist\Vega-Editor-Setup-x64.exe'|Format-List Path,Hash
