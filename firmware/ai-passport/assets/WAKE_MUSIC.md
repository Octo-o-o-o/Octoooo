# Wake music — user-selected recording

Current asset replaces the original Blue Hour cue. Source: user-downloaded `source.wav`, from https://www.youtube.com/watch?v=BZtj49MHnSs . Selected segment: 00:45–01:30 (45 seconds), fade-in 0.15s, fade-out at 43s for 2s. This is the selected recording; no music-box synthesis or timbre conversion is applied.

The user's `afade=t=out:st=5:d=1` would silence the latter 39 seconds. The imported version corrects that to `st=43:d=2` and leaves the user's source files untouched.

Production `wake_musicbox.adpcm` retains its existing linker filename: headerless IMA ADPCM, 16kHz mono, low nibble first, initial predictor/index zero, 360,000 bytes. Decoded length: 720,000 samples. `wake_musicbox.wav` is normalized input; `wake_musicbox-preview.wav` is decoded output. Peak normalized to 14,000; codec volume 55; reconstruction SNR 27.9dB. `tools/import_wake_music.py` imports the 45-second PCM WAV. `tools/generate_wake_music.py` is the retained original Blue Hour generator and will overwrite the current asset if deliberately run.

Converted input SHA-256: `9f191960e07c5d5a12ac6d91f42ef3ab664544fe6a33bc11a836a1921089b0b7`.

Prior original assets are retained locally under `backups/ai-passport-20260912/before-youtube-assets/`.
