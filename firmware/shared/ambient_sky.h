#pragma once
#include <math.h>
#include <stdint.h>
/* Local civil time, decorative orbit (not an astronomical ephemeris). */
typedef struct { int minute; uint32_t sky, ink, earth; } ambient_stop;
static const ambient_stop ambient_stops[] = {
 {0,0x101c30,0xd6d2c4,0x070f1b},{270,0x203659,0xe4dbcf,0x102039},
 {360,0xc68769,0x252e39,0x6a5858},{480,0x83b9d0,0x303c42,0x426b81},
 {720,0x74b2d2,0x334249,0x396b87},{900,0xa2bbc5,0x3b4141,0x526f7b},
 {1050,0xc77e58,0x322e38,0x664b55},{1140,0x243e68,0xf2e2cf,0x101e37},
 {1290,0x132944,0xe6dac7,0x081629},{1440,0x101c30,0xd6d2c4,0x070f1b}
};
static inline uint32_t ambient_mix(uint32_t a,uint32_t b,float t) {
 uint32_t c=0; for(int s=0;s<=16;s+=8) c|=(uint32_t)lroundf(((a>>s)&255)*(1-t)+((b>>s)&255)*t)<<s; return c;
}
static inline float ambient_luma(uint32_t c) {
 float v[3]; for(int i=0;i<3;i++){float x=((c>>(16-i*8))&255)/255.f;v[i]=x<=.04045f?x/12.92f:powf((x+.055f)/1.055f,2.4f);}return .2126f*v[0]+.7152f*v[1]+.0722f*v[2];
}
static inline ambient_stop ambient_palette(int m) {
 m=((m%1440)+1440)%1440; int i=0;while(i<8&&m>=ambient_stops[i+1].minute)i++;
 ambient_stop a=ambient_stops[i],b=ambient_stops[i+1];float t=(m-a.minute)/(float)(b.minute-a.minute);
 ambient_stop p={m,ambient_mix(a.sky,b.sky,t),ambient_mix(a.ink,b.ink,t),ambient_mix(a.earth,b.earth,t)};
 float x=ambient_luma(p.sky),y=ambient_luma(p.ink);if((fmaxf(x,y)+.05f)/(fminf(x,y)+.05f)<4.5f)p.ink=x>.179f?0:0xffffff;return p;
}
static inline void ambient_orbit(int m,float *x,float *y,int *sun) {
 *sun=m>=360&&m<1080;float t=(*sun?m-360:(m+360)%1440)/720.f;
 *x=.08f+.84f*t;float q=(*x-.5f)/.5f;*y=.76f+.16f*q*q-sinf(t*3.14159265f)*.52f;
}
