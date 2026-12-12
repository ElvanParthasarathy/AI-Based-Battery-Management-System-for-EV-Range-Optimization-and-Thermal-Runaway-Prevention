/*
  BMS Lab | Classic ESP32, not ESP32-S3. USB telemetry only.
  Use sensors with USB and a supervised cell-free, current-limited supply.
  No commands are read. A laptop or AI cannot arm this controller.
  0 is the shipped monitor-only setting. The bench option is for qualified
  review with a current-limited supply. No lithium-cell control is certified.
*/
#include <Arduino.h>
#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#define BENCH_OUTPUTS 0
#define USE_OLED 1
#if USE_OLED
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128,64,&Wire,-1);
bool screenOK=false;
#endif

constexpr uint8_t INA=0x40, CELL_PIN=14, AIR_PIN=13, SDA_PIN=21, SCL_PIN=22;
constexpr uint8_t AIN1=25, BIN1=26, STBY=27, ARM=32, ECO=33;
constexpr float R_SHUNT=0.100f; // Verify the breakout marking before trusting current.
OneWire owCell(CELL_PIN),owAir(AIR_PIN);
DallasTemperature cell(&owCell),air(&owAir);
struct Button {
  uint8_t pin;
  bool raw=true, stable=true;
  uint32_t changed=0;
  Button(uint8_t p):pin(p){}
  bool pressed(uint32_t now){
    bool r=digitalRead(pin);
    if(r!=raw){raw=r;changed=now;}
    if(raw!=stable && now-changed>=35){stable=raw;return !stable;}
    return false;
  }
};
Button armButton(ARM),ecoButton(ECO);
bool running=false,eco=false,latched=false,warn=false,valid=false,enabledA=false,enabledB=false;
bool prevOn=false,haveSample=false,inaReady=false;
uint32_t lastSample=0,seq=0;
float busV=0,shuntMv=0,v=0,i=0,tc=0,ta=0,prevI=0,prevV=0;
double ah=0,wh=0;
const char *reason="";

