// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore, type KeyValueStore } from '../storage/kv';
import { SETTINGS_KEY } from '../storage/settings';

const LEXUS = 'lexus-is200t-2016-tw';
const SKODA = 'skoda-superb-combi-lk-280';
const TESLA = '2024-tesla-model-3-performance-us-sedan-awd-ev';
const PRIUS = '2023-toyota-prius-limited-awd-us-liftback-awd-ecvt';

function renderWith(store: KeyValueStore = createMemoryStore(), settings: Record<string, unknown> = { activeVehicleId: LEXUS }) {
  if (!store.get(SETTINGS_KEY)) store.set(SETTINGS_KEY, JSON.stringify(settings));
  return { store, view: render(<AppProvider store={store}><App /></AppProvider>) };
}

const frames = (ms = 120) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** Waits (up to `maxMs`) until `done` holds: a transition's length is set by the spring, not by a fixed sleep. */
async function until(done: () => boolean, maxMs = 4000) {
  for (let t = 0; t < maxMs && !done(); t += 100) await frames(100);
  return done();
}
const cluster = () => document.querySelector<HTMLElement>('.cluster')!;
const stage = () => document.querySelector<HTMLElement>('.cluster__stage')!;
const saved = (store: KeyValueStore) => JSON.parse(store.get(SETTINGS_KEY)!);

/** A horizontal swipe on the cluster with pointer events (as a finger or mouse would send them). */
function swipe(dx: number, opts: { dy?: number; on?: Element; pointerId?: number } = {}) {
  const el = opts.on ?? stage();
  const id = opts.pointerId ?? 1;
  const x0 = 500;
  fireEvent.pointerDown(el, { pointerId: id, clientX: x0, clientY: 100, pointerType: 'touch', button: 0 });
  for (let k = 1; k <= 8; k++) fireEvent.pointerMove(el, { pointerId: id, clientX: x0 + (dx * k) / 8, clientY: 100 + ((opts.dy ?? 0) * k) / 8, pointerType: 'touch' });
  fireEvent.pointerUp(el, { pointerId: id, clientX: x0 + dx, clientY: 100 + (opts.dy ?? 0), pointerType: 'touch' });
}

