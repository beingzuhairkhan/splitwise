# Original UI sound effects

`button-tap.wav` and `bill-settled.wav` are generated in-house from synthesized tones with `scripts/generate-sounds.py`. Their MP3 versions are used by the app for smaller mobile bundles.

Regenerate WAV files with `python scripts/generate-sounds.py`. MP3 files are encoded from those WAVs with LAME:

```powershell
lame --silent -V7 apps/mobile/assets/sounds/button-tap.wav apps/mobile/assets/sounds/button-tap.mp3
lame --silent -V5 apps/mobile/assets/sounds/bill-settled.wav apps/mobile/assets/sounds/bill-settled.mp3
```
