/**
 * View 层：只负责界面呈现，不修改业务状态。
 * 控制器把模型数据传入渲染方法，视图通过回调把用户操作交回控制器。
 */
(function (global) {
  "use strict";

  const N = global.Nebula;
  const $ = id => document.getElementById(id);
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  class View {
    constructor() {
      this.canvas = $("viz");
      this.ctx2d = this.canvas.getContext("2d");
      this.lastLyIdx = -2;
      this.toastTimer = null;
      this.dragging = false;
    }

    /* ---------- 曲目与状态 ---------- */
    renderTrack(track, faved) {
      $("trackName").textContent = track ? track.title : "无曲目";
      $("trackArtist").textContent = track ? track.artist : "请先打开音频文件";
      $("badgeMode").textContent = track ? (track.kind === "demo" ? "内置演示曲目" : "本地文件") : "空闲";
      $("badgeFmt").textContent = track ? (track.kind === "demo" ? "WEB AUDIO" : (track.ext || "AUDIO").toUpperCase()) : "—";
      $("btnFav").textContent = faved ? "♥ 已喜欢" : "♡ 喜欢";
      $("btnFav").classList.toggle("on", !!faved);
      $("timeEnd").textContent = fmt(track ? track.duration : 0);
      $("cover").classList.toggle("playing", !!track && this.isPlaying);
    }

    renderState(machine, trackCount, playing) {
      this.isPlaying = playing;
      $("btnPlay").textContent = playing ? "⏸" : "▶";
      $("btnPlay").disabled = !trackCount;
      $("btnPause").disabled = !playing;
      $("btnStop").disabled = machine.state === "IDLE" || machine.state === "STOPPED";
      $("statusState").textContent = machine.label;
      $("cover").classList.toggle("playing", playing);
      document.querySelectorAll(".icon-btn, .play-btn").forEach(b => b.style.opacity = b.disabled ? ".4" : "1");
    }

    renderProgress(pos, dur) {
      const pct = dur ? Math.max(0, Math.min(100, pos / dur * 100)) : 0;
      $("fill").style.width = pct + "%";
      $("knob").style.left = pct + "%";
      $("timeCur").textContent = fmt(pos);
      $("timeTotal").textContent = fmt(dur);
    }

    renderPlaylist(tracks, currentIndex, playing, favs, filter, keyword, onSelect, onFav) {
      const pl = $("playlist"); pl.innerHTML = "";
      const kw = keyword.trim().toLowerCase();
      const list = tracks.map((t, i) => ({ t, i })).filter(({ t }) => {
        if (filter === "fav" && !favs.has(t.id)) return false;
        if (filter === "local" && t.kind !== "file") return false;
        if (kw && !(t.title + " " + t.artist).toLowerCase().includes(kw)) return false;
        return true;
      });
      list.forEach(({ t, i }) => {
        const row = document.createElement("div");
        row.className = "row" + (i === currentIndex ? " active" : "");
        const fav = favs.has(t.id);
        row.innerHTML = `
          <div class="idx">${i === currentIndex && playing ? "▶" : i + 1}</div>
          <div class="info"><div class="t">${esc(t.title)}</div><div class="a">${esc(t.artist)}</div></div>
          <button class="fav ${fav ? "on" : ""}" title="喜欢">${fav ? "♥" : "♡"}</button>
          <button class="del" title="移除此曲目">✕</button>
          <div class="dur">${t.duration ? fmt(t.duration) : "--:--"}</div>`;
        row.querySelector(".fav").onclick = e => { e.stopPropagation(); onFav(i); };
        row.querySelector(".del").onclick = e => { e.stopPropagation(); onSelect(i, "delete"); };
        row.onclick = () => onSelect(i, "play");
        pl.appendChild(row);
      });
      if (!list.length) pl.innerHTML = `<div class="ly-empty">没有匹配的曲目</div>`;
      $("plCount").textContent = `共 ${list.length} 首`;
    }

    renderLyrics(track, pos, force = false, tab = "queue") {
      const box = $("lyrics");
      if (tab !== "lyrics") return;
      if (!track || !track.lyrics) {
        if (force || box.dataset.empty !== "1") {
          box.dataset.empty = "1";
          box.innerHTML = `<div class="ly-empty">该曲目暂无歌词<br><span style="font-size:12px;opacity:.7">内置演示曲目已自带同步歌词</span></div>`;
        }
        return;
      }
      box.dataset.empty = "0";
      let idx = -1;
      track.lyrics.forEach(([tm], i) => { if (pos >= tm) idx = i; });
      if (!force && idx === this.lastLyIdx) return;
      this.lastLyIdx = idx;
      box.innerHTML = track.lyrics.map(([tm, txt], i) =>
        `<div class="ly-line ${i === idx ? "active" : ""}">${esc(txt)}</div>`).join("");
      const act = box.querySelector(".ly-line.active");
      if (act) box.parentElement.scrollTop = act.offsetTop - box.parentElement.clientHeight / 2 + 40;
    }

    /* ---------- 频谱可视化 ---------- */
    startViz(engine, isPlayingFn, onTick) {
      const c = this.ctx2d, W = this.canvas.width, H = this.canvas.height;
      const bars = 48, gap = 4, bw = (W - gap * (bars - 1)) / bars;
      (function draw() {
        requestAnimationFrame(draw);
        c.clearRect(0, 0, W, H);
        const playing = isPlayingFn();
        let data = engine.getFrequencyData();
        const fake = playing && (!data || engine.mode === "wav");
        const cs = getComputedStyle(document.documentElement);
        const c1 = cs.getPropertyValue("--accent-2").trim() || "#4dd0e1";
        const c2 = cs.getPropertyValue("--accent").trim() || "#7c6cff";
        for (let i = 0; i < bars; i++) {
          let v = 5;
          if (fake) {
            const ph = performance.now() / 260;
            v = 8 + (Math.sin(i * .55 + ph) * .5 + .5) * (H * .5)
                  + (Math.sin(i * 1.3 - ph * .7) * .5 + .5) * (H * .18);
          } else if (data && playing) {
            v = 5 + data[Math.floor(i / bars * data.length * .7)] / 255 * (H * .72);
          }
          const grad = c.createLinearGradient(0, H, 0, H - v);
          grad.addColorStop(0, c1); grad.addColorStop(1, c2);
          c.fillStyle = grad;
          const x = i * (bw + gap), r = Math.min(3, bw / 2, v / 2);
          c.beginPath();
          c.moveTo(x + r, H - v); c.arcTo(x + bw, H - v, x + bw, H, r);
          c.arcTo(x + bw, H, x, H, r); c.arcTo(x, H, x, H - v, r);
          c.arcTo(x, H - v, x + bw, H - v, r); c.fill();
        }
        onTick();
      })();
    }

    /* ---------- 反馈 ---------- */
    toast(msg) {
      const t = $("toast");
      t.textContent = msg; t.classList.add("show");
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => t.classList.remove("show"), 2000);
    }
    showBlockBanner() { $("blockBanner").classList.add("show"); }
    appendLog(line) {
      const el = $("logBody");
      if (!el) return;
      el.textContent += line + "\n";
      el.scrollTop = el.scrollHeight;
    }
    setTheme(c1, c2) {
      const root = document.documentElement.style;
      root.setProperty("--accent", c1);
      root.setProperty("--accent-2", c2);
      const h = c1.replace("#", "");
      root.setProperty("--accent-glow", `rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},0.45)`);
    }
    toggleMini() {
      $("app").classList.toggle("mini");
      return $("app").classList.contains("mini");
    }
  }

  N.View = View;
  N.fmt = fmt;
  N.esc = esc;
  N.$ = $;
})(window);
