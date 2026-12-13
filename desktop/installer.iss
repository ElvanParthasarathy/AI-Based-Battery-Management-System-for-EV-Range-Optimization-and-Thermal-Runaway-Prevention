[Setup]
AppId={{5B389569-7842-4ABC-B804-B433ADCA7551}
AppName=EJK BMS
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan Navil AI
DefaultDirName={localappdata}\Programs\EJK BMS
DefaultGroupName=EJK BMS
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Setup-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\EJK BMS.exe
CloseApplications=yes
RestartApplications=no
SetupMutex=EJKBmsSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\EJK BMS"; Filename: "{app}\EJK BMS.exe"
Name: "{autodesktop}\EJK BMS"; Filename: "{app}\EJK BMS.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\EJK BMS.exe"; Description: "Open EJK BMS"; Flags: nowait postinstall skipifsilent
Filename: "{app}\EJK BMS.exe"; Flags: nowait skipifnotsilent; Check: RestartRequested

[Code]
function RestartRequested: Boolean;
begin
  Result := ExpandConstant('{param:BMSRESTART|0}') = '1';
end;
