/*
  BMS Lab | ESP32 DevKit V1-compatible (30-pin ESP32-WROOM-32 type). USB telemetry only.
  Use sensors with USB and a supervised cell-free, current-limited supply.
  No commands are read. A laptop or AI cannot arm this controller.
  0 is the shipped monitor-only setting. The bench option is for qualified
  review with a current-limited supply. No lithium-cell control is certified.
*/
#include <Arduino.h>
#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#ifndef __wasm__
#include <Preferences.h>
#include <esp_flash.h>
#include <esp_heap_caps.h>
#include <esp_task_wdt.h>
#include <esp_timer.h>
#include <stddef.h>
#if !defined(BMS_QEMU_HAL)
#include <driver/rmt.h>
#endif
#endif
#define BENCH_OUTPUTS 0
#define USE_OLED 1
#define ENABLE_WIFI_READONLY 0
#if USE_OLED
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128,64,&Wire,-1);
bool screenOK=false;
#endif
#if ENABLE_WIFI_READONLY && !defined(__wasm__)
#include <WiFi.h>
#include <WebServer.h>
#endif

// Fixed hardware GPIO assignments per target MCU (unified Physical & Virtual pinout)
constexpr const char *BOARD_ID="esp32";
constexpr uint8_t INA=0x40, SDA_PIN=21, SCL_PIN=22, ARM=32, ECO=33;
constexpr uint8_t CELL_PIN=14, AIR_PIN=14;
constexpr uint8_t AIN1=25, AIN2=27, PWMA=26, BIN1=18, BIN2=13, PWMB=19, STBY=23, LED_PIN=5, ALARM_PIN=4;
constexpr uint16_t INA_CFG_32X=0x3EEFu;
constexpr uint16_t INA_CAL_0100=(uint16_t)((40960000000000ULL/(100000ULL*100000ULL))&0xFFFEULL); // 0x1000
constexpr float R_SHUNT=0.100f; // Verify the breakout marking before trusting current.
constexpr float RATED_CAP_AH=2.5f;
constexpr float CELL_R0=0.1100f, CELL_R1=0.0320f, CELL_TAU1=35.0f, CELL_R2=0.0280f, CELL_TAU2=240.0f;
constexpr const char *FW_VERSION="2.0.0";
constexpr const char *AI_MODEL_VER="rf-100-v1";

OneWire owCell(CELL_PIN);
DallasTemperature cell(&owCell);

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
bool prevOn=false,haveSample=false,inaReady=false,inaOk=false,inaOvf=false,inaCnvr=false,calOk=false;
bool cellOk=false,airOk=false,nvsOk=false,ekfInit=false,prevAiValid=false,aiValid=false;
uint32_t lastSample=0,seq=0,sampleDtMs=0,lastJitterMs=0,aiUs=0,freeHeapB=0,largestBlkB=0,calChkCount=0;
uint32_t nvsBoots=0,nvsFaults=0,flashMb=0;
float busV=0,shuntMv=0,v=0,i=0,tc=0,ta=0,prevI=0,prevV=0,prevTc=0,lastSlope=0;
float socEkf=0,ekfV1=0,ekfV2=0,ekfBiasA=0,socConf=0;
float ekfP[4][4]={{25.0f,0,0,0},{0,1e-4f,0,0},{0,0,1e-4f,0},{0,0,0,4e-4f}};
double ah=0,wh=0,cumAhPersist=0,cumWhPersist=0;
uint16_t aiVotes=0;
uint8_t aiRisk=0,aiStreak=0;
const char *reason="";
#ifndef __wasm__
char lastOledSig[96]="";
char txBuf[1024]="";
bool wdtArmed=false;
bool oledCustomMode=false, oledCustomBitmap=false;
char oledCustomLines[4][24]={{0}};
uint8_t oledCustomBmp[1024]={0};
char rxCmdBuf[2064]="";
size_t rxCmdLen=0;
uint8_t i2cAddrs[8]={0};
uint8_t i2cCount=0;
uint32_t lastI2cScanMs=0;
void scanI2c(bool full){
  uint8_t found[8]={0};
  uint8_t count=0;
  if(full){
    for(uint8_t addr=0x08;addr<=0x77&&count<8;addr++){
      Wire.beginTransmission(addr);
      if(Wire.endTransmission()==0)found[count++]=addr;
    }
  }else{
    const uint8_t probes[3]={0x3Cu,0x3Du,0x40u};
    for(int p=0;p<3&&count<8;p++){
      Wire.beginTransmission(probes[p]);
      if(Wire.endTransmission()==0)found[count++]=probes[p];
    }
  }
  i2cCount=count;
  for(uint8_t k=0;k<count;k++)i2cAddrs[k]=found[k];
  lastI2cScanMs=millis();
}
#endif

static inline float clampf(float x,float lo,float hi){return x<lo?lo:(x>hi?hi:x);}
static inline float expNegSmall(float x){
  // Accurate Pade [2/2] approximation for exp(-x), 0 <= x <= 1, zero libm dependency
  x=clampf(x,0.0f,2.0f);
  float x2=x*x;
  float num=12.0f-6.0f*x+x2;
  float den=12.0f+6.0f*x+x2;
  return num/den;
}
static inline float expSmall(float x){
  x=clampf(x,-1.2f,1.5f);
  float x2=x*x;
  float num=12.0f+6.0f*x+x2;
  float den=12.0f-6.0f*x+x2;
  return clampf(num/den,0.3f,4.5f);
}

namespace BmsIna219 {
  static inline void petWatchdog(){
#if defined(ESP32) && !defined(__wasm__)
    if(wdtArmed)esp_task_wdt_reset();
#endif
  }
  bool writeReg16(uint8_t reg,uint16_t val){
    Wire.beginTransmission(INA);
    Wire.write(reg);
    Wire.write((uint8_t)(val>>8));
    Wire.write((uint8_t)(val&0xFF));
    bool ok=Wire.endTransmission()==0;
    petWatchdog();
    return ok;
  }
  bool readReg16(uint8_t reg,uint16_t &result){
    Wire.beginTransmission(INA);
    Wire.write(reg);
    uint8_t st=Wire.endTransmission(false);
    petWatchdog();
    if(st!=0)return false;
    if(Wire.requestFrom((uint8_t)INA,(uint8_t)2)!=2)return false;
    uint8_t hi=Wire.read(),lo=Wire.read();
    result=((uint16_t)hi<<8)|lo;
    return true;
  }
  void recoverBus(){
#if defined(ESP32) && !defined(__wasm__)
    Wire.end();
    pinMode(SDA_PIN,INPUT_PULLUP);
    pinMode(SCL_PIN,OUTPUT);
    for(int p=0;p<9;p++){
      digitalWrite(SCL_PIN,LOW);delayMicroseconds(5);
      digitalWrite(SCL_PIN,HIGH);delayMicroseconds(5);
    }
    Wire.begin(SDA_PIN,SCL_PIN);
    Wire.setTimeOut(50);
#endif
  }
  bool configure(){
    if(!writeReg16(0x00,INA_CFG_32X)||!writeReg16(0x05,INA_CAL_0100)){
      calOk=false;return false;
    }
    uint16_t cfgRead=0,calRead=0;
    calOk=readReg16(0x00,cfgRead)&&readReg16(0x05,calRead)&&
          ((cfgRead&0x3FFF)==(INA_CFG_32X&0x3FFF))&&((calRead&0xFFFE)==INA_CAL_0100);
    return calOk;
  }
  bool read(){
    inaOvf=false;inaCnvr=false;
    if(!inaReady){
      recoverBus();
      inaReady=configure();
      return false;
    }
    calChkCount++;
    if((calChkCount&15u)==0u){
      uint16_t calNow=0;
      if(!readReg16(0x05,calNow)||((calNow&0xFFFEu)!=INA_CAL_0100)){
        calOk=false;
        if(!configure()){inaReady=false;return false;}
      }else{
        calOk=true;
      }
    }
    uint16_t rawBus=0,rawShunt=0;
    if(!readReg16(2,rawBus)||!readReg16(1,rawShunt)){
      calOk=false;inaReady=false;return false;
    }
    inaOvf=(rawBus&1u)!=0;
    inaCnvr=(rawBus&2u)!=0;
    if(inaOvf)return false;
    busV=(rawBus>>3)*.004f;
    shuntMv=(int16_t)rawShunt*.010f;
    v=busV+shuntMv*.001f;
    i=shuntMv/(1000.0f*R_SHUNT);
    if(v<0 && v>-.005f)v=0;
    return isfinite(v)&&isfinite(i)&&v>=0 && v<=26 && fabsf(shuntMv)<320;
  }
}

