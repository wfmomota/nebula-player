/**
 * 自动化冒烟测试：通过 Chrome DevTools Protocol 驱动真实 Electron 窗口
 * 运行：node tests/smoke.mjs
 * 覆盖实验清单 T01–T09（状态机、播放控制、进度、音量、列表、异常、资源释放）
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = path.join(root, "desktop", "node_modules", "electron", "dist", "electron.exe");
const PORT = 9333;

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(exe, [path.join(root, "desktop"), `--remote-debugging-port=${PORT}`], {
  env, stdio: "ignore",
});

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find(t => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error("Electron 调试端口未就绪");
}

let ws, id = 0;
const pending = new Map();
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}
ws = new WebSocket((await getPage()).webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = ev => {
  const data = JSON.parse(ev.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.error ? reject(new Error(data.error.message)) : resolve(data.result);
  }
};
await cdp("Runtime.enable");
ws.onmessage = ev => {
  const data = JSON.parse(ev.data);
  if (data.method === "Runtime.exceptionThrown")
    console.error("PAGE ERROR:", data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text);
  if (data.method === "Runtime.consoleAPICalled" && data.params.type === "error")
    console.error("CONSOLE ERROR:", data.params.args.map(a => a.value || a.description).join(" "));
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.error ? reject(new Error(data.error.message)) : resolve(data.result);
  }
};

async function evaluate(expression) {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description || ""));
  return r.result.value;
}

const results = [];
async function test(code, name, fn) {
  try {
    const ok = await fn();
    results.push({ code, name, ok, note: ok === true ? "通过" : String(ok) });
    console.log(`${ok === true ? "PASS" : "WARN"}  ${code} ${name}${ok === true ? "" : " -> " + ok}`);
  } catch (e) {
    results.push({ code, name, ok: false, note: e.message });
    console.log(`FAIL  ${code} ${name} -> ${e.message}`);
  }
}

await sleep(1200);

await test("T01", "加载与初始状态", async () => {
  const s = await evaluate(`({hasApp: !!window.nebulaApp, state: nebulaApp.machine.state, size: nebulaApp.playlist.size, logs: nebulaApp.logger.entries.length})`);
  return s.hasApp && s.state === "IDLE" && s.size === 4 ? true : JSON.stringify(s);
});

await test("T02", "播放状态转换", async () => {
  await evaluate(`nebulaApp.playAt(0)`);
  await sleep(400);
  const s = await evaluate(`({state: nebulaApp.machine.state, playing: nebulaApp.engine.playing, mode: nebulaApp.engine.mode})`);
  return s.state === "PLAYING" && s.playing ? true : JSON.stringify(s);
});

await test("T03", "暂停 / 停止（位置归零）", async () => {
  await sleep(300);
  await evaluate(`nebulaApp.pause()`);
  const p = await evaluate(`nebulaApp.engine.getPosition()`);
  const st1 = await evaluate(`nebulaApp.machine.state`);
  await evaluate(`nebulaApp.stop()`);
  const st2 = await evaluate(`nebulaApp.machine.state`);
  const p2 = await evaluate(`nebulaApp.engine.getPosition()`);
  return st1 === "PAUSED" && p > 0 && st2 === "STOPPED" && p2 === 0 ? true : `pause=${st1}@${p} stop=${st2}@${p2}`;
});

await test("T04", "进度条跳转", async () => {
  await evaluate(`nebulaApp.playAt(0)`);
  await evaluate(`nebulaApp.seek(5)`);
  await sleep(150);
  const p = await evaluate(`nebulaApp.engine.getPosition()`);
  return Math.abs(p - 5) < 1.2 ? true : `pos=${p}`;
});

await test("T05", "音量调节与静音恢复", async () => {
  await evaluate(`nebulaApp.engine.setVolume(0.3)`);
  const v1 = await evaluate(`nebulaApp.engine.volume`);
  await evaluate(`document.getElementById('btnMute').click()`);
  const v2 = await evaluate(`nebulaApp.engine.volume`);
  await evaluate(`document.getElementById('btnMute').click()`);
  const v3 = await evaluate(`nebulaApp.engine.volume`);
  return Math.abs(v1 - .3) < .01 && v2 === 0 && v3 > 0 ? true : `${v1}/${v2}/${v3}`;
});

await test("T06", "快速连续点击播放（防重复实例）", async () => {
  await evaluate(`nebulaApp.stop(); nebulaApp.play(); nebulaApp.play(); nebulaApp.play();`);
  await sleep(300);
  const s = await evaluate(`({state: nebulaApp.machine.state, nodes: nebulaApp.engine.sourceNodes.length})`);
  return s.state === "PLAYING" && s.nodes <= 80 ? true : JSON.stringify(s);
});

await test("T07", "非法状态转换防护", async () => {
  await evaluate(`nebulaApp.stop()`);
  const ok = await evaluate(`(() => { try { nebulaApp.machine.transition('PAUSE'); return false; } catch(e) { return true; } })()`);
  return ok === true ? true : "未拦截非法转换";
});

await test("T08", "删除当前曲目与边界", async () => {
  await evaluate(`nebulaApp.playAt(0)`);
  await evaluate(`nebulaApp.removeAt(0)`);
  const s = await evaluate(`({state: nebulaApp.machine.state, size: nebulaApp.playlist.size, playing: nebulaApp.engine.playing})`);
  return s.state === "STOPPED" && !s.playing && s.size === 3 ? true : JSON.stringify(s);
});

await test("T09", "日志记录格式与资源释放", async () => {
  const entries = await evaluate(`nebulaApp.logger.entries`);
  const fmtOk = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (INFO|WARN|ERROR) /.test(entries[0] || "");
  await evaluate(`nebulaApp.dispose()`);
  const ctx = await evaluate(`nebulaApp.engine.ctx`);
  return fmtOk && ctx === null ? true : `fmt=${fmtOk} ctx=${ctx}`;
});

const passed = results.filter(r => r.ok === true).length;
console.log(`\n结果：${passed}/${results.length} 通过`);
await sleep(300);
child.kill();
ws.close();
process.exit(passed === results.length ? 0 : 1);
