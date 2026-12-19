import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_INTERVAL_MS, FIRST_CHECK_MS } from '../../src/core/update-state';
import { createUpdater, type AutoUpdaterLike } from '../../src/main/updater';

function fake() {
  const handlers: Record<string, (...a: any[]) => void> = {};
  const au = {
    autoDownload: false, autoInstallOnAppQuit: false, allowPrerelease: true, allowDowngrade: true,
    checkForUpdates: vi.fn(() => Promise.resolve(null)),
    quitAndInstall: vi.fn(),
    on: vi.fn((e: string, cb: (...a: any[]) => void) => { handlers[e] = cb; }),
  };
  return { au: au as AutoUpdaterLike & typeof au, emit: (e: string, ...a: unknown[]) => handlers[e]?.(...a) };
}
const setup = (enabled = true) => {
  const f = fake();
  const notify = vi.fn();
  const log = vi.fn();
  const u = createUpdater({ enabled, currentVersion: '1.0.0', autoUpdater: f.au, notify, log });
  return { ...f, notify, log, u };
};

describe('updater', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('makes no call and no timer when disabled', () => {
    const { au, u } = setup(false);
    vi.advanceTimersByTime(CHECK_INTERVAL_MS * 2);
    u.activate();
    expect(au.checkForUpdates).not.toHaveBeenCalled();
    expect(au.on).not.toHaveBeenCalled();
    expect(u.state().status).toBe('disabled');
  });

  it('sets the safe options', () => {
    const { au } = setup();
    expect(au).toMatchObject({ autoDownload: true, autoInstallOnAppQuit: true, allowPrerelease: false, allowDowngrade: false });
  });

  it('checks at 30 s, then every 6 hours, and stops at quit', () => {
    const { au, u } = setup();
    vi.advanceTimersByTime(FIRST_CHECK_MS - 1);
    expect(au.checkForUpdates).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(au.checkForUpdates).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(CHECK_INTERVAL_MS);
    expect(au.checkForUpdates).toHaveBeenCalledTimes(2);
    u.stop();
    vi.advanceTimersByTime(CHECK_INTERVAL_MS * 3);
    expect(au.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('restarts only when the user activates a ready update', () => {
    const { au, emit, u } = setup();
    u.activate();
    emit('update-available', { version: '1.1.0' });
    emit('update-downloaded', { version: '1.1.0' });
    expect(u.state()).toEqual({ status: 'ready', version: '1.1.0' });
    expect(au.quitAndInstall).not.toHaveBeenCalled();
    u.activate();
    expect(au.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it('a failed check logs once, shows nothing and the next check runs', async () => {
    const { au, emit, log, notify, u } = setup();
    au.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
    vi.advanceTimersByTime(FIRST_CHECK_MS);
    emit('error', new Error('offline'));
    await Promise.resolve();
    expect(log).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
    expect(u.state().status).toBe('failed');
    vi.advanceTimersByTime(CHECK_INTERVAL_MS);
    expect(au.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('a failed menu check notifies once', async () => {
    const { au, emit, notify, u } = setup();
    au.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
    u.activate();
    emit('error', new Error('offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(notify.mock.calls).toEqual([['The update failed. Try again later.']]);
  });

  it('a failed install is logged and shown, and the update stays ready', () => {
    const { emit, log, notify, u } = setup();
    vi.advanceTimersByTime(FIRST_CHECK_MS);
    emit('update-downloaded', { version: '1.1.0' });
    emit('error', new Error('spawn failed'));
    expect(log).toHaveBeenCalledWith('update failed: spawn failed');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(u.state().status).toBe('ready');
  });

  it('handles a rejected download promise', async () => {
    const { au, log, u } = setup();
    au.checkForUpdates.mockResolvedValueOnce({ downloadPromise: Promise.reject(new Error('net')) } as never);
    vi.advanceTimersByTime(FIRST_CHECK_MS);
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledWith('update failed: net');
    expect(u.state().status).toBe('failed');
  });

  it('notifies the latest version only for a menu check', () => {
    const { emit, notify, u } = setup();
    vi.advanceTimersByTime(FIRST_CHECK_MS);
    emit('update-not-available');
    expect(notify).not.toHaveBeenCalled();
    u.activate();
    emit('update-not-available');
    expect(notify).toHaveBeenCalledWith('You have the latest version (1.0.0)');
  });
});
