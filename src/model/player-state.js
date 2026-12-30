/**
 * Model 层：播放器状态机
 * 状态：IDLE(空闲) / PLAYING(播放中) / PAUSED(暂停) / STOPPED(停止)
 * 显式化「当前能做什么」，避免散落的 if 判断导致状态与界面不同步。
 */
(function (global) {
  "use strict";

  const PlayerState = Object.freeze({
    IDLE: "IDLE",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    STOPPED: "STOPPED",
  });

  const LABELS = Object.freeze({
    IDLE: "空闲",
    PLAYING: "播放中",
    PAUSED: "暂停",
    STOPPED: "停止",
  });

  /** 状态转换表：action -> { from: to } */
  const TRANSITIONS = Object.freeze({
    OPEN:    { IDLE: "STOPPED", PLAYING: "STOPPED", PAUSED: "STOPPED", STOPPED: "STOPPED" },
    PLAY:    { STOPPED: "PLAYING", PAUSED: "PLAYING", PLAYING: "PLAYING", IDLE: "PLAYING" },
    PAUSE:   { PLAYING: "PAUSED" },
    STOP:    { PLAYING: "STOPPED", PAUSED: "STOPPED", STOPPED: "STOPPED" },
    ENDED:   { PLAYING: "STOPPED" },   // 有下一首时控制器立即再执行 PLAY
    SELECT:  { IDLE: "PLAYING", STOPPED: "PLAYING", PAUSED: "PLAYING", PLAYING: "PLAYING" },
    CLEAR:   { IDLE: "IDLE", STOPPED: "IDLE", PAUSED: "IDLE", PLAYING: "IDLE" },
  });

  class StateMachine {
    constructor(initial = PlayerState.IDLE) {
      this.state = initial;
    }
    can(action) {
      const row = TRANSITIONS[action];
      return !!(row && row[this.state]);
    }
    /** 执行转换；非法转换抛错，便于控制器记录日志并阻止重复实例 */
    transition(action) {
      const row = TRANSITIONS[action];
      if (!row || !row[this.state]) {
        throw new Error(`非法状态转换：${LABELS[this.state]} 不能执行 ${action}`);
      }
      const prev = this.state;
      this.state = row[this.state];
      return { prev, next: this.state };
    }
    get label() { return LABELS[this.state]; }
    reset() { this.state = PlayerState.IDLE; }
  }

  global.Nebula = global.Nebula || {};
  global.Nebula.PlayerState = PlayerState;
  global.Nebula.STATE_LABELS = LABELS;
  global.Nebula.TRANSITIONS = TRANSITIONS;
  global.Nebula.StateMachine = StateMachine;
})(window);
