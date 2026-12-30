/**
 * 生成两种不同格式的原创音频素材（WAV + MP3），无版权风险
 * 运行：node tools/generate-assets.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// lamejs 打包版在调用 lamejs() 后把 Mp3Encoder 挂到全局函数对象上
vm.runInThisContext(fs.readFileSync(path.join(root, "tools", "node_modules", "lamejs", "lame.all.js"), "utf8"));
const lamejs = globalThis.lamejs;
const outDir = path.join(root, "assets");
fs.mkdirSync(outDir, { recursive: true });

const SR = 44100;

function synth(demo, duration) {
  const len = Math.floor(duration * SR);
  const left = new Float32Array(len), right = new Float32Array(len);
  const beat = 60 / demo.bpm;
  const noteFreq = semi => demo.root * Math.pow(2, semi / 12);

  // 和弦铺底
  demo.chords.forEach((ch, i) => ch.forEach((semi, k) => {
    const f = noteFreq(semi) / 2;
    const s = Math.floor((i * beat * 4) * SR), e = Math.min(len, Math.floor((i * beat * 4 + beat * 4) * SR));
    for (let n = s; n < e; n++) {
      const t = (n - s) / SR, env = Math.min(1, t / .4) * Math.min(1, (e - n) / SR / .2);
      const v = Math.sin(2 * Math.PI * f * n / SR) * .05 * env;
      left[n] += v * (k % 2 ? .85 : 1); right[n] += v * (k % 2 ? 1 : .85);
    }
  }));

  // 主旋律（两遍）
  const totalNotes = demo.pattern.length * 2;
  for (let j = 0; j < totalNotes; j++) {
    const semi = demo.pattern[j % demo.pattern.length];
    const s = Math.floor(j * beat * SR), e = Math.min(len, Math.floor((j + .92) * beat * SR));
    const f = noteFreq(semi);
    for (let n = s; n < e; n++) {
      const t = (n - s) / SR, env = Math.min(1, t / .02) * Math.exp(-t * 2.6);
      const ph = 2 * Math.PI * f * n / SR;
      const v = (demo.wave === "triangle" ? (2 / Math.PI) * Math.asin(Math.sin(ph)) : Math.sin(ph)) * .16 * env;
      left[n] += v * .95; right[n] += v * 1.05;
    }
  }
  return { left, right, len };
}

function toInt16(f32, len) {
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32767)));
  return out;
}

function writeWav(left, right, len, file) {
  const numCh = 2, dataBytes = len * numCh * 2, buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(numCh, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(dataBytes, 40);
  const l = toInt16(left, len), r = toInt16(right, len);
  for (let i = 0; i < len; i++) {
    buf.writeInt16LE(l[i], 44 + i * 4);
    buf.writeInt16LE(r[i], 44 + i * 4 + 2);
  }
  fs.writeFileSync(file, buf);
}

function writeMp3(left, right, len, file, kbps = 128) {
  const encoder = new lamejs.Mp3Encoder(2, SR, kbps);
  const l = toInt16(left, len), r = toInt16(right, len);
  const chunks = [];
  for (let i = 0; i < len; i += 1152) {
    const buf = encoder.encodeBuffer(l.subarray(i, i + 1152), r.subarray(i, i + 1152));
    if (buf.length) chunks.push(Buffer.from(buf));
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(Buffer.from(tail));
  fs.writeFileSync(file, Buffer.concat(chunks));
}

// 素材 1：WAV —— 星空下的旋律（截取 16 秒）
const a = synth({
  bpm: 84, root: 261.63, wave: "sine",
  pattern: [0,4,7,12, 7,4, 0,4, 5,9,12, 9,5, 2,5],
  chords: [[0,4,7],[-3,2,5],[-5,0,4],[-7,-3,2]],
}, 16);
writeWav(a.left, a.right, a.len, path.join(outDir, "starlight-theme.wav"));

// 素材 2：MP3 —— 霓虹雨夜（完整 17.8 秒）
const b = synth({
  bpm: 108, root: 220, wave: "triangle",
  pattern: [0,7,12,7, 3,10,15,10, -2,5,10,5, 3,7,12,7],
  chords: [[0,3,7],[-4,0,3],[-2,2,5],[0,3,7]],
}, 60 / 108 * 16 * 2 + 1);
writeMp3(b.left, b.right, b.len, path.join(outDir, "neon-rain-theme.mp3"));

console.log("已生成素材：");
for (const f of fs.readdirSync(outDir)) {
  const s = fs.statSync(path.join(outDir, f));
  console.log(`  assets/${f}  ${(s.size / 1024).toFixed(1)} KB`);
}
