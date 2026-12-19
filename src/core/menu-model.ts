import type { ChargeMode, PowerMode } from '../shared/types';
import type { ControllerView } from './controller';
import { updateMenuItem, type UpdateState } from './update-state';

export interface MenuItem {
  id: string;
  label: string;
  type: 'normal' | 'radio';
  checked: boolean;
  enabled: boolean;
  visible: boolean;
}

export const POWER_LABELS: Record<PowerMode, string> = {
  Auto: 'Intelligent Cooling (Auto)',
  Cool: 'Battery Saving (Cool)',
  Performance: 'Extreme Performance (Performance)',
};

const CHARGE_ITEMS: { mode: ChargeMode; label: string }[] = [
  { mode: 'Conservation', label: 'Conservation' },
  { mode: 'RapidCharge', label: 'Rapid charge' },
  { mode: 'Normal', label: 'Normal' },
];
const POWER_ORDER: PowerMode[] = ['Auto', 'Cool', 'Performance'];

const item = (id: string, label: string, p: Partial<MenuItem> = {}): MenuItem => ({
  id, label, type: 'normal', checked: false, enabled: true, visible: true, ...p,
});
const quit = (): MenuItem => item('quit', 'Quit');
const tail = (update?: UpdateState): MenuItem[] => [
  item('settings', 'Settings'),
  ...(update && update.status !== 'disabled' ? [item('update', '', updateMenuItem(update))] : []),
  quit(),
];

export function buildMenu(view: ControllerView, update?: UpdateState): MenuItem[] {
  if (view.error === 'not-windows') {
    return [item('status', 'Needs a Lenovo laptop on Windows', { enabled: false }), quit()];
  }
  if (view.error === 'driver-missing') {
    return [item('status', 'Lenovo Energy driver not found', { enabled: false }), ...tail(update)];
  }

  const s = view.state;
  const out: MenuItem[] = [item('header:charge', 'Battery charging', { enabled: false })];
  // Electron checks the first radio item when none is checked, so an unknown mode uses plain items.
  const chargeType = s?.charge ? 'radio' : 'normal';
  for (const { mode, label } of CHARGE_ITEMS) {
    const visible = mode !== 'RapidCharge' || (s?.caps.rapid ?? false);
    const capable = mode === 'Normal' || (mode === 'Conservation' ? s?.caps.conservation : s?.caps.rapid);
    out.push(item(`charge:${mode}`, label, {
      type: chargeType,
      checked: s?.charge === mode,
      enabled: !!s && !!capable && !view.busy,
      visible,
    }));
  }

  const power = s?.power ?? null;
  const section = !!power && power.available.length > 0;
  out.push(item('header:power', 'Power mode', { enabled: false, visible: section }));
  for (const mode of POWER_ORDER) {
    out.push(item(`power:${mode}`, POWER_LABELS[mode], {
      type: power?.mode ? 'radio' : 'normal',
      checked: power?.mode === mode,
      enabled: !view.busy,
      visible: section && !!power?.available.includes(mode),
    }));
  }

  out.push(...tail(update));
  return out;
}
