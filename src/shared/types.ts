export type ChargeMode = 'Normal' | 'Conservation' | 'RapidCharge';
export type PowerMode = 'Auto' | 'Cool' | 'Performance';
export type HotkeyAction = 'toggle-conservation' | 'toggle-rapid' | 'power-step';
export interface DeviceState {
  charge: ChargeMode | null;              // null = not readable
  caps: { conservation: boolean; rapid: boolean };
  power: { mode: PowerMode | null; available: PowerMode[] } | null; // null = absent
  readAt: number;                         // epoch ms
}
export interface AppConfig {
  hotkeys: Record<HotkeyAction, string>;  // Electron accelerator, '' = off
  pollSeconds: number;                    // 0 = off, else 10..3600
}
