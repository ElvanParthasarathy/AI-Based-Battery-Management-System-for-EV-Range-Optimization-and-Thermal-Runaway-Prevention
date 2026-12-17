// Small Arduino interface for the stock BMS sketch. No browser or USB imports.
using uint32_t=unsigned int;
using int32_t=int;
using uint64_t=unsigned long long;
using uint16_t=unsigned short;
using int16_t=short;
using uint8_t=unsigned char;
constexpr int INPUT_PULLUP=2, OUTPUT=1, LOW=0, HIGH=1, SSD1306_WHITE=1, SSD1306_SWITCHCAPVCC=2;
#define isfinite __builtin_isfinite
#define fabsf __builtin_fabsf
#define sqrtf __builtin_sqrtf
bool virtualDrives=false;
uint32_t clockMs=0,buttons=0,pins=0,devices=0;
float probes[2];
uint16_t registers[6]={0x3EEFu,0,0x0002u,0,0,0x1000u};
uint32_t millis(){return clockMs;}
uint32_t micros(){return clockMs*1000u;}
void delay(int){}
void delayMicroseconds(int){}
void pinMode(int,int){}
bool digitalRead(unsigned pin){return !(buttons & (pin==32?1:2));}
void digitalWrite(unsigned pin,int value){
    if(value)pins|=(1u<<pin);else pins&=~(1u<<pin);
}
struct OneWire{unsigned pin;constexpr OneWire(unsigned n):pin(n){}};
struct DallasTemperature{
    OneWire *wire;
    constexpr DallasTemperature(OneWire *w):wire(w){}
    void begin(){}
    void setResolution(int){}
    void setWaitForConversion(bool){}
    void requestTemperatures(){}
    float getTempCByIndex(unsigned idx){return probes[wire->pin==14?(idx==0?0:1):1];}
};
struct VirtualWire{
    uint8_t addr=0,reg=0,count=0,wbuf[2]={0,0};
    void begin(int,int){}
    void end(){}
    void setTimeOut(int){}
    void beginTransmission(uint8_t a){addr=a;count=0;}
    void write(uint8_t b){
        if(count==0)reg=b;
        else if(count<=2)wbuf[count-1]=b;
        count++;
    }
    int endTransmission(bool=true){
        bool ok=(addr==0x40?(devices&1):(addr==0x3c||addr==0x3d)?(devices&2):0)!=0;
        if(ok && addr==0x40 && count>=3 && reg<6){
            registers[reg]=(uint16_t)(((uint16_t)wbuf[0]<<8)|wbuf[1]);
        }
        return ok?0:1;
    }
    int requestFrom(uint8_t a,uint8_t){
        addr=a;
        count=0;
        bool ok=(addr==0x40 && (devices&1) && reg<6);
        return ok?2:0;
    }
    int read(){
        if(reg>=6)return 0;
        return (registers[reg]>>(count++?0:8))&255;
    }
} Wire;
struct Adafruit_SSD1306{
    constexpr Adafruit_SSD1306(int,int,VirtualWire*,int){}
    void begin(int){}
    bool begin(int,int,bool,bool){return (devices&2)!=0;}
    void clearDisplay(){}
    void setCursor(int,int){}
    void setTextSize(int){}
    void setTextColor(int){}
    void display(){}
    template<typename... A>void print(A...){}
    template<typename... A>void printf(A...){}
    template<typename... A>void println(A...){}
} Serial(0,0,&Wire,0);