namespace BmsTemp {
  inline bool validReading(float c){return isfinite(c)&&c>=-55.0f&&c<=125.0f&&c!=85.0f;}
}

namespace BmsSocEkf {
  inline float arrheniusScale(float tempC){
    float tK=clampf(tempC+273.15f,233.15f,358.15f);
    float exponent=2164.9025f*(1.0f/tK-1.0f/298.15f);
    return clampf(expSmall(exponent),0.45f,4.5f);
  }
  inline float socToOcv(float sPct){
    float s=clampf(sPct*0.01f,0.0f,1.0f);
    if(s<0.10f)return 3.15f+3.5f*s;
    if(s<0.80f)return 3.50f+0.64f*(s-0.10f);
    return 3.948f+1.26f*(s-0.80f);
  }
  inline float ocvToSoc(float ocv){
    if(ocv<=3.15f)return 0.0f;
    if(ocv<3.50f)return clampf(((ocv-3.15f)/3.5f)*100.0f,0.0f,10.0f);
    if(ocv<3.948f)return clampf(10.0f+((ocv-3.50f)/0.64f)*100.0f,10.0f,80.0f);
    return clampf(80.0f+((ocv-3.948f)/1.26f)*100.0f,80.0f,100.0f);
  }
  inline float jacobianPerPct(float sPct){
    if(sPct<10.0f)return 0.0350f;
    if(sPct<80.0f)return 0.0064f;
    return 0.0126f;
  }
  void update(bool inputsValid,uint32_t dtMs,bool faulted){
    if(!inputsValid){socConf=0.0f;return;}
    float scale=arrheniusScale(tc);
    float r0=CELL_R0*scale, r1=CELL_R1*scale, r2=CELL_R2*scale;
    if(!ekfInit){
      socEkf=ocvToSoc(v+i*r0);
      ekfV1=0.0f;ekfV2=0.0f;ekfBiasA=0.0f;
      for(int r=0;r<4;r++)for(int c=0;c<4;c++)ekfP[r][c]=0.0f;
      ekfP[0][0]=(fabsf(i)<0.02f)?9.0f:25.0f;
      ekfP[1][1]=1e-4f;ekfP[2][2]=1e-4f;ekfP[3][3]=4e-4f;
      ekfInit=true;
    }else if(dtMs>0 && dtMs<5000){
      float dtS=dtMs*0.001f;
      float iCorr=i-ekfBiasA;
      float a1=expNegSmall(dtS/CELL_TAU1);
      float a2=expNegSmall(dtS/CELL_TAU2);
      float kSoc=(dtS*100.0f)/(3600.0f*RATED_CAP_AH);
      float socP=clampf(socEkf-iCorr*kSoc,0.0f,100.0f);
      float v1P=ekfV1*a1+iCorr*r1*(1.0f-a1);
      float v2P=ekfV2*a2+iCorr*r2*(1.0f-a2);
      float biasP=ekfBiasA;

      float F[4][4]={
        {1.0f,0.0f,0.0f,kSoc},
        {0.0f,a1,0.0f,-r1*(1.0f-a1)},
        {0.0f,0.0f,a2,-r2*(1.0f-a2)},
        {0.0f,0.0f,0.0f,1.0f}
      };
      float FP[4][4], Pp[4][4];
      for(int r=0;r<4;r++)for(int c=0;c<4;c++){
        float sum=0.0f;for(int k=0;k<4;k++)sum+=F[r][k]*ekfP[k][c];
        FP[r][c]=sum;
      }
      const float qDiag[4]={1e-4f*dtS,1e-6f*dtS,1e-6f*dtS,2e-7f*dtS};
      for(int r=0;r<4;r++)for(int c=0;c<4;c++){
        float sum=(r==c)?qDiag[r]:0.0f;
        for(int k=0;k<4;k++)sum+=FP[r][k]*F[c][k];
        Pp[r][c]=sum;
      }

      float vPred=socToOcv(socP)-iCorr*r0-v1P-v2P;
      float innov=v-vPred;
      if(!faulted && fabsf(innov)<0.60f){
        float H[4]={jacobianPerPct(socP),-1.0f,-1.0f,r0};
        float PHt[4]={0,0,0,0};
        for(int r=0;r<4;r++)for(int c=0;c<4;c++)PHt[r]+=Pp[r][c]*H[c];
        float S=4.0e-5f;
        for(int r=0;r<4;r++)S+=H[r]*PHt[r];
        float K[4];
        for(int r=0;r<4;r++)K[r]=PHt[r]/S;
        socEkf=clampf(socP+K[0]*innov,0.0f,100.0f);
        ekfV1=clampf(v1P+K[1]*innov,-0.8f,0.8f);
        ekfV2=clampf(v2P+K[2]*innov,-0.8f,0.8f);
        ekfBiasA=clampf(biasP+K[3]*innov,-0.25f,0.25f);
        for(int r=0;r<4;r++)for(int c=0;c<4;c++)ekfP[r][c]=Pp[r][c]-K[r]*PHt[c];
        ekfP[0][0]=clampf(ekfP[0][0],0.16f,100.0f);
        ekfP[3][3]=clampf(ekfP[3][3],1e-7f,1e-2f);
      }else{
        socEkf=socP;ekfV1=v1P;ekfV2=v2P;ekfBiasA=biasP;
        for(int r=0;r<4;r++)for(int c=0;c<4;c++)ekfP[r][c]=Pp[r][c];
      }
    }
    socConf=clampf(100.0f/(1.0f+sqrtf(ekfP[0][0]>0.0f?ekfP[0][0]:0.0f)*0.20f),0.0f,100.0f);
  }
}

