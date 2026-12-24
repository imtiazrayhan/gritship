import { contextBridge } from 'electron';

// The page reaches the system only through what is listed here. It needs nothing yet.
contextBridge.exposeInMainWorld('gritship', {});
