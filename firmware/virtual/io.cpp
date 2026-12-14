#define EXPORT(n) extern "C" __attribute__((export_name(#n)))
EXPORT(boot) void boot(int drive,int mask) {
  devices=mask;virtualDrives=drive;setup();
}
EXPORT(step) void step(int busRaw,int shuntRaw,float t,float ambient,int mask,int key,int elapsed) {
  devices=mask;
  probes[0]=t;probes[1]=ambient;
  registers[2]=(uint16_t)((busRaw<<3)|2);registers[1]=(uint16_t)shuntRaw;
  clockMs+=elapsed;buttons=key;loop();
}
EXPORT(output) double output(int code) {
  switch(code){
    case 0:return seq;
    case 1:return lastSample;
    case 2:return valid;
    case 3:return v;
    case 4:return i;
    case 5:return tc;
    case 6:return ta;
    case 7:return warn;
    case 8:return !!((pins>>STBY)&1) && !!((pins>>AIN1)&1);
    case 9:return !!((pins>>STBY)&1) && !!((pins>>BIN1)&1);
    case 10:return eco;
    case 11:return wh;
    case 12:return ah;
    case 13:return screenOK && (devices&2);
    case 14:return busV;
    case 15:return shuntMv;
    case 16:return socEkf;
    case 17:return socConf;
    case 18:return aiValid;
    case 19:return aiVotes;
    case 20:return aiUs;
    case 21:return aiRisk;
    case 22:return aiStreak;
    case 23:return ekfBiasA*1000.0;
    case 24:return calOk;
    default:return 0;
  }
}
EXPORT(status) const char *status(){return state();}
EXPORT(message) const char *message(){return reason;}