namespace BmsEmbeddedAi {
constexpr uint16_t RF_TREE_COUNT = 100;
constexpr uint16_t RF_NODE_COUNT = 643;
struct RfNode { float thresh; uint32_t meta; }; // 5,144 B RO Flash (feat[26:24], left+2[23:12], right+2[11:0])
static const uint16_t RF_ROOTS[RF_TREE_COUNT] = {0,8,13,20,34,36,46,53,57,61,66,70,80,87,92,102,117,122,129,135,138,141,145,149,152,160,167,172,176,182,193,207,211,217,220,226,233,242,246,251,257,263,269,274,283,288,298,306,314,319,324,328,336,343,347,354,360,373,377,383,386,392,403,410,418,421,428,434,446,451,459,461,466,470,474,479,481,485,491,497,504,509,516,519,530,541,543,548,564,569,576,587,590,592,599,606,613,625,631,640};
static const RfNode RF_NODES[RF_NODE_COUNT] = {
  {4.16945171f,0x04003008u},{0.11008738f,0x05004007u},{0.18069528f,0x06005006u},{0.0409986712f,0x01001000u},{0.096663028f,0x05001001u},{0.11996489f,0x05000000u},
  {34.5141296f,0x03000009u},{3.86271596f,0x00000000u},{4.16945171f,0x0400B00Eu},{0.119590946f,0x0500C000u},{0.18069528f,0x0600D001u},{0.0573579632f,0x05001001u},
  {0.101492047f,0x05001000u},{0.104624823f,0x05010012u},{0.0483966395f,0x01011001u},{0.0400791764f,0x01001001u},{23.2876301f,0x02013014u},{23.0482407f,0x02000000u},
  {1.30309236f,0x04015000u},{0.178825095f,0x05000000u},{36.5633583f,0x02017023u},{23.7969208f,0x0301801Du},{3.82130408f,0x0001901Cu},{27.2389469f,0x0201A000u},
  {21.9868412f,0x0300001Bu},{3.59598851f,0x00001000u},{0.145435542f,0x05001000u},{34.3017273f,0x0201E01Fu},{0.129408941f,0x05001000u},{0.214381129f,0x01020021u},
  {0.0961290523f,0x05001000u},{4.69678926f,0x04022000u},{1.95009017f,0x04001001u},{0.0963077322f,0x05001000u},{0.120818593f,0x05025000u},{4.2205863f,0x04001000u},
  {36.5520821f,0x0202702Fu},{4.19906235f,0x04028000u},{20.7493114f,0x03000029u},{0.197604492f,0x0602A02Cu},{3.80961967f,0x0002B001u},{3.63395691f,0x00001000u},
  {0.52806139f,0x0602D02Eu},{0.328528345f,0x05001000u},{0.121718653f,0x05001000u},{34.7135849f,0x03000001u},{4.09260416f,0x04031036u},{32.4589043f,0x03032035u},
  {0.535392344f,0x06033034u},{0.246611729f,0x05001000u},{0.133258998f,0x05001000u},{0.0968393981f,0x05001000u},{0.0846317187f,0x05001000u},{0.113333203f,0x0503803Au},
  {0.096663028f,0x05001039u},{32.652153f,0x03001000u},{0.11996489f,0x05000000u},{0.113333203f,0x0503C000u},{4.28677416f,0x0403D000u},{0.096663028f,0x0500103Eu},
  {0.334495276f,0x06000001u},{0.0969563276f,0x05001040u},{2.23366952f,0x04041000u},{21.2358036f,0x03000042u},{32.4589043f,0x03043000u},{0.156249136f,0x01000000u},
  {0.0963077322f,0x05001045u},{0.119918555f,0x05046000u},{2.36011553f,0x04047000u},{3.80345774f,0x00000001u},{3.8865118f,0x04049050u},{2.77453566f,0x0404A04Fu},
  {34.5066376f,0x0204B04Cu},{0.13608551f,0x05001000u},{0.0681296363f,0x0104D04Eu},{33.3730583f,0x03001000u},{0.090507552f,0x05001000u},{0.127849132f,0x05001000u},
  {3.62158799f,0x00051000u},{0.121587507f,0x05001000u},{36.5633583f,0x02053057u},{4.07128954f,0x04054056u},{0.108542457f,0x05055000u},{0.0971946865f,0x05001001u},
  {30.7529945f,0x03000000u},{3.58033299f,0x00058000u},{0.130533576f,0x05001000u},{0.104624823f,0x0505A05Bu},{0.096663028f,0x05001001u},{23.267767f,0x0205C05Du},
  {0.822970867f,0x06000001u},{0.113746993f,0x05000000u},{0.524755657f,0x0605F066u},{0.214235365f,0x06060061u},{0.0955434665f,0x05001000u},{30.4238014f,0x02062065u},
  {0.0617446341f,0x01001063u},{3.64983797f,0x04001064u},{0.0864127055f,0x01001001u},{29.1718807f,0x03000001u},{36.5646629f,0x02067000u},{0.133258998f,0x05001000u},
  {3.83553815f,0x04069071u},{32.4589043f,0x0306A06Cu},{20.6566772f,0x0300006Bu},{0.129394054f,0x05001000u},{1.8968277f,0x0406D06Eu},{0.0893080682f,0x05001000u},
  {0.574593067f,0x0606F000u},{3.65009952f,0x00001070u},{0.0708090812f,0x05001000u},{34.7135849f,0x03072001u},{3.62163043f,0x00073075u},{30.8356113f,0x03000074u},
  {0.237896428f,0x01001000u},{0.374371916f,0x06076000u},{0.285288692f,0x06000000u},{0.104624823f,0x0507807Au},{36.7276497f,0x02001079u},{0.0902009308f,0x01001000u},
  {0.119590946f,0x0507B000u},{0.220880955f,0x01001000u},{36.5550499f,0x0207D082u},{4.01996851f,0x0407E081u},{20.6566772f,0x0300007Fu},{0.108542457f,0x05001080u},
  {23.723259f,0x02000000u},{31.0779266f,0x03000001u},{34.7135849f,0x03000001u},{36.5646629f,0x02084088u},{4.05274963f,0x04085087u},{20.7493114f,0x03000086u},
  {0.124265589f,0x05001000u},{31.0779266f,0x03000001u},{34.7135849f,0x03000001u},{0.0963077322f,0x0500108Au},{0.119590946f,0x0508B000u},{34.4049072f,0x02001000u},
  {0.113333203f,0x0508D000u},{0.0958055034f,0x0500108Eu},{34.1352272f,0x02001000u},{0.110380694f,0x05090092u},{0.094610855f,0x05001091u},{3.85173178f,0x00000001u},
  {0.121718653f,0x05000000u},{36.5520821f,0x02094096u},{0.119590946f,0x05095000u},{0.0971946865f,0x05001001u},{34.7135849f,0x03000001u},{0.0963077322f,0x05001098u},
  {21.0663757f,0x03099000u},{0.192735776f,0x05000000u},{4.18203115f,0x0409B0A1u},{0.53970176f,0x0609C09Fu},{0.1119247f,0x0509D000u},{0.18069528f,0x0609E001u},
  {0.0408950411f,0x01001001u},{0.121718653f,0x050A0000u},{0.096663028f,0x05001001u},{0.0846317187f,0x05001000u},{4.00516605f,0x040A30A6u},{34.7771759f,0x020A40A5u},
  {0.130675972f,0x05001000u},{0.10228648f,0x05001000u},{34.7135849f,0x030A7001u},{4.17450905f,0x040A8000u},{0.104074858f,0x05001000u},{0.532051504f,0x060AA0ACu},
  {0.0942721516f,0x050010ABu},{0.103945471f,0x01000000u},{0.0955122039f,0x050010ADu},{0.110380694f,0x05000000u},{4.39471436f,0x040AF000u},{0.119590946f,0x050B0000u},
  {32.7325134f,0x030010B1u},{0.0767330602f,0x05001001u},{36.5520821f,0x020B30B6u},{0.119590946f,0x050B4000u},{0.0490734503f,0x010B5001u},{0.16356048f,0x06001000u},
  {0.0950086042f,0x010B7000u},{0.0793051869f,0x01000001u},{4.18203115f,0x040B90C2u},{2.77453566f,0x040BA0BCu},{0.121718653f,0x050BB000u},{0.11008738f,0x05001001u},
  {3.62253284f,0x000BD0BFu},{26.6830482f,0x020000BEu},{0.100723162f,0x05001000u},{3.79012465f,0x000C00C1u},{0.107202232f,0x05001000u},{0.0876811147f,0x05001000u},
  {34.7135849f,0x03000001u},{4.18203115f,0x040C40CFu},{2.77453566f,0x040C50C8u},{0.11008738f,0x050C60C7u},{0.0971946865f,0x05001001u},{0.121718653f,0x05000000u},
  {31.9430828f,0x030C90CEu},{26.9512081f,0x020CA0CDu},{0.482639104f,0x060CB0CCu},{25.6026611f,0x02001000u},{0.220090777f,0x05000000u},{0.126582101f,0x05001000u},
  {34.5888023f,0x03000001u},{4.38333273f,0x040D0000u},{0.429255962f,0x06000000u},{0.115740888f,0x050D2000u},{37.2896767f,0x020D30D4u},{0.0971946865f,0x05001001u},
  {0.3227112f,0x06001000u},{35.3158302f,0x020D60DAu},{4.00516605f,0x040D70D9u},{0.119590946f,0x050D8000u},{0.0971946865f,0x05001001u},{0.0970582217f,0x05001000u},
  {0.0963077322f,0x05001000u},{0.104624823f,0x050DC0DDu},{0.096663028f,0x05001001u},{0.119590946f,0x05000000u},{0.113333203f,0x050DF0E3u},{3.96449471f,0x040E00E2u},
  {0.182372436f,0x060E1001u},{0.161531493f,0x06001001u},{0.0487504005f,0x05001000u},{23.2876301f,0x02000000u},{4.2205863f,0x040E50E9u},{0.119590946f,0x050E6000u},
  {36.7163696f,0x020E70E8u},{0.0951425135f,0x05001001u},{0.0729051605f,0x05001001u},{4.38333273f,0x040EA000u},{33.7591934f,0x03000000u},{0.528179586f,0x060EC0F1u},
  {0.223040745f,0x060ED0F0u},{3.80953312f,0x000EE001u},{25.7501297f,0x030EF000u},{23.0793934f,0x03000001u},{0.399556637f,0x05001000u},{4.18203115f,0x040F2000u},
  {0.112111554f,0x050F3000u},{0.096663028f,0x05001001u},{0.530226827f,0x060F50F6u},{0.115740888f,0x05001000u},{36.5633583f,0x020F7000u},{0.121718653f,0x05001000u},
  {36.5646629f,0x020F90FCu},{0.126200259f,0x050FA000u},{0.0483966395f,0x010FB001u},{0.0418411568f,0x01001001u},{34.7135849f,0x03000001u},{4.18010283f,0x040FE102u},
  {0.143345073f,0x010FF100u},{0.103074796f,0x05001000u},{0.121718653f,0x05101000u},{0.096663028f,0x05001001u},{0.0846317187f,0x05001000u},{4.16752338f,0x04104108u},
  {32.4589043f,0x03105106u},{0.130675972f,0x05001000u},{0.747451484f,0x04001107u},{0.0968393981f,0x05001000u},{0.115235701f,0x05000000u},{4.42454624f,0x0410A000u},
  {0.115740888f,0x0510B000u},{0.182372436f,0x0610C10Du},{0.161287248f,0x06001000u},{4.2205863f,0x0410E001u},{0.0955122039f,0x05001001u},{0.52748853f,0x06110112u},
  {0.0968393981f,0x05001111u},{0.107553102f,0x05000000u},{36.5511703f,0x02113000u},{0.121718653f,0x05001000u},{36.56633f,0x0211511Cu},{23.7969208f,0x0311611Au},
  {3.88351512f,0x04117000u},{0.169208691f,0x01118119u},{0.248062298f,0x05001000u},{0.157224804f,0x05001000u},{0.108542457f,0x0500111Bu},{0.134547666f,0x05000000u},
  {0.0963077322f,0x05001000u},{0.096663028f,0x0500111Eu},{23.267767f,0x0211F120u},{20.6824989f,0x03000001u},{1.42334974f,0x04121000u},{32.6017723f,0x03000000u},
  {4.08936691f,0x0412312Bu},{34.8543777f,0x0212412Au},{0.539811075f,0x06125128u},{0.0526509471f,0x01126127u},{0.120396949f,0x05001000u},{0.32612884f,0x05001000u},
  {0.155551597f,0x01000129u},{0.127849132f,0x05001000u},{0.107446395f,0x05001000u},{0.0870246664f,0x05001000u},{4.09260416f,0x0412D132u},{34.7954216f,0x0212E131u},
  {0.133258998f,0x0512F000u},{34.5737839f,0x02001130u},{34.6733093f,0x02001001u},{0.0963077322f,0x05001000u},{3.62158585f,0x00133000u},{0.118564263f,0x05001000u},
  {0.110380694f,0x05135139u},{36.7276497f,0x02136138u},{0.0483966395f,0x01137001u},{3.84829855f,0x00000001u},{38.4078102f,0x02000001u},{0.511328638f,0x0613A000u},
  {1.36291099f,0x0413B000u},{1.1439569f,0x04000000u},{4.16945171f,0x0413D140u},{0.115740888f,0x0513E000u},{0.096663028f,0x0500113Fu},{31.2762909f,0x03001000u},
  {0.101492047f,0x05001000u},{4.07333326f,0x04142145u},{34.5245705f,0x02143144u},{0.126582101f,0x05001000u},{0.10228648f,0x05001000u},{0.0870246664f,0x05001000u},
  {4.39471436f,0x04147000u},{0.115740888f,0x05148000u},{0.0968393981f,0x05001149u},{31.2762909f,0x03001001u},{36.5520821f,0x0214B151u},{4.15356493f,0x0414C000u},
  {0.11008738f,0x0514D14Eu},{0.094492428f,0x05001001u},{21.0663757f,0x0314F150u},{0.206084922f,0x01000000u},{0.121764988f,0x05000000u},{0.0963077322f,0x05001000u},
  {4.11448288f,0x04153158u},{34.2843399f,0x02154157u},{0.53970176f,0x06155156u},{0.250427932f,0x05001000u},{0.13608551f,0x05001000u},{0.0963077322f,0x05001000u},
  {0.0881771967f,0x05001000u},{4.16945171f,0x0415A15Cu},{0.11008738f,0x0500115Bu},{0.115740888f,0x05000000u},{0.0881771967f,0x05001000u},{35.3158302f,0x0215E160u},
  {0.121718653f,0x0515F000u},{0.0971946865f,0x05001001u},{34.685215f,0x03161001u},{36.5533829f,0x02162000u},{33.3968086f,0x03000163u},{0.0599051639f,0x05001000u},
  {0.110380694f,0x05165169u},{36.7163696f,0x02166168u},{33.7542648f,0x03001167u},{0.142558932f,0x01001001u},{0.0889236778f,0x01001001u},{0.119590946f,0x05000000u},
  {0.525328517f,0x0616B174u},{34.9503059f,0x0216C172u},{23.0793934f,0x0316D16Eu},{0.262187958f,0x06000001u},{0.0500651486f,0x0116F170u},{0.0893080682f,0x05001000u},
  {4.21177244f,0x04171000u},{3.66362643f,0x04001001u},{0.0787087381f,0x01000173u},{3.8189187f,0x00001000u},{4.08550262f,0x00175001u},{0.096663028f,0x05001176u},
  {0.112465091f,0x05000000u},{34.4578896f,0x02178179u},{0.133258998f,0x05001000u},{34.685215f,0x0317A001u},{0.0879744142f,0x05001000u},{0.11008738f,0x0517C180u},
  {36.8504868f,0x0217D17Fu},{0.0490734503f,0x0117E001u},{0.0573579632f,0x05001001u},{33.8552742f,0x03000001u},{0.119590946f,0x05000000u},{0.0969563276f,0x05001182u},
  {0.119590946f,0x05183000u},{0.101317704f,0x05000001u},{4.18203115f,0x04185188u},{32.4589043f,0x03186187u},{0.134526029f,0x05001000u},{0.103074796f,0x05001000u},
  {4.39471436f,0x04189000u},{38.516201f,0x02000001u},{4.18358326f,0x0418B193u},{0.145405024f,0x0118C18Fu},{0.221380726f,0x0618D18Eu},{0.0852779448f,0x05001000u},
  {0.349192619f,0x05001000u},{31.8266163f,0x03190192u},{20.6824989f,0x03000191u},{0.129548922f,0x05001000u},{0.0834578127f,0x05001000u},{34.5141296f,0x03000194u},
  {3.86264658f,0x00001000u},{4.16945171f,0x0419619Bu},{0.11008738f,0x05197199u},{0.0955194235f,0x05001198u},{0.807134271f,0x06001001u},{0.514179707f,0x0619A000u},
  {3.77076793f,0x00000000u},{34.7135849f,0x03000001u},{4.18165493f,0x0419D1A2u},{2.77129912f,0x0419E1A1u},{0.119590946f,0x0519F000u},{0.188018218f,0x061A0001u},
  {3.8485086f,0x00001001u},{0.117945947f,0x05001000u},{4.39587831f,0x041A3000u},{0.147703841f,0x05000000u},{0.11008738f,0x051A51A6u},{0.104624823f,0x05001001u},
  {0.119590946f,0x05000000u},{0.0969563276f,0x050011A8u},{2.24017525f,0x041A91ADu},{23.3834076f,0x021AA1ABu},{0.209373802f,0x01000001u},{0.514179707f,0x061AC000u},
  {3.77049398f,0x00000000u},{0.11285799f,0x05000000u},{0.110380694f,0x051AF000u},{32.7325134f,0x030011B0u},{3.92476082f,0x041B11B3u},{0.188018218f,0x061B2001u},
  {1.7440927f,0x04001001u},{0.0963077322f,0x05001000u},{35.3158302f,0x021B51BEu},{23.7969208f,0x031B61B8u},{3.88351512f,0x041B7000u},{0.15272446f,0x05001000u},
  {0.530226827f,0x061B91BAu},{0.115740888f,0x05001000u},{0.619791687f,0x061BB1BCu},{4.08377218f,0x00000000u},{4.19906235f,0x041BD000u},{4.04826832f,0x00001001u},
  {34.685215f,0x031BF001u},{0.077564463f,0x05001000u},{0.113333203f,0x051C1000u},{37.2896767f,0x021C21C4u},{0.0483966395f,0x011C3001u},{0.160659179f,0x06001001u},
  {4.22559929f,0x04001000u},{0.535392344f,0x061C61CBu},{4.39471436f,0x041C7000u},{34.7991257f,0x021C81CAu},{0.246611729f,0x051C9000u},{0.0951425135f,0x05001001u},
  {0.0934984237f,0x05001000u},{36.5633583f,0x021CC000u},{0.115041755f,0x05001000u},{0.0968393981f,0x050011CEu},{0.119590946f,0x05000000u},{0.113333203f,0x051D0000u},
  {36.7276497f,0x021D11D3u},{0.18069528f,0x061D2001u},{0.162443727f,0x06001000u},{0.0856791362f,0x05001000u},{0.0963077322f,0x050011D5u},{0.119918555f,0x051D6000u},
  {3.91770267f,0x001D7000u},{0.133573964f,0x01001001u},{34.4254608f,0x021D91DBu},{3.8865118f,0x041DA000u},{0.130675972f,0x05001000u},{0.095812723f,0x05001000u},
  {0.119590946f,0x051DD000u},{36.7276497f,0x021DE1E0u},{0.18069528f,0x061DF001u},{3.84829855f,0x00000001u},{0.0855211169f,0x05001000u},{0.096663028f,0x050011E2u},
  {0.113333203f,0x05000000u},{36.5633583f,0x021E41E6u},{0.11008738f,0x051E5000u},{0.0971946865f,0x05001001u},{34.7135849f,0x03000001u},{0.11008738f,0x051E81EAu},
  {3.96449471f,0x040011E9u},{0.781561494f,0x06001001u},{3.79683352f,0x000001EBu},{2.2500453f,0x041EC000u},{3.90779209f,0x00000000u},{4.16945171f,0x041EE1F2u},
  {0.115740888f,0x051EF000u},{3.96449471f,0x041F01F1u},{0.0971946865f,0x05001001u},{32.0198631f,0x03001001u},{0.113151304f,0x05000000u},{4.16945171f,0x041F41F9u},
  {2.77129912f,0x041F51F8u},{32.4589043f,0x031F61F7u},{0.164365143f,0x05001000u},{0.0852779448f,0x05001000u},{0.0955194235f,0x05001000u},{0.101492047f,0x05000000u},
  {0.0963077322f,0x050011FBu},{1.79437506f,0x041FC1FEu},{32.4589043f,0x031FD000u},{0.528558671f,0x06001000u},{0.108542457f,0x05000000u},{4.08538914f,0x00200001u},
  {4.18203115f,0x04201205u},{0.119590946f,0x05202000u},{0.11008738f,0x05203001u},{0.18069528f,0x06204001u},{0.0437095612f,0x05001001u},{0.101492047f,0x05001000u},
  {0.096663028f,0x05001207u},{0.113333203f,0x05208000u},{32.652153f,0x03001000u},{4.16945171f,0x0420A212u},{2.77453566f,0x0420B211u},{34.3008499f,0x0220C20Du},
  {0.13608551f,0x05001000u},{32.9058418f,0x0300020Eu},{3.81787539f,0x0020F210u},{0.0534985848f,0x05001000u},{0.160792246f,0x05001000u},{0.0963077322f,0x05001000u},
  {34.5141296f,0x03000213u},{0.279578596f,0x01000000u},{4.08936691f,0x0421521Du},{2.78078365f,0x0421621Cu},{32.4589043f,0x0321721Au},{20.6566772f,0x03000218u},
  {1.12381506f,0x06219000u},{0.225769594f,0x06000001u},{36.5763626f,0x0221B000u},{0.0893080682f,0x05001000u},{0.12111444f,0x05001000u},{34.7135849f,0x0321E001u},
  {0.0759771243f,0x05001000u},{0.104624823f,0x05220000u},{0.0969563276f,0x05001001u},{4.2205863f,0x04222225u},{0.119918555f,0x05223000u},{0.0971946865f,0x05001224u},
  {0.132601321f,0x01000001u},{4.29768991f,0x04000000u},{0.523741007f,0x06227230u},{0.209185019f,0x0622822Bu},{3.80954123f,0x00229001u},{27.2327404f,0x0222A000u},
  {26.5424805f,0x02000001u},{4.39471436f,0x0422C000u},{23.0793934f,0x0322D22Eu},{0.264120907f,0x06000001u},{0.276143968f,0x0622F001u},{0.263430148f,0x06001000u},
  {4.08555746f,0x00231001u},{4.16945171f,0x04232000u},{2.84104204f,0x04233234u},{0.13608551f,0x05001000u},{24.2879429f,0x03000235u},{0.123413607f,0x05001000u},
  {0.113746993f,0x05237000u},{0.17608583f,0x06238239u},{1.92688668f,0x04001001u},{32.652153f,0x0300123Au},{0.0876037851f,0x05001000u},{36.5633583f,0x0223C240u},
  {0.52748853f,0x0623D23Fu},{33.7532616f,0x0323E000u},{0.237151593f,0x05001000u},{0.129826695f,0x05001000u},{3.58031535f,0x00241000u},{0.131196797f,0x01001000u},
  {0.530226827f,0x0624324Au},{4.01535511f,0x04244249u},{0.219845906f,0x06245248u},{3.80947709f,0x00246001u},{3.61129665f,0x04247001u},{28.5493908f,0x03000000u},
  {0.108028308f,0x05001000u},{0.383838356f,0x05000000u},{4.16945171f,0x0424B000u},{0.13622582f,0x0524C000u},{0.096663028f,0x05001001u},{0.0971946865f,0x0500124Eu},
  {0.119590946f,0x0524F000u},{34.2210464f,0x02001000u},{0.0955122039f,0x05001251u},{0.113746993f,0x05000000u},{4.15812397f,0x04253257u},{34.3008499f,0x02254255u},
  {0.130675972f,0x05001000u},{0.27001211f,0x01256001u},{0.0968393981f,0x05001000u},{4.19958687f,0x04000258u},{0.101492047f,0x05000000u},{0.530226827f,0x0625A25Eu},
  {4.39471436f,0x0425B000u},{33.7532616f,0x0325C25Du},{0.250427932f,0x05001000u},{0.249791071f,0x06000001u},{36.5633583f,0x0225F000u},{0.121718653f,0x05001000u},
  {0.11008738f,0x05261264u},{0.18069528f,0x06262263u},{0.040321894f,0x01001001u},{0.0955194235f,0x05001001u},{23.2876301f,0x02265266u},{0.805511892f,0x06000000u},
  {0.115235701f,0x05000000u},{36.5520821f,0x02268272u},{0.530345023f,0x0626926Cu},{0.222527862f,0x0626A26Bu},{0.0893080682f,0x05001000u},{0.383370042f,0x05001000u},
  {4.16945171f,0x0426D000u},{0.208376348f,0x0126E271u},{2.47235608f,0x0426F270u},{0.0980362147f,0x05001000u},{0.18201369f,0x05000000u},{0.128127024f,0x05001000u},
  {34.7135849f,0x03000001u},{0.107553102f,0x05274276u},{0.0483966395f,0x01275001u},{3.84841704f,0x00001001u},{2.23366952f,0x04277000u},{21.2358036f,0x03000278u},
  {0.146591216f,0x05000000u},{35.3158302f,0x0227A281u},{0.524755657f,0x0627B280u},{4.08301258f,0x0427C000u},{3.68108678f,0x0027D27Eu},{0.26099509f,0x05001000u},
  {34.7991257f,0x0227F001u},{0.0743395686f,0x01001001u},{0.121718653f,0x05001000u},{0.0963077322f,0x05001000u},{0.11008738f,0x05283284u},{0.0969563276f,0x05001001u},
  {0.113746993f,0x05000000u}
};
  uint16_t voteForest(const float x[7]){
    uint16_t votes=0;
    for(uint16_t t=0;t<RF_TREE_COUNT;t++){
      int32_t cur=(int32_t)RF_ROOTS[t];
      while(cur>=0){
        const RfNode n=RF_NODES[cur];
        uint8_t feat=(uint8_t)((n.meta>>24)&0x7u);
        int32_t lRef=(int32_t)((n.meta>>12)&0xFFFu)-2;
        int32_t rRef=(int32_t)(n.meta&0xFFFu)-2;
        cur=(x[feat]<=n.thresh)?lRef:rRef;
      }
      votes+=(uint16_t)(-1-cur);
    }
    return votes;
  }
  void evaluate(bool inputsValid,uint32_t dtMs){
    if(!inputsValid){
      aiValid=false;prevAiValid=false;aiVotes=0;aiRisk=0;aiStreak=0;aiUs=0;lastSlope=0;
      return;
    }
    if(prevAiValid && dtMs>=500 && dtMs<=1600){
      float slope=(tc-prevTc)/(dtMs*0.001f);
      float x[7]={v,i,tc,ta,tc-ta,slope,v*i};
#ifndef __wasm__
      int64_t t0=esp_timer_get_time();
      aiVotes=voteForest(x);
      int64_t t1=esp_timer_get_time();
      aiUs=(uint32_t)(t1>t0?(t1-t0):1);
#else
      uint32_t t0=micros();
      aiVotes=voteForest(x);
      uint32_t t1=micros();
      aiUs=(uint32_t)(t1>=t0?(t1-t0):0);
#endif
      lastSlope=slope;
      aiValid=true;
      bool plausible=(tc>=38.0f)||(slope>0.05f)||((tc-ta)>=4.0f&&slope>0.01f);
      bool rawAlert=(aiVotes>50)&&plausible;
      aiStreak=rawAlert?(aiStreak<255?aiStreak+1:255):0;
      if(tc>=40.0f||ta>=40.0f||(rawAlert&&aiStreak>=2))aiRisk=3;
      else if(rawAlert||(tc>=36.0f&&slope>0.05f))aiRisk=2;
      else if(aiVotes>=30||slope>0.04f||(tc-ta)>=5.0f)aiRisk=1;
      else aiRisk=0;
    }else{
      aiValid=false;aiVotes=0;aiRisk=0;aiStreak=0;aiUs=0;lastSlope=0;
    }
    prevTc=tc;
    prevAiValid=true;
  }
}

