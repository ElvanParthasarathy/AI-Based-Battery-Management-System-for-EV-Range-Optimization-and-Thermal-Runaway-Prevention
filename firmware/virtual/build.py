"""Build the real sketch against virtual peripherals, without an ESP32 toolchain."""
import argparse, base64, hashlib, json, re, subprocess, tempfile
from pathlib import Path

here=Path(__file__).resolve().parent
src=(here.parent/'BMS_Monitor/BMS_Monitor.ino').read_text(encoding='utf-8')
args=argparse.ArgumentParser()
args.add_argument('--clang',default='clang++')
opt=args.parse_args()
assert src.count('#define BENCH_OUTPUTS 0')==1
# Keep the uploaded file untouched. The virtual adapter exposes a second mode
# for running the bench state machine with a fictional load only.
sketch=re.sub(r'^#include <[^>]+>', '', src, flags=re.M).replace('#define BENCH_OUTPUTS 0','#define BENCH_OUTPUTS virtualDrives')
code=(here/'peripherals.hpp').read_text(encoding='utf-8')+'\n'+sketch+'\n'+(here/'io.cpp').read_text(encoding='utf-8')
with tempfile.TemporaryDirectory() as tmp:
    target=Path(tmp)/'monitor.wasm'
    subprocess.run([opt.clang,'--target=wasm32-unknown-unknown','-std=c++17','-Oz','-fno-exceptions',
                    '-fno-rtti','-nostdlib','-Wl,--no-entry','-Wl,--strip-all','-x','c++','-','-o',target],
                    input=code.encode(),check=True)
    data={'sourceHash':hashlib.sha256(src.encode()).hexdigest(),
          'wasm':base64.b64encode(target.read_bytes()).decode('ascii')}
(here.parents[1]/'src/monitor.json').write_text(json.dumps(data,separators=(',',':'))+'\n',encoding='utf-8')
