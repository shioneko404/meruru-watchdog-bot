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
- **特權 Intent**：要開「**Presence Intent**」（看別台主機的機器人在不在線）；要用聊天功能再加開 Message Content Intent。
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

## 聊天（選用）

填了 Gemini API 金鑰，梅露露就能在你指定的伺服器聊天：有人 @梅露露 或回覆她的訊息時，她會參考頻道最近的對話（6 小時內、最多 15 則），用原作的個性回話。

- 人設在 `chat/persona.md`；白名單外、今天額滿、忙不過來時的固定台詞在 `chat/lines.json`。想改口吻直接改這兩個檔。
- 角色只聊故事裡的事：回覆裡出現「伺服器」「機器人」「程式」「AI」這類幕後的詞時，會請模型改寫一次，改不掉就把那幾句拿掉（清單在 `lib/witchChat.js` 的 `META_RE`）。
- 金鑰到 [Google AI Studio](https://aistudio.google.com/apikey) 申請，填在 `.env` 的 `GEMINI_CHAT_API_KEY`（其他選項看 `.env.example`）。預設模型 `gemini-3.5-flash-lite`，2026 年 12 月實測一則大約 0.001 美元。
- 只在 `WITCH_CHAT_GUILDS` 列出的伺服器聊天，每個伺服器每天最多 `WITCH_CHAT_DAILY_CAP` 句（預設 100）。其他伺服器 @她只會回一句「這裡沒開放」，不會呼叫 AI、不會花錢。
- 要到 Developer Portal → Bot 打開 **Message Content Intent**（沒填金鑰就不需要）。
- 同時架好幾隻魔女、想讓她們共用每日上限和白名單，就填 `WITCH_CHAT_REDIS_URL`。白名單會改存在 Redis 的 `wc:guilds`，可以用 [典獄長](https://github.com/shioneko404/warden-guide-bot) 的 `/聊天開關` 管理。
- **劇透模式**：預設只知道官方公開的五個魔法（諾亞、亞里沙、雪莉、漢娜、梅露露），其他人的魔法會裝作不知道或帶過。`WITCH_CHAT_SPOILER_GUILDS` 列出的伺服器（或填 `all`）、`WITCH_CHAT_SPOILER_CHANNELS` 列出的頻道會知道全部人的魔法；有填 Redis 時改用典獄長的 `/劇透模式` 切換，可以整個伺服器開，也可以只開某些頻道（討論串跟著上層頻道；選分類的話，底下的頻道都算）。人設裡以 `[劇透]` 開頭的行只在劇透模式出現、`[不劇透]` 開頭的只在一般模式出現。
- **個別伺服器的上限**：有填 Redis 時，可以用典獄長的 `/聊天上限` 替某個伺服器另外設定每天幾句（存在 `wc:caps`），馬上生效；沒設定的伺服器用 `WITCH_CHAT_DAILY_CAP`。
- **分段補充**：預設每天的句數一次給完。`WITCH_CHAT_RESETS` 設成 1 以上的話，每天的句數會平均分成（次數＋1）段（例如每天 200 句、補 3 次 → 每段 50 句），一段用完後過 `WITCH_CHAT_RESET_HOURS` 小時（預設 3）才補下一段，最後一段用完就等隔天（台灣時間 0 點換日）。用完時魔女會說幾點再來（台詞在 `chat/lines.json` 的 `capReachedSoon`，`{time}` 會換成時間）。有填 Redis 時，可以用典獄長的 `/聊天上限`「分段重置」替個別伺服器另外設定（存在 `wc:refill`）。
- **魔女化**：人設裡有 `【魔女化的導火線】` 的魔女，在每個伺服器有一個魔女化數值，大家說的話一起累積（模型回話時順便評這句話踩到她導火線的程度，沒人刺激時慢慢退）。超過門檻就魔女化：改用 `【魔女化之後】` 的樣子說話，並把說了最後那句話的人禁言 1 分鐘（機器人要有「禁言成員（Timeout Members）」權限；管理員和伺服器擁有者禁言不了）。`chat/config.json` 設了 `"healer": true` 的魔女（梅露露）會在 1～2 分鐘後出來治好她；梅露露不在那個伺服器的話，10 分鐘後自己恢復。魔女之間的通知要靠 Redis（`WITCH_CHAT_REDIS_URL`）。
- 聊天內容會送到 Google Gemini。用免費方案的話，Google 可能拿這些內容改進產品，記得在你的隱私權政策寫清楚。

## 授權

MIT