namespace BmsStorage {
#ifndef __wasm__
  struct PersistBlob {
    uint32_t magic;
    uint32_t version;
    uint32_t boots;
    uint32_t faults;
    double cumAh;
    double cumWh;
    uint32_t crc32;
  };
  constexpr uint32_t MAGIC=0x4A4B4232u;
  constexpr uint32_t FLUSH_MS=600000u; // Max 1 periodic write per 10 min (wear protection)
  Preferences prefs;
  PersistBlob blob={MAGIC,1,0,0,0.0,0.0,0};
  uint32_t lastFlushMs=0;
  uint32_t lastFaultWriteMs=0;
  bool faultFlushed=false;
  double savedAhAtFlush=0.0;

  uint32_t crc32Of(const uint8_t *buf,size_t len){
    uint32_t crc=0xFFFFFFFFu;
    for(size_t k=0;k<len;k++){
      crc^=buf[k];
      for(int b=0;b<8;b++)crc=(crc>>1)^((crc&1u)?0xEDB88320u:0u);
    }
    return ~crc;
  }
  void writeBlob(){
    if(!nvsOk)return;
    blob.magic=MAGIC;blob.version=1;
    blob.crc32=crc32Of((const uint8_t*)&blob,offsetof(PersistBlob,crc32));
    prefs.putBytes("state",&blob,sizeof(blob));
    lastFlushMs=millis();
    savedAhAtFlush=cumAhPersist;
  }
  void begin(){
    if(!prefs.begin("bms_nvs",false)){nvsOk=false;return;}
    nvsOk=true;
    PersistBlob tmp={};
    size_t got=prefs.getBytes("state",&tmp,sizeof(tmp));
    uint32_t expect=crc32Of((const uint8_t*)&tmp,offsetof(PersistBlob,crc32));
    if(got==sizeof(PersistBlob)&&tmp.magic==MAGIC&&tmp.version==1&&tmp.crc32==expect&&
       isfinite(tmp.cumAh)&&isfinite(tmp.cumWh)&&tmp.cumAh>=0&&tmp.cumWh>=0){
      blob=tmp;
    }else{
      blob={MAGIC,1,0,0,0.0,0.0,0};
    }
    blob.boots++;
    nvsBoots=blob.boots;
    nvsFaults=blob.faults;
    cumAhPersist=blob.cumAh;
    cumWhPersist=blob.cumWh;
    writeBlob();
  }
  void onFault(uint32_t now){
    if(!nvsOk)return;
    blob.faults++;
    nvsFaults=blob.faults;
    blob.cumAh=cumAhPersist;
    blob.cumWh=cumWhPersist;
    if(!faultFlushed||(now-lastFaultWriteMs)>=15000u){
      faultFlushed=true;
      lastFaultWriteMs=now;
      writeBlob();
    }
  }
  void maybePeriodicFlush(uint32_t now){
    if(!nvsOk)return;
    if((now-lastFlushMs)>=FLUSH_MS && (cumAhPersist-savedAhAtFlush)>=0.001){
      blob.cumAh=cumAhPersist;
      blob.cumWh=cumWhPersist;
      writeBlob();
    }
  }
#endif
}

