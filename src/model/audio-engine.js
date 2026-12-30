/**
 * Model 层：音频引擎封装
 * 统一封装 Web Audio 实时合成、本地文件解码播放与 WAV 兼容通道，
 * 向控制器暴露 load / play / pause / stop / seek / setVolume / dispose 等接口。
 */
(function (global) {
  "use strict";

  const N = global.Nebula;
  const EQ_FREQS = [60, 250, 1000, 4000, 12000];

  class AudioEngine {
    constructor(logger) {
      this.logger = logger;
      this.ctx = null;
      this.gain = null;
      this.analyser = null;
      this.freqData = null;
      this.eqFilters = [];
      this.sourceNodes = [];
      this.eqGains = [0, 0, 0, 0, 0];
      this.volume = 0.7;
      this.mode = "none";        // 'live' | 'wav' | 'file' | 'none'
      this.track = null;
      this.startedAt = 0;
      this.offset = 0;
      this.playing = false;

      this.fileAudio = new Audio();
      this.wavAudio = new Audio();
      this.fileAudio.addEventListener("ended", () => this._emitEnded());
      this.wavAudio.addEventListener("ended", () => this._emitEnded());
      this.fileAudio.addEventListener("error", () => this._emitError("本地音频解码失败，文件可能已损坏或格式不支持"));
      this.wavAudio.addEventListener("error", () => this._emitError("兼容性音频播放失败"));
    }
    onEnded(fn) { this._onEnded = fn; }
    onError(fn) { this._onError = fn; }
    _emitEnded() { if (this._onEnded) this._onEnded(); }
    _emitError(msg) { if (this._onError) this._onError(msg); }

    ensureCtx() {
      if (this.ctx) return this.ctx;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error("当前环境不支持 Web Audio API");
      this.ctx = new Ctx();
      this.eqFilters = EQ_FREQS.map((f, i) => {
        const bq = this.ctx.createBiquadFilter();
        bq.type = i === 0 ? "lowshelf" : i === EQ_FREQS.length - 1 ? "highshelf" : "peaking";
        bq.frequency.value = f; bq.Q.value = 1; bq.gain.value = 0;
        return bq;
      });
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.volume;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      const fileNode = this.ctx.createMediaElementSource(this.fileAudio);
      let node = fileNode;
      this.eqFilters.forEach(f => { node.connect(f); node = f; });
      node.connect(this.gain);
      this.gain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.applyEq();
      this.logger.info("初始化音频引擎", `Web Audio ${this.ctx.sampleRate}Hz`);
      return this.ctx;
    }

    applyEq() {
      this.eqFilters.forEach((f, i) => { f.gain.value = this.eqGains[i] || 0; });
    }
    setEq(gains) {
      this.eqGains = gains.slice();
      this.applyEq();
      this.logger.info("调整均衡器", gains.map(g => g + "dB").join(" / "));
    }
    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.gain) this.gain.gain.value = this.volume;
      this.wavAudio.volume = this.volume;
    }
    getFrequencyData() {
      if (this.analyser && this.freqData) {
        this.analyser.getByteFrequencyData(this.freqData);
        return this.freqData;
      }
      return null;
    }

    stopSources() {
      this.sourceNodes.forEach(n => { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} });
      this.sourceNodes = [];
    }

    /** 将合成曲目调度到给定 AudioContext（实时通道或离线渲染共用） */
    _schedule(ctx, demo, startOffset, dest) {
      const t0 = ctx.currentTime + 0.05, beat = 60 / demo.bpm;
      this.startedAt = t0 - startOffset;
      demo.chords.forEach((ch, i) => ch.forEach(semi => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.value = demo.root * Math.pow(2, semi / 12) / 2;
        const cs = t0 + i * beat * 4 + startOffset, ce = cs + beat * 4;
        g.gain.setValueAtTime(0, cs);
        g.gain.linearRampToValueAtTime(.06, cs + .4);
        g.gain.linearRampToValueAtTime(0, ce - .2);
        if (ce > t0) { o.connect(g); g.connect(dest); o.start(Math.max(cs, t0)); o.stop(ce); this.sourceNodes.push(o); }
      }));
      for (let loop = 0; loop < 2; loop++)
        demo.pattern.forEach((semi, i) => {
          const t = t0 + (loop * demo.pattern.length + i) * beat + startOffset;
          if (t < ctx.currentTime) return;
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = demo.wave; o.frequency.value = demo.root * Math.pow(2, semi / 12);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(.16, t + .02);
          g.gain.exponentialRampToValueAtTime(.001, t + beat * .92);
          o.connect(g); g.connect(dest); o.start(t); o.stop(t + beat);
          this.sourceNodes.push(o);
        });
    }

    /** 加载曲目并尝试开始播放；返回实际使用的通道 */
    async load(track, offset = 0) {
      this.stopSources();
      this.fileAudio.pause();
      this.wavAudio.pause();
      this.track = track;
      this.offset = offset;
      this.playing = false;

      if (track.kind === "file") {
        this.ensureCtx();
        let live = this.ctx.state === "running";
        if (!live) { try { await this.ctx.resume(); live = this.ctx.state === "running"; } catch (e) {} }
        this.fileAudio.src = track.url;
        this.fileAudio.currentTime = offset;
        try { await this.fileAudio.play(); } catch (err) {
          throw new Error("音频设备被占用或浏览器阻止了播放：" + err.message);
        }
        this.mode = "file";
        this.playing = true;
        return "file";
      }

      // 内置演示曲目：优先实时合成，被拦截则降级为 WAV 离线渲染
      try {
        const ctx = this.ensureCtx();
        let live = ctx.state === "running";
        if (!live) { try { await ctx.resume(); live = ctx.state === "running"; } catch (e) {} }
        if (live) {
          this._schedule(ctx, track.demo, offset, this.gain);
          this.mode = "live";
          this.playing = true;
          this.logger.info("播放演示曲目", `${track.title} [Web Audio 实时合成]`);
          return "live";
        }
      } catch (e) { this.logger.warn("Web Audio 不可用，启用兼容通道", e.message); }

      if (!track._wavUrl) track._wavUrl = await N.renderDemoWav(track.demo, this.gain, this.ctx);
      this.wavAudio.src = track._wavUrl;
      this.wavAudio.volume = this.volume;
      this.wavAudio.currentTime = offset;
      try { await this.wavAudio.play(); } catch (err) {
        throw new Error("音频输出被环境拦截：" + err.message);
      }
      this.mode = "wav";
      this.playing = true;
      this.logger.info("播放演示曲目", `${track.title} [WAV 兼容通道]`);
      return "wav";
    }

    play(track, offset = this.offset) {
      if (track) return this.load(track, offset);
      this.playing = true;
      if (this.mode === "file") return this.fileAudio.play();
      if (this.mode === "wav") return this.wavAudio.play();
      return this.load(this.track, offset);
    }
    pause() {
      if (!this.playing) return;
      this.offset = this.getPosition();
      if (this.mode === "live") this.stopSources();
      else if (this.mode === "wav") this.wavAudio.pause();
      else if (this.mode === "file") this.fileAudio.pause();
      this.playing = false;
      this.logger.info("暂停", `${this.track ? this.track.title : ""} @ ${this.offset.toFixed(1)}s`);
    }
    stop() {
      this.stopSources();
      this.fileAudio.pause(); this.wavAudio.pause();
      this.playing = false;
      this.offset = 0;
      if (this.mode === "file") this.fileAudio.currentTime = 0;
      if (this.mode === "wav") this.wavAudio.currentTime = 0;
      this.logger.info("停止", this.track ? this.track.title : "");
    }
    seek(sec) {
      const dur = this.getDuration();
      sec = Math.max(0, Math.min(sec, Math.max(0, dur - 0.1)));
      this.offset = sec;
      if (this.mode === "file") { this.fileAudio.currentTime = sec; return; }
      if (this.mode === "wav") { this.wavAudio.currentTime = sec; return; }
      if (this.playing && this.track) return this.load(this.track, sec);
    }
    getPosition() {
      if (!this.track) return 0;
      if (this.mode === "file") return this.fileAudio.currentTime || 0;
      if (this.mode === "wav") return this.wavAudio.currentTime || 0;
      if (!this.playing || !this.ctx) return this.offset;
      // startedAt 已减去 startOffset，此处不能再叠加 offset，否则跳转后位置翻倍
      return Math.min(Math.max(0, this.ctx.currentTime - this.startedAt), this.getDuration());
    }
    getDuration() { return this.track ? (this.track.duration || 0) : 0; }

    /** 关闭窗口时释放音频句柄与 Blob URL，避免资源泄漏 */
    dispose() {
      this.stopSources();
      this.fileAudio.pause(); this.wavAudio.pause();
      this.fileAudio.removeAttribute("src");
      this.wavAudio.removeAttribute("src");
      this.tracksToRevoke = [];
      if (this.ctx) { this.ctx.close().catch(() => {}); this.ctx = null; }
      this.logger.info("释放音频资源", "窗口关闭 / 程序退出");
    }
  }

  N.AudioEngine = AudioEngine;
  N.EQ_FREQS = EQ_FREQS;
})(window);
