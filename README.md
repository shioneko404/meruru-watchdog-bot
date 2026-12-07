# 🩹 冰上梅露露（機器人守護）

> 粉絲自製，與《魔法少女ノ魔女裁判》官方無關；角色圖片版權屬於原作，這裡不附頭像。其他魔女在 [witch-bots](https://github.com/shioneko404/witch-bots)。

負責照顧其他魔女。誰倒下了，梅露露就把她治好，然後邊哭邊道歉地在頻道回報。

**這隻是給「自己架了好幾隻機器人、用 pm2 管理」的人用的**，只架一兩隻的話用不到。

## 怎麼運作

- 每 30 秒檢查一次同一台主機上用 [pm2](https://pm2.keymetrics.io/) 跑的機器人，停掉的就自動重新啟動。
- 一直重啟失敗（崩潰循環）時會在紀錄頻道通知。
- 有好幾台主機的話，每台各跑一隻梅露露，並透過 Discord 的在線狀態互相看守「下一台」主機上的機器人：別台的機器人在 Discord 上離線超過 5 分鐘就會通知。

## 指令

| 指令 | 誰能用 | 說明 |
|---|---|---|
| `/meruru status` | 所有人 | 看看大家現在的狀態 |

## 架設

照 [共通架設教學](https://github.com/shioneko404/witch-bots#共通架設教學nodejs-的機器人) 做，這隻要注意：

- **要跟其他機器人裝在同一台主機、同一個系統使用者底下，而且其他機器人要用 pm2 跑**，梅露露才看得到它們。
- **特權 Intent**：要開「**Presence Intent**」（看別台主機的機器人在不在線）。
- **邀請權限數字**：`19456`（看頻道、發訊息、嵌入連結）
- `.env` 填 `DISCORD_TOKEN`、`CLIENT_ID`、`MERURU_HOST`（這台主機的名字，要跟 `config.json` 的 `hosts` 一樣）。
- 梅露露自己也用 pm2 跑：`pm2 start ecosystem.config.js`。
- 有好幾台主機時，每台都用同一個 Token 和同一份 `config.json`，只有 `MERURU_HOST` 不同。

## 設定檔 `config.json`

| 欄位 | 說明 |
|---|---|
| `logChannelId` | 通知要發到哪個頻道（頻道 ID） |
| `alertRoleId` | 出事時要標註的身分組（選填） |
| `hosts` | 每台主機上跑哪些機器人（pm2 名稱）。每台看守清單裡的下一台，最後一台看守第一台 |
| `botUserIds` | pm2 名稱對應到機器人的 Discord 使用者 ID（用來看在線狀態） |
| `ignoreProcesses` | 不用照顧的 pm2 程序（例如梅露露自己） |
| `silentProcesses` | 照樣自動重啟，但不發通知的程序 |
| `checkIntervalSeconds`、`crashLoopThreshold`、`offlineAlertMinutes` | 檢查間隔、幾次重啟算崩潰循環、離線幾分鐘才通知 |

## 授權

MIT
