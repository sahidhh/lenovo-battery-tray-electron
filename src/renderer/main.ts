import type { Api } from '../shared/ipc';

declare global {
  interface Window {
    api: Api;
  }
}

const app = document.getElementById('app');
if (app) app.textContent = 'Lenovo Battery Tray';
// The smoke test reads this flag to prove the renderer script ran under the CSP.
document.body.dataset.ready = 'true';

export {};
