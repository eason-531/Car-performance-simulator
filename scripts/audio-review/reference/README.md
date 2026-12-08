# Reference-recording analysis (optional)

Small helpers used to measure third-party stock-car recordings for the rev-range voice review
([`docs/audio-review/rev-range`](../../../docs/audio-review/rev-range/README.md)). They are not part of
`npm run check` and the recordings are not stored in the repository (third-party content): download them yourself
from the links in that review, into a folder of their own.

Needs Python 3 with numpy, scipy and matplotlib, and ffmpeg. Run Python with `-I` on downloaded media.

- `track.py`: engine speed from the half-order comb of the harmonics (Viterbi path over a 10 rpm grid; `--firing 0.5`
  tracks every half order, which suits V10s and five-cylinders), or from a simulator frames file (`--rpm-json`), then
  the level of every half order and the median between-order floor per analysis frame. Writes `PREFIX.png`
  (spectrogram with the tracked speed and chosen order lines) and `PREFIX.json`.
- `compare.py`: half-order profiles per rpm band from one or more `track.py` outputs (optionally limited to a time
  window, `file.json@t0-t1`).
- `envelope.py`: long-term 1/6-octave spectral envelopes of time windows (`label=file@t0-t1`).

Commands used for the review (file names are whatever you saved the downloads as):

```bash
python3 -I track.py diariomotor-lfa.mp4 --start 10.5 --dur 17.5 --firing 0.5 --rmin 2500 --rmax 9800 --lines 2.5,5,10 --out lfa-cabin-pull
python3 -I track.py km77-lfa-interior.mp4 --start 64 --dur 26 --firing 0.5 --rmin 2500 --rmax 9800 --lines 2.5,5,10 --out lfa-km77-interior
python3 -I track.py sportauto-huracan.mp4 --start 36 --dur 30 --firing 0.5 --rmin 3000 --rmax 9200 --lines 2.5,5,10 --out huracan-cabin-lap
python3 -I compare.py lfa.png "REF cabin=lfa-cabin-pull.json@13-27.5" --bands 4000-6000,6000-7500,7500-9300
python3 -I compare.py huracan.png "REF cabin=huracan-cabin-lap.json@36-45" --bands 6500-7500,7500-8800
python3 -I envelope.py ttrs.png "REF drive-away=lautomobile-ttrs.mp4@23.4-25.7" "REF idle=lautomobile-ttrs.mp4@19.5-22.8"
```

The tracker's speed was checked against the km77 LFA run's speed display and the LFA's published gearing: 6,690 /
6,730 / 7,770 rpm tracked against 6,394 / 6,536 / 7,593 rpm computed at 157 / 204 / 237 km/h (2–5 % higher, as
expected from tyre growth and slip at full load).
