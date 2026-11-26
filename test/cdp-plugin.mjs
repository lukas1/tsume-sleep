// Drives the CrossPoint plugin page in headless Chrome over CDP.
// Usage: node cdp-plugin.mjs <base-url> <plugin-name> <out-prefix> [action-args-json]
//   - loads <base>/plugins, waits for the plugin card,
//   - screenshots the page (as-loaded),
//   - clicks "Generate pack" (or runs a JS snippet from the 4th arg),
//   - waits for the status line, screenshots again, prints results as JSON.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const [base, plugin, outPrefix, extraJs] = process.argv.slice(2);
if (!base || !plugin || !outPrefix) {
  console.error('usage: cdp-plugin.mjs <base-url> <plugin> <out-prefix> [js]');
  process.exit(2);
}
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;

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

async function waitFor(ws, predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (Date.now() > deadline) throw new Error('timeout waiting for ' + label);
    const r = await send(ws, ++seq, 'Runtime.evaluate', {
      expression: predicate, returnByValue: true, awaitPromise: true
    });
    const v = r.result.value;
    if (v !== undefined && v !== null && v !== false) return v;
    await sleep(500);
  }
}

let seq = 0;

async function main() {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=/tmp/cdp-profile-' + process.pid,
    '--window-size=900,1400',
    'about:blank'
  ], { stdio: 'ignore' });

  let target;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/json/list');
      const list = await r.json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch (e) { /* not up yet */ }
    await sleep(250);
  }
  if (!target) { console.error('chrome did not start'); process.exit(1); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res) => ws.addEventListener('open', res));
  await send(ws, ++seq, 'Runtime.enable', {});
  await send(ws, ++seq, 'Page.enable', {});
  await send(ws, ++seq, 'Page.navigate', { url: base + '/plugins' });

  await waitFor(ws,
    `!!document.getElementById('plugin-${plugin}') || !!document.querySelector('#empty-state:not([hidden])')`,
    20000, 'plugin card');

  const shot = async (name) => {
    const r = await send(ws, ++seq, 'Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(r.data, 'base64');
    const fs = await import('node:fs');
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
      return /Wrote \\d+ images|Generate failed|Could not list|No data files/i.test(t) ? t : null;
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
  ws.close();
  chrome.kill();
}

main().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
