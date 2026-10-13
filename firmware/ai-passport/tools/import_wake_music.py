#!/usr/bin/env python3
"""Import a 45-second 16kHz mono PCM WAV as the Passport wake cue."""
import argparse, hashlib, math, struct, wave
from pathlib import Path
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('wav', type=Path)
args = parser.parse_args()
with wave.open(str(args.wav), 'rb') as source:
    assert (source.getnchannels(), source.getsampwidth(), source.getframerate(), source.getnframes(), source.getcomptype()) == (1, 2, 16000, 720000, 'NONE'), 'Expected 45-second 16kHz mono signed-16 PCM WAV'
    raw = source.readframes(source.getnframes())
values = list(struct.unpack('<720000h', raw))
peak = max(map(abs, values))
assert peak > 0, 'Silent input'
values = [round(value * 14000 / peak) for value in values]
rate = 16000
out = Path(__file__).resolve().parents[1] / 'assets'
pcm = struct.pack('<720000h', *values)
(out / 'wake_musicbox.pcm').write_bytes(pcm)
with wave.open(str(out / 'wake_musicbox.wav'), 'wb') as target:
    target.setparams((1, 2, rate, len(values), 'NONE', 'not compressed'))
    target.writeframes(pcm)
print('Input SHA256', hashlib.sha256(args.wav.read_bytes()).hexdigest(), 'input peak', peak, 'output peak', max(map(abs, values)))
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
