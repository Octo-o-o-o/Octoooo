#ifndef AppVersion
  #define AppVersion "0.1.1"
#endif
#ifndef Stage
  #error Stage must name the complete runtime directory
#endif
[Setup]
AppId={{C1DB6A1C-7B55-4B80-9DBD-4FE2321B3817}
AppName=Anyvia
AppVersion={#AppVersion}
AppPublisher=Anyvia
DefaultDirName={localappdata}\Programs\Anyvia
DefaultGroupName=Anyvia
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.22000
OutputBaseFilename=Anyvia-{#AppVersion}-windows-x64-setup
OutputDir=..\..\..\artifacts\windows-installer
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
SetupIconFile=Anyvia\Assets\anyvia.ico
UninstallDisplayIcon={app}\Anyvia.exe
CloseApplications=no
RestartApplications=no
[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb"
[Icons]
Name: "{group}\Anyvia"; Filename: "{app}\Anyvia.exe"
Name: "{group}\Uninstall Anyvia"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Anyvia"; Filename: "{app}\Anyvia.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\Anyvia.exe"; Description: "Open Anyvia"; Flags: nowait postinstall skipifsilent
[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var Saved: String;
begin
  if CurUninstallStep = usUninstall then
    if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Anyvia', Saved) then
      if Pos('"' + ExpandConstant('{app}\Anyvia.exe') + '"', Saved) = 1 then
        RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Anyvia');
end;
// Intentionally no data-directory deletion on upgrade or uninstall.