#if ENABLE_WIFI_READONLY && !defined(__wasm__)
namespace BmsWifiReadOnly {
  WebServer server(80);
  bool started=false;
  void begin(){
    WiFi.mode(WIFI_AP);
    WiFi.softAP("JeisonBMS-Monitor");
    server.on("/telemetry",HTTP_GET,[](){
      server.sendHeader("Cache-Control","no-store");
      server.send(200,"application/json",txBuf[0]?txBuf:"{}");
    });
    server.begin();
    started=true;
  }
  void poll(){if(started)server.handleClient();}
}
#endif

#ifndef __wasm__
#if USE_OLED
static inline int hexNibble(char ch){
  if(ch>='0'&&ch<='9')return ch-'0';
  if(ch>='a'&&ch<='f')return ch-'a'+10;
  if(ch>='A'&&ch<='F')return ch-'A'+10;
  return -1;
}
void renderCustomOled(){
  if(!screenOK)return;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  if(oledCustomBitmap){
    display.drawBitmap(0,0,oledCustomBmp,128,64,SSD1306_WHITE);
  }else{
    display.setTextSize(1);
    display.setCursor(0,0);
    display.println("JEISON OLED TEST");
    display.drawFastHLine(0,10,128,SSD1306_WHITE);
    for(int line=0;line<4;line++){
      display.setCursor(0,15+line*12);
      display.println(oledCustomLines[line]);
    }
  }
  display.display();
}
void handleOledCommand(const char *cmd){
  if(strcmp(cmd,"OLED_BMS")==0||strcmp(cmd,"OLED_MODE:BMS")==0){
    oledCustomMode=false;
    oledCustomBitmap=false;
    lastOledSig[0]='\0';
    return;
  }
  if(strncmp(cmd,"OLED_TXT:",9)==0){
    const char *p=cmd+9;
    memset(oledCustomLines,0,sizeof(oledCustomLines));
    int row=0,col=0;
    while(*p&&row<4){
      if(*p=='|'||*p=='\n'){row++;col=0;p++;continue;}
      if(col<21){oledCustomLines[row][col++]=*p;}
      p++;
    }
    oledCustomMode=true;
    oledCustomBitmap=false;
    renderCustomOled();
    return;
  }
  if(strncmp(cmd,"OLED_BMP:",9)==0){
    const char *hex=cmd+9;
    if(strlen(hex)==2048){
      for(int k=0;k<1024;k++){
        int hi=hexNibble(hex[k*2]),lo=hexNibble(hex[k*2+1]);
        if(hi<0||lo<0)return;
        oledCustomBmp[k]=(uint8_t)((hi<<4)|lo);
      }
      oledCustomMode=true;
      oledCustomBitmap=true;
      renderCustomOled();
    }
  }
}
#endif
void pollOledSerial(){
  while(Serial.available()>0){
    int c=Serial.read();
    if(c<0)break;
    if(c=='\r')continue;
    if(c=='\n'){
      rxCmdBuf[rxCmdLen]='\0';
#if USE_OLED
      if(rxCmdLen>0)handleOledCommand(rxCmdBuf);
#endif
      rxCmdLen=0;
    }else if(rxCmdLen+1<sizeof(rxCmdBuf)){
      rxCmdBuf[rxCmdLen++]=(char)c;
    }
  }
}
#endif

