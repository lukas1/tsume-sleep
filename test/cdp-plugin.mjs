#!/usr/bin/env node
// Drives the CrossPoint plugin page in headless Chrome over CDP.
// Usage: node cdp-plugin.mjs <base-url> <plugin-name> <out-prefix> [action-args-json]
//   - loads <base>/plugins, waits for the plugin card,
//   - screenshots the page (as-loaded),
//   - clicks "Generate pack" (or runs a JS snippet from the 4th arg),
//   - waits for the status line, screenshots again, prints results as JSON.
//
// Chrome resolution: $CHROME_BIN, then a browser on PATH (google-chrome,
// chromium, …), then a platform default path. The debug port defaults to a
// free port (set $CDP_PORT to force one). The browser profile lives in a
// temporary folder that is removed afterwards.
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';

const [base, plugin, outPrefix, extraJs] = process.argv.slice(2);
if (!base || !plugin || !outPrefix) {
  console.error('usage: cdp-plugin.mjs <base-url> <plugin> <out-prefix> [js]');
  process.exit(2);
}

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const cmd of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    const r = spawnSync('which', [cmd], { stdio: 'ignore' });
    if (r.status === 0) return cmd;
  }
  for (const p of [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', // macOS
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function pickPort() {
  if (process.env.CDP_PORT) return Promise.resolve(Number(process.env.CDP_PORT));
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function send(ws, id, method, params) {
  return new Promise((resolve, reject) => {
    const handler = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id === id) {
        ws.removeEventListener('message', handler);
        if (msg.error) reject(new Error(method + ': ' + JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

// Evaluates `predicate` every 500 ms. The predicate signals "not ready yet"
// by returning null (or undefined) — the explicit wait sentinel. Every other
// value is a result and is returned as-is, including falsy ones (0, '',
// false): treating those as "keep waiting" would be a trap for predicates
// whose legitimate answer is a falsy value.
async function waitFor(ws, predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (Date.now() > deadline) throw new Error('timeout waiting for ' + label);
    const r = await send(ws, ++seq, 'Runtime.evaluate', {
      expression: predicate, returnByValue: true, awaitPromise: true
    });
    const v = r.result.value;
    if (v !== undefined && v !== null) return v;
    await sleep(500);
  }
}

let seq = 0;

async function main() {
  const CHROME = findChrome();
  if (!CHROME) {
    throw new Error('Chrome/Chromium not found — set CHROME_BIN to the browser binary ' +
      '(e.g. CHROME_BIN=/usr/bin/chromium)');
  }
  const PORT = await pickPort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-profile-'));

  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profileDir,
    '--window-size=900,1400',
    'about:blank'
  ], { stdio: 'ignore' });

  let target;
  let ws;
  try {
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/json/list');
        const list = await r.json();
        target = list.find((t) => t.type === 'page');
        if (target) break;
      } catch (e) { /* not up yet */ }
      await sleep(250);
    }
    if (!target) throw new Error('chrome did not start');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res) => ws.addEventListener('open', res));
    await send(ws, ++seq, 'Runtime.enable', {});
    await send(ws, ++seq, 'Page.enable', {});
    await send(ws, ++seq, 'Page.navigate', { url: base + '/plugins' });

    await waitFor(ws,
      `(() => {
        if (document.getElementById('plugin-${plugin}')) return true;
        const empty = document.querySelector('#empty-state:not([hidden])');
        return empty ? (empty.textContent.trim() || 'empty-state') : null;
      })()`,
      20000, 'plugin card');

    const shot = async (name) => {
      const r = await send(ws, ++seq, 'Page.captureScreenshot', { format: 'png' });
      const buf = Buffer.from(r.data, 'base64');
      fs.writeFileSync(outPrefix + '-' + name + '.png', buf);
    };

    const cardHtml = await send(ws, ++seq, 'Runtime.evaluate', {
      expression: `(() => {
        const c = document.getElementById('plugin-${plugin}');
        return c ? c.innerText : 'CARD NOT FOUND';
      })()`, returnByValue: true
    });
    console.log('--- plugin card text (as loaded) ---');
    console.log(cardHtml.result.value);
    await shot('before');

    const click = await send(ws, ++seq, 'Runtime.evaluate', {
      expression: `(() => {
        const c = document.getElementById('plugin-${plugin}');
        const btn = [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Generate pack');
        if (!btn) return 'NO BUTTON';
        btn.click();
        return 'clicked';
      })()`, returnByValue: true
    });
    console.log('click:', click.result.value);

    let status;
    try {
      status = await waitFor(ws, `(() => {
        const c = document.getElementById('plugin-${plugin}');
        if (!c) return null;
        const ps = [...c.querySelectorAll('p')];
        const p = ps[ps.length - 1];
        const t = (p && p.textContent.trim()) || '';
        return /Wrote \\d+ images?|Generate failed|Could not list|No data files/i.test(t) ? t : null;
      })()`, 180000, 'generation to finish');
    } catch (e) {
      status = 'TIMED OUT waiting for generation';
    }
    console.log('status:', status);

    if (extraJs) {
      const r = await send(ws, ++seq, 'Runtime.evaluate', {
        expression: extraJs, returnByValue: true
      });
      console.log('extra:', JSON.stringify(r.result.value));
    }

    await shot('after');
  } finally {
    if (ws) { try { ws.close(); } catch (e) { /* already closed */ } }
    chrome.kill();
    await sleep(300);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  }
}

main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
