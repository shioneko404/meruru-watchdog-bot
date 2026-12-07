'use strict';

// 多主機互相看守：每台主機各跑一隻梅露露（同一個 Discord 帳號），
// 各自用 pm2 治療自己那台的 bot，另外再從 Discord 上的「在線狀態」
// 盯著另一台主機上的 bot。整台主機掛掉時，自己那台的梅露露也會跟著倒，
// 只有別台的梅露露能發現並通知。
//
// config.hosts 的順序排成一圈：每隻梅露露看守「下一台」，最後一台看守
// 第一台。兩台就是互相看守；三台是 A→B→C→A，同一件事不會被重複通知。

function watchedHost(hosts, self) {
  const names = Object.keys(hosts || {});
  const i = names.indexOf(self);
  if (i < 0 || names.length < 2) return null;
  return names[(i + 1) % names.length];
}

// state：Map<botName, { offlineSince: number|null, alerted: boolean }>
// isOnline(botName) → boolean
// 離線要持續 graceMs 才算數（避免 bot 重開那幾秒、或 Discord 狀態短暫
// 不同步就誤報），回來之後才發「恢復」通知。
function evaluate(state, botNames, isOnline, now, graceMs) {
  const wentDown = [];
  const recovered = [];
  for (const name of botNames) {
    const s = state.get(name) || { offlineSince: null, alerted: false };
    if (isOnline(name)) {
      if (s.alerted) recovered.push(name);
      s.offlineSince = null;
      s.alerted = false;
    } else {
      if (s.offlineSince === null) s.offlineSince = now;
      if (!s.alerted && now - s.offlineSince >= graceMs) {
        s.alerted = true;
        wentDown.push(name);
      }
    }
    state.set(name, s);
  }
  const allDown =
    botNames.length > 0 && botNames.every((n) => state.get(n).alerted);
  return { wentDown, recovered, allDown };
}

module.exports = { watchedHost, evaluate };
