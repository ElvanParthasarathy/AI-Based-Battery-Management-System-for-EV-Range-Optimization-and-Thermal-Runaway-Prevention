[Setup]
AppId={{8E92D67B-41F5-4D13-9C47-7B40D2F2E8D1}
AppName=ESP32 BMS Lab Dev
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan Navil
DefaultDirName={localappdata}\Programs\ESP32 BMS Lab Dev
DefaultGroupName=ESP32 BMS Lab Dev
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Dev-Setup-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\BMS Lab Dev.exe
CloseApplications=yes
RestartApplications=no
SetupMutex=ESP32BMSLabDevSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\ESP32 BMS Lab Dev"; Filename: "{app}\BMS Lab Dev.exe"
Name: "{autodesktop}\ESP32 BMS Lab Dev"; Filename: "{app}\BMS Lab Dev.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\BMS Lab Dev.exe"; Description: "Open ESP32 BMS Lab Dev"; Flags: nowait postinstall skipifsilent
