[Setup]
AppId={{8E92D67B-41F5-4D13-9C47-7B40D2F2E8D1}
AppName=Jeison BMS Dev
#ifndef BuildVersion
  #define BuildVersion "1.1.0"
#endif
AppVersion={#BuildVersion}
AppPublisher=Elvan AI
DefaultDirName={localappdata}\Programs\Jeison BMS Dev
DefaultGroupName=Jeison BMS Dev
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=BMS-Lab-Dev-Setup-x64
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
SetupIconFile={#Stage}\app.ico
UninstallDisplayIcon={app}\app.ico
CloseApplications=force
RestartApplications=no
SetupMutex=JeisonBmsDevSetupMutex
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\Jeison BMS Dev"; Filename: "{app}\Jeison BMS Dev.exe"; IconFilename: "{app}\app.ico"
Name: "{autodesktop}\Jeison BMS Dev"; Filename: "{app}\Jeison BMS Dev.exe"; IconFilename: "{app}\app.ico"; Tasks: desktopicon
[Run]
Filename: "{app}\Jeison BMS Dev.exe"; Description: "Open Jeison BMS Dev"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if WizardSilent then
    Sleep(900);
  Result := '';
end;
