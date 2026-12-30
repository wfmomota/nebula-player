/**
 * Controller 层：绑定事件、执行状态机转换并协调 Model 与 View。
 * 事件流：用户操作 → 事件回调 → 控制器 → 模型更新 → 界面刷新。
 */
(function (global) {
  "use strict";

  const N = global.Nebula;
  const $ = N.$;
  const fmt = N.fmt;

  class Controller {
    constructor() {
      this.logger = new N.Logger();
      this.machine = new N.StateMachine(N.PlayerState.IDLE);
      this.playlist = new N.PlaylistModel();
      this.engine = new N.AudioEngine(this.logger);
      this.view = new N.View();
      this.favs = new Set();
      this.filter = "all";
      this.keyword = "";
      this.tab = "queue";
      this.shuffle = false;
      this.repeat = 0;    // 0 列表循环，1 单曲循环
      this.busy = false;  // 防止快速连续点击产生多个音频实例

      this.logger.on(line => this.view.appendLog(line));
      this.engine.onEnded(() => this.handleEnded());
      this.engine.onError(msg => this.handleError(msg));

      this.initDemos();
      this.bindEvents();
      this.view.renderState(this.machine, this.playlist.size, false);
      this.view.renderProgress(0, 0);
      this.refresh();
      this.view.startViz(this.engine, () => this.engine.playing, () => this.tick());
      this.logger.info("应用启动", "Nebula Player v1.0.0");
      this.view.toast("空格播放/暂停 · Ctrl+O 打开文件 · 点击 ? 查看快捷键");
    }

    /* ---------- 初始化内置演示曲目 ---------- */
    initDemos() {
      N.DEMOS.forEach((d, i) => {
        this.playlist.add({
          id: "demo-" + i, kind: "demo", title: d.title, artist: d.artist,
          duration: N.demoDuration(d), lyrics: d.lyrics, demo: d
        });
      });
      this.playlist.setCurrent(0);
    }

    /* ---------- 界面刷新（唯一出口） ---------- */
    refresh() {
      const track = this.playlist.current;
      this.view.renderTrack(track, track && this.favs.has(track.id));
      this.view.renderState(this.machine, this.playlist.size, this.engine.playing);
      this.view.renderPlaylist(
        this.playlist.tracks, this.playlist.currentIndex, this.engine.playing,
        this.favs, this.filter, this.keyword,
        (i, mode) => mode === "delete" ? this.removeAt(i) : this.playAt(i),
        i => this.toggleFav(i)
      );
      this.view.renderLyrics(track, this.engine.getPosition(), true, this.tab);
    }

    tick() {
      if (!this.view.dragging) this.view.renderProgress(this.engine.getPosition(), this.engine.getDuration());
      this.view.renderLyrics(this.playlist.current, this.engine.getPosition(), false, this.tab);
      // 实时合成模式下，<audio> 的 ended 不会触发，需主动检测曲目结束
      if (this.engine.playing && this.engine.mode === "live" &&
          this.engine.getDuration() > 0 &&
          this.engine.getPosition() >= this.engine.getDuration() - 0.1) {
        this.handleEnded();
      }
    }

    /* ---------- 核心业务动作 ---------- */
    openFiles(fileList) {
      const files = [...(fileList || [])];
      if (!files.length) return;
      let added = 0;
      files.forEach(f => {
        const validType = f.type.startsWith("audio/") || /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name);
        if (!validType) { this.logger.warn("格式不支持", f.name); return; }
        if (!f.size) { this.logger.warn("空文件已跳过", f.name); return; }
        const track = {
          kind: "file", title: f.name.replace(/\.[^.]+$/, ""), artist: "本地文件",
          duration: 0, ext: (f.name.split(".").pop() || ""), url: URL.createObjectURL(f)
        };
        this.playlist.add(track);
        added++;
        this.logger.info("打开文件", f.name);
        // 异步探测真实时长，捕获损坏文件
        const probe = new Audio();
        probe.preload = "metadata";
        probe.src = track.url;
        probe.onloadedmetadata = () => {
          track.duration = isFinite(probe.duration) ? probe.duration : 0;
          this.refresh();
        };
        probe.onerror = () => {
          this.logger.error("解码失败", f.name);
          this.playlist.remove(this.playlist.tracks.indexOf(track));
          this.view.toast(`「${f.name}」无法解码，已跳过`);
          this.refresh();
        };
      });
      if (!added) { this.view.toast("未找到受支持的音频文件"); return; }
      try { this.machine.transition("OPEN"); } catch (e) {}
      this.view.toast(`已导入 ${added} 首`);
      this.refresh();
    }

    async playAt(index, offset = 0) {
      const track = this.playlist.get(index);
      if (!track) { this.view.toast("播放列表为空"); this.logger.warn("空列表点击播放"); return; }
      if (this.busy) { this.logger.warn("忽略并发播放请求", "防止重复音频实例"); return; }
      this.busy = true;
      try {
        // 若状态机不允许（如 IDLE → SELECT 无定义），先走 PLAY；若已在 PLAYING 则允许切曲
        if (!this.machine.can("SELECT")) this.machine.transition("PLAY");
        else this.machine.transition("SELECT");
        this.playlist.setCurrent(index);
        this.engine.offset = offset;
        await this.engine.load(track, offset);
        this.logger.info("开始播放", track.title);
        this.refresh();
      } catch (err) {
        this.handleError(err.message);
        try { this.machine.transition("STOP"); } catch (e) {}
        this.refresh();
      } finally { this.busy = false; }
    }

    async play() {
      if (!this.playlist.size) {
        this.view.toast("播放列表为空，请先打开文件");
        this.logger.warn("空列表点击播放");
        return;
      }
      if (this.busy) return;
      if (this.machine.state === N.PlayerState.PLAYING) {
        this.logger.warn("重复播放请求已忽略", "状态机约束：播放中不可再次播放");
        return;
      }
      try { this.machine.transition("PLAY"); } catch (e) { return; }
      this.busy = true;
      try {
        const track = this.playlist.current;
        await this.engine.play(track, this.engine.offset);
        this.logger.info("开始播放", track.title);
      } catch (err) {
        this.handleError(err.message);
        try { this.machine.transition("STOP"); } catch (e) {}
      } finally { this.busy = false; this.refresh(); }
    }

    pause() {
      if (!this.machine.can("PAUSE")) return;
      this.machine.transition("PAUSE");
      this.engine.pause();
      this.refresh();
    }

    stop() {
      if (!this.machine.can("STOP")) return;
      this.machine.transition("STOP");
      this.engine.stop();
      this.refresh();
    }

    togglePlay() {
      if (this.machine.state === N.PlayerState.PLAYING) this.pause();
      else this.play();
    }

    next() {
      if (!this.playlist.size) return;
      if (this.repeat === 1) { this.playAt(this.playlist.currentIndex, 0); return; }
      const i = this.playlist.nextIndex(this.shuffle);
      this.playAt(i, 0);
    }
    prev() {
      if (!this.playlist.size) return;
      if (this.engine.getPosition() > 3) { this.seek(0); return; }
      this.playAt(this.playlist.prevIndex(), 0);
    }
    handleEnded() {
      if (this.machine.state !== N.PlayerState.PLAYING) return;
      this.machine.transition("ENDED");
      this.logger.info("播放结束", this.playlist.current ? this.playlist.current.title : "");
      if (this.repeat === 1) { this.playAt(this.playlist.currentIndex, 0); return; }
      if (!this.playlist.size) { this.machine.transition("CLEAR"); this.refresh(); return; }
      this.playAt(this.playlist.nextIndex(this.shuffle), 0);
    }

    seek(sec) {
      if (!this.playlist.current) return;
      this.engine.seek(sec);
      this.tick();
    }

    removeAt(index) {
      const t = this.playlist.get(index);
      if (!t) return;
      if (index === this.playlist.currentIndex) {
        if (this.machine.can("STOP")) this.machine.transition("STOP");
        this.engine.stop();
      }
      this.playlist.remove(index);
      if (!this.playlist.size) this.machine.transition("CLEAR");
      this.favs.delete(t.id);
      this.logger.info("移除曲目", t.title);
      this.refresh();
    }

    clearLocal() {
      const count = this.playlist.tracks.filter(t => t.kind === "file").length;
      if (!count) { this.view.toast("队列中没有本地文件"); return; }
      const cur = this.playlist.current;
      if (cur && cur.kind === "file") {
        if (this.machine.can("STOP")) this.machine.transition("STOP");
        this.engine.stop();
      }
      this.playlist.clear(t => t.kind === "demo");
      this.playlist.setCurrent(0);
      this.logger.info("清空本地文件", `${count} 首`);
      this.view.toast(`已移除 ${count} 个本地文件`);
      this.refresh();
    }

    toggleFav(index) {
      const t = this.playlist.get(index);
      if (!t) return;
      this.favs.has(t.id) ? this.favs.delete(t.id) : this.favs.add(t.id);
      this.logger.info("收藏切换", `${t.title} ${this.favs.has(t.id) ? "♥" : "♡"}`);
      this.refresh();
    }

    handleError(msg) {
      this.logger.error("播放异常", msg);
      this.view.toast(msg);
      if (msg.includes("环境拦截")) this.view.showBlockBanner();
    }

    /* ---------- 事件绑定 ---------- */
    bindEvents() {
      // 标题栏窗口控制（Electron 无边框窗口）
      document.querySelectorAll(".traffic span").forEach(s => s.addEventListener("click", () => {
        if (!window.nebula) return;
        window.nebula.control(s.classList.contains("r") ? "close" : s.classList.contains("y") ? "min" : "max");
      }));

      // 工具按钮
      $("btnPlay").onclick = () => this.play();
      $("btnPause").onclick = () => this.pause();
      $("btnStop").onclick = () => this.stop();
      $("btnPrev").onclick = () => this.prev();
      $("btnNext").onclick = () => this.next();
      $("btnShuffle").onclick = () => this.setShuffle(!this.shuffle);
      $("btnRepeat").onclick = () => {
        this.repeat = (this.repeat + 1) % 2;
        $("btnRepeat").textContent = this.repeat === 1 ? "🔂" : "🔁";
        $("btnRepeat").classList.toggle("on", this.repeat === 1);
        this.view.toast(this.repeat === 1 ? "单曲循环" : "列表循环");
        this.logger.info("循环模式", this.repeat === 1 ? "单曲循环" : "列表循环");
      };
      $("btnMini").onclick = () => this.view.toast(this.view.toggleMini() ? "迷你模式" : "已还原");
      $("btnHelp").onclick = () => $("helpMask").classList.add("open");
      $("helpClose").onclick = () => $("helpMask").classList.remove("open");
      $("helpMask").addEventListener("click", e => { if (e.target === $("helpMask")) $("helpMask").classList.remove("open"); });

      $("btnFav").onclick = () => this.toggleFav(this.playlist.currentIndex);
      $("btnEq").onclick = () => { $("eqDrawer").classList.toggle("open"); $("btnEq").classList.toggle("on"); };
      $("btnOpen").onclick = () => $("fileInput").click();
      $("btnImport").onclick = () => $("fileInput").click();
      $("btnClear").onclick = () => this.clearLocal();
      $("fileInput").addEventListener("change", e => { this.openFiles(e.target.files); e.target.value = ""; });

      // 菜单：文件(F) / 播放(P) / 帮助(H)
      $("menuOpen").onclick = () => $("fileInput").click();
      $("menuStop").onclick = () => this.stop();
      $("menuNext").onclick = () => this.next();
      $("menuHelp").onclick = () => $("helpMask").classList.add("open");
      $("btnLog").onclick = () => { $("logDrawer").classList.toggle("open"); $("btnLog").classList.toggle("on"); };

      // 右侧 Tab
      document.querySelectorAll(".rp-tab").forEach(b => b.onclick = () => {
        document.querySelectorAll(".rp-tab").forEach(x => x.classList.remove("active"));
        b.classList.add("active");
        this.tab = b.dataset.tab;
        $("tabQueue").style.display = this.tab === "queue" ? "" : "none";
        $("tabLyrics").style.display = this.tab === "lyrics" ? "" : "none";
        this.view.renderLyrics(this.playlist.current, this.engine.getPosition(), true, this.tab);
      });

      // 侧边栏导航与主题
      document.querySelectorAll(".nav-item").forEach(n => n.onclick = () => {
        document.querySelectorAll(".nav-item").forEach(x => x.classList.remove("active"));
        n.classList.add("active");
        this.filter = n.dataset.nav;
        this.refresh();
      });
      $("themeRow").addEventListener("click", e => {
        const sw = e.target.closest(".swatch"); if (!sw) return;
        document.querySelectorAll(".swatch").forEach(s => s.classList.remove("on"));
        sw.classList.add("on");
        this.view.setTheme(sw.dataset.c1, sw.dataset.c2);
        this.logger.info("切换主题", sw.dataset.c1);
      });
      $("searchBox").addEventListener("input", e => { this.keyword = e.target.value; this.refresh(); });

      // 进度条拖动：拖动期间暂停定时器回写，避免互相干扰
      const progress = $("progress");
      progress.addEventListener("pointerdown", e => {
        this.view.dragging = true;
        progress.setPointerCapture(e.pointerId);
        this.onSeekMove(e);
      });
      progress.addEventListener("pointermove", e => {
        const p = Math.max(0, Math.min(1, (e.clientX - progress.getBoundingClientRect().left) / progress.clientWidth));
        $("tip").style.left = p * 100 + "%";
        $("tip").textContent = fmt(p * this.engine.getDuration());
        if (this.view.dragging) this.onSeekMove(e);
      });
      progress.addEventListener("pointerup", e => {
        if (this.view.dragging) { this.onSeekMove(e); this.view.dragging = false; }
      });

      // 音量与静音
      const vol = $("vol");
      const applyVol = () => {
        this.engine.setVolume(vol.value / 100);
        vol.style.setProperty("--pct", vol.value + "%");
      };
      vol.addEventListener("input", applyVol);
      applyVol();
      $("btnMute").onclick = () => {
        if (+vol.value > 0) { this._savedVol = vol.value; vol.value = 0; }
        else vol.value = this._savedVol || 70;
        applyVol();
      };

      // 均衡器
      const wrap = $("eqBands");
      N.EQ_FREQS.forEach((f, i) => {
        const band = document.createElement("div");
        band.className = "eq-band";
        band.innerHTML = `<input type="range" min="-12" max="12" value="0" data-band="${i}"><label>${f >= 1000 ? f / 1000 + "k" : f}</label>`;
        band.querySelector("input").addEventListener("input", e => {
          const gains = [...wrap.querySelectorAll("input")].map(el => +el.value);
          this.engine.setEq(gains);
        });
        wrap.appendChild(band);
      });
      $("eqPreset").addEventListener("change", e => {
        const presets = {
          flat: [0,0,0,0,0], pop: [-1,2,3,2,-1], rock: [4,2,-2,2,4],
          bass: [7,4,0,-1,1], vocal: [-3,-1,4,3,-1]
        };
        const p = presets[e.target.value]; if (!p) return;
        [...wrap.querySelectorAll("input")].forEach((inp, i) => inp.value = p[i]);
        this.engine.setEq(p);
        this.view.toast("均衡器：" + e.target.selectedOptions[0].textContent.replace("预设：", ""));
      });

      // 拖拽文件
      window.addEventListener("dragover", e => e.preventDefault());
      window.addEventListener("drop", e => {
        e.preventDefault();
        if (e.dataTransfer.files.length) this.openFiles(e.dataTransfer.files);
      });

      // 键盘快捷键
      window.addEventListener("keydown", e => {
        if (e.target.tagName === "INPUT" && e.target.type !== "range") {
          if (e.key === "Escape") $("searchBox").blur();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === "KeyO") { e.preventDefault(); $("fileInput").click(); return; }
        switch (e.code) {
          case "Space": e.preventDefault(); this.togglePlay(); break;
          case "ArrowRight": this.seek(this.engine.getPosition() + 5); break;
          case "ArrowLeft": this.seek(this.engine.getPosition() - 5); break;
          case "ArrowUp": e.preventDefault(); vol.value = Math.min(100, +vol.value + 5); applyVol(); break;
          case "ArrowDown": e.preventDefault(); vol.value = Math.max(0, +vol.value - 5); applyVol(); break;
          case "KeyN": this.next(); break;
          case "KeyP": this.prev(); break;
          case "KeyS": this.setShuffle(!this.shuffle); break;
          case "KeyR": $("btnRepeat").click(); break;
          case "KeyM": this.view.toast(this.view.toggleMini() ? "迷你模式" : "已还原"); break;
          case "Slash": e.preventDefault(); $("searchBox").focus(); break;
          case "Escape": $("helpMask").classList.remove("open"); $("eqDrawer").classList.remove("open"); $("logDrawer").classList.remove("open"); break;
        }
      });

      // 关闭窗口：停止播放 → 释放资源 → 退出
      window.addEventListener("beforeunload", () => this.dispose());
    }

    onSeekMove(e) {
      const r = $("progress").getBoundingClientRect();
      const p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      this.seek(p * this.engine.getDuration());
    }
    setShuffle(v) {
      this.shuffle = v;
      $("btnShuffle").classList.toggle("on", v);
      this.view.toast(v ? "随机播放：开" : "随机播放：关");
    }
    dispose() {
      try { this.machine.can("STOP") && this.machine.transition("STOP"); } catch (e) {}
      this.engine.dispose();
    }
  }

  function boot() {
    const app = new Controller();
    // 供 Electron 全局媒体键调用
    global.togglePlay = () => app.togglePlay();
    global.nextTrack = () => app.next();
    global.prevTrack = () => app.prev();
    global.nebulaApp = app;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
