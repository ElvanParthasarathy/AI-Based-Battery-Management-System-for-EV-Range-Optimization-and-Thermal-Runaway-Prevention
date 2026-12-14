[Setup]
AppId={{8E92D67B-41F5-4D13-9C47-7B40D2F2E8D1}
AppName=Jekel BMS Dev
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan Navil AI
DefaultDirName={localappdata}\Programs\Jekel BMS Dev
DefaultGroupName=Jekel BMS Dev
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Dev-Setup-x64
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
UninstallDisplayIcon={app}\Jekel BMS Dev.exe
CloseApplications=force
RestartApplications=no
SetupMutex=JekelBmsDevSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\Jekel BMS Dev"; Filename: "{app}\Jekel BMS Dev.exe"
Name: "{autodesktop}\Jekel BMS Dev"; Filename: "{app}\Jekel BMS Dev.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\Jekel BMS Dev.exe"; Description: "Open Jekel BMS Dev"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if WizardSilent then
    Sleep(900);
  Result := '';
end;
