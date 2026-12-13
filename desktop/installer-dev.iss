[Setup]
AppId={{8E92D67B-41F5-4D13-9C47-7B40D2F2E8D1}
AppName=EJK BMS Dev
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan Navil AI
DefaultDirName={localappdata}\Programs\EJK BMS Dev
DefaultGroupName=EJK BMS Dev
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Dev-Setup-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\EJK BMS Dev.exe
CloseApplications=yes
RestartApplications=no
SetupMutex=EJKBmsDevSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\EJK BMS Dev"; Filename: "{app}\EJK BMS Dev.exe"
Name: "{autodesktop}\EJK BMS Dev"; Filename: "{app}\EJK BMS Dev.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\EJK BMS Dev.exe"; Description: "Open EJK BMS Dev"; Flags: nowait postinstall skipifsilent
