/**
 * 通过 CDP 截取真实桌面应用界面，输出实验报告截图
 * 运行：node tools/capture-screenshot.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = path.join(root, "desktop", "node_modules", "electron", "dist", "electron.exe");
const docs = path.join(root, "docs");
fs.mkdirSync(docs, { recursive: true });
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const PORT = 9336;
const child = spawn(exe, [path.join(root, "desktop"), `--remote-debugging-port=${PORT}`], { env, stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function page() {
  for (let i = 0; i < 60; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const p = l.find(t => t.type === "page" && t.webSocketDebuggerUrl);
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  throw new Error("调试端口未就绪");
}
const ws = new WebSocket((await page()).webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0;
const pending = new Map();
ws.onmessage = ev => {
  const d = JSON.parse(ev.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); }
};
const cdp = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = expression => cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });

await sleep(1500);
await ev(`nebulaApp.playAt(0)`);
await sleep(600);
await ev(`document.getElementById('logDrawer').classList.remove('open')`);
let shot = await cdp("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(docs, "screenshot-main.png"), Buffer.from(shot.data, "base64"));

// 切换到歌词 Tab 再截一张
await ev(`document.querySelector('[data-tab="lyrics"]').click()`);
await sleep(400);
shot = await cdp("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(docs, "screenshot-lyrics.png"), Buffer.from(shot.data, "base64"));

console.log("已生成 docs/screenshot-main.png 与 docs/screenshot-lyrics.png");
await sleep(200);
child.kill(); ws.close();
