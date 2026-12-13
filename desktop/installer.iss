[Setup]
AppId={{5B389569-7842-4ABC-B804-B433ADCA7551}
AppName=ESP32 BMS Lab
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan Navil
DefaultDirName={localappdata}\Programs\ESP32 BMS Lab
DefaultGroupName=ESP32 BMS Lab
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Setup-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\BMS Lab.exe
CloseApplications=yes
RestartApplications=no
SetupMutex=ESP32BMSLabSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\ESP32 BMS Lab"; Filename: "{app}\BMS Lab.exe"
Name: "{autodesktop}\ESP32 BMS Lab"; Filename: "{app}\BMS Lab.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\BMS Lab.exe"; Description: "Open ESP32 BMS Lab"; Flags: nowait postinstall skipifsilent
Filename: "{app}\BMS Lab.exe"; Flags: nowait skipifnotsilent; Check: RestartRequested

[Code]
function RestartRequested: Boolean;
begin
  Result := ExpandConstant('{param:BMSRESTART|0}') = '1';
end;
