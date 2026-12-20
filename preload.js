const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED = /^(overlay|app|capture|rec|lib|doc|file|clip|drag|settings|scroll|redact|steps|guide):/;
const check = (ch) => { if (!ALLOWED.test(ch)) throw new Error(`Channel not allowed: ${ch}`); };

contextBridge.exposeInMainWorld('kadraj', {
  invoke: (ch, ...args) => { check(ch); return ipcRenderer.invoke(ch, ...args); },
  send: (ch, ...args) => { check(ch); ipcRenderer.send(ch, ...args); },
  on: (ch, fn) => {
    check(ch);
    const l = (_e, ...args) => fn(...args);
    ipcRenderer.on(ch, l);
    return () => ipcRenderer.removeListener(ch, l);
  },
});