describe('Live Drive instrument clusters (UI)', () => {
  beforeEach(() => {
    window.location.hash = '#/drive';
  });
  afterEach(cleanup);

  it('switches with the discreet buttons, remembers the choice across a reload and names no style or brand', () => {
    const { store, view } = renderWith();
    expect(cluster().dataset.target).toBe('0');
    const nav = screen.getByRole('navigation', { name: 'Cluster layouts' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Next cluster layout' }));
    expect(cluster().dataset.target).toBe('1');
    fireEvent.click(within(nav).getByRole('button', { name: 'Cluster layout 5 of 5' }));
    expect(cluster().dataset.target).toBe('4');
    expect(within(nav).getByRole('button', { name: 'Cluster layout 5 of 5' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(within(nav).getByRole('button', { name: 'Previous cluster layout' }));
    expect(cluster().dataset.target).toBe('3');
    expect(saved(store).clusterLayout).toBe(3);
    // Reload: the same layout comes back.
    view.unmount();
    renderWith(store);
    expect(cluster().dataset.target).toBe('3');
    expect(cluster().dataset.layout).toBe('3');
    // No layout or theme names, no manufacturer names in the cluster or its switcher.
    const text = cluster().textContent!.toLowerCase();
    const labels = [...cluster().querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')!.toLowerCase()).join(' ');
    for (const word of ['mercedes', 'bmw', 'porsche', 'classic', 'sport', 'theme', 'style', 'mode 1']) {
      expect(text.includes(word) || labels.includes(word)).toBe(false);
    }
  });

  it('a horizontal swipe on the cluster switches layout; a short or vertical one does not', () => {
    const { store } = renderWith();
    swipe(-300);
    expect(cluster().dataset.target).toBe('1');
    swipe(300);
    expect(cluster().dataset.target).toBe('0');
    swipe(300);
    expect(cluster().dataset.target).toBe('4'); // the ring wraps
    swipe(-20); // too short
    expect(cluster().dataset.target).toBe('4');
    swipe(-30, { dy: 200 }); // a vertical drag scrolls the page instead
    expect(cluster().dataset.target).toBe('4');
    expect(saved(store).clusterLayout).toBe(4);
    // (touch-action: pan-y, which leaves vertical scrolling to the browser, is checked in the browser runs.)
  });

  it('a touch swipe survives the capture hand-over from the touched child (iPad Safari / Chrome touch)', () => {
    renderWith();
    // Touch pointers start captured to the element touched (here the drawing); when the cluster takes the
    // capture, that child reports lostpointercapture, which bubbles to the cluster: it must not cancel the swipe.
    const child = stage().querySelector('svg')!;
    fireEvent.pointerDown(child, { pointerId: 7, clientX: 500, clientY: 100, pointerType: 'touch', button: 0 });
    fireEvent.pointerMove(child, { pointerId: 7, clientX: 460, clientY: 100, pointerType: 'touch' });
    fireEvent.lostPointerCapture(child, { pointerId: 7, pointerType: 'touch' });
    for (let x = 440; x >= 200; x -= 40) fireEvent.pointerMove(stage(), { pointerId: 7, clientX: x, clientY: 100, pointerType: 'touch' });
    fireEvent.pointerUp(stage(), { pointerId: 7, clientX: 200, clientY: 100, pointerType: 'touch' });
    expect(cluster().dataset.target).toBe('1');
    // The cluster's own capture lost (e.g. the system took the touch) cancels: back to where it was heading.
    fireEvent.pointerDown(stage(), { pointerId: 8, clientX: 500, clientY: 100, pointerType: 'touch', button: 0 });
    for (let x = 460; x >= 200; x -= 40) fireEvent.pointerMove(stage(), { pointerId: 8, clientX: x, clientY: 100, pointerType: 'touch' });
    fireEvent.lostPointerCapture(stage(), { pointerId: 8, pointerType: 'touch' });
    expect(cluster().dataset.target).toBe('1');
  });

  it('switching layouts keeps the car, the run and Auto Drive, cruise and gap state', async () => {
    renderWith(createMemoryStore(), { activeVehicleId: LEXUS, accGap: { choice: 'preset-2', custom: null } });
    fireEvent.click(screen.getByRole('button', { name: /Auto Drive/ }));
    await frames(300);
    const before = { odo: document.querySelector('.drive__odo')!.textContent, auto: screen.getByRole('button', { name: /Auto Drive/ }).getAttribute('aria-pressed') };
    expect(before.auto).toBe('true');
    for (let i = 0; i < 6; i++) {
      swipe(-300);
      fireEvent.click(screen.getByRole('button', { name: 'Next cluster layout' }));
    }
    await frames(150);
    expect(screen.getByRole('button', { name: /Auto Drive/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('radio', { name: /Lexus IS200t/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('button', { name: 'Following gap: 2 bars, 1.5 s' }).getAttribute('aria-pressed')).toBe('true');
    // The run kept going (the odometer only moved forward; a reset would have cleared it).
    const km = (t: string | null) => Number(t!.replace(/[^0-9.]/g, ''));
    expect(km(document.querySelector('.drive__odo')!.textContent)).toBeGreaterThanOrEqual(km(before.odo));
  });

  it('a swipe that starts on a gap button switches layout without pressing the button', () => {
    const { store } = renderWith(createMemoryStore(), { activeVehicleId: LEXUS, clusterLayout: 4 });
    const button = within(document.querySelector('.cluster__gapsel')!).getByRole('button', { name: 'Following gap: 4 bars, 2.5 s' });
    swipe(-300, { on: button });
    fireEvent.click(button); // the click a browser sends after the pointer sequence
    expect(cluster().dataset.target).toBe('0');
    expect(saved(store).accGap.choice).toBe('default');
  });

  it('the adaptive cruise layout offers the gap choice; the same choice shows in the assist controls', async () => {
    const { store } = renderWith(createMemoryStore(), { activeVehicleId: LEXUS, clusterLayout: 4 });
    const inCluster = within(document.querySelector('.cluster__gapsel')!);
    expect(inCluster.getByRole('button', { name: /Following gap: Default \(simulator default, 2\.0 s\)/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(inCluster.getByRole('button', { name: 'Following gap: 1 bar, 1.0 s' }));
    expect(saved(store).accGap).toEqual({ choice: 'preset-1', custom: null });
    const lower = within(document.querySelector('.drive__lower')!);
    expect(lower.getByRole('button', { name: 'Following gap: 1 bar, 1.0 s' }).getAttribute('aria-pressed')).toBe('true');
    // Target and measured distance are shown separately.
    expect(cluster().textContent).toMatch(/Target \d+ m · 1\.0 s · 1 bar/);
    expect(cluster().textContent).toMatch(/No lead|Lead \d+ m/);
    // Default again from the assist controls.
    fireEvent.click(lower.getByRole('button', { name: /Following gap: Default/ }));
    expect(saved(store).accGap.choice).toBe('default');
    // Off the adaptive cruise layout its gap buttons leave the tab order (once the cluster has moved).
    fireEvent.click(screen.getByRole('button', { name: 'Cluster layout 1 of 5' }));
    const gapsel = document.querySelector('.cluster__gapsel')!;
    expect(await until(() => cluster().dataset.layout === '0' && gapsel.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(gapsel.getAttribute('aria-hidden')).toBe('true');
    for (const b of gapsel.querySelectorAll('button, a')) expect(b.getAttribute('tabindex')).toBe('-1');
  });

  it('the gap choice follows a car switch mid-session (a global setting)', () => {
    const { store } = renderWith(createMemoryStore(), { activeVehicleId: LEXUS, clusterLayout: 4 });
    fireEvent.click(within(document.querySelector('.drive__lower')!).getByRole('button', { name: 'Following gap: 4 bars, 2.5 s' }));
    fireEvent.click(screen.getByRole('radio', { name: /Škoda Superb 280/ }));
    expect(saved(store).activeVehicleId).toBe(SKODA);
    expect(within(document.querySelector('.drive__lower')!).getByRole('button', { name: 'Following gap: 4 bars, 2.5 s' }).getAttribute('aria-pressed')).toBe('true');
    expect(cluster().textContent).toMatch(/Target \d+ m · 2\.5 s · 4 bars/);
    expect(cluster().dataset.target).toBe('4');
  });

  it('respects each drivetrain: electric power and D, the e-CVT selector, stepped gears', () => {
    renderWith(createMemoryStore(), { activeVehicleId: TESLA });
    expect(screen.getByRole('meter', { name: 'Motor power' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'Motor speed' })).toBeTruthy();
    expect(document.querySelector('.readout__mode')!.textContent).toBe('EV');
    expect(document.querySelector('.readout__gear')!.textContent).toBe('D');
    cleanup();
    renderWith(createMemoryStore(), { activeVehicleId: PRIUS });
    expect(document.querySelector('.readout__mode')!.textContent).toBe('e-CVT');
    expect(document.querySelector('.readout__gear')!.textContent).toBe('D');
    expect(screen.getByRole('meter', { name: 'Engine speed' })).toBeTruthy();
    expect(document.querySelector('.cluster__shift')).toBeNull(); // no shift lights without steps
    cleanup();
    renderWith(createMemoryStore(), { activeVehicleId: LEXUS });
    expect(document.querySelector('.readout__mode')!.textContent).toBe('D');
    expect(document.querySelector('.readout__gear')!.textContent).toBe('1');
    expect(document.querySelector('.cluster__shift')).toBeTruthy();
    expect(screen.getByLabelText('Rev limiter: off')).toBeTruthy();
  });

  it('the drive mode is one saved setting for every car: Sport shows S on cars with gears, nothing changes on others', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, favorites: [TESLA] }));
    const first = renderWith(store);
    const modes = within(screen.getByRole('radiogroup', { name: 'Drive mode' }));
    expect(modes.getByRole('radio', { name: 'Normal' }).getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector('.readout__mode')!.textContent).toBe('D');
    fireEvent.click(modes.getByRole('radio', { name: 'Sport' }));
    expect(saved(store).driveMode).toBe('sport');
    expect(document.querySelector('.readout__mode')!.textContent).toBe('S');
    // Another car: the same setting (an electric car shows its own state).
    fireEvent.click(screen.getByRole('radio', { name: /Tesla/ }));
    expect(within(screen.getByRole('radiogroup', { name: 'Drive mode' })).getByRole('radio', { name: 'Sport' }).getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector('.readout__mode')!.textContent).toBe('EV');
    first.view.unmount();
    // A reload keeps it, on every car.
    store.set(SETTINGS_KEY, JSON.stringify({ ...saved(store), activeVehicleId: SKODA }));
    renderWith(store);
    expect(within(screen.getByRole('radiogroup', { name: 'Drive mode' })).getByRole('radio', { name: 'Sport' }).getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector('.readout__mode')!.textContent).toBe('S');
  });

  it('driving keys keep working after using the cluster buttons (no key is taken over)', async () => {
    renderWith();
    fireEvent.click(screen.getByRole('button', { name: 'Next cluster layout' }));
    screen.getByRole('button', { name: 'Next cluster layout' }).focus();
    await frames();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyUp(window, { key: 'ArrowRight' });
    expect(cluster().dataset.target).toBe('1');
    // ArrowRight is shift up: the paddle readout moved to 2nd and Manual mode was selected.
    expect(document.querySelector('.paddles__gear-value')!.textContent).toBe('2/8');
  });
});
