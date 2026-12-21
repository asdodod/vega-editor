#define AppName "Vega Editor"
#define AppExe "Vega Editor.exe"
[Setup]
AppId=VegaEditor.Desktop
AppName={#AppName}
AppVersion=1.2.0
VersionInfoVersion=1.2.0.0
DefaultDirName={localappdata}\Programs\Vega Editor
DefaultGroupName=Vega Editor
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
WizardStyle=modern
DisableProgramGroupPage=yes
DisableReadyPage=no
SetupIconFile=..\Vega.ico
UninstallDisplayIcon={app}\{#AppExe}
OutputDir=..\dist
OutputBaseFilename=Vega-Editor-Setup-x64
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
ChangesAssociations=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
Type: files; Name: "{app}\stock.mjs"

[Files]
Source: "..\native\Vega.exe"; DestDir: "{app}"; DestName: "{#AppExe}"; Flags: ignoreversion
Source: "..\native\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\*.mjs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\AUDIO.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\web\*"; DestDir: "{app}\web"; Flags: recursesubdirs ignoreversion
Source: "..\prompts\*.md"; DestDir: "{app}\prompts"; Flags: ignoreversion
Source: "..\speech\*.mjs"; DestDir: "{app}\speech"; Flags: ignoreversion
Source: "..\tools\analyze.py"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "..\tools\scene.py"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "..\bin\*"; DestDir: "{app}\bin"; Excludes: "*.pdb"; Flags: ignoreversion
Source: "..\node_modules\*"; DestDir: "{app}\node_modules"; Excludes: ".cache\*,.bin\*"; Flags: recursesubdirs ignoreversion
Source: "..\.runtime\py\*"; DestDir: "{app}\.runtime\py"; Excludes: "__pycache__\*,*.pyc,*.pyo"; Flags: recursesubdirs ignoreversion
Source: "..\.runtime\speech\*"; DestDir: "{app}\.runtime\speech"; Flags: ignoreversion
Source: "..\.runtime\yunet*"; DestDir: "{app}\.runtime"; Flags: ignoreversion
Source: "..\.runtime\hyperframes\*"; DestDir: "{app}\.runtime\hyperframes"; Excludes: ".cache\*,.bin\*"; Flags: recursesubdirs ignoreversion
Source: "..\.packages\installer-tools\python\*"; DestDir: "{app}\runtime\python"; Flags: ignoreversion
Source: "{#NodePath}"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "{#FFmpegPath}"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "{#FFprobePath}"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "{#DotNet}\dotnet.exe"; DestDir: "{app}\runtime\dotnet"; Flags: ignoreversion
Source: "{#DotNet}\*.txt"; DestDir: "{app}\runtime\dotnet"; Flags: ignoreversion
Source: "{#DotNet}\host\fxr\{#NetVersion}\*"; DestDir: "{app}\runtime\dotnet\host\fxr\{#NetVersion}"; Flags: recursesubdirs ignoreversion
Source: "{#DotNet}\shared\Microsoft.NETCore.App\{#NetVersion}\*"; DestDir: "{app}\runtime\dotnet\shared\Microsoft.NETCore.App\{#NetVersion}"; Flags: recursesubdirs ignoreversion
Source: "{#DotNet}\shared\Microsoft.WindowsDesktop.App\{#NetVersion}\*"; DestDir: "{app}\runtime\dotnet\shared\Microsoft.WindowsDesktop.App\{#NetVersion}"; Flags: recursesubdirs ignoreversion
Source: "..\.packages\installer-tools\notices\*"; DestDir: "{app}\runtime\notices"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent
