[Setup]
AppId={{5B389569-7842-4ABC-B804-B433ADCA7551}
AppName=Jekel BMS
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan Navil AI
DefaultDirName={localappdata}\Programs\Jekel BMS
DefaultGroupName=Jekel BMS
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Setup-x64
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
UninstallDisplayIcon={app}\Jekel BMS.exe
CloseApplications=force
RestartApplications=no
SetupMutex=JekelBmsSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\Jekel BMS"; Filename: "{app}\Jekel BMS.exe"
Name: "{autodesktop}\Jekel BMS"; Filename: "{app}\Jekel BMS.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\Jekel BMS.exe"; Description: "Open Jekel BMS"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Jekel BMS.exe"; Flags: nowait skipifnotsilent; Check: RestartRequested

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
