"""Order profiles per rpm band: python3 -I compare.py OUT.png "label=ana.json[@tmin-tmax]" ... --bands 7000-9300,4000-6000
Levels are relative to the strongest half order in each frame (dB); 'floor' = median between-order level relative to it."""
import sys, json, numpy as np
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
out = sys.argv[1]; specs = [a for a in sys.argv[2:] if "=" in a]
bands = [tuple(map(float, b.split("-"))) for b in (sys.argv[sys.argv.index("--bands") + 1].split(",") if "--bands" in sys.argv else ["7000-9300"])]
fig, axes = plt.subplots(1, len(bands), figsize=(7 * len(bands), 4.5), squeeze=False)
for s in specs:
    label, path = s.split("=", 1)
    win = None
    if "@" in path: path, w = path.split("@"); win = tuple(map(float, w.split("-")))
    d = json.load(open(path)); t = np.array(d["t"]); rpm = np.array(d["rpm"]); L = np.array(d["levels"]); fl = np.array(d["floor"]); o = np.array(d["orders"])
    for bi, (lo, hi) in enumerate(bands):
        m = (rpm >= lo) & (rpm < hi)
        if win: m &= (t >= win[0]) & (t <= win[1])
        if m.sum() < 3: continue
        ref = L[:, m].max(0)
        rel = np.where(L[:, m] < -150, np.nan, L[:, m] - ref)
        prof = np.nanmean(rel, 1); flo = np.nanmean(fl[m] - ref)
        top = o[np.argsort(-np.nan_to_num(prof, nan=-99))[:4]]
        print(f"{label:28s} {lo:5.0f}-{hi:5.0f} rpm n={m.sum():3d}  floor {flo:6.1f} dB  top orders {', '.join(f'{x:g}' for x in top)}  " + " ".join(f"{x:g}:{p:5.1f}" for x, p in zip(o, prof) if x <= 8 and not np.isnan(p)))
        axes[0, bi].plot(o, prof, marker="o", ms=3, label=f"{label} (floor {flo:.0f})")
        axes[0, bi].axhline(flo, ls=":", lw=0.8, color=axes[0, bi].lines[-1].get_color())
for bi, (lo, hi) in enumerate(bands):
    ax = axes[0, bi]; ax.set_title(f"{lo:.0f}-{hi:.0f} rpm: half-order levels re strongest (dotted: between-order floor)"); ax.set_xlabel("engine order"); ax.set_ylabel("dB"); ax.grid(alpha=.3); ax.legend(fontsize=7); ax.set_ylim(-45, 2)
fig.tight_layout(); fig.savefig(out, dpi=75)
