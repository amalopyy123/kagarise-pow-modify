import { Context, Schema, h, segment } from 'koishi'
import { Cache } from './cache'
import { error } from 'console';

export const name = 'gouqi-kagarise-pow-modify'

export const Config = Schema.object({
  groups: Schema.array(Schema.string()).description("监听群组"),
  users: Schema.array(Schema.string()).description("监听私聊"),
  targetGroups: Schema.array(Schema.tuple([String, String])).description("发送目标群组[群号/QQ号,目标群号]"),
  targetUsers: Schema.array(Schema.tuple([String, String])).description("发送目标私聊发送目标群组[群号/QQ号,目标QQ号]"),
  cacheTimeout: Schema.number().default(5 * 60 * 1e3).description("消息缓存时间"),
  botPlatform: Schema.string().default("onebot").description("机器人adapter"),
  botId: Schema.string().description("机器人id")
});
var CACHE = null;
var CTX = null;
var CONFIG = null;
var CacheTimeout = 5 * 60 * 1000;
function cache() {
  if (!CACHE) CACHE = new Cache();
  return CACHE;
}
function cacheInit(ctx, config) {
  CTX = ctx;
  CONFIG = config;
  if (CONFIG.cacheTimeout) {
    CacheTimeout = CONFIG.cacheTimeout;
  }
  CTX.logger.info("cache init", CacheTimeout);
}
function cacheMsg(key, value, timeout = CacheTimeout) {
  cache().set(key, value, timeout);
}
function getCache(key) {
  return cache().get(key);
}
function formatCacheKey(guildId, messageId) {
  return `${guildId}-${messageId}`;
}
function isHit(guildId, userId) {
  return CONFIG.groups.includes(guildId) || CONFIG.users.includes(userId);
}

async function fetchImage(url: string): Promise<string> {
  const imageBuffer = await CTX.http.get(
    url, {
    headers: {},
    responseType: 'arraybuffer'
  });

  return `data:image/jpeg;base64,${Buffer.from(imageBuffer).toString('base64')}`;
}

async function forward(data) {
  try {
    if (!CTX) return;
    if (CTX.bots.length <= 0) {
      return;
    }
    const bot = CTX.bots[`${CONFIG.botPlatform}:${CONFIG.botId}`];
    if (!bot) {
      CTX.logger.warn("撤回消息转发失败，未找到可用bot");
      return;
    }
    //私聊
    //{ msg: [ Element { type: 'text', attrs: { content: '111' }, children: [] } ], groupId: '', userName: '狗棲', userId: '26962' }
    //群聊
    //{ msg: [ Element { type: 'text', attrs: { content: '111' }, children: [] } ], groupId: '12345', userName: '狗棲','userId':'xxx' }
    //
    //带图片
    //{ msg: [ Element { type: 'img', attrs: { src: 'https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=EhSWk3WD-1QcqAHuCUK89JUSm1hjvhiHQyD-CiiEt7H_v9KMAzIEcHJvZFoQIBpJtmjpKFgoAL6iaE3O9noCnfQ&rkey=CAISKHim-nm2GSiHvqerc_Ur9irUHDXHpnIxnidds1paA_i79cA5zw7yUIQ', file: 'https://multimedia.nt.qq.com.cn/download?appid=1406&fileid=EhSWk3WD-1QcqAHuCUK89JUSm1hjvhiHQyD-CiiEt7H_v9KMAzIEcHJvZFoQIBpJtmjpKFgoAL6iaE3O9noCnfQ&rkey=CAISKHim-nm2GSiHvqerc_Ur9irUHDXHpnIxnidds1paA_i79cA5zw7yUIQ', filename: '955ADBBE950D3B4BC5116230CDCF1879.jpg', summary: '[动画表 情]', subType: 1 }, children: [] } ], groupId: '', userName: '狗棲', userId: '26962xxx' }
    CTX.logger.info(data);
    const pref = data.userName + (data.groupId ? `-群(${data.groupId})` : "");
    let childrenMsg = [];
    childrenMsg.push(h("message", pref));
    // const attrs = {
    //   userId: data.userId,
    //   nickname: data.userName
    // };
    for (let i = 0; i < data.msg.length; ++i) {
      //'img' or 'text'
      //CTX.logger.info(data.msg[i].type);
      if (data.msg[i].type == 'img') {
        try {
          const imageData = await fetchImage(data.msg[i].attrs.src);
          childrenMsg.push(h.image(imageData));
        } catch (error) {
          CTX.logger.info(error);
          CTX.logger.info(`<img src="${data.msg[i].attrs.src}"/>`);
          childrenMsg.push(`<img src="${data.msg[i].attrs.src}"/>`);
        }
      } else if (data.msg[i].type == 'text') {
        //第一个参数不能加attrs
        childrenMsg.push(data.msg[i].attrs.content);
      }
    }
    const msg = h(
      "message",
      { forward: true },
      childrenMsg
    );
    CONFIG.targetGroups.forEach((groupsItem) => {
      if (data.groupId == groupsItem[0] || data.userId == groupsItem[0]) {
        //groupsItem[1]是目标群号
        bot.sendMessage(groupsItem[1], msg, groupsItem[1]);
      }
    });
    CONFIG.targetUsers.forEach((userItem) => {
      if (data.groupId == userItem[0] || data.userId == userItem[0]) {
        //userItem[1]是目标QQ号
        bot.sendPrivateMessage(userItem[1], msg);
      }
    });
  } catch (e) {
    CTX.logger.error(e);
  }
}
export function apply(ctx: Context, config) {
  // write your plugin here
  cacheInit(ctx, config);
  ctx.on("message-created", (session) => {
    if (!isHit(session.guildId, session.userId)) return;
    cacheMsg(formatCacheKey(session.guildId, session.messageId), {
      msg: session.event.message.elements,
      groupId: session.guildId ? session.guildId : "",
      userName: session.username,
      userId: session.userId
    });
  });
  ctx.on("message-deleted", async (session) => {
    if (!isHit(session.guildId, session.userId)) return;
    const msg = getCache(formatCacheKey(session.guildId, session.messageId));
    if (!msg) return;
    await forward(msg);
  });
}
