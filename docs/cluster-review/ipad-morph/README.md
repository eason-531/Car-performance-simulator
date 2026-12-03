# Live Drive cluster morph on iPad (December 3 recording)

Tested code: before = `56b2eec` (code of PR #19's head `a2ee9a1`, which only adds docs); after = this branch
(`claude/affectionate-bohr-jr15mz`, stacked on `claude/awesome-davinci-bkozgb`; code as of `24b1a68`). Native iPad
hardware was not available here; see [Device coverage](#device-coverage).

**Short version.** In the recording the iPad is not running the morph: it is running the Reduce Motion path. The
stage dims to 35 % and brightens over 160 ms after an instant layout change, and `Cluster.tsx` does that only when
`matchMedia('(prefers-reduced-motion: reduce)')` is true. With Reduce Motion off, the morph runs in WebKit
(WebKitGTK) and in Chromium with emulated touch. That was true at `56b2eec` and is still true. No defect was found in
the morph itself. The low-motion switch did have defects, and WebKit showed all of them: text at the old layout's
size, a full-opacity frame before the dim, a lagging style dot, and no fade on swipes. This branch fixes them and
keeps the low-motion switch for Reduce Motion users. If the iPad's Reduce Motion is on, the morph will still not
play there; that is intended (see [Owner checks](#owner-checks-on-the-ipad)).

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

## Cause of the stale text, flash and dot lag

`src/styles/global.css` had, under `@media (prefers-reduced-motion: reduce)`, `transition-duration: 1ms !important`
on every element. Every element's `transition-property` is `all` by default, so with Reduce Motion on, every style
change became a 1 ms transition: the SVG text's `font-size`, the dots' `background-color`, the stage's `opacity`.
WebKit keeps painting a transition's start value until its next style update. A 1 ms transition therefore shows the
old value for a frame or more, instead of not showing at all. Measured in WebKitGTK 2.52.6 with Reduce Motion on
(`getBBox()` of the speed readout read in the same task as the click):

| build | speed text `font-size` | bounding box height | ratio |
| --- | --- | --- | --- |
| `56b2eec` | 112 | 79.7 (old size) | 0.71, stays until the opacity change forces a style update |
| `56b2eec`, font size as CSS style instead of attribute | 112 | old size | stale too |
| `56b2eec`, only the CSS changed to `transition-duration: 0s` | 112 | new size | ~1.21 at once |
| this branch | 112 | new size | ~1.21 at once, stage opacity already 0.35 |

The other two reduced-motion defects are in `Cluster.tsx`:

- **Full-opacity flash:** the dim was set one frame after the new layout (`setFadeFrom` only, the opacity followed
  on the next animation frame). WebKit and Chromium both painted that frame. In every `56b2eec` reduced run, all
  32 layout changes have their first new-layout frame at opacity 1.
- **No fade on swipes:** whether a change happened was compared with the motion's drag position. A reduced-motion
  drag does not move the cluster, but that position does pass halfway, so a swipe counted as "no change" and
  switched with no fade (1 of 11 swipe changes dimmed at `56b2eec`).

Also fixed: the reduce media query list and its listener were recreated on every rendered frame. The infinite
shift-light flash (`led-flash`, 140 ms) shortened to 1 ms by the same rule became a strobe; it now plays once.

## Changes

- `src/styles/global.css`: the reduced-motion block sets `transition-duration: 0s`, `transition-delay: 0s` and
  `animation-iteration-count: 1`, keeping `animation-duration: 1ms` (no `transitionend`/`animationend` listener
  exists in `src`).
- `src/components/cluster/Cluster.tsx`: the dim (`FADE_FROM` 0.35) is set in the same commit as the new layout;
  the change test uses the position last shown on screen, so a swipe fades like a press; any running spring frame
  is cancelled on a reduced jump; one media query list for the component's life, re-read on subscribe;
  `data-motion="reduced|full"` on the cluster for checks. The full-motion path is unchanged.
- `src/components/cluster/__tests__/morph.ui.test.tsx`: the regression check (below).
- `scripts/cluster-review/morph-check.mjs`: the browser check used for the matrix below.

### Follow-up: Reduce Motion switched on during a change (Codex P3)

Codex found that switching Reduce Motion on while a morph was running let that morph finish: the pending
animation frame kept sampling the spring. Now the animation frame stops drawing in-between positions as soon as
the media query reports the change. When the new setting renders, the change lands on its target at once,
dimmed and then brightened like any low-motion change. The selected dot and the saved layout already point
there. A swipe in progress shows the layout it started from and stops following the finger; its release decides
as any low-motion swipe does (swiped on → next layout, brought back → unchanged, cancelled → unchanged).

`scripts/cluster-review/reduce-toggle-check.mjs` (Chromium 158, production build, emulated
`prefers-reduced-motion` switched on part-way, CDP touch for swipes). In-between frames drawn after the cluster
reported `data-motion="reduced"`:

| scenario | `24b1a68` | this branch |
| --- | --- | --- |
| next arrow, switched on ~150 ms in | 33 of 53 frames | 0 of 53 |
| ACC dot from the first layout, ~150 ms in | 36 of 55 | 0 of 53 |
| touch swipe, switched on mid-swipe, swiped on | 26 of 80 | 0 of 72 |
| touch swipe, switched on mid-swipe, brought back | 29 of 84 | 0 of 88 |

Every run ended on the intended layout, with the selected dot agreeing. `morph.ui.test.tsx` adds two tests for
this: a morph (arrow, dot, and the media event arriving before React renders) and a swipe (on, back, cancelled).
Both fail on `24b1a68`.

## Device coverage

| | Reduce Motion off | Reduce Motion on |
| --- | --- | --- |
| **Native iPad, Safari** | not run: no iPad here | not run |
| **Native iPad, Chrome** | not run: no iPad here | not run |
| **WebKitGTK 2.52.6** (desktop WebKit, MiniBrowser on Xvfb, WebDriver; touch actions arrive as mouse pointers) | run, `matchMedia` false | run, `matchMedia` true (GTK `gtk-enable-animations=false`) |
| **Chromium 158.0.8127.36** (Playwright headless, emulated touch via CDP touch events) | run, `matchMedia` false | run, `matchMedia` true (emulated) |

`matchMedia('(prefers-reduced-motion: reduce)')` on the owner's iPad was not read; it is inferred as true from the
recording. Real finger input on WebKit was not available: WebKitGTK's WebDriver turns touch actions into mouse
pointer events, so the swipe path there is the pointer path with `pointerType` mouse. Chromium's runs use real
touch events (`pointerType` touch). In this container WebKitGTK renders in software, about 20–50 fps under load, so its
intermediate frame counts are lower than an iPad's 60/120 Hz.

## Results: `morph-check.mjs`, before and after

Škoda Superb Combi L&K 280, 1180×820. For each engine, motion setting and state (parked, or driving with W held),
35 scripted changes:

- arrows next ×5 and previous ×5 (every adjacent pair both ways, ACC ↔ first included);
- dots ×5 each way;
- swipes ×5 each way;
- next then previous 150 ms later;
- swipe then swipe back mid-transition;
- drag out and back, then hold;
- drag out then flick back past the start;
- dot 4 → 0.

Each check records `data-pos`, `data-target`, `data-layout`, stage opacity and the speed readout's place and size at
every animation frame. Every run ends each change on the expected layout and target (35/35), with no page errors.

Reduce Motion **off** (morph expected):

| build | engine | state | fail | moving frames per change, min / median | frames with geometry between the ends, min | swipe frames following the finger, min | max position step per frame |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `56b2eec` | Chromium (touch) | parked | 0/35 | 47 / 47 | 17 | 22 | 0.18 |
| `56b2eec` | Chromium (touch) | driving | 0/35 | 47 / 47 | 16 | 22 | 0.18 |
| `56b2eec` | WebKitGTK | parked | 0/35 | 21 / 32 | 5 | 4 | 0.37 |
| `56b2eec` | WebKitGTK | driving | 0/35 | 12 / 15 | 3 | 2 | 0.42 |
| this branch | Chromium (touch) | parked | 0/35 | 47 / 47 | 16 | 16 | 0.18 |
| this branch | Chromium (touch) | driving | 0/35 | 47 / 47 | 17 | 22 | 0.18 |
| this branch | WebKitGTK | parked | 0/35 | 22 / 32 | 4 | 4 | 0.29 |
| this branch | WebKitGTK | driving | 0/35 | 12 / 15 | 3 | 2 | 0.45 |

While driving, the speed readout changes during every morph (live readings kept). Stage opacity stays 1.

Reduce Motion **on** (low-motion switch expected: no intermediate positions, the new layout dimmed from its first
frame):

| build | engine | state | fail | changes dimmed | changes whose first new-layout frame is at full opacity | swipe changes dimmed |
| --- | --- | --- | --- | --- | --- | --- |
| `56b2eec` | Chromium (touch) | parked / driving | 32/35 each | 22/32 | 32/32 | 1/11 |
| `56b2eec` | WebKitGTK | parked / driving | 32/35 each | 22/32 | 32/32 | 1/11 |
| this branch | Chromium (touch) | parked / driving | 0/35 each | 32/32 | 0/32 | 11/11 |
| this branch | WebKitGTK | parked / driving | 0/35 each | 32/32 | 0/32 | 11/11 |

Painted frames (WebKitGTK parked, screen recorded at 60 fps and compared frame by frame):

- Reduce Motion on, `56b2eec`: 33 changes; 33 show a full-opacity frame before the dim (183 frames); 25 show the
  speed text at the wrong size (103 frames).
- Reduce Motion on, this branch: 34 changes; none show a full-opacity frame; all 34 are dimmed. 2 show a shape
  mismatch: next-then-previous and swipe-then-back, which switch twice, as expected.
- Reduce Motion off: distinct painted steps per change, median 15 before and after (min 11 before, 8 after).

The existing Chromium checks also pass on this branch's production build:

- `motion-check.mjs`, 32/32: settle times match across 60, 120 and 144 Hz, steady and with jitter and dropped
  frames, e.g. next 779–786 ms. Nothing moves backwards, and live readings keep updating during transitions.
- `viewport-check.mjs`, 66/66: at every iPad and desktop size, paddles are inside the screen and hit-testable. A
  horizontal touch swipe switches the layout, and a vertical touch drag scrolls the page.

## Before/after captures

The same scripted input on the same build pair, WebKitGTK 2.52.6, frames from the screen recording; times from the
first changed frame.

Reduce Motion on, next arrow, central dial → digital, parked. Before: the new layout at full opacity with the small
"0" of the previous layout (as at 2.417 s in the iPad recording), then the dim. After: dimmed and at the right size
from the first frame.

![Reduce Motion on, arrow, before and after](reduced-arrow-before-after.png)

Reduce Motion on, swipe left, parked. Before: an instant switch with no fade. After: the same dimmed switch as a press.

![Reduce Motion on, swipe, before and after](reduced-swipe-before-after.png)

Reduce Motion off, next arrow, adaptive cruise → twin dials (ACC back to the first layout). Parked and driving: the
geometry morphs through intermediate frames in both builds, and the speed keeps counting up while driving.

![Reduce Motion off, ACC to first, parked](full-acc-to-first-parked-before-after.png)

![Reduce Motion off, ACC to first, driving](full-acc-to-first-driving-before-after.png)

## Regression check

`src/components/cluster/__tests__/morph.ui.test.tsx` (vitest, jsdom, stepped animation clock):

- **Reduce Motion off:**
  - Arrows (every adjacent pair, both ways), dots (ACC → first included) and swipes (the cluster follows the finger,
    then completes on release).
  - Each change must draw at least 20 fractional-position frames and at least 15 distinct intermediate geometries:
    speed text place and size, and the scale track path.
  - Steps under 0.2 per frame; the stage at full opacity.
  - It must end on the selected layout: `data-layout`, `data-target`, the dot's `aria-current` and `onLayoutChange`.
  - Reversal mid-transition (arrow and swipe).
  - Live readings change mid-morph.
  - The same position at 200 ms at 60 and 120 Hz.
- **Reduce Motion on:**
  - The first commit of a change is already dimmed to `FADE_FROM`, then brightens monotonically, with no fractional
    positions.
  - A swipe does not move the cluster, then fades on release; out-and-back changes nothing.
  - Turning the setting on or off is followed live.
  - The reduced-motion CSS block must set no transition time and play animations once.

On `56b2eec` the flash, swipe-fade and CSS checks fail.

## Owner checks on the iPad

1. Settings › Accessibility › Motion › **Reduce Motion**: note whether it is on. To read the browser's answer,
   connect the iPad to a Mac (iPad: Settings › Apps › Safari › Advanced › Web Inspector on). In the Mac's Safari, under
   Develop › the iPad, run `matchMedia('(prefers-reduced-motion: reduce)').matches` in the console, or read the
   cluster's `data-motion` attribute (`reduced` / `full`).
2. With Reduce Motion **off**, in Safari and then Chrome, parked and while driving:
   - a swipe moves the cluster with the finger, and releasing completes the morph;
   - the arrows and dots morph through every pair, including ACC → first;
   - pressing the opposite arrow mid-morph reverses smoothly;
   - vertical scrolling over the cluster still scrolls the page.
3. With Reduce Motion **on**: every change is instant, dimmed and then brightened. No frame shows the old text size,
   a full-brightness flash or a lagging dot, and swipes fade like presses.
