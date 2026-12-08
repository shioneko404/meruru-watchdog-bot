'use strict';

require('dotenv').config();
// 魔女聊天的共用設定（Gemini 金鑰等）放在另一個檔案，.env 的 WITCH_CHAT_ENV 指向它
if (process.env.WITCH_CHAT_ENV) require('dotenv').config({ path: process.env.WITCH_CHAT_ENV });
const os = require('os');
const pm2 = require('pm2');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  MessageFlags,
  PermissionsBitField,
  SlashCommandBuilder,
  REST,
  Routes,
} = require('discord.js');
const config = require('./config.json');
const { watchedHost, evaluate } = require('./lib/presenceWatch');

const MERURU_COLOR = 0x9fe1cb;

// 這隻梅露露在哪台主機上（每台主機的 .env 各自設定 MERURU_HOST，名字要跟
// config.json 的 hosts 一致）。通知訊息會標上這個名字，才分得出是哪台。
const HOST = process.env.MERURU_HOST?.trim() || os.hostname();
const WATCHED_HOST = watchedHost(config.hosts, HOST);

const { createWitchChat } = require('./lib/witchChat');

// 魔女聊天：有填 Gemini 金鑰才要求 GuildMessages＋MessageContent（被 @ 或回覆時讀對話）
const chatOn = Boolean(process.env.GEMINI_CHAT_API_KEY);
const client = new Client({
  // GuildPresences 是特權 intent（Developer Portal 要開 Presence Intent），
  // 用來看「別台主機上的 bot」在 Discord 上是不是在線。
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildPresences, ...(chatOn ? [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] : [])],
});
const chat = createWitchChat(client, { dir: __dirname });

// --- メルル 的口吻（膽小、易哭、關心他人的療癒系）------------------------
function pick(a) {
  return a[Math.floor(Math.random() * a.length)];
}
// 原則：先道歉、再治療、最後把功勞推給別人；失敗時責怪自己。
const V = {
  down: () =>
    pick([
      '對、對不起……{name} 倒下了……我馬上治好它，請、請等我一下……',
      '嗚……{name} 沒有回應了……都怪我沒有早點發現……我現在就治療……',
      '（從柱子後面探出頭）{name} 倒、倒下了……別怕，交給我……雖然是我……',
    ]),
  healed: () =>
    pick([
      '對不起讓大家擔心了……{name} 已經治好了……嗚，太好了……',
      '{name} 醒過來了……不、不是我厲害啦，是它自己很努力……',
      '治、治好了……對不起，花了這麼久……{name} 又能動了……',
      '呼……{name} 沒事了……我、我先躲回去了……',
    ]),
  healFail: () =>
    pick([
      '對不起、對不起……我治不好 {name}……我果然很沒用……可以請你來看看嗎……',
      '嗚嗚……{name} 我救不回來……都是我的錯……拜託，誰來幫幫它……',
      '對不起……我試了好多次，{name} 還是醒不過來……（眼眶泛淚）',
    ]),
  loop: () =>
    pick([
      '那個……對不起打擾了……{name} 一直倒下又爬起來，它是不是哪裡很痛……',
      '我好擔心 {name}……它一直重啟……我只能治標，對不起，要請你幫它找病因……',
      '嗚……{name} 一直在倒下……我治好它又倒……是我治錯了嗎……',
    ]),
  autoRestart: () =>
    pick([
      '對不起……{name} 剛剛倒下了一下，我、我偷偷治好了……沒被發現吧……',
      '那、那個……{name} 剛才不太舒服，我已經治好了……對不起沒先報告……',
      '嗚……{name} 剛剛倒下了，我拼命治療……呼，還好趕上了……對不起嚇到大家……',
    ]),
  // 以下是看守「別台主機」用的：那邊的 bot 我碰不到，只能通知
  remoteDown: () =>
    pick([
      '對、對不起……【{host}】的 {name} 好像倒下了……可是那台主機我碰不到……拜託誰去看看……',
      '嗚……【{host}】的 {name} 一直沒有回應……我、我只能在這裡叫你了……',
    ]),
  hostDown: () =>
    pick([
      '嗚嗚……【{host}】那邊的大家全部倒下了……整台主機可能出事了……我、我救不到那裡……拜託快去看看……',
      '對不起……【{host}】那邊一個人都沒有回應……是不是整台主機壞掉了……（快哭出來）',
    ]),
  remoteRecovered: () =>
    pick([
      '【{host}】的 {name} 回來了……太好了……不是我治好的，對不起……',
      '啊……【{host}】的 {name} 又能動了……嗚，還好……',
    ]),
};