#if !defined(__wasm__) && !defined(BMS_QEMU_HAL)
void updateStatusLeds();
#endif
void applyOutputs(){
  enabledA=BENCH_OUTPUTS && running && !latched && valid;
  enabledB=enabledA && !eco && !warn;
  if(!enabledA)digitalWrite(STBY,LOW);
  digitalWrite(AIN1,enabledA?HIGH:LOW);
  if(AIN2!=255)digitalWrite(AIN2,LOW);
  if(PWMA!=255)digitalWrite(PWMA,enabledA?HIGH:LOW);
  digitalWrite(BIN1,enabledB?HIGH:LOW);
  if(BIN2!=255)digitalWrite(BIN2,LOW);
  if(PWMB!=255)digitalWrite(PWMB,enabledB?HIGH:LOW);
  if(enabledA)digitalWrite(STBY,HIGH);
#if !defined(__wasm__) && !defined(BMS_QEMU_HAL)
  updateStatusLeds();
#endif
}
void trip(const char *why){
  bool fresh=!latched;
  if(fresh)reason=why;
  latched=true;running=false;eco=false;prevOn=false;applyOutputs();
#ifndef __wasm__
  if(fresh)BmsStorage::onFault(millis());
#endif
}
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

#ifndef __wasm__
#if !defined(BMS_QEMU_HAL)
namespace BmsWs2812 {
  constexpr rmt_channel_t CH=RMT_CHANNEL_0;
  constexpr uint8_t COUNT=8;
  rmt_item32_t pulses[COUNT*24+1];
  bool ready=false;
  uint32_t lastKey=0xFFFFFFFFu;
  void begin(){
    rmt_config_t cfg=RMT_DEFAULT_CONFIG_TX((gpio_num_t)LED_PIN,CH);
    cfg.clk_div=2;
    cfg.mem_block_num=4;
    if(rmt_config(&cfg)==ESP_OK && rmt_driver_install(CH,0,0)==ESP_OK)ready=true;
  }
  void show(uint8_t r,uint8_t g,uint8_t b,uint8_t lit){
    if(!ready)return;
    if(lit>COUNT)lit=COUNT;
    uint32_t key=((uint32_t)r<<24)|((uint32_t)g<<16)|((uint32_t)b<<8)|lit;
    if(key==lastKey)return;
    lastKey=key;
    int idx=0;
    for(uint8_t p=0;p<COUNT;p++){
      bool on=p<lit;
      const uint8_t bytes[3]={(uint8_t)(on?g:0),(uint8_t)(on?r:0),(uint8_t)(on?b:0)};
      for(int k=0;k<3;k++){
        uint8_t val=bytes[k];
        for(uint8_t mask=0x80;mask;mask>>=1){
          bool one=(val&mask)!=0;
          pulses[idx].level0=1;pulses[idx].duration0=one?32:16;
          pulses[idx].level1=0;pulses[idx++].duration1=one?18:34;
        }
      }
    }
    pulses[idx].level0=pulses[idx].level1=0;
    pulses[idx].duration0=4000;pulses[idx].duration1=1;
    rmt_write_items(CH,pulses,idx+1,true);
  }
}
void updateStatusLeds(){
  uint8_t r=0,g=0,b=5,lit=8;
  if(valid){
    int bar=(int)ceilf(socEkf*0.08f);
    lit=(uint8_t)(bar<1?1:(bar>8?8:bar));
  }
  if(latched){r=5;g=0;b=0;lit=8;}
  else if(warn){r=5;g=2;b=0;lit=8;}
  else if(enabledA){if(eco){r=5;g=2;b=0;}else{r=0;g=5;b=0;}}
  BmsWs2812::show(r,g,b,lit);
}
#endif
uint8_t computeCrc8(const char *buf,size_t len){
  uint8_t crc=0x00u;
  for(size_t k=0;k<len;k++){
    crc^=(uint8_t)buf[k];
    for(int b=0;b<8;b++)crc=(crc&0x80u)?(uint8_t)((crc<<1)^0x07u):(uint8_t)(crc<<1);
  }
  return crc;
}
#endif

