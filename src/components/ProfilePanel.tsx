import { useRef, useState, type ReactNode } from 'react';
import { resolveGap } from '../assist/accGap';
import { defaultGapFor } from '../assist/factoryAcc';
import { TRAFFIC_MODES } from '../assist/road';
import { changedBindings } from '../input/bindings';
import { findVehicle } from '../data/vehicles';
import { useApp, type ImportOutcome } from '../state/AppState';
import { PROFILE_VERSION, parseProfileFile, profileFileName, type ParsedProfile } from '../storage/profile';
import { CLUSTER_LAYOUTS } from '../storage/settings';
import { isStockGearing } from '../tuning/gearing';
import { isStock } from '../tuning/tuning';
import { Icon } from './Icon';
import { Button, Panel, Toggle } from './ui';

const DRAG_LABEL = { eighth: '⅛ mile', quarter: '¼ mile', half: '½ mile', km: '1 km' } as const;

/** Name of a car for the summary (a car no longer in the data shows its id). */
const carName = (id: string) => findVehicle(id)?.shortName ?? id;

/**
 * What the app remembers on this device (the user profile), with a backup to a file and a restore from one.
 * Everything listed is saved as it changes; nothing here needs a save button.
 */
export function ProfilePanel() {
  const app = useApp();
  const s = app.settings;
  const [includeResults, setIncludeResults] = useState(true);
  const [pending, setPending] = useState<{ name: string; text: string; parsed: Extract<ParsedProfile, { ok: true }> } | null>(null);
  const [message, setMessage] = useState<{ tone: 'good' | 'warning'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const tuned = Object.entries(s.tunings).filter(([id, t]) => {
    const spec = findVehicle(id);
    return spec && !isStock(spec, t);
  });
  const geared = tuned.filter(([, t]) => !isStockGearing(t.gearing)).length;
  const bindings = changedBindings(app.controls);
  const bindingText = (['keyboard', 'pad', 'wheel'] as const)
    .map((d) => (bindings[d] ? `${bindings[d]} ${d === 'pad' ? 'controller' : d}` : null))
    .filter(Boolean)
    .join(' · ');
  const gap = resolveGap(s.accGap, defaultGapFor(s.activeVehicleId));
  const traffic = TRAFFIC_MODES.find((m) => m.value === s.liveTraffic.mode)?.label ?? s.liveTraffic.mode;
  const road = `${s.liveTraffic.road.preset === 'taiwan' ? 'Taiwan' : 'Autobahn'} ${s.liveTraffic.road.limitKmh === null ? 'no limit' : `${s.liveTraffic.road.limitKmh} km/h`}`;
  const created = new Date(app.profile.createdAt);

  const exportFile = () => {
    const file = app.exportProfile(includeResults);
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = profileFileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage({ tone: 'good', text: `Profile exported${includeResults ? ` with ${app.results.length} saved result${app.results.length === 1 ? '' : 's'}` : ''}.` });
  };

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    const text = await file.text();
    const parsed = parseProfileFile(text);
    if (!parsed.ok) {
      setPending(null);
      setMessage({ tone: 'warning', text: `${file.name}: ${parsed.error}` });
      return;
    }
    setPending({ name: file.name, text, parsed });
  };

  const restore = () => {
    if (!pending) return;
    const r: ImportOutcome = app.importProfile(pending.text);
    setPending(null);
    if (!r.ok) {
      setMessage({ tone: 'warning', text: r.error });
      return;
    }
    const parts = [r.settings ? 'settings and car tunes' : null, r.controls ? 'control bindings' : null, r.results ? `${r.results} saved result${r.results === 1 ? '' : 's'}` : null].filter(Boolean);
    const text = `Restored ${parts.join(', ') || 'nothing (the file was empty)'}${r.newer ? `. The file is from a newer version (profile v${r.version}); what this version does not know is kept for it` : ''}.`;
    setMessage({ tone: 'good', text });
    app.notify('Profile restored', 'good');
  };

  return (
    <Panel title="Your profile" subtitle={`Profile v${app.profile.version}${app.profile.newer ? ' (saved by a newer version)' : ''} · on this device since ${created.toLocaleDateString()}`}>
      <p className="help">
        Everything below is saved on this device as you change it and comes back the next time you open the simulator, also after an update. Export a
        backup to keep it safe or to move it to another device.
      </p>
      {app.readOnly && (
        <div className="callout callout--warning" role="note">
          <Icon name="warning" size={18} />
          <span>
            The profile saved on this device was made by a newer version of the simulator (profile v{app.profile.version}). This version shows what it
            can read but saves nothing, so the newer profile stays intact: changes last until the page closes, and restoring a backup is turned off here.
          </span>
        </div>
      )}
      {!app.persistent && !app.readOnly && (
        <div className="callout callout--warning" role="note">
          <Icon name="warning" size={18} />
          <span>This browser is not saving (private browsing or storage turned off): changes last until the page closes. Export a backup to keep them.</span>
        </div>
      )}
      <dl className="profile__list">
        <Item label="Active car">{carName(s.activeVehicleId)}</Item>
        <Item label="Car tunes">
          {tuned.length === 0
            ? 'All stock'
            : `${tuned.length} car${tuned.length === 1 ? '' : 's'} tuned (${tuned
                .slice(0, 3)
                .map(([id]) => carName(id))
                .join(', ')}${tuned.length > 3 ? ', …' : ''})${geared ? ` · ${geared} with custom gearing` : ''}`}
        </Item>
        <Item label="Control bindings">{bindingText ? `Changed: ${bindingText}` : 'All defaults'}</Item>
        <Item label="Driving">
          {s.shiftMode === 'auto' ? 'Automatic' : 'Manual'} · {s.driveMode === 'sport' ? 'Sport' : 'Normal'} · cluster {s.clusterLayout + 1} of {CLUSTER_LAYOUTS} · sound{' '}
          {s.sound ? 'on' : 'off'}
        </Item>
        <Item label="Traffic and road">
          {traffic} · {road} · seed #{s.liveTraffic.seed}
        </Item>
        <Item label="ACC following gap">{gap.label}</Item>
        <Item label="Tests">
          {s.launch === 'brake-boost' ? 'Brake-boost' : 'Standard'} launch · {s.timingBasis === 'rollout-1ft' ? '1-ft rollout' : 'from brake release'}
          {s.testCompare ? ` · compare ${carName(s.testCompare.vehicleId)}${s.testCompare.variant === 'stock' ? ' (stock)' : ''}` : ''}
        </Item>
        <Item label="Drag race">
          {carName(s.dragLanes[0].vehicleId)}
          {s.dragLanes[0].variant === 'stock' ? ' (stock)' : ''} vs {carName(s.dragLanes[1].vehicleId)}
          {s.dragLanes[1].variant === 'stock' ? ' (stock)' : ''} · {DRAG_LABEL[s.dragDistance]}
        </Item>
        <Item label="Dyno">
          {s.dyno.cars.length ? s.dyno.cars.map(carName).join(', ') : 'No cars'} · {s.dyno.measure === 'wheel' ? 'wheel' : 'crank'}
          {s.dyno.table ? ' · table' : ''}
          {s.dyno.showStock ? '' : ' · no stock baseline'}
        </Item>
        <Item label="Favourites">{s.favorites.length || 'None'}</Item>
        <Item label="Saved results">{app.results.length || 'None'}</Item>
      </dl>

      <div className="profile__actions">
        <Toggle checked={includeResults} onChange={setIncludeResults} label={`Include saved results (${app.results.length})`} />
        <Button icon="download" variant="primary" onClick={exportFile}>
          Export profile
        </Button>
        <Button icon="save" onClick={() => fileRef.current?.click()} disabled={app.readOnly}>
          Restore from file…
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          aria-label="Profile file to restore"
          onChange={(e) => {
            void chooseFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      {pending && (
        <div className="callout callout--warning profile__confirm" role="alertdialog" aria-label="Confirm restore">
          <Icon name="warning" size={18} />
          <span>
            {pending.parsed.kind === 'results'
              ? `${pending.name} holds ${pending.parsed.results?.length ?? 0} saved result${pending.parsed.results?.length === 1 ? '' : 's'}; they are added to yours.`
              : `Restore ${pending.name} (profile v${pending.parsed.version})? It replaces ${[pending.parsed.settings ? 'your settings and car tunes' : null, pending.parsed.controls ? 'your control bindings' : null].filter(Boolean).join(' and ') || 'nothing'}${pending.parsed.results?.length ? `, and adds its ${pending.parsed.results.length} saved result${pending.parsed.results.length === 1 ? '' : 's'} to yours` : ''}.${pending.parsed.version > PROFILE_VERSION ? ' It is from a newer version of the simulator.' : ''}`}
          </span>
          <Button variant="primary" onClick={restore}>
            Restore
          </Button>
          <Button variant="ghost" onClick={() => setPending(null)}>
            Cancel
          </Button>
        </div>
      )}
      {message && (
        <p className={`profile__message is-${message.tone}`} role="status">
          {message.text}
        </p>
      )}
    </Panel>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="profile__item">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