void applyOutputs(){
  enabledA=BENCH_OUTPUTS && running && !latched && valid;
  enabledB=enabledA && !eco && !warn;
  if(!enabledA)digitalWrite(STBY,LOW);
  digitalWrite(AIN1,enabledA?HIGH:LOW);
  digitalWrite(BIN1,enabledB?HIGH:LOW);
  if(enabledA)digitalWrite(STBY,HIGH);
}
void trip(const char *why){
  if(!latched)reason=why;
  latched=true;running=false;eco=false;prevOn=false;applyOutputs();
}
bool configureINA(){
  Wire.beginTransmission(INA);
  Wire.write((uint8_t)0x00);
  Wire.write((uint8_t)0x39);
  Wire.write((uint8_t)0x9F);
  return Wire.endTransmission()==0;
}
bool readReg(uint8_t reg,uint16_t &result){
  Wire.beginTransmission(INA);
  Wire.write(reg);
  if(Wire.endTransmission(false)!=0)return false;
  if(Wire.requestFrom((uint8_t)INA,(uint8_t)2)!=2)return false;
  uint8_t hi=Wire.read(),lo=Wire.read();
  result=((uint16_t)hi<<8)|lo;
  return true;
}
bool readElectrical(){
  if(!inaReady){inaReady=configureINA();return false;}
  uint16_t rawBus,rawShunt;
  if(!readReg(2,rawBus)||!readReg(1,rawShunt)||(rawBus&1)){
    inaReady=false;return false;
  }
  busV=(rawBus>>3)*.004f;
  shuntMv=(int16_t)rawShunt*.010f;
  v=busV+shuntMv*.001f;
  i=shuntMv/(1000.0f*R_SHUNT);
  // Suppress only a small near-zero voltage offset in the no-source check.
  if(v<0 && v>-.005f)v=0;
  return isfinite(v)&&isfinite(i)&&v>=0 && v<=26 && fabsf(shuntMv)<320;
}
bool goodTemp(float c){return isfinite(c)&&c>=-55 && c<=125 && c!=85.0f;}
const char *limitReason(){
  if(!valid)return "Sensor unavailable";
  if(v<3.20f)return "Low voltage";
  if(v>4.25f)return "High voltage";
  if(i>.35f)return "Overcurrent";
  if(i<-.005f)return "Reverse current";
  if(tc>=45||ta>=45)return "Temperature limit";
  return "";
}
const char *state(){
  if(latched)return "FAULT";
  if(!BENCH_OUTPUTS)return "MONITOR";
  return running?"RUNNING":"READY";
}
const char *tf(bool x){return x?"true":"false";}
void emit(uint32_t now){
  Serial.printf("{\"schema\":1,\"source\":\"hardware\",\"seq\":%lu,\"ms\":%lu,\"valid\":%s,"
    "\"state\":\"%s\",\"reason\":\"%s\",\"eco\":%s,\"warn\":%s,\"motor_a\":%s,\"motor_b\":%s",
    (unsigned long)seq++,(unsigned long)now,tf(valid),state(),reason,tf(eco),tf(warn),tf(enabledA),tf(enabledB));
  if(valid)Serial.printf(",\"v\":%.5f,\"i\":%.5f,\"tc\":%.3f,\"ta\":%.3f,\"ah\":%.9f,"
    "\"wh\":%.9f,\"bus\":%.4f,\"shunt_mV\":%.3f",v,i,tc,ta,ah,wh,busV,shuntMv);
  Serial.println("}");
#if USE_OLED
  if(screenOK){
    display.clearDisplay();display.setCursor(0,0);display.setTextSize(1);display.setTextColor(SSD1306_WHITE);
    display.println(state());
    if(valid){
      display.print(v,3);display.print(" V  ");display.print(i*1000,0);display.println(" mA");
      display.print("Cell ");display.print(tc,1);display.println(" C");
      display.print("Air  ");display.print(ta,1);display.println(" C");
    }
    display.println(reason);
    if(enabledA)display.println(enabledB?"NORMAL":"A ONLY");
    display.display();
  }
#endif
}
void setup(){
  pinMode(STBY,OUTPUT);digitalWrite(STBY,LOW);
  pinMode(AIN1,OUTPUT);pinMode(BIN1,OUTPUT);applyOutputs();
  pinMode(ARM,INPUT_PULLUP);pinMode(ECO,INPUT_PULLUP);
  Serial.begin(115200);
  Wire.begin(SDA_PIN,SCL_PIN);Wire.setTimeOut(50);
  inaReady=configureINA();
#if USE_OLED
  for(uint8_t addr=0x3C;addr<=0x3D;addr++){
    Wire.beginTransmission(addr);
    if(Wire.endTransmission()==0){
      screenOK=display.begin(SSD1306_SWITCHCAPVCC,addr,false,false);
      break;
    }
  }
#endif
  cell.begin();air.begin();
  cell.setResolution(12);air.setResolution(12);
  cell.setWaitForConversion(false);air.setWaitForConversion(false);
  cell.requestTemperatures();air.requestTemperatures();
  lastSample=millis();
}
void loop(){
  uint32_t now=millis(),dt=now-lastSample;
  if(dt>=2000){valid=false;trip("Stale local sensors");}
  if(dt>=1000){
    tc=cell.getTempCByIndex(0);ta=air.getTempCByIndex(0);
    bool electric=readElectrical();
    cell.requestTemperatures();air.requestTemperatures();
    now=millis();dt=now-lastSample;lastSample=now;
    valid=goodTemp(tc)&&goodTemp(ta)&&electric&&dt<2000;
    warn=valid&&(tc>=40||ta>=40);
    if(!valid)trip(dt>=2000?"Stale local sensors":!electric?"INA219 unavailable":!goodTemp(tc)?"Cell probe missing":"Air probe missing");
    else if(BENCH_OUTPUTS && *limitReason())trip(limitReason());
    if(valid && haveSample && prevOn && dt<2000){
      ah+=prevI*dt/3600000.0;wh+=prevI*prevV*dt/3600000.0;
    }
    prevI=i;prevV=v;haveSample=true;
    applyOutputs();prevOn=valid && (BENCH_OUTPUTS?enabledA:i>0);
    emit(now);
  }
  const bool arm=armButton.pressed(now),mode=ecoButton.pressed(now);
  if(arm){
    if(running){running=false;eco=false;prevOn=false;}
    else if(haveSample && valid && millis()-lastSample<1500 && !warn && (!BENCH_OUTPUTS||!*limitReason())){
      if(latched){latched=false;reason="";}
      else if(BENCH_OUTPUTS)running=true;
    }
    applyOutputs();
  }else if(mode && running && !warn){eco=!eco;applyOutputs();}
  delay(2);
}