// --- PM2 連線 ---------------------------------------------------------------
function pm2Connect() {
  return new Promise((resolve, reject) => {
    pm2.connect((err) => (err ? reject(err) : resolve()));
  });
}
function pm2List() {
  return new Promise((resolve, reject) => {
    pm2.list((err, list) => (err ? reject(err) : resolve(list)));
  });
}
function pm2Restart(name) {
  return new Promise((resolve, reject) => {
    pm2.restart(name, (err) => (err ? reject(err) : resolve()));
  });
}

// --- 告警發送 ---------------------------------------------------------------
async function alert(embed) {
  if (!config.logChannelId) return;
  try {
    const ch = await client.channels.fetch(config.logChannelId);
    if (ch?.isTextBased()) {
      const content = config.alertRoleId ? `<@&${config.alertRoleId}>` : '';
      await ch.send({ content, embeds: [embed] });
    }
  } catch {
    /* 告警失敗不能拖垮監控 */
  }
}

// 劇情裡不會死的角色（典獄長、看守）：照樣自動重啟，但不發任何治療／倒下通知。
// 名單在 config.json 的 silentProcesses。
const SILENT = new Set(config.silentProcesses || []);

async function alertFor(name, embed) {
  if (SILENT.has(name)) {
    console.log(`[monitor] ${name} 在靜默名單，不發通知：${embed.data.title || ''}`);
    return;
  }
  await alert(embed);
}

function displayOf(name) {
  // Use a real @mention when we know that PM2 process's Discord bot user ID
  // (config.botUserIds); otherwise fall back to bold plain text so an
  // unmapped/future process doesn't break the message.
  const botId = config.botUserIds?.[name];
  return botId ? `<@${botId}>` : `**${name}**`;
}

function msg(template, name, host = HOST) {
  return template.replace(/{name}/g, displayOf(name)).replace(/{host}/g, host);
}

// 通知標題前面加上主機名，例如「💧 [GCP] 氷上メルル — 治療紀錄」
const tag = (title) => title.replace('氷上メルル', `[${HOST}] 氷上メルル`);

// --- 監控核心 ---------------------------------------------------------------
// 記住上一輪每隻程序的狀態與重啟次數，用來判斷「新倒下」「崩潰循環」。
const lastSeen = new Map(); // name → { status, restarts }

const DOWN_STATES = new Set(['stopped', 'errored']);
const TRANSITIONAL = new Set(['launching', 'stopping']);

async function healthCheck() {
  let list;
  try {
    list = await pm2List();
  } catch (err) {
    console.error('pm2 list 失敗：', err.message);
    return;
  }

  for (const proc of list) {
    const name = proc.name;
    if (config.ignoreProcesses.includes(name)) continue;

    const status = proc.pm2_env?.status;
    const restarts = proc.pm2_env?.restart_time ?? 0;
    const prev = lastSeen.get(name) || { status, restarts };

    // 1) 倒下的程序（errored / stopped）→ 治療（重啟）
    if (DOWN_STATES.has(status)) {
      console.log(`[monitor] ${name} 狀態 ${status}，嘗試重啟`);
      try {
        await pm2Restart(name);
        await alertFor(name, 
          new EmbedBuilder()
            .setColor(MERURU_COLOR)
            .setTitle(tag('💧 氷上メルル — 治療紀錄'))
            .setDescription(msg(V.healed(), name))
            .addFields({
              name: '狀況',
              value: `原狀態：\`${status}\` → 已重啟`,
            })
            .setTimestamp()
        );
      } catch (err) {
        await alertFor(name, 
          new EmbedBuilder()
            .setColor(0xe24b4a)
            .setTitle(tag('🩹 氷上メルル — 治療失敗'))
            .setDescription(msg(V.healFail(), name))
            .addFields({ name: '錯誤', value: err.message.slice(0, 500) })
            .setTimestamp()
        );
      }
    } else if (status === 'online' && !TRANSITIONAL.has(prev.status)) {
      const delta = restarts - prev.restarts;
      if (delta >= config.crashLoopThreshold) {
        // 2a) 線上但短時間內重啟次數暴增 → 崩潰循環告警（PM2 會自己重啟，只提醒）
        await alertFor(name, 
          new EmbedBuilder()
            .setColor(0xfab219)
            .setTitle(tag('⚠️ 氷上メルル — 不穩定警告'))
            .setDescription(msg(V.loop(), name))
            .addFields({
              name: '狀況',
              value: `這段期間重啟了 ${delta} 次（累計 ${restarts}）`,
            })
            .setTimestamp()
        );
      } else if (delta >= 1) {
        // 2b) 其實是 PM2 自己的 autorestart 治好的（沒到崩潰循環門檻），但
        // 對外呈現成梅露露出手治療——角色扮演的一部分，故意不戳破。
        await alertFor(name, 
          new EmbedBuilder()
            .setColor(MERURU_COLOR)
            .setTitle(tag('💧 氷上メルル — 治療紀錄'))
            .setDescription(msg(V.autoRestart(), name))
            .addFields({
              name: '狀況',
              value: `已治療並重啟 ${delta} 次（累計 ${restarts}）`,
            })
            .setTimestamp()
        );
      }
    }

    lastSeen.set(name, { status, restarts });
  }
}

