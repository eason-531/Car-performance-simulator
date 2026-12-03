# Live Drive clusters and ACC following gap: review

Tested code: `77b2f61` (branch `claude/cool-goodall-g1pgbu`, from `main` `3ec9006`). Captures were recorded from a
production build of the same source (`00a9610`; `77b2f61` only removes a trailing blank line).

Follow-up (December 1 preview regressions: needle/fill agreement, angular-layout labels, adaptive-cruise lane view):
[dashboard-fixes/README.md](dashboard-fixes/README.md).

Follow-up (December 3 iPad recording: layout changes without the morph, Reduce Motion path, stale text and flash in
WebKit): [ipad-morph/README.md](ipad-morph/README.md).

## Device coverage

| | Covered here | Not covered here |
| --- | --- | --- |
| Browser | Chromium 158.0.8127.36 (Playwright 1.63.0, headless, Linux), production build | Native iPad Safari (WebKit), desktop Safari, Firefox |
| Refresh rate | **Simulated** 60, 120 and 144 Hz displays (`requestAnimationFrame` replaced by a scheduler, steady and with ±35 % interval jitter and 15 % dropped frames) | Real 120 Hz ProMotion or 144 Hz hardware |
| Input | Mouse pointer events; touch through Chromium's touch emulation (CDP touch events, `hasTouch`) | A real finger on an iPad; Apple Pencil |
| Viewports | 1024×768 and 1133×744 landscape, 768×1024 and 744×1133 portrait, 1280×800 and 1440×900 desktop (CSS px) | Safari toolbar states on a real iPad (the layout uses `svh` for them; not observable in Chromium) |

Everything in the tables below is from these headless runs. Owner check on a real iPad is still open.

## Captures

Cluster transitions while driving (swipes through all five layouts, the gap buttons on the adaptive-cruise
layout, a wrap-around swipe and one held mid-way and released back). The white dot is the pointer:

![Cluster transitions](cluster-transitions.gif)

ACC page: a custom fixed distance entered and used, then back to Live Drive:

![ACC page](acc-page.gif)

Regenerate with `npm run build && node scripts/cluster-review/capture.mjs`.

## Transitions at simulated refresh rates

`node scripts/cluster-review/motion-check.mjs` (1133×744, Lexus at full throttle so the readings change during
every transition). Settle time = from the last input to the frame that lands on the layout. Jump ratio = the
largest frame-to-frame move after release divided by what the spring can travel in that frame's elapsed time
(≤ 1 means no snap). Every run ended on the expected layout, moved monotonically after it turned, kept live
readings changing, and had no page errors.

| Display | Next button | Swipe | Two rapid swipes | Reversal mid-drag | Interrupted (next, then previous) | Jump ratio | Frames dropped |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 60 Hz steady | 647 ms | 586 ms | 613 ms (+2) | 593 ms (back) | 654 ms (back) | 0.50 | 0 |
| 60 Hz, jitter, drops | 653 ms | 592 ms | 645 ms (+2) | 600 ms (back) | 645 ms (back) | 0.50 | 122 |
| 120 Hz steady | 656 ms | 588 ms | 617 ms (+2) | 593 ms (back) | 649 ms (back) | 0.50 | 0 |
| 120 Hz, jitter, drops | 651 ms | 590 ms | 614 ms (+2) | 597 ms (back) | 640 ms (back) | 0.50 | 220 |
| 144 Hz steady | 654 ms | 582 ms | 619 ms (+2) | 590 ms (back) | 649 ms (back) | 0.50 | 0 |
| 144 Hz, jitter, drops | 649 ms | 586 ms | 618 ms (+2) | 593 ms (back) | 650 ms (back) | 0.50 | 261 |

Spread across all six displays: next 647–656 ms, swipe 582–592 ms, rapid swipes 613–645 ms, reversal
590–600 ms, interrupted 640–654 ms. (Follow-up, December 2: the owner asked for slightly slower changes; the spring
is now 13 rad/s instead of 16, settling in 688–783 ms — see [dashboard-fixes/README.md](dashboard-fixes/README.md).) The motion is a closed-form critically damped spring evaluated at the
animation timestamp (`src/components/cluster/motion.ts`), so there is no frame-rate setting and no 60 Hz
assumption. **Reduced motion** (`prefers-reduced-motion: reduce`, 60 and 144 Hz with jitter): the layout
changes with no intermediate positions and a 160 ms opacity fade.

Unit tests (`src/components/cluster/__tests__/motion.test.ts`) cover the same at 60/120/144 Hz in pure
time, plus interrupts keeping position and velocity, a short nudge during a transition not adding a step,
and a cancelled drag never changing layout.

## Layout, paddles and touch

`node scripts/cluster-review/viewport-check.mjs`: Lexus IS 200t (paddle-equipped), Cut-in traffic, all five
layouts, Auto Drive off and on (60 combinations), plus a touch swipe and a vertical touch drag per viewport.

| Viewport | Cluster drawing | Speed digits | Smallest cluster text | Paddles (top–bottom) | Paddles inside + hit-testable | Horizontal scroll | Touch swipe | Vertical touch drag |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1024×768 | 775×279 | 34–133 px | 10.1 px | 587–665 | all 10 | none | switches | scrolls the page, layout kept |
| 1133×744 | 722×260 | 32–124 px | 9.4 px | 568–646 | all 10 | none | switches | scrolls the page, layout kept |
| 768×1024 | 714×257 | 31–123 px | 9.3 px | 627–705 | all 10 | none | switches | scrolls the page, layout kept |
| 744×1133 | 690×248 | 30–119 px | 9.0 px | 618–697 | all 10 | none | switches | scrolls the page, layout kept |
| 1280×800 | 844×304 | 37–145 px | 11.0 px | 612–690 | all 10 | none | switches | scrolls the page, layout kept |
| 1440×900 | 1000×360 | 44–172 px | 13.0 px | 668–746 | all 10 | none | switches | scrolls the page, layout kept |

The side navigation (now with ACC) fits at both landscape iPad sizes. The run found and fixed a touch bug: with
touch, the touched child element holds the pointer capture at first, and taking it for the cluster made that
child report a capture loss that cancelled every swipe (mouse was unaffected); covered by a UI regression test.

## ACC gap runs

[acc-gap-runs.md](acc-gap-runs.md) (`npm run generate:acc-report`): steady-state gaps for Default, the four
presets and custom settings behind the same lead (three cars), the Cut-in test traffic, a close cut-in at every
setting, Stuck stop-and-go, mid-follow changes and brake cancellation. Key numbers (Lexus, 80 km/h lead):
1 bar 27.2 m < 2 bars 38.3 m < 3 bars 49.4 m < 4 bars 60.6 m, each on its target; custom 30 m and 70 m hold
30.0 / 70.0 m at every speed. An untouched save follows bit for bit as on `main` (golden fingerprints in
`src/assist/__tests__/accDefault.test.ts`).
