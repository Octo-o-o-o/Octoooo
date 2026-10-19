"""Public clear-sky standby and local layout editor. No gateway/identity reads."""
from __future__ import annotations
import argparse
from copy import deepcopy
from datetime import datetime
import json
import math
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

STOPS = [(0,'101c30','d6d2c4','070f1b'),(270,'203659','e4dbcf','102039'),
 (360,'c68769','252e39','6a5858'),(480,'83b9d0','303c42','426b81'),
 (720,'74b2d2','334249','396b87'),(900,'a2bbc5','3b4141','526f7b'),
 (1050,'c77e58','322e38','664b55'),(1140,'243e68','f2e2cf','101e37'),
 (1290,'132944','e6dac7','081629'),(1440,'101c30','d6d2c4','070f1b')]
DEFAULT = {'version':1,'celestial':True,'components':[
 {'type':'clock','x':70,'y':160,'w':326,'h':95},
 {'type':'date','x':90,'y':275,'w':286,'h':45}]}

def rgb(value): return tuple(int(value[i:i+2],16) for i in (0,2,4))
def mix(a,b,t): return tuple(round(x*(1-t)+y*t) for x,y in zip(a,b))
def luma(c):
    v=[x/255/12.92 if x/255<=.04045 else ((x/255+.055)/1.055)**2.4 for x in c]
    return sum(x*y for x,y in zip(v,(.2126,.7152,.0722)))
def palette(minute):
    minute%=1440
    for a,b in zip(STOPS,STOPS[1:]):
        if a[0]<=minute<b[0]:
            t=(minute-a[0])/(b[0]-a[0]);sky,ink,earth=[mix(rgb(a[i]),rgb(b[i]),t) for i in (1,2,3)]
            x,y=luma(sky),luma(ink)
            if (max(x,y)+.05)/(min(x,y)+.05)<4.5: ink=(0,0,0) if x>.179 else (255,255,255)
            return sky,ink,earth

def validate(value):
    if not isinstance(value,dict) or value.get('version')!=1 or type(value.get('celestial')) is not bool: raise ValueError('Invalid layout')
    items=value.get('components')
    if not isinstance(items,list) or len(items)>2: raise ValueError('At most two public components')
    seen=set()
    for item in items:
        if not isinstance(item,dict) or item.get('type') not in ('clock','date') or item['type'] in seen: raise ValueError('Invalid component')
        seen.add(item['type'])
        if any(type(item.get(k)) is not int for k in ('x','y','w','h')): raise ValueError('Invalid geometry')
        x,y,w,h=(item[k] for k in ('x','y','w','h'))
        if w<140 or h<32 or w>350 or h>120: raise ValueError('Invalid size')
        if any((px-233)**2+(py-233)**2>213**2 for px in (x,x+w) for py in (y,y+h)): raise ValueError('Outside safe circle')
    for a,b in zip(items,items[1:]):
        if a['x']<b['x']+b['w'] and b['x']<a['x']+a['w'] and a['y']<b['y']+b['h'] and b['y']<a['y']+a['h']: raise ValueError('Components overlap')
    return deepcopy(value)

def load(path):
    try:
        if path.stat().st_size>4096: raise ValueError('Oversized layout')
        return validate(json.loads(path.read_text(encoding='utf8')))
    except (OSError,ValueError,TypeError): return deepcopy(DEFAULT)

def save(path,value):
    value=validate(value);temp=path.with_suffix(path.suffix+'.tmp')
    temp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf8');os.replace(temp,path)