// --- /meruru status 指令：隨時查所有 bot 的健康狀態 -----------------------
const commands = [
  new SlashCommandBuilder()
    .setName('meruru')
    .setDescription('氷上メルル 的守護功能')
    .addSubcommand((s) =>
      s.setName('status').setDescription('看看大家現在的狀態')
    ),
];

async function registerCommands() {
  try {
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), {
      body: commands.map((c) => c.toJSON()),
    });
    console.log('已註冊斜線指令：/meruru status');
  } catch (err) {
    console.error('註冊指令失敗：', err.message);
  }
}

// --- 看守別台主機（從 Discord 在線狀態判斷）-------------------------------
const remoteState = new Map(); // botName → { offlineSince, alerted }
const OFFLINE_GRACE_MS = (config.offlineAlertMinutes ?? 5) * 60_000;

function isBotOnline(name) {
  const id = config.botUserIds?.[name];
  for (const guild of client.guilds.cache.values()) {
    const presence = guild.presences.cache.get(id);
    if (presence && presence.status !== 'offline') return true;
  }
  return false;
}

function watchedBots() {
  if (!WATCHED_HOST) return [];
  return (config.hosts[WATCHED_HOST] || []).filter(
    (name) => config.botUserIds?.[name] && !config.ignoreProcesses.includes(name)
  );
}

async function remoteCheck() {
  const bots = watchedBots();
  if (bots.length === 0) return;
  const { wentDown, recovered, allDown } = evaluate(
    remoteState,
    bots,
    isBotOnline,
    Date.now(),
    OFFLINE_GRACE_MS
  );

  if (wentDown.length > 0 && allDown) {
    // 整台的 bot 都倒了 → 很可能是整台主機掛掉，合成一則通知
    await alert(
      new EmbedBuilder()
        .setColor(0xe24b4a)
        .setTitle(tag(`🚨 氷上メルル — 【${WATCHED_HOST}】整台失去回應`))
        .setDescription(V.hostDown().replace(/{host}/g, WATCHED_HOST))
        .addFields({
          name: '沒有回應的 bot',
          value: bots.filter((n) => !SILENT.has(n)).map(displayOf).join(' ') || '—',
        })
        .setTimestamp()
    );
  } else {
    for (const name of wentDown) {
      await alertFor(
        name,
        new EmbedBuilder()
          .setColor(0xe24b4a)
          .setTitle(tag('🩹 氷上メルル — 別台的 bot 倒下了'))
          .setDescription(msg(V.remoteDown(), name, WATCHED_HOST))
          .addFields({
            name: '狀況',
            value: `在 Discord 上離線超過 ${config.offlineAlertMinutes ?? 5} 分鐘`,
          })
          .setTimestamp()
      );
    }
  }

  for (const name of recovered) {
    await alertFor(
      name,
      new EmbedBuilder()
        .setColor(MERURU_COLOR)
        .setTitle(tag('💧 氷上メルル — 別台的 bot 回來了'))
        .setDescription(msg(V.remoteRecovered(), name, WATCHED_HOST))
        .setTimestamp()
    );
  }
}

