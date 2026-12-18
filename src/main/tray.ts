import { Menu, Notification, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { NOT_WINDOWS_TEXT, type Controller, type ControllerView } from '../core/controller';
import { buildMenu } from '../core/menu-model';
import type { UpdateState } from '../core/update-state';

export const NOTIFY_TITLE = 'Lenovo battery';
export const HOVER_MAX_AGE_MS = 5000;

export interface TrayDeps {
  controller: Controller;
  /** Absolute path of a tray icon, by name: tray-normal, tray-conservation, tray-rapid. */
  iconPath: (name: string) => string;
  onQuit: () => void;
  /** Opens the settings window. Without it the Settings item stays disabled. */
  onSettings?: () => void;
  /** Auto-update source. Without it the update item is not shown. */
  updater?: { state(): UpdateState; activate(): void };
}

export function iconName(view: ControllerView): string {
  switch (view.state?.charge) {
    case 'Conservation': return 'tray-conservation';
    case 'RapidCharge': return 'tray-rapid';
    default: return 'tray-normal';
  }
}

export function tooltipText(view: ControllerView): string {
  if (view.error === 'not-windows') return NOT_WINDOWS_TEXT;
  const s = view.state;
  const lines = [`Charge: ${s?.charge ?? 'unknown'}`];
  if (s?.power) lines.push(`Power: ${s.power.mode ?? 'unknown'}`);
  return lines.join('\n');
}

/** Thin adapter: all decisions live in the controller and the menu model. */
export function createTrayAdapter(deps: TrayDeps): Tray {
  const { controller, iconPath, onQuit, onSettings, updater } = deps;
  const image = (name: string) => nativeImage.createFromPath(iconPath(name));

  const template = (view: ControllerView): MenuItemConstructorOptions[] =>
    buildMenu(view, updater?.state()).map((m) => {
      const opt: MenuItemConstructorOptions = {
        id: m.id, label: m.label, type: m.type, checked: m.checked, enabled: m.enabled, visible: m.visible,
      };
      if (m.id.startsWith('charge:')) {
        const mode = m.id.slice('charge:'.length);
        opt.click = () => { void controller.setCharge(mode as Parameters<Controller['setCharge']>[0]); };
      } else if (m.id.startsWith('power:')) {
        const mode = m.id.slice('power:'.length);
        opt.click = () => { void controller.setPower(mode as Parameters<Controller['setPower']>[0]); };
      } else if (m.id === 'settings') {
        if (onSettings) opt.click = onSettings;
        else opt.enabled = false;
      } else if (m.id === 'update') {
        opt.click = () => { updater?.activate(); };
      } else if (m.id === 'quit') {
        opt.click = onQuit;
      }
      return opt;
    });

  const tray = new Tray(image(iconName(controller.view())));
  const paint = (v: ControllerView): void => {
    if (tray.isDestroyed()) return;
    tray.setToolTip(tooltipText(v));
    tray.setImage(image(iconName(v)));
  };
  paint(controller.view());

  tray.on('click', () => { void controller.runAction('toggle-conservation'); });
  tray.on('right-click', () => {
    // Pop up from the cache first. The shown menu is never rebuilt; the next open sees the refresh.
    tray.popUpContextMenu(Menu.buildFromTemplate(template(controller.view())));
    void controller.refresh();
  });
  tray.on('mouse-enter', () => { void controller.refresh(HOVER_MAX_AGE_MS); });

  controller.onChange(paint);
  controller.onNotify((message) => { new Notification({ title: NOTIFY_TITLE, body: message }).show(); });
  return tray;
}
