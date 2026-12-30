/**
 * Model 层：播放列表数据结构
 * 负责曲目的增删查与下一首索引计算，不直接操作任何 DOM。
 */
(function (global) {
  "use strict";

  class PlaylistModel {
    constructor() {
      this.tracks = [];
      this.currentIndex = -1;
      this.listeners = [];
    }
    onChange(fn) { this.listeners.push(fn); }
    _emit(reason) { this.listeners.forEach(fn => fn(reason, this.tracks)); }
    add(track) {
      track.id = track.id || ("t" + Date.now() + Math.random().toString(36).slice(2, 8));
      this.tracks.push(track);
      this._emit("add");
      return track;
    }
    get(index) { return this.tracks[index] || null; }
    get current() { return this.get(this.currentIndex); }
    setCurrent(index) { this.currentIndex = index; this._emit("current"); }
    remove(index) {
      if (index < 0 || index >= this.tracks.length) return null;
      const removed = this.tracks.splice(index, 1)[0];
      if (this.currentIndex === index) this.currentIndex = -1;
      else if (index < this.currentIndex) this.currentIndex--;
      this._emit("remove");
      return removed;
    }
    clear(keepPredicate) {
      this.tracks = keepPredicate ? this.tracks.filter(keepPredicate) : [];
      if (this.currentIndex >= this.tracks.length) this.currentIndex = -1;
      this._emit("clear");
    }
    nextIndex(shuffle = false) {
      if (!this.tracks.length) return -1;
      if (shuffle) {
        if (this.tracks.length === 1) return 0;
        let i;
        do { i = Math.floor(Math.random() * this.tracks.length); } while (i === this.currentIndex);
        return i;
      }
      return (this.currentIndex + 1) % this.tracks.length;
    }
    prevIndex() {
      if (!this.tracks.length) return -1;
      return (this.currentIndex - 1 + this.tracks.length) % this.tracks.length;
    }
    get size() { return this.tracks.length; }
  }

  global.Nebula = global.Nebula || {};
  global.Nebula.PlaylistModel = PlaylistModel;
})(window);
