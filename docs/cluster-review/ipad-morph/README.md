# Live Drive cluster morph on iPad (December 3 recording)

Tested code: before = `56b2eec` (code of PR #19's head `a2ee9a1`, which only adds docs); after = this branch
(`claude/affectionate-bohr-jr15mz`, stacked on `claude/awesome-davinci-bkozgb`). Native iPad hardware was not
available here; see [Device coverage](#device-coverage).

## What the recording shows

`ScreenRecording_12-03-2026_10-07-42` (iPad, 2026-12-03 02:07:43 UTC, HEVC 1620×2160 rotated, 60 fps grid, 5.03 s).
The address bar reads `car-performance-simulator-bazl5nywx-eason531.vercel.app`, which is behind Vercel sign-in, so
the deployment could not be opened. The top bar has the Normal/Sport switch, which exists only from `56b2eec` on.
Both deployments after it (`62844c9`, `a2ee9a1`) carry source identical to `56b2eec`, so the build is `56b2eec`
code either way.

The Škoda is parked at 0 km/h. Five layout changes happen at 1.35, 1.85, 2.42, 3.00 and 3.65 s: twin → wing → central
→ digital → adaptive cruise → twin. Each one has the same frame sequence:

1. **One frame, no in-between:** the next frame already shows the new layout. No frame has intermediate geometry
   (the spring would draw about 40 frames over ~0.7 s).
2. **A full-opacity frame, sometimes stale:** the new layout often appears first at full opacity. In it, the speed
   readout already sits at its new place but at the previous layout's font size, and the active dot still marks
   the previous layout. Examples: 1.850 s, large "0" inside the small dial; 2.417 s, small "0" in the digital
   layout.
3. **A dim and a ramp:** the whole stage then drops to about 0.35 opacity and ramps back to 1 over about 150 ms.
   The size is correct from the dimmed frame on.

![iPad recording frames](ipad-recording-frames.png)

The stage-wide dim to 0.35 with a linear ramp over 160 ms is what `Cluster.tsx` does only when
`matchMedia('(prefers-reduced-motion: reduce)')` is true. That is the Reduce Motion path: `jump()` plus the fade.
Nothing else in the code sets the stage's opacity. So on the recorded iPad, both Safari and Chrome (they share
WebKit and follow the system setting) reported **reduce**. The likely source is Settings › Accessibility › Motion ›
Reduce Motion. The battery icon is white, not yellow, so Low Power Mode was off.

This was inferred from the recording; it was not read on the device.
