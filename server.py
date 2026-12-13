"""Loopback-only BMS dashboard. Python 3.10+ on Windows, no package installation."""
import argparse,json,os,re,threading,time,webbrowser,http.client
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import hmac,sys
from advisory import Forest
import hardware
from lab import Lab
from project_check import project_check
ROOT=Path(__file__).resolve().parent
STATIC=ROOT/'dist'

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def trusted(self):
        if self.server.secret and not hmac.compare_digest(self.headers.get('X-Lab-Session',''),self.server.secret):
            return False
        h=self.headers.get('Host','')
        origin=self.headers.get('Origin')
        return h in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}') and (not origin or origin=='http://'+h)
    def reply(self,data,typ='application/json',code=200,download=None):
        if not isinstance(data,bytes):
            data=json.dumps(data,allow_nan=False,separators=(',',':')).encode()
        self.send_response(code)
        self.send_header('Content-Type',typ+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(data)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
        if download:self.send_header('Content-Disposition','attachment; filename="'+download+'"')
        self.end_headers()
        try:self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
    def do_GET(self):
        if not self.trusted():return self.reply({},code=403)
        lab=self.server.lab
        path=urlsplit(self.path).path
        if path=='/api/health':return self.reply({'app':'ESP32-BMS-Lab'})
        if path=='/api/state':return self.reply(lab.state())
        if path=='/api/project-check':return self.reply(project_check(lab.forest))
        if path=='/api/runs':return self.reply(lab.runs())
        if path=='/api/ports':return self.reply(hardware.ports())
        m=re.fullmatch(r'/api/run/(\d{1,10})\.(csv|json)',path)
        if m:
            num,kind=m.groups()
            try:return self.reply(lab.export(int(num),kind),'text/csv' if kind=='csv' else 'application/json',download=f'BMS-run-{num}.{kind}')
            except ValueError:return self.reply({},code=404)
        if path in ('/', '/pins', '/analysis', '/history', '/about', '/studio', '/guide', '/lab'):path='/index.html'
        if path=='/index.html' or re.fullmatch(r'/assets/[a-zA-Z0-9_.-]+\.(js|css|svg|png|woff|woff2)',path):
            f=STATIC/path.lstrip('/')
            if f.is_file() and f.resolve().is_relative_to(STATIC):
                payload=f.read_bytes()
                if path=='/index.html':
                    payload=payload.replace(b'<html ',b'<html data-runtime="python" ',1)
                return self.reply(payload,{'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.woff':'font/woff','.woff2':'font/woff2'}[f.suffix])
        self.reply({},code=404)
    def do_POST(self):
        if not self.trusted() or self.path!='/api/action' or self.headers.get('Content-Type')!='application/json' or self.headers.get('X-BMS')!='local':
            return self.reply({},code=403)
        try:
            n=int(self.headers.get('Content-Length',0))
            if not 1<=n<=4096:raise ValueError('Invalid request size.')
            d=json.loads(self.rfile.read(n))
            if not isinstance(d,dict) or not isinstance(d.get('cmd'),str): raise ValueError('Invalid action.')
            return self.reply(self.server.lab.action(d['cmd'],d.get('value'),d.get('id')))
        except (ValueError,TypeError,OSError,RecursionError) as e:return self.reply({'error':str(e)},code=400)

def main():
    args=argparse.ArgumentParser()
    args.add_argument('--open',action='store_true')
    args.add_argument('--desktop-data',type=Path,help='Electron private data directory')
    args.add_argument('--port',type=int,default=8765)
    args.add_argument('--demo',action='store_true',help='Use an in-memory database.')
    args.add_argument('--default-source',choices=['synthetic','qemu','hardware'],default='synthetic')
    opt=args.parse_args()
    if not (STATIC/'index.html').exists():raise SystemExit('Missing dist/index.html. Extract the entire package before starting.')
    url='http://127.0.0.1:'+str(opt.port)+'/'
    try:server=ThreadingHTTPServer(('127.0.0.1',opt.port),Handler)
    except OSError:
        try:
            c=http.client.HTTPConnection('127.0.0.1',opt.port,timeout=2)
            c.request('GET','/api/health')
            if json.loads(c.getresponse().read(256)).get('app')=='ESP32-BMS-Lab':
                if opt.open:webbrowser.open(url)
                print('BMS Lab is already running at '+url)
                return
        except Exception:pass
        raise SystemExit('Port unavailable. Start with python server.py --open --port 8766')
    url=f'http://127.0.0.1:{server.server_port}/'
    server.secret=os.environ.pop('BMS_SESSION','') if opt.desktop_data else ''
    if opt.desktop_data and not server.secret:raise SystemExit('Missing desktop session')
    folder=opt.desktop_data or ROOT/'data'
    if not opt.demo:folder.mkdir(exist_ok=True,parents=True)
    research=None
    model=folder/'research.json'
    if not opt.demo and model.is_file():
        try: research=Forest(model)
        except (OSError,ValueError,TypeError,KeyError,OverflowError,RecursionError):
            print('Research model rejected. Synthetic model only.',file=sys.stderr)
    server.lab=Lab(':memory:' if opt.demo else folder/'bms.sqlite3',research)
    if opt.default_source!='synthetic':server.lab.new_run(opt.default_source)
    if opt.desktop_data:
        def watch_parent():
            # EOF on exit or crash, including an interrupted installer upgrade.
            sys.stdin.buffer.read(1)
            server.shutdown()
        threading.Thread(target=watch_parent,daemon=True).start()
    done=threading.Event()
    def clock():
        while not done.wait(.015):
            try:server.lab.step()
            except Exception as exc:
                server.lab.note='Acquisition stopped. '+str(exc)
                print(server.lab.note,flush=True)
                server.lab.disconnect()
                break
    thread=threading.Thread(target=clock,daemon=True)
    thread.start()
    print('BMS Lab is ready at '+url+'  |  Ctrl+C to stop.',flush=True)
    if opt.open:threading.Timer(.25,lambda:webbrowser.open(url)).start()
    try:server.serve_forever(poll_interval=.25)
    except KeyboardInterrupt:pass
    finally:
        done.set()
        thread.join(timeout=2)
        server.server_close()
        server.lab.close()

if __name__=='__main__': main()

