"""Read-only local serial transport. Only a user-selected enumerated port is opened."""
import json,math,os,re

def ports():
    if os.name=='nt':
        import winreg
        result=[]
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,r'HARDWARE\DEVICEMAP\SERIALCOMM') as key:
                for i in range(winreg.QueryInfoKey(key)[1]):
                    name,port,_=winreg.EnumValue(key,i)
                    if re.fullmatch('COM[0-9]+',port):
                        result.append({'port':port,'name':name.split(chr(92))[-1]})
        except OSError:
            pass
        return result
    try:
        from serial.tools.list_ports import comports
        return [dict(port=x.device,name=x.description) for x in comports()]
    except ImportError: return []

class WindowsPort:
    def __init__(self,port):
        import ctypes as c
        from ctypes import wintypes as w
        k=c.WinDLL('kernel32',use_last_error=True)
        k.CreateFileW.restype=w.HANDLE
        k.CreateFileW.argtypes=[w.LPCWSTR,w.DWORD,w.DWORD,c.c_void_p,w.DWORD,w.DWORD,w.HANDLE]
        for fn in [k.GetCommState,k.SetCommState,k.SetCommTimeouts]:
            fn.argtypes=[w.HANDLE,c.c_void_p]
        k.CloseHandle.argtypes=[w.HANDLE]
        k.ReadFile.argtypes=[w.HANDLE,c.c_void_p,w.DWORD,c.POINTER(w.DWORD),c.c_void_p]
        self.k,self.c=k,c
        self.handle=k.CreateFileW('\\\\.\\'+port,0xC0000000,0,None,3,0,None)
        if self.handle==w.HANDLE(-1).value:
            self.handle=None
            raise c.WinError(c.get_last_error())
        try:
            dcb=c.create_string_buffer(28)
            w.DWORD.from_buffer(dcb).value=c.sizeof(dcb)
            settings='baud=115200 parity=n data=8 stop=1 dtr=off rts=off'
            if not k.GetCommState(self.handle,dcb) or not k.BuildCommDCBW(c.c_wchar_p(settings),dcb):
                raise c.WinError(c.get_last_error())
            timeouts=(w.DWORD*5)(0xffffffff,0,0,0,0)
            if not k.SetCommState(self.handle,dcb) or not k.SetCommTimeouts(self.handle,timeouts):
                raise c.WinError(c.get_last_error())
        except BaseException:
            self.close()
            raise
    def read(self,n):
        buf=self.c.create_string_buffer(n)
        count=self.c.c_ulong()
        if not self.k.ReadFile(self.handle,buf,n,self.c.byref(count),None):
            raise self.c.WinError(self.c.get_last_error())
        return buf.raw[:count.value]
    def close(self):
        if self.handle:
            self.k.CloseHandle(self.handle)
            self.handle=None

def connect(port):
    if port not in [p['port'] for p in ports()]: raise ValueError('Select a currently available USB serial port.')
    try:
        import serial
        stream=serial.Serial(port=None,baudrate=115200,timeout=0)
        stream.dtr=False
        stream.rts=False
        stream.port=port
        stream.open()
        return stream
    except ImportError:
        if os.name=='nt': return WindowsPort(port)
        raise ValueError('PySerial is required on this system.')

def decode(line):
    """Reject startup messages, synthetic packets, sensor sentinels and invalid state."""
    if len(line)>1500: raise ValueError('Line too long')
    d=json.loads(line)
    if not isinstance(d,dict) or d.get('source')!='hardware' or d.get('schema')!=1:
        raise ValueError('Wrong source or protocol')
    def require(ok):
        if not ok: raise ValueError('Malformed hardware record')
    for k in ('seq','ms'):
        require(type(d.get(k)) is int and 0<=d[k]<2**53)
    for k in ('valid','eco','warn','motor_a','motor_b'):
        require(type(d.get(k)) is bool)
    require(d.get('state') in ('READY','RUNNING','FAULT','MONITOR'))
    require(isinstance(d.get('reason'),str) and len(d['reason'])<=100)
    require(d['state']=='RUNNING' or not(d['motor_a'] or d['motor_b']))
    require(not d['motor_b'] or (d['motor_a'] and not d['eco'] and not d['warn']))
    r={k:d[k] for k in ('source','seq','ms','valid','state','reason','eco','warn','motor_a','motor_b')}
    r.update(mode='OFF' if d['state']!='RUNNING' else 'LIMITED' if d['warn'] else 'ECO' if d['eco'] else 'NORMAL',
             soc=None,scenario='hardware',disconnected='',load=None)
    for k in ('v','i','tc','ta','ah','wh','bus','shunt_mV','w'): r[k]=None
    if not r['valid']:
        require(r['state']=='FAULT' and r['reason'])
        return r
    for k in ('v','i','tc','ta','ah','wh','bus','shunt_mV'):
        n=d.get(k)
        require(type(n) in (int,float) and abs(n)<1e9 and math.isfinite(n))
        r[k]=n
    require(all(-55<=r[k]<=125 and r[k]!=85 for k in ('tc','ta')))
    require(0<=r['v']<=26 and 0<=r['bus']<=26 and abs(r['i'])<=4 and min(r['ah'],r['wh'])>=0)
    require(abs(r['bus']+r['shunt_mV']/1000-r['v'])<.015)
    r['w']=round(r['v']*r['i'],6)
    return r

