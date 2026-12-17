"""Build on Win64 with an unpacked official Electron distribution and CPython 3.11."""
from pathlib import Path
import json, argparse, shutil, subprocess, sys, os, hashlib

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('electron',type=Path)
parser.add_argument('--out',type=Path,default=root/'release')
parser.add_argument('--iscc',type=Path)
parser.add_argument('--version',help='Override packaged app version (e.g. 1.1.20)')
parser.add_argument('--qemu-runtime',type=Path,help='Verified Espressif QEMU 9.2.2 + esptool 5.7.0 runtime folder to bundle')
parser.add_argument('--dev-workspace',type=Path,help='Build an isolated Dev Electron app wired to live workspace source')
parser.add_argument('--smoke-test',action='store_true',help='Run the complete desktop before creating a public release')
args=parser.parse_args()
if os.name!='nt' or sys.version_info[:2]!=(3,11) or sys.maxsize<=2**32:
    raise SystemExit('Build on Windows x64 with 64-bit Python 3.11')
src=args.electron.resolve()
if (src/'version').read_text().strip().lstrip('v')!='43.2.0':
    raise SystemExit('Use the pinned Electron 43.2.0 win32-x64 release')
dest=args.out.resolve()
app=dest/'win-x64'
if app.exists():
    raise SystemExit('Choose a fresh folder with --out')
app.mkdir(parents=True)
# Copy runtime files only. Collect no previous builds, user data, or site-packages.
for name in ('LICENSE','LICENSES.chromium.html','chrome_100_percent.pak','chrome_200_percent.pak',
             'd3dcompiler_47.dll','dxcompiler.dll','dxil.dll','ffmpeg.dll','icudtl.dat','libEGL.dll',
             'libGLESv2.dll','resources.pak','snapshot_blob.bin','v8_context_snapshot.bin',
             'vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll'):
    shutil.copy2(src/name,app/name)
exe_name='Jeison BMS Dev.exe' if args.dev_workspace else 'Jeison BMS.exe'
shutil.copy2(src/'electron.exe',app/exe_name)
shutil.copytree(src/'locales',app/'locales')
resources=app/'resources'
runtime=resources/'python'
runtime.mkdir(parents=True)
py=Path(sys.base_prefix)
for name in ('python.exe','python311.dll','python3.dll','LICENSE.txt','vcruntime140.dll','vcruntime140_1.dll'):
    shutil.copy2(py/name,runtime/name)
(runtime/'DLLs').mkdir()
for name in ('_sqlite3.pyd','sqlite3.dll','_ctypes.pyd','_socket.pyd','_decimal.pyd','_queue.pyd',
             '_overlapped.pyd','_multiprocessing.pyd','_bz2.pyd','_lzma.pyd','select.pyd','unicodedata.pyd',
             '_uuid.pyd','libffi-8.dll','pyexpat.pyd'):
    if (py/'DLLs'/name).exists():shutil.copy2(py/'DLLs'/name,runtime/'DLLs'/name)
shutil.copytree(py/'Lib',runtime/'Lib',ignore=shutil.ignore_patterns(
    'site-packages','test','tests','idlelib','ensurepip','tkinter','turtledemo','__pycache__',
    '*.pyc','*.pyo','*.pth','sitecustomize.py','usercustomize.py','venv','lib2to3','distutils'))
base=resources/'backend'
(base/'src').mkdir(parents=True)
(base/'firmware'/'BMS_Monitor').mkdir(parents=True)
(base/'firmware'/'virtual').mkdir(parents=True)
for name in ['server.py','hardware.py','advisory.py','analytics.py','ev_range.py','twin.py','ai_benchmark.py',
             'lab.py','simulator.py','project_check.py','qemu_runner.py','qemu_bridge.py','src/forestData.json',
             'firmware/BMS_Monitor/BMS_Monitor.ino','firmware/virtual/bms_qemu_hal.h']:
    shutil.copy2(root/name,base/name)
shutil.copytree(root/'dist',base/'dist')
prebuilt_dir=root/'firmware'/'prebuilt'
if not (prebuilt_dir/'virtual'/'manifest.json').is_file():
    for tools_cand in [Path(os.environ.get('PUBLIC',r'C:\Users\Public'))/'.jbms-t',
                       Path(os.environ.get('APPDATA',''))/'Jeison BMS Shared'/'tools',
                       Path(os.environ.get('APPDATA',''))/'Jekel BMS Shared'/'tools',
                       Path(os.environ.get('APPDATA',''))/'EJK BMS'/'tools',
                       Path(os.environ.get('APPDATA',''))/'ESP32 BMS Lab'/'tools']:
        if (tools_cand/'installed.json').is_file():
            node_bin=shutil.which('node') or 'node'
            subprocess.run([node_bin,str(root/'firmware'/'verify.cjs'),str(tools_cand),'--prebuilt'],cwd=root,check=True)
            break
