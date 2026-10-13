#!/usr/bin/env python3
"""Generate the original 6-second music-box cue 'Blue Hour'; no sampled recording."""
import math, struct, wave
from pathlib import Path
rate, seconds = 16000, 6
samples = [0.0] * (rate * seconds)
# Original pentatonic melody with sparse bass; not a Sakamoto transcription.
notes = [(0.1,74),(0.75,81),(1.4,78),(2.05,76),(2.7,69),(3.35,74),(4.0,78),(4.65,74)]
notes += [(0.1,50),(2.7,57),(4.65,50)]
for start,note in notes:
    frequency = 440 * 2 ** ((note-69)/12)
    for j in range(min(int(2.6*rate),len(samples)-int(start*rate))):
        t = j/rate
        attack = min(1.0,t/.008)
        sound = math.sin(2*math.pi*frequency*t)*math.exp(-t/0.68)
        sound += .25*math.sin(2*math.pi*frequency*2.76*t)*math.exp(-t/.22)
        sound += .08*math.sin(2*math.pi*frequency*4.07*t)*math.exp(-t/.12)
        samples[int(start*rate)+j] += attack*sound*(.55 if note<60 else 1)
peak=max(abs(v) for v in samples)
values=[]
for i,value in enumerate(samples):
    t=i/rate
    fade=min(1.0,t/.15,(seconds-t)/1.2)
    values.append(round(value/peak*14000*max(0,fade)))
assert max(map(abs,values))<=14000 and len(values)==96000
pcm=struct.pack('<'+'h'*len(values),*values)
out=Path(__file__).resolve().parents[1]/'assets';out.mkdir(exist_ok=True)
(out/'wake_musicbox.pcm').write_bytes(pcm)
with wave.open(str(out/'wake_musicbox.wav'),'wb') as f:
    f.setparams((1,2,rate,len(values),'NONE','not compressed'));f.writeframes(pcm)
print(f'Original Blue Hour: {seconds}s, {len(pcm)} PCM bytes, peak {max(map(abs,values))}')
# Headerless IMA ADPCM, low nibble first, predictor/index start at zero.
import re
header=(out.parent/'main/octo_adpcm.h').read_text()
steps=[int(n) for n in re.search(r'steps\[89\] = \{(.*?)\}',header,re.S).group(1).replace('\n','').split(',')]
predictor=index=0;codes=[];decoded=[];adjust=[-1,-1,-1,-1,2,4,6,8]
for value in values:
    step=steps[index];diff=value-predictor;code=8 if diff<0 else 0;diff=abs(diff);delta=step//8
    for bit,threshold in [(4,step),(2,step//2),(1,step//4)]:
        if diff>=threshold: code|=bit;diff-=threshold;delta+=threshold
    predictor=max(-32768,min(32767,predictor+(-delta if code&8 else delta)))
    index=max(0,min(88,index+adjust[code&7]));codes.append(code);decoded.append(predictor)
packed=bytes(codes[i]|codes[i+1]<<4 for i in range(0,len(codes),2))
(out/'wake_musicbox.adpcm').write_bytes(packed)
with wave.open(str(out/'wake_musicbox-preview.wav'),'wb') as f:
    f.setparams((1,2,rate,len(decoded),'NONE','not compressed'));f.writeframes(struct.pack('<'+'h'*len(decoded),*decoded))
noise=sum((a-b)**2 for a,b in zip(values,decoded));signal=sum(a*a for a in values)
print(f'ADPCM: {len(packed)} bytes, reconstruction SNR {10*math.log10(signal/noise):.1f}dB')