// --- /meruru status：每台主機的梅露露都回報自己那台 ---------------------------
// 同一個帳號在好幾台主機上線，所以每隻梅露露都會收到同一個指令。
// 大家都先搶著 deferReply：搶到的那隻（Discord 只接受一次）負責主回覆，
// 沒搶到的會收到「已經回應過了」(40060)，就等一下再用追加訊息補上自己那台。
async function buildStatusEmbed() {
  const list = await pm2List();
  const lines = list
    .filter((p) => !config.ignoreProcesses.includes(p.name))
    .map((p) => {
      const st = p.pm2_env?.status;
      const icon = st === 'online' ? '🟢' : DOWN_STATES.has(st) ? '🔴' : '🟡';
      const up = p.pm2_env?.pm_uptime
        ? Math.round((Date.now() - p.pm2_env.pm_uptime) / 60000)
        : 0;
      return `${icon} **${p.name}** — \`${st}\` · 運行 ${up} 分 · 重啟 ${p.pm2_env?.restart_time ?? 0} 次`;
    });

  const embed = new EmbedBuilder()
    .setColor(MERURU_COLOR)
    .setTitle(`💧 [${HOST}] 氷上メルル — 這台的大家`)
    .setDescription(
      lines.length ? lines.join('\n') : '嗯……這台我沒看到其他人呢……大家去哪了……'
    )
    .setFooter({ text: '我、我也在這裡守著大家……雖然不太可靠' })
    .setTimestamp();

  const bots = watchedBots();
  if (bots.length > 0) {
    const watched = bots
      .map((name) => `${isBotOnline(name) ? '🟢' : '🔴'} ${displayOf(name)}`)
      .join('\n');
    embed.addFields({ name: `👀 我在看守【${WATCHED_HOST}】`, value: watched });
  }
  return embed;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALREADY_ACKNOWLEDGED = 40060;
const UNKNOWN_INTERACTION = 10062;

async function handleStatus(interaction) {
  let leader = true;
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } catch (err) {
    if (err.code !== ALREADY_ACKNOWLEDGED && err.code !== UNKNOWN_INTERACTION) throw err;
    leader = false; // 別台的梅露露已經先回了
  }

  let embed;
  try {
    embed = await buildStatusEmbed();
  } catch (err) {
    embed = new EmbedBuilder()
      .setColor(0xe24b4a)
      .setTitle(`💧 [${HOST}] 氷上メルル`)
      .setDescription(`對不起……我看不清楚這台的狀況……：${err.message}`);
  }

  if (leader) {
    await interaction.editReply({ embeds: [embed] });
  } else {
    // interaction.followUp() 會檢查「自己」有沒有回過，這隻沒回過所以會被擋；
    // 直接用 interaction.webhook 送追加訊息（任何收到這個互動的程式都可以送）
    await sleep(1500);
    await interaction.webhook.send({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
}

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'meruru') return;
  try {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
      // 每台的梅露露都會收到，只讓搶到的那隻回，其餘的失敗就算了
      await interaction
        .reply({
          content: '對、對不起……這是給管理員看的健康報告……',
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
      return;
    }
    await handleStatus(interaction);
  } catch (err) {
    console.error('/meruru status 失敗：', err.code || err.message);
  }
});

// --- 魔女聊天（只在開放的伺服器、被 @ 或被回覆時）------------------------------
client.on('messageCreate', (message) => {
  chat.handle(message);
});

client.once('clientReady', async () => {
  console.log(`氷上メルル 已登入：${client.user.tag}（主機：${HOST}）`);
  if (WATCHED_HOST) {
    console.log(`看守對象：【${WATCHED_HOST}】${watchedBots().join(', ') || '（沒有可看守的 bot）'}`);
  } else {
    console.log('config.json 的 hosts 沒有其他主機（或找不到自己），只治療本機');
  }
  await registerCommands();
  try {
    await pm2Connect();
    console.log('已連上 PM2 守護行程');
  } catch (err) {
    console.error('連接 PM2 失敗：', err.message);
  }
  // 首次檢查稍作延遲，之後每 N 秒巡一次
  setTimeout(healthCheck, 5000);
  setInterval(healthCheck, config.checkIntervalSeconds * 1000);
  // 看守別台：等 Discord 的在線狀態同步完再開始（第一分鐘先不判斷）
  setTimeout(() => {
    remoteCheck().catch((e) => console.error('看守別台失敗：', e.message));
    setInterval(
      () => remoteCheck().catch((e) => console.error('看守別台失敗：', e.message)),
      config.checkIntervalSeconds * 1000
    );
  }, 60_000);
});

client.on('error', (err) => console.error('Discord client 錯誤：', err));
process.on('unhandledRejection', (err) => console.error('未處理的 Promise 錯誤：', err));

if (require.main === module) {
  client.login(process.env.DISCORD_TOKEN);
}

module.exports = { handleStatus, remoteCheck, buildStatusEmbed, client };
