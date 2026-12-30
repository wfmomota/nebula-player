/**
 * Model 层：日志器
 * 格式：YYYY-MM-DD HH:MM:SS LEVEL 事件 详情
 * 例如：2026-12-30 18:26:23 INFO 打开文件 starlight.wav
 */
(function (global) {
  "use strict";

  const pad = n => String(n).padStart(2, "0");
  function timestamp(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
           `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  class Logger {
    constructor(limit = 200) {
      this.entries = [];
      this.limit = limit;
      this.listeners = [];
    }
    on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter(f => f !== fn); }; }
    _write(level, event, detail = "") {
      const line = `${timestamp()} ${level} ${event}${detail ? " " + detail : ""}`;
      this.entries.push(line);
      if (this.entries.length > this.limit) this.entries.shift();
      if (level === "ERROR") console.error(line);
      else if (level === "WARN") console.warn(line);
      else console.info(line);
      this.listeners.forEach(fn => fn(line, level));
      return line;
    }
    info(event, detail) { return this._write("INFO", event, detail); }
    warn(event, detail) { return this._write("WARN", event, detail); }
    error(event, detail) { return this._write("ERROR", event, detail); }
    dump() { return this.entries.join("\n"); }
  }

  global.Nebula = global.Nebula || {};
  global.Nebula.Logger = Logger;
  global.Nebula.timestamp = timestamp;
})(window);
