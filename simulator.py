"""One-second bench simulation. These limits are classroom scenarios, not cell ratings."""
from math import sin, cos
import random
LIMITS = dict(low=3.20,high=4.25,current=.35,warn=40,stop=45)
FAULTS = dict(normal='Normal inputs',heat='Heat rise',over='Overcurrent',sag='Low voltage',
              high='High voltage',probe='Probe loss',por85='DS18B20 85°C reset',ina='INA219 loss',
              ambient='Hot air',freeze='Frozen sensors',stall='Motor overload',stop='Emergency stop')
NETS = {'sda','scl','cell','air','arm','eco','a','b','stby','ma','mb','plus','vm','pack','alarm','led','usb'}
CAPACITY = 2.5
SHUNT = .1

def condition(v,i,tc,ta):
    if v<LIMITS['low']: return 'Low voltage'
    if v>LIMITS['high']: return 'High voltage'
    if i>LIMITS['current']: return 'Overcurrent'
    if i<-.005: return 'Reverse current'
    if max(tc,ta)>=LIMITS['stop']: return 'Temperature limit'
    return ''

class Simulator:
    def __init__(self, initial=80, noise_seed=None):
        if not 1<=initial<=100: raise ValueError('Choose a charge between 1 and 100%.')
        self.initial=initial
        self.rng = random.Random(noise_seed) if noise_seed is not None else None
        self.sec=self.seq=0
        self.state,self.reason='READY',''
        self.ah=self.wh=0
        self.tc,self.ta=29.,27.
        self.fault='normal'
        self.eco=self.warn=False
        self.open=set()
        self.load=50
        self.age=0
        self.latest=None
        self.events=[]
        self.event('Controller ready. Both motors are off.')
        self.sample()

    def event(self,msg):
        self.events.append((self.sec,msg))

    @property
    def soc(self): return max(0,self.initial-100*self.ah/CAPACITY)

    def outputs(self):
        enabled=self.state=='RUNNING' and not (self.open & {'stby','pack','plus','vm'})
        a=enabled and not (self.open & {'ma','a'})
        b=enabled and not self.warn and not self.eco and not (self.open & {'mb','b'})
        return bool(a),bool(b)

    def measure(self):
        a,b=self.outputs()
        s=self.soc/100
        ocv=3.15+3.5*s if s<.10 else (3.5+.64*(s-.1) if s<.8 else 3.948+1.26*(s-.8))
        drag=self.load/100
        ia=(.065+.117*drag+.002*sin(self.sec*.69))*ocv/3.95 if a else 0
        ib=(.068+.115*drag+.0025*cos(self.sec*.87))*ocv/3.95 if b else 0
        i=ia+ib
        if self.fault in ('over','stall') and (a or b):
            i=.44 if self.fault=='over' else .61
        v=ocv-.11*i
        if self.fault=='sag': v=3.05
        if self.fault=='high': v=4.32
        if self.open & {'pack','plus'}: v=0
        ta=46 if self.fault=='ambient' else self.ta
        tc=85. if self.fault=='por85' else (min(48,self.tc+self.age*.8) if self.fault=='heat' else self.tc)
        if self.rng is not None and self.fault == 'normal':
            v += self.rng.gauss(0, 0.0025)
            i = max(0.0, i + self.rng.gauss(0, 0.0015))
            tc += self.rng.gauss(0, 0.04)
            ta += self.rng.gauss(0, 0.04)
        return round(v,5),round(i,5),round(tc,2),round(ta,2)

    def invalid(self):
        if self.fault=='freeze' and self.age>=2: return 'Local sensors stale'
        if self.fault in ('probe','por85') or 'cell' in self.open: return 'Cell probe missing'
        if 'air' in self.open: return 'Ambient probe missing'
        if self.fault=='ina' or self.open & {'sda','scl'}: return 'INA219 unavailable'
        return ''

    def sample(self):
        invalid=self.invalid()
        v,i,tc,ta=self.measure()
        why=invalid or ('Emergency stop' if self.fault=='stop' else condition(v,i,tc,ta))
        prev=self.warn
        self.warn=not invalid and max(tc,ta)>=LIMITS['warn']
        if why and self.state!='FAULT':
            self.reason=why
            self.state='FAULT'
            self.eco=False
            trigger='invalid readings' if invalid else f'{v:.2f} V, {i*1000:.0f} mA, {max(tc,ta):.1f} °C'
            self.event(f'{why} at {trigger}. Cutoff latched.')
        elif not why and self.warn and not prev: self.event('40 °C warning. Motor B inhibited.')
        if self.fault=='freeze' and self.age<2 and not why: return
        if not why and prev!=self.warn: v,i,tc,ta=self.measure()
        a,b=self.outputs()
        mode='OFF' if self.state!='RUNNING' else ('LIMITED' if self.warn else ('ECO' if self.eco else 'NORMAL'))
        row=dict(source='synthetic',ms=self.sec*1000,seq=self.seq,valid=not invalid,reason=self.reason,
                 state=self.state,mode=mode,eco=self.eco,warn=self.warn,motor_a=a,motor_b=b,
                 scenario=self.fault,disconnected=' '.join(sorted(self.open)),load=self.load,
                 v=v,i=i,tc=tc,ta=ta,soc=round(self.soc,6),w=round(v*i,6),ah=round(self.ah,9),
                 wh=round(self.wh,9),bus=round(v-i*SHUNT,5),shunt_mV=round(i*SHUNT*1000,3))
        if invalid:
            for name in ('v','i','tc','ta','soc','w','ah','wh','bus','shunt_mV'): row[name]=None
        self.seq+=1
        self.latest=row

    def ready(self):
        return (not self.invalid() and self.fault=='normal' and not self.warn and not condition(*self.measure())
                and 'arm' not in self.open and self.soc>0)

    def action(self,kind,value=None):
        if kind=='arm':
            if 'arm' in self.open: raise ValueError('Reconnect the ARM wire first.')
            if self.state=='RUNNING':
                self.state='READY'
                self.eco=False
                self.event('Stopped by ARM button.')
            elif not self.ready(): raise ValueError('Restore valid inputs before clearing or starting.')
            elif self.state=='FAULT':
                self.state,self.reason='READY',''
                self.event('Fault cleared. Use ARM separately to run.')
            else:
                self.state='RUNNING'
                self.event('Armed in NORMAL mode.')
        elif kind in ('eco','mode'):
            if self.state!='RUNNING' or self.warn or 'eco' in self.open:
                raise ValueError('ECO needs an active run, connected button and no heat warning.')
            if kind=='mode' and value not in ('NORMAL','ECO'):
                raise ValueError('Unknown motor mode.')
            target=not self.eco if kind=='eco' else value=='ECO'
            if target==self.eco: return
            self.eco=target
            self.event('ECO selected. Only motor A requested.' if self.eco else 'NORMAL selected. Both motors requested.')
        elif kind=='fault':
            if value not in FAULTS: raise ValueError('Unknown test.')
            if value in ('over','stall') and not any(self.outputs()): raise ValueError('Run a motor first.')
            self.fault,self.age=value,0
            self.event('Inputs restored.' if value=='normal' else 'Test started • '+FAULTS[value])
        elif kind=='load':
            if type(value) not in (int,float) or not 0<=value<=100: raise ValueError('Invalid load.')
            self.load=value
            self.event(f'Motor drag set to {value}%.')
        elif kind=='wire':
            if value not in NETS: raise ValueError('Unknown wire.')
            self.open.symmetric_difference_update({value})
            self.event(value.upper()+(' disconnected.' if value in self.open else ' reconnected.'))
        elif kind=='restore':
            self.open.clear()
            self.fault,self.age='normal',0
            self.load=50
            self.event('All wires and test inputs restored. Fault latch retained if set.')
        else: raise ValueError('Unknown simulator command.')
        self.sample()

    def tick(self):
        row=self.latest
        self.sec+=1
        self.age+=1
        if row['valid'] and self.state=='RUNNING' and self.fault!='freeze':
            self.ah+=row['i']/3600
            self.wh+=row['v']*row['i']/3600
        self.ta=27+.18*sin(self.sec/91)
        i=row['i'] if row['valid'] and any(self.outputs()) else 0
        self.tc+=(self.ta+38*i*i-self.tc)/160
        self.sample()

