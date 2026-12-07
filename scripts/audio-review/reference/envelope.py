"""Long-term spectral envelopes (1/6-octave, dB re the loudest band): python3 -I envelope.py OUT.png "label=file@t0-t1" ..."""
import sys, numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from spec_lib import load
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
out = sys.argv[1]
edges = 40 * 2 ** (np.arange(0, 7.9, 1 / 6)); centres = np.sqrt(edges[:-1] * edges[1:])
fig, ax = plt.subplots(figsize=(11, 5))
rows = {}
for s in sys.argv[2:]:
    label, rest = s.split("=", 1); path, win = rest.split("@"); t0, t1 = map(float, win.split("-"))
    x, fs = load(path, t0, t1 - t0)
    N = 8192; H = 2048; w = np.hanning(N); acc = None
    for i in range(0, len(x) - N, H):
        X = np.abs(np.fft.rfft(x[i:i + N] * w)) ** 2; acc = X if acc is None else acc + X
    f = np.fft.rfftfreq(N, 1 / fs)
    bands = np.array([acc[(f >= a) & (f < b)].sum() for a, b in zip(edges[:-1], edges[1:])])
    db = 10 * np.log10(bands + 1e-20); db -= db.max(); rows[label] = db
    ax.semilogx(centres, db, label=label)
ax.set_xlabel("Hz"); ax.set_ylabel("dB re loudest 1/6-oct band"); ax.set_ylim(-45, 2); ax.grid(alpha=.3, which="both"); ax.legend(fontsize=8)
fig.tight_layout(); fig.savefig(out, dpi=75)
sel = [i for i, c in enumerate(centres) if c < 4500]
print("band Hz      " + " ".join(f"{centres[i]:5.0f}" for i in sel[::2]))
for k, v in rows.items(): print(f"{k[:12]:12s} " + " ".join(f"{v[i]:5.1f}" for i in sel[::2]))
