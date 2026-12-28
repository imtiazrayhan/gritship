import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { expect, it } from 'vitest';

const electron = path.resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');

// Browser storage is scoped to the custom origin in Electron. A normal Chromium tab
// or a mocked session cannot tell whether the previous build left anything there.
it.skipIf(!fs.existsSync(electron))(
  'starts each local browser workflow with clean storage',
  async () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-camera-'));
    try {
      const site = path.join(temp, 'site');
      fs.mkdirSync(site);
      fs.writeFileSync(
        path.join(site, 'index.html'),
        `<!doctype html>
      <input id="search" oninput="this.dataset.query=this.value">
      <button id="find" onclick="document.querySelector('output').textContent=document.querySelector('input').dataset.query">Find</button>
      <output data-testid="result"></output>
      <script>if(localStorage.visited) document.querySelector('button').remove(); localStorage.visited='yes';</script>`,
      );
      const entry = path.join(temp, 'run.ts');
      fs.writeFileSync(
        entry,
        `
      import {camera} from ${JSON.stringify(path.resolve('src/main/camera.ts'))};
      import {parseWorkflow,exampleWorkflow} from ${JSON.stringify(path.resolve('src/shared/workflow.ts'))};
      import {app} from 'electron';
      app.dock.hide();
      app.on('window-all-closed',()=>{});
      app.whenReady().then(async()=>{
        const run = source=>camera.run(${JSON.stringify(site)},parseWorkflow(source));
        const steps=await Promise.all([run(exampleWorkflow),run(exampleWorkflow),run('open /absent/\\nexpect #ready')]);
        console.log('Steps '+JSON.stringify(steps));
        app.exit(0);
      }).catch(error=>{console.error(error);app.exit(1)});
    `,
      );
      const outDir = path.join(temp, 'out');
      await build({
        configFile: false,
        logLevel: 'silent',
        publicDir: false,
        build: {
          ssr: entry,
          outDir,
          rolldownOptions: {
            external: ['electron'],
            output: { format: 'cjs', entryFileNames: 'run.cjs' },
          },
        },
      });
      const result = execFileSync(
        electron,
        ['--user-data-dir=' + path.join(temp, 'user'), path.join(outDir, 'run.cjs')],
        {
          encoding: 'utf8',
          timeout: 30000,
          env: { ...process.env, HOME: temp },
        },
      );
      expect(result).toContain('Steps [0,0,null]');
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  },
  45000,
);
