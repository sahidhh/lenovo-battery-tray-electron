import type { ChargeMode, PowerMode } from '../shared/types';

export type PsCommand =
  | { cmd: 'diag' | 'toggle-conservation' | 'toggle-rapid' | 'power-step' }
  | { cmd: 'set'; mode: ChargeMode }
  | { cmd: 'power-set'; mode: PowerMode };
export interface PsResult { code: number; stdout: string; stderr: string; timedOut: boolean }
export type PsRunner = (c: PsCommand) => Promise<PsResult>;
