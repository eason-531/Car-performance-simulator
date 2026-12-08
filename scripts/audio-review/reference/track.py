"""RPM tracking from the firing-order comb + order analysis.
python3 -I track.py IN --start S --dur D --firing M [--rmin R --rmax R] --out PREFIX [--rpm-json frames.json --name NAME]
Writes PREFIX.png (spectrogram + tracked/known rpm firing lines) and PREFIX.json (per-frame rpm, order levels, noise floor).
With --rpm-json the rpm comes from the simulator frames instead of the tracker (sim renders)."""
import argparse, json, sys, numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from spec_lib import load
from scipy import signal
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
ap = argparse.ArgumentParser()
ap.add_argument("inp"); ap.add_argument("--start", type=float, default=0); ap.add_argument("--dur", type=float, default=None)
ap.add_argument("--firing", type=float, required=True); ap.add_argument("--rmin", type=float, default=700); ap.add_argument("--rmax", type=float, default=9800)
ap.add_argument("--out", required=True); ap.add_argument("--rpm-json"); ap.add_argument("--name"); ap.add_argument("--fmax", type=float, default=3000)
ap.add_argument("--maxstep", type=float, default=700); ap.add_argument("--lines", default=""); ap.add_argument("--title", default="")
a = ap.parse_args()
x, fs = load(a.inp, a.start, a.dur)
N, H = 8192, 1024
f, t, Z = signal.stft(x, fs, nperseg=N, noverlap=N - H, window="hann", boundary=None)
P = 10 * np.log10(np.abs(Z) ** 2 + 1e-14)
df = f[1]
def at(freqs):  # log power at frequencies (linear interp), clipped to range
    idx = np.clip(freqs / df, 0, len(f) - 2)
    i0 = idx.astype(int); fr = idx - i0
    return P[i0] * (1 - fr)[:, None] + P[i0 + 1] * fr[:, None] if freqs.ndim == 1 else None
if a.rpm_json:
    job = next(j for j in json.load(open(a.rpm_json)) if j["name"] == a.name)
    ft = np.array([fr["t"] for fr in job["frames"]]); fr_rpm = np.array([fr["frame"]["rpm"] for fr in job["frames"]])
    rpm = np.interp(t + a.start, ft, fr_rpm)
else:
    grid = np.arange(a.rmin, a.rmax, 10.0)
    score = np.zeros((len(grid), P.shape[1]))
    for gi, R in enumerate(grid):
        base = a.firing * R / 60
        js = np.arange(1, 1 + int(min(2500, a.fmax) / base))
        if len(js) < 2: score[gi] = -1e9; continue
        on = at(js * base); off = 0.5 * (at((js - 0.5) * base) + at((js + 0.5) * base))
        w = (1 / np.sqrt(js))[:, None]
        score[gi] = ((on - off) * w).sum(0) / w.sum()
    # Viterbi: maximise score with bounded rpm change per hop
    step = int(a.maxstep / 10)
    acc = score[:, 0].copy(); back = np.zeros(score.shape, dtype=int)
    for k in range(1, score.shape[1]):
        best = np.full(len(grid), -1e18); arg = np.zeros(len(grid), dtype=int)
        for d in range(-step, step + 1):
            shifted = np.roll(acc, d) - 0.02 * abs(d)
            if d > 0: shifted[:d] = -1e18
            if d < 0: shifted[d:] = -1e18
            better = shifted > best; best[better] = shifted[better]; arg[better] = (np.arange(len(grid)) - d)[better]
        acc = best + score[:, k]; back[:, k] = arg
    path = np.zeros(score.shape[1], dtype=int); path[-1] = int(np.argmax(acc))
    for k in range(score.shape[1] - 1, 0, -1): path[k - 1] = back[path[k], k]
    rpm = grid[path]
# order levels (half orders 0.5..12) and noise floor (median of bins between half orders, 80 Hz..3 kHz)
orders = np.arange(0.5, 12.01, 0.5)
lev = np.zeros((len(orders), len(t))); floor = np.zeros(len(t)); total = np.zeros(len(t))
for k in range(len(t)):
    h = rpm[k] / 60
    col = P[:, k]
    for oi, o in enumerate(orders):
        fc = o * h
        if fc > a.fmax: lev[oi, k] = np.nan; continue
        lo, hi = int((fc - 0.12 * h) / df), int((fc + 0.12 * h) / df) + 1
        lev[oi, k] = col[max(lo, 1):max(hi, lo + 2)].max()
    mids = [(o + 0.25) * h for o in orders if (o + 0.25) * h < a.fmax and (o + 0.25) * h > 80]
    floor[k] = np.median([col[int(m / df)] for m in mids]) if mids else np.nan
    total[k] = 10 * np.log10(np.sum(10 ** (col[(f > 40) & (f < 8000)] / 10)))
json.dump({"t": (t + a.start).tolist(), "rpm": rpm.tolist(), "orders": orders.tolist(), "levels": np.nan_to_num(lev, nan=-200).tolist(), "floor": floor.tolist(), "total": total.tolist()}, open(a.out + ".json", "w"))
sel = f <= a.fmax
fig, ax = plt.subplots(2, 1, figsize=(14, 8), gridspec_kw={"height_ratios": [4, 1.3]}, sharex=True)
vmax = P[sel].max()
ax[0].pcolormesh(t + a.start, f[sel], P[sel], vmin=vmax - 60, vmax=vmax, shading="auto", cmap="magma")
for o in ([float(v) for v in a.lines.split(",")] if a.lines else (a.firing / 2, a.firing, 2 * a.firing)):
    ax[0].plot(t + a.start, o * rpm / 60, lw=0.7, ls="--", color="cyan", alpha=0.6)
ax[0].set_ylim(0, a.fmax); ax[0].set_title(a.title or a.inp.split("/")[-1]); ax[0].set_ylabel("Hz")
ax[1].plot(t + a.start, rpm, color="k"); ax[1].set_ylabel("rpm"); ax[1].grid(alpha=.3)
fig.tight_layout(); fig.savefig(a.out + ".png", dpi=75)
print("rpm range", int(rpm.min()), int(rpm.max()))
