/**
 * Named driving actions. Every input device (keyboard, controller, wheel)
 * maps onto these, so Live Drive — and later driving modes — read actions,
 * never raw keys or buttons.
 */
export type AnalogAction = 'throttle' | 'brake' | 'steer';
export type DigitalAction =
  | 'shiftUp'
  | 'shiftDown'
  | 'shiftMode'
  | 'neutral'
  | 'laneLeft'
  | 'laneRight'
  | 'autoDrive'
  | 'cruiseSet'
  | 'cruiseResume'
  | 'cruiseCancel'
  | 'cruiseUp'
  | 'cruiseDown'
  | 'boost'
  | 'reset';
export type ActionId = AnalogAction | DigitalAction;

export type ActionGroup = 'Pedals' | 'Steering' | 'Gears' | 'Lanes' | 'Assists' | 'Session';

export interface ActionDef {
  id: ActionId;
  label: string;
  group: ActionGroup;
  /** Pedals 0…1, steering −1…1 (signed), or a press that acts once. */
  kind: 'pedal' | 'steer' | 'press';
  /** Shown under the label. */
  hint?: string;
}

export const ACTIONS: readonly ActionDef[] = [
  { id: 'throttle', label: 'Throttle', group: 'Pedals', kind: 'pedal', hint: 'Analog on triggers and wheel pedals; full on a key or button' },
  { id: 'brake', label: 'Brake', group: 'Pedals', kind: 'pedal', hint: 'Any brake input cancels Auto Drive and cruise' },
  { id: 'steer', label: 'Steering', group: 'Steering', kind: 'steer', hint: 'Signed value captured and previewed for future steering features' },
  { id: 'shiftUp', label: 'Shift up', group: 'Gears', kind: 'press' },
  { id: 'shiftDown', label: 'Shift down', group: 'Gears', kind: 'press' },
  { id: 'shiftMode', label: 'Automatic / manual', group: 'Gears', kind: 'press' },
  { id: 'neutral', label: 'Neutral (N) on / off', group: 'Gears', kind: 'press', hint: 'At any speed: coast with the engine free to rev; again to drive' },
  { id: 'laneLeft', label: 'Change lane left', group: 'Lanes', kind: 'press' },
  { id: 'laneRight', label: 'Change lane right', group: 'Lanes', kind: 'press' },
  { id: 'autoDrive', label: 'Auto Drive on / off', group: 'Assists', kind: 'press' },
  { id: 'cruiseSet', label: 'Cruise SET', group: 'Assists', kind: 'press' },
  { id: 'cruiseResume', label: 'Cruise RESUME', group: 'Assists', kind: 'press' },
  { id: 'cruiseCancel', label: 'Cruise CANCEL', group: 'Assists', kind: 'press' },
  { id: 'cruiseUp', label: 'Cruise speed +', group: 'Assists', kind: 'press' },
  { id: 'cruiseDown', label: 'Cruise speed −', group: 'Assists', kind: 'press' },
  { id: 'boost', label: 'Boost (e.g. N Grin Boost)', group: 'Assists', kind: 'press' },
  { id: 'reset', label: 'Reset the drive', group: 'Session', kind: 'press' },
];

export const ACTION_GROUPS: readonly ActionGroup[] = ['Pedals', 'Steering', 'Gears', 'Lanes', 'Assists', 'Session'];

export function actionDef(id: ActionId): ActionDef {
  return ACTIONS.find((a) => a.id === id)!;
}

/** Actions that repeat while a key is held (the cruise speed steps); every other press acts once. */
export const REPEATING: ReadonlySet<ActionId> = new Set<ActionId>(['cruiseUp', 'cruiseDown']);
