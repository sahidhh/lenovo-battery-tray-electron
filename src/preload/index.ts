import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, type Api } from '../shared/ipc';

// Sandboxed preload: this file must stay a single CJS file that requires only "electron".
// Never expose ipcRenderer itself: each function below sends one fixed channel.
const api: Api = {
  getView: () => ipcRenderer.invoke(CHANNELS.getView),
  saveHotkeys: (hotkeys) => ipcRenderer.invoke(CHANNELS.saveHotkeys, hotkeys),
  setCapturing: (on) => ipcRenderer.invoke(CHANNELS.setCapturing, on),
  setOpenAtLogin: (on) => ipcRenderer.invoke(CHANNELS.setOpenAtLogin, on),
  copyDiag: () => ipcRenderer.invoke(CHANNELS.copyDiag),
  onState: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('onState needs a function');
    const listener = (_e: unknown, view: Parameters<typeof callback>[0]): void => callback(view);
    ipcRenderer.on(CHANNELS.state, listener);
    return () => { ipcRenderer.removeListener(CHANNELS.state, listener); };
  },
};

contextBridge.exposeInMainWorld('api', api);
