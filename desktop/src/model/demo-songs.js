/**
 * Model 层：内置演示曲目与歌词（原创合成，无版权问题）
 * 同时提供 WAV 离线渲染编码器，用作 Web Audio 被禁用时的兼容通道。
 */
(function (global) {
  "use strict";

  const DEMOS = [
    {
      title: "星空下的旋律", artist: "Nebula 合成音源",
      bpm: 84, root: 261.63, wave: "sine",
      pattern: [0,4,7,12, 7,4, 0,4, 5,9,12, 9,5, 2,5],
      chords: [[0,4,7],[-3,2,5],[-5,0,4],[-7,-3,2]],
      lyrics: [
        [0,   "♪ 星空下的旋律"],
        [4.3, "夜色温柔 铺满整条街道"],
        [8.6, "晚风轻轻 哼唱着走调的歌"],
        [14.3,"星光落进 未合上的窗"],
        [20,  "梦在云端 慢慢发了芽"],
        [25.7,"♪ ……"],
        [31.4,"夜色温柔 铺满整条街道"],
        [37.1,"星光落进 未合上的窗"],
        [42.8,"梦在云端 慢慢发了芽"],
      ]
    },
    {
      title: "霓虹雨夜", artist: "Nebula 合成音源",
      bpm: 108, root: 220, wave: "triangle",
      pattern: [0,7,12,7, 3,10,15,10, -2,5,10,5, 3,7,12,7],
      chords: [[0,3,7],[-4,0,3],[-2,2,5],[0,3,7]],
      lyrics: [
        [0,   "♪ 霓虹雨夜"],
        [3.3, "雨点敲打着霓虹招牌"],
        [7.8, "城市倒影在积水里摇摆"],
        [13.3,"车灯划过 湿漉漉的夜"],
        [18.9,"心事被冲刷得干干净净"],
        [24.4,"♪ ……"],
        [28.9,"雨点敲打着霓虹招牌"],
        [34.4,"心事被冲刷得干干净净"],
      ]
    },
    {
      title: "晨光序曲", artist: "Nebula 合成音源",
      bpm: 96, root: 293.66, wave: "sine",
      pattern: [0,4,9,4, 7,4, 2,4, 0,5,9,5, 7,5, 4,5],
      chords: [[0,4,7],[2,5,9],[-3,2,5],[0,4,7]],
      lyrics: [
        [0,   "♪ 晨光序曲"],
        [3.8, "第一缕光 翻过山丘"],
        [8.8, "露珠在叶尖轻轻点头"],
        [13.8,"新的一天 迈开脚步"],
        [18.8,"所有美好 都在路上等候"],
        [23.8,"♪ ……"],
        [27.5,"露珠在叶尖轻轻点头"],
        [32.5,"所有美好 都在路上等候"],
      ]
    },
    {
      title: "月下潮汐", artist: "Nebula 合成音源",
      bpm: 72, root: 196, wave: "sine",
      pattern: [0,7,12,16, 12,7, -5,2, 0,7,14,7, 5,2, -3,0],
      chords: [[0,4,9],[-5,0,4],[-7,-3,2],[-3,2,7]],
      lyrics: [
        [0,    "♪ 月下潮汐"],
        [5,    "月亮把海面 熨成一面银镜"],
        [10,   "潮水一遍遍 念着旧的名字"],
        [16.7, "沙滩上脚印 被温柔带走"],
        [23.4, "只在礁石上 留下一句晚安"],
        [30,   "♪ ……"],
        [35,   "潮水一遍遍 念着旧的名字"],
        [41.7, "只在礁石上 留下一句晚安"],
        [48.4, "梦退潮时 星星都亮了"],
      ]
    }
  ];

  const demoDuration = d => 60 / d.bpm * d.pattern.length * 2;

  function audioBufferToWav(buffer) {
    const numCh = buffer.numberOfChannels, sr = buffer.sampleRate;
    const len = buffer.length * numCh * 2 + 44;
    const ab = new ArrayBuffer(len), view = new DataView(ab);
    const wstr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    wstr(0, "RIFF"); view.setUint32(4, len - 8, true); wstr(8, "WAVE");
    wstr(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true); view.setUint32(24, sr, true);
    view.setUint32(28, sr * numCh * 2, true); view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true); wstr(36, "data"); view.setUint32(40, len - 44, true);
    let off = 44;
    const chs = [];
    for (let c = 0; c < numCh; c++) chs.push(buffer.getChannelData(c));
    for (let i = 0; i < buffer.length; i++)
      for (let c = 0; c < numCh; c++) {
        let v = Math.max(-1, Math.min(1, chs[c][i]));
        view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7FFF, true); off += 2;
      }
    return ab;
  }

  /** 将曲目离线渲染为 WAV Blob URL（不需要用户手势，用作兼容通道） */
  async function renderDemoWav(demo, dest, ctx) {
    const sr = ctx ? ctx.sampleRate : 44100;
    const dur = demoDuration(demo) + 0.3;
    const octx = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
    const t0 = 0.05, beat = 60 / demo.bpm;
    demo.chords.forEach((ch, i) => ch.forEach(semi => {
      const o = octx.createOscillator(), g = octx.createGain();
      o.type = "sine"; o.frequency.value = demo.root * Math.pow(2, semi / 12) / 2;
      const cs = t0 + i * beat * 4, ce = cs + beat * 4;
      g.gain.setValueAtTime(0, cs);
      g.gain.linearRampToValueAtTime(.06, cs + .4);
      g.gain.linearRampToValueAtTime(0, ce - .2);
      o.connect(g); g.connect(dest); o.start(cs); o.stop(ce);
    }));
    for (let loop = 0; loop < 2; loop++)
      demo.pattern.forEach((semi, i) => {
        const t = t0 + (loop * demo.pattern.length + i) * beat;
        const o = octx.createOscillator(), g = octx.createGain();
        o.type = demo.wave; o.frequency.value = demo.root * Math.pow(2, semi / 12);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(.16, t + .02);
        g.gain.exponentialRampToValueAtTime(.001, t + beat * .92);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + beat);
      });
    const buf = await octx.startRendering();
    return URL.createObjectURL(new Blob([audioBufferToWav(buf)], { type: "audio/wav" }));
  }

  global.Nebula = global.Nebula || {};
  global.Nebula.DEMOS = DEMOS;
  global.Nebula.demoDuration = demoDuration;
  global.Nebula.audioBufferToWav = audioBufferToWav;
  global.Nebula.renderDemoWav = renderDemoWav;
})(window);