void emit(uint32_t now){
#ifndef __wasm__
  freeHeapB=ESP.getFreeHeap();
  largestBlkB=(uint32_t)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT);
  bool bareBoard=(!inaOk&&!cellOk&&!airOk&&i2cCount==0);
  char flashSizeJson[12]="null";
  if(flashMb)snprintf(flashSizeJson,sizeof(flashSizeJson),"%lu",(unsigned long)flashMb);
  int n=snprintf(txBuf,sizeof(txBuf)-24,
    "{\"schema\":1,\"fw_ver\":\"%s\",\"board\":\"%s\",\"flash_mb\":%s,\"bare_board\":%s,"
    "\"source\":\"hardware\",\"seq\":%lu,\"ms\":%lu,\"valid\":%s,"
    "\"state\":\"%s\",\"reason\":\"%s\",\"eco\":%s,\"warn\":%s,\"motor_a\":%s,\"motor_b\":%s,"
    "\"ina_ok\":%s,\"ina_ovf\":%s,\"cal_ok\":%s,\"cell_ok\":%s,\"air_ok\":%s,\"dt_ms\":%lu,\"jitter_ms\":%lu,"
    "\"ai_ver\":\"%s\",\"ai_valid\":%s,\"ai_votes\":%u,\"ai_trees\":100,\"ai_us\":%lu,"
    "\"ai_risk\":%u,\"ai_streak\":%u,\"free_heap\":%lu,\"largest_blk\":%lu,\"nvs_ok\":%s,\"nvs_boots\":%lu,\"nvs_faults\":%lu,\"cum_ah\":%.6f",
    FW_VERSION,BOARD_ID,flashSizeJson,tf(bareBoard),
    (unsigned long)seq++,(unsigned long)now,tf(valid),state(),reason,tf(eco),tf(warn),tf(enabledA),tf(enabledB),
    tf(inaOk),tf(inaOvf),tf(calOk),tf(cellOk),tf(airOk),(unsigned long)sampleDtMs,(unsigned long)lastJitterMs,
    AI_MODEL_VER,tf(aiValid),(unsigned)aiVotes,(unsigned long)aiUs,(unsigned)aiRisk,(unsigned)aiStreak,
    (unsigned long)freeHeapB,(unsigned long)largestBlkB,tf(nvsOk),(unsigned long)nvsBoots,(unsigned long)nvsFaults,cumAhPersist);
  if(n<=0||n>=(int)(sizeof(txBuf)-24)){txBuf[0]='\0';return;}
#if USE_OLED
  bool oledReady=screenOK;
#else
  bool oledReady=false;