def render(font_path,value=None,now=None):
    value=validate(value or DEFAULT);now=now or datetime.now();m=now.hour*60+now.minute
    sky,ink,earth=palette(m);im=Image.new('RGB',(466,466),sky);d=ImageDraw.Draw(im)
    if value['celestial']:
        sun=360<=m<1080;t=((m-360) if sun else (m+360)%1440)/720
        x=.08+.84*t;y=.76+.16*((x-.5)/.5)**2-math.sin(math.pi*t)*.52
        cx,cy=x*466,y*466+11;r=30
        d.ellipse((cx-r,cy-r,cx+r,cy+r),fill='#ffe1aa' if sun else '#d9e1e9')
        if not sun: d.ellipse((cx+5,cy-14,cx+17,cy-2),fill='#c4cfdc')
    horizon=[(x,round((.76+.16*((x/466-.5)/.5)**2)*466)) for x in range(467)]
    d.polygon(horizon+[(466,466),(0,466)],fill=earth)
    for item in value['components']:
        text=now.strftime('%H:%M' if item['type']=='clock' else '%m / %d  %a')
        size=min(item['h']-4,90 if item['type']=='clock' else 24)
        font=ImageFont.truetype(str(font_path),size)
        while d.textbbox((0,0),text,font=font)[2]>item['w']-8 and size>12:
            size-=1;font=ImageFont.truetype(str(font_path),size)
        d.text((item['x']+item['w']/2,item['y']+item['h']/2),text,font=font,fill=ink,anchor='mm')
    return im

def editor(path,font):
    import tkinter as tk
    from tkinter import messagebox
    from PIL import ImageTk
    app=tk.Tk();app.title('Anyvia · 微雪圆屏布局');value=load(path);selected=0;start=None
    canvas=tk.Canvas(app,width=466,height=466);canvas.pack();status=tk.StringVar(value='拖动组件；保存后圆屏自动更新。')
    def draw():
        canvas.photo=ImageTk.PhotoImage(render(font,value));canvas.delete('all');canvas.create_image(0,0,image=canvas.photo,anchor='nw')
        for i,c in enumerate(value['components']):canvas.create_rectangle(c['x'],c['y'],c['x']+c['w'],c['y']+c['h'],outline='#ab7454' if i==selected else '#80909b',width=2)
    def press(e):
        nonlocal selected,start
        start=None
        for i,c in enumerate(value['components']):
            if c['x']<=e.x<=c['x']+c['w'] and c['y']<=e.y<=c['y']+c['h']: selected=i;start=(e.x,e.y,c['x'],c['y']);break
        draw()
    def move(e):
        if start is None:return
        candidate=deepcopy(value);c=candidate['components'][selected];c['x']=start[2]+e.x-start[0];c['y']=start[3]+e.y-start[1]
        try:validate(candidate)
        except ValueError:return
        value.update(candidate);draw()
    def resize(delta):
        if not value['components']:return
        candidate=deepcopy(value);c=candidate['components'][selected];c['w']+=delta*2;c['h']+=delta
        try:validate(candidate)
        except ValueError as error:status.set(str(error));return
        value.update(candidate);draw()
    def toggle(kind):
        nonlocal selected
        candidate=deepcopy(value);items=candidate['components']
        if any(c['type']==kind for c in items):candidate['components']=[c for c in items if c['type']!=kind]
        else:items.append(deepcopy(next(c for c in DEFAULT['components'] if c['type']==kind)))
        try:validate(candidate)
        except ValueError:status.set('默认位置与现有组件重叠，请先移开。');return
        value.update(candidate);selected=0;draw()
    def celestial():value['celestial']=not value['celestial'];draw()
    def commit():
        try:save(path,value);status.set('已保存，圆屏将在下一帧更新。')
        except (OSError,ValueError) as error:messagebox.showerror('保存失败',str(error))
    canvas.bind('<Button-1>',press);canvas.bind('<B1-Motion>',move)
    row=tk.Frame(app);row.pack()
    for label,callback in [('时间',lambda:toggle('clock')),('日期',lambda:toggle('date')),('−',lambda:resize(-8)),('+',lambda:resize(8)),('日月',celestial),('保存',commit)]:tk.Button(row,text=label,command=callback).pack(side='left')
    tk.Label(app,textvariable=status).pack();draw();app.mainloop()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--layout',type=Path,required=True);p.add_argument('--font',type=Path,required=True)
    args=p.parse_args();editor(args.layout,args.font)
