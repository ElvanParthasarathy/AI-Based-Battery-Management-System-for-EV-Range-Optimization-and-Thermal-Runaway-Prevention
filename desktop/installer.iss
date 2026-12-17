[Setup]
AppId={{5B389569-7842-4ABC-B804-B433ADCA7551}
AppName=Jeison BMS
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan AI
DefaultDirName={localappdata}\Programs\Jeison BMS
DefaultGroupName=Jeison BMS
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Setup-x64
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
SetupIconFile={#Stage}\app.ico
UninstallDisplayIcon={app}\app.ico
CloseApplications=force
RestartApplications=no
SetupMutex=JeisonBmsSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\Jeison BMS"; Filename: "{app}\Jeison BMS.exe"; IconFilename: "{app}\app.ico"
Name: "{autodesktop}\Jeison BMS"; Filename: "{app}\Jeison BMS.exe"; IconFilename: "{app}\app.ico"; Tasks: desktopicon
[Run]
Filename: "{app}\Jeison BMS.exe"; Description: "Open Jeison BMS"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Jeison BMS.exe"; Flags: nowait skipifnotsilent; Check: RestartRequested

[Code]
function RestartRequested: Boolean;
begin
  Result := ExpandConstant('{param:BMSRESTART|0}') = '1';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if WizardSilent then
    Sleep(900);
  Result := '';
end;
