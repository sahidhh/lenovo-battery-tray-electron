import { contextBridge } from 'electron';

// Sandboxed preload: this file must stay a single CJS file that requires only "electron".
// Later steps add IPC wrappers here. Never expose ipcRenderer itself.
contextBridge.exposeInMainWorld('api', {
  bridgeVersion: 1,
});