if prebuilt_dir.is_dir():
    shutil.copytree(prebuilt_dir,base/'firmware'/'prebuilt')
qemu_src=args.qemu_runtime
if not qemu_src:
    for q_cand in [root.parent/'Espressif-QEMU',
                   Path(os.environ.get('APPDATA',''))/'Jeison BMS Shared'/'qemu-runtime',
                   Path(os.environ.get('APPDATA',''))/'Jekel BMS Shared'/'qemu-runtime',
                   Path(os.environ.get('APPDATA',''))/'EJK BMS'/'qemu-runtime']:
        if (q_cand/'qemu'/'bin'/'qemu-system-xtensa.exe').is_file():
            qemu_src=q_cand
            break
if qemu_src:
    sys.path.insert(0,str(root))
    from qemu_runner import verify_runtime
    q_exe=qemu_src/'qemu'/'bin'/'qemu-system-xtensa.exe'
    e_exe=qemu_src/'esptool-windows-amd64'/'esptool.exe'
    q_roms=qemu_src/'qemu'/'share'/'qemu'
    verify_runtime(q_exe,e_exe,q_roms)
    q_dest=resources/'qemu-runtime'
    shutil.copytree(qemu_src/'qemu',q_dest/'qemu')
    shutil.copytree(qemu_src/'esptool-windows-amd64',q_dest/'esptool-windows-amd64')
    print('Bundled verified QEMU 9.2.2 + esptool 5.7.0 runtime into resources/qemu-runtime.')
for name in ['THIRD-PARTY-NOTICES.txt','src/studio/LICENSE','src/studio/NOTICE',
             'src/studio/fonts/OFL.txt','src/studio/material-symbols-license.txt']:
    shutil.copy2(root/name,base/Path(name).name)
shutil.copy2(root/'desktop'/'app.ico',app/'app.ico')
(resources/'app').mkdir()
for name in ('main.cjs','preload.cjs','BoardTools.cjs','ArduinoToolchain.cjs','QemuManager.cjs','TerminalManager.cjs','UpdateManager.cjs','splash.html','app.ico','app.png','package.json'):
    shutil.copy2(root/'desktop'/name,resources/'app'/name)
# Never follow npm's project link back into the workspace.
for dependency in ('node-pty', 'node-pty-win32-x64'):
    module = Path('node_modules') / '@lydell' / dependency
    shutil.copytree(root / 'desktop' / module, resources / 'app' / module)
if args.version:
    pkg=json.loads((resources/'app'/'package.json').read_text(encoding='utf-8'))
    pkg['version']=args.version
    (resources/'app'/'package.json').write_text(json.dumps(pkg,indent=2),encoding='utf-8')
if args.dev_workspace:
    pkg=json.loads((resources/'app'/'package.json').read_text(encoding='utf-8'))
    pkg['name']='jeison-bms-dev'
    pkg['productName']='Jeison BMS Dev'
    (resources/'app'/'package.json').write_text(json.dumps(pkg,indent=2),encoding='utf-8')
    node_bin=shutil.which('node') or 'node'
    (resources/'app'/'dev-config.json').write_text(json.dumps({
        'workspace':str(args.dev_workspace.resolve()),
        'node':node_bin
    },indent=2),encoding='utf-8')
subprocess.run([runtime/'python.exe','-E','-s','-B','-c',
    'import server, ctypes, hardware, qemu_runner, qemu_bridge; lab=server.Lab(":memory:");assert server.project_check(lab.forest)["passed"];lab.close()'],
    cwd=base,check=True,timeout=35)
print('Bundled Python and project checks passed.')
if args.smoke_test:
    env={k:v for k,v in os.environ.items() if k!='ELECTRON_RUN_AS_NODE'}
    subprocess.run([app/exe_name,'--smoke-test'],cwd=app,env=env,timeout=55,check=True)
    print('Electron startup passed.')
else:
    print('Local build only. Electron startup has not been verified.')
if args.iscc:
    version=json.loads((resources/'app'/'package.json').read_text(encoding='utf-8'))['version']
    iss_src='installer-dev.iss' if args.dev_workspace else 'installer.iss'
    script=dest/iss_src
    shutil.copy2(root/'desktop'/iss_src,script)
    subprocess.run([args.iscc,'/Q','/DBuildVersion='+version,'/DStage='+str(app),'/O'+str(dest),script],check=True)
    print(dest/('BMS-Lab-Dev-Setup-x64.exe' if args.dev_workspace else 'BMS-Lab-Setup-x64.exe'))