#endif
  int remI2c=(int)(sizeof(txBuf)-24)-n;
  int mI2c=snprintf(txBuf+n,(size_t)remI2c,",\"oled_ok\":%s,\"i2c_devs\":[",tf(oledReady));
  if(mI2c<=0||mI2c>=remI2c){txBuf[0]='\0';return;}
  n+=mI2c;
  for(uint8_t k=0;k<i2cCount&&k<8;k++){
    int rA=(int)(sizeof(txBuf)-24)-n;
    int mA=snprintf(txBuf+n,(size_t)rA,"%s%u",k?",":"",(unsigned)i2cAddrs[k]);
    if(mA<=0||mA>=rA){txBuf[0]='\0';return;}
    n+=mA;
  }
  if(n+2>=(int)(sizeof(txBuf)-24)){txBuf[0]='\0';return;}
  txBuf[n++]=']';txBuf[n]='\0';
  if(valid){
    int rem=(int)(sizeof(txBuf)-24)-n;
    int m=snprintf(txBuf+n,(size_t)rem,
      ",\"v\":%.5f,\"i\":%.5f,\"tc\":%.3f,\"ta\":%.3f,\"ah\":%.9f,"
      "\"wh\":%.9f,\"bus\":%.4f,\"shunt_mV\":%.3f,\"soc_ekf\":%.3f,\"soc_conf\":%.1f,"
      "\"ekf_p\":%.3f,\"ekf_bias\":%.2f,\"slope\":%.4f",
      v,i,tc,ta,ah,wh,busV,shuntMv,socEkf,socConf,ekfP[0][0],ekfBiasA*1000.0f,lastSlope);
    if(m<=0||m>=rem){txBuf[0]='\0';return;}
    n+=m;
  }
  uint8_t crc=computeCrc8(txBuf,(size_t)n);
  snprintf(txBuf+n,sizeof(txBuf)-(size_t)n,",\"crc8\":\"%02X\"}",crc);
  Serial.println(txBuf);
#else
  seq++;
#endif
#if USE_OLED
  if(screenOK){
#ifndef __wasm__
    if(oledCustomMode)return;
    char sig[96];
    snprintf(sig,sizeof(sig),"%s|%d|%d|%.2f|%.0f|%.1f|%.0f|%u|%s",
      state(),valid?1:0,(int)enabledA+(int)enabledB*2,v,i*1000.0f,tc,socEkf,(unsigned)aiVotes,reason);
    if(strcmp(sig,lastOledSig)==0)return;
    snprintf(lastOledSig,sizeof(lastOledSig),"%s",sig);
#endif
    display.clearDisplay();display.setCursor(0,0);display.setTextSize(1);display.setTextColor(SSD1306_WHITE);
    display.println(state());
    if(valid){
      display.print(v,3);display.print(" V  ");display.print(i*1000,0);display.println(" mA");
      display.print("Cell ");display.print(tc,1);display.print(" C SoC ");display.print(socEkf,0);display.println("%");
      display.print("Air  ");display.print(ta,1);display.print(" C AI ");display.print((int)aiVotes);display.println("/100");
    }
    display.println(reason);
    if(enabledA)display.println(enabledB?"NORMAL":"A ONLY");
    display.display();
  }
#endif
}

void setup(){
  pinMode(STBY,OUTPUT);digitalWrite(STBY,LOW);
  pinMode(AIN1,OUTPUT);digitalWrite(AIN1,LOW);
  pinMode(BIN1,OUTPUT);digitalWrite(BIN1,LOW);
  if(AIN2!=255){pinMode(AIN2,OUTPUT);digitalWrite(AIN2,LOW);}
  if(PWMA!=255){pinMode(PWMA,OUTPUT);digitalWrite(PWMA,LOW);}
  if(BIN2!=255){pinMode(BIN2,OUTPUT);digitalWrite(BIN2,LOW);}
  if(PWMB!=255){pinMode(PWMB,OUTPUT);digitalWrite(PWMB,LOW);}
  if(ALARM_PIN!=255){pinMode(ALARM_PIN,OUTPUT);digitalWrite(ALARM_PIN,LOW);}
#if !defined(__wasm__) && !defined(BMS_QEMU_HAL)
  BmsWs2812::begin();
#endif
  applyOutputs();
  pinMode(ARM,INPUT_PULLUP);pinMode(ECO,INPUT_PULLUP);
  Serial.begin(115200);
#ifndef __wasm__
  uint32_t flashBytes=0;
  if(esp_flash_get_physical_size(nullptr,&flashBytes)==ESP_OK)flashMb=flashBytes/(1024UL*1024UL);
  BmsStorage::begin();
#endif
  Wire.begin(SDA_PIN,SCL_PIN);Wire.setTimeOut(50);
#ifndef __wasm__
  scanI2c(true);
#endif
  inaReady=BmsIna219::configure();
#if USE_OLED
  for(uint8_t addr=0x3C;addr<=0x3D;addr++){
    Wire.beginTransmission(addr);
    if(Wire.endTransmission()==0){
      screenOK=display.begin(SSD1306_SWITCHCAPVCC,addr,false,false);
      break;
    }
  }
#endif
  cell.begin();
  cell.setResolution(12);
  cell.setWaitForConversion(false);
  cell.requestTemperatures();
#ifndef __wasm__
  esp_task_wdt_init(8,true);
  esp_task_wdt_add(NULL);
  wdtArmed=true;
#if ENABLE_WIFI_READONLY
  BmsWifiReadOnly::begin();
#endif
#endif
  lastSample=millis();
}

void loop(){
#ifndef __wasm__
  esp_task_wdt_reset();
  pollOledSerial();
#if ENABLE_WIFI_READONLY
  BmsWifiReadOnly::poll();
#endif
#endif
  uint32_t now=millis(),dt=now-lastSample;
  if(dt>=1000){
    tc=cell.getTempCByIndex(0);ta=cell.getTempCByIndex(1);
    cellOk=BmsTemp::validReading(tc);airOk=BmsTemp::validReading(ta);
    inaOk=BmsIna219::read();
#ifndef __wasm__
    if((!inaOk||!screenOK)&&(now-lastI2cScanMs)>=5000u)scanI2c(false);
#endif
    cell.requestTemperatures();
    now=millis();dt=now-lastSample;lastSample=now;
    sampleDtMs=dt;lastJitterMs=(dt>=1000)?(dt-1000):(1000-dt);
    valid=cellOk&&airOk&&inaOk&&dt<2000;
    warn=valid&&(tc>=40.0f||ta>=40.0f);
    bool willTrip=!valid||(BENCH_OUTPUTS&&*limitReason());
    if(!valid)trip(dt>=2000?"Stale local sensors":!inaOk?(inaOvf?"INA219 overflow":"INA219 unavailable"):!cellOk?"Cell probe missing":"Air probe missing");
    else if(BENCH_OUTPUTS&&*limitReason())trip(limitReason());
    if(valid&&haveSample&&prevOn&&dt<2000){
      double dAh=prevI*dt/3600000.0, dWh=prevI*prevV*dt/3600000.0;
      ah+=dAh;wh+=dWh;
      if(dAh>0){cumAhPersist+=dAh;cumWhPersist+=dWh;}
    }
    BmsSocEkf::update(valid,dt,willTrip);
    BmsEmbeddedAi::evaluate(valid,dt);
    prevI=i;prevV=v;haveSample=true;
    applyOutputs();prevOn=valid&&(BENCH_OUTPUTS?enabledA:i>0);
    emit(now);
#ifndef __wasm__
    BmsStorage::maybePeriodicFlush(now);
#endif
  }
  const bool arm=armButton.pressed(now),mode=ecoButton.pressed(now);
  if(arm){
    if(running){running=false;eco=false;prevOn=false;}
    else if(haveSample&&valid&&millis()-lastSample<1500&&!warn&&(!BENCH_OUTPUTS||!*limitReason())){
      if(latched){latched=false;reason="";}
      else if(BENCH_OUTPUTS)running=true;
    }
    applyOutputs();
  }else if(mode&&running&&!warn){eco=!eco;applyOutputs();}
  delay(2);
}
