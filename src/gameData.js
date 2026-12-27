// 8 Tactical 3D Tabletop Items, Protocol Modifiers, Endless Passive Chips & Dialogue
// 100% clean sci-fi probability duel terminology (no gambling / real-currency wording)

export const ITEMS = {
  scanner: {
    id: 'scanner',
    name: '透视镜',
    icon: '🔍',
    color: 0x34d399,
    desc: '扫描当前弹仓下一发：直接看穿是【过载红芯】还是【安全蓝芯】。',
    weight: 18,
  },
  overclock: {
    id: 'overclock',
    name: '超频线圈',
    icon: '⚡',
    color: 0xf59e0b,
    desc: '给脉冲炮充能：下一发若为过载红芯，伤害翻倍（2 点）。',
    weight: 17,
  },
  ejector: {
    id: 'ejector',
    name: '退弹阀',
    icon: '⏏',
    color: 0x94a3b8,
    desc: '直接退出当前这一发电容芯（不触发伤害，并公示退出的颜色）。',
    weight: 17,
  },
  emp: {
    id: 'emp',
    name: '电磁锁',
    icon: '⛓',
    color: 0x22d3ee,
    desc: '锁死对手机械臂：跳过对手下一次行动回合！',
    weight: 13,
  },
  coolant: {
    id: 'coolant',
    name: '冷却液',
    icon: '🧪',
    color: 0x10b981,
    desc: '立刻回复 +1 格护盾电量（不超过本轮上限）。',
    weight: 15,
  },
  inverter: {
    id: 'inverter',
    name: '极性反转',
    icon: '⇄',
    color: 0xc084fc,
    desc: '秘密反转当前弹仓这一发极性（红芯 ↔ 蓝芯）！配合透视镜有奇效。',
    weight: 14,
  },
  hijack: {
    id: 'hijack',
    name: '黑客抓手',
    icon: '🦾',
    color: 0xe879f9,
    desc: '强行窃取对手桌上的 1 件道具并立刻使用！（不可再窃取抓手）',
    weight: 9,
  },
  gambleChip: {
    id: 'gambleChip',
    name: '熔断芯片',
    icon: '🎲',
    color: 0xfacc15,
    desc: '高危超频：50% 概率回复 +2 护盾，50% 概率反噬扣 1 护盾。',
    weight: 9,
  },
};

export const ITEM_KEYS = Object.keys(ITEMS);

// Stage 3+ & Endless Boss Protocols
export const PROTOCOLS = [
  {
    id: 'surge',
    name: '高压暴走',
    desc: '每轮弹仓第 1 颗过载红芯自带 +1 额外伤害！',
  },
  {
    id: 'blind',
    name: '量子迷雾',
    desc: '装弹时仍公示红蓝总数，但首枪之后隐藏顶部剩余计数（全靠心算！）。',
  },
  {
    id: 'blackmarket',
    name: '协议补给',
    desc: '每次装弹双方额外多领 1 件道具，桌面博弈火力全开。',
  },
  {
    id: 'greed',
    name: '连动溢价',
    desc: '每次用安全蓝芯射向自己触发连动，本轮积分倍率额外 +0.25×！',
  },
  {
    id: 'volatile',
    name: '极不稳定',
    desc: '弹仓红芯比例提高，但每击中对手 1 次额外奖励 +8,000 CR。',
  },
];

// Permanent Roguelike Passive Chips (3-choice draft on Endless ×2)
export const PASSIVE_CHIPS = [
  {
    id: 'firstSight',
    icon: '👁️',
    name: '首弹预知',
    desc: '每次重新装弹时，自动透视当前第 1 发是红芯还是蓝芯。',
  },
  {
    id: 'lastStand',
    icon: '🔥',
    name: '残血过载',
    desc: '当你仅剩 1 格护盾时，你的所有红芯攻击默认伤害 +1。',
  },
  {
    id: 'smuggler',
    icon: '🎒',
    name: '扩容仓位',
    desc: '每次重新装弹时，额外多获得 1 件随机桌面道具。',
  },
  {
    id: 'insulator',
    icon: '🛡️',
    name: '纳米绝缘层',
    desc: '每轮开始获得 1 层绝缘护膜，自动抵挡你受到的第 1 次过载伤害。',
  },
  {
    id: 'defuser',
    icon: '🔧',
    name: '拆弹专家',
    desc: '每当你用【退弹阀】退出一颗过载红芯，额外回复 +1 护盾。',
  },
  {
    id: 'bountyHunter',
    icon: '💎',
    name: '期望套利',
    desc: '每次成功用蓝芯自射触发连动，立刻增加 +12,000 CR 积分。',
  },
  {
    id: 'overdrive',
    icon: '⚙️',
    name: '双倍超频',
    desc: '每轮开局直接赠送 1 个【超频线圈】和 1 个【极性反转】。',
  },
  {
    id: 'vampiric',
    icon: '🔋',
    name: '电弧虹吸',
    desc: '每次对对手造成 2 点及以上伤害时，吸收能量回复自己 +1 护盾。',
  },
];

export const DIALOGUE = {
  intro: [
    '新来的？记住，只有概率不会撒谎。',
    '协议已签署。把手指放在扳机上吧。',
    '脉冲炮装的是 4000 伏电容，连破 3 轮算你通关。',
  ],
  reload: [
    '弹仓已洗牌。开始你的心算表演。',
    '新一批电容芯已就位，别数错了。',
    '条件概率重置。让我看看你的期望决策。',
  ],
  playerSelfSafe: [
    '漂亮。你算准了蓝芯概率更高。',
    '空响……继续你的连动回合吧。',
    '敢向自己开火来赚回合？懂数学。',
  ],
  playerSelfLive: [
    '算错了？4000 伏的味道不好受吧。',
    '人类总喜欢靠直觉对抗概率。',
    '判断失误。轮到我的回合了。',
  ],
  playerHitDealer: [
    '警告：外甲受损……不错的计算。',
    '命中核心。下一发你就没这么轻松了。',
    '痛觉模块已静音。该我还手了。',
  ],
  playerBlankDealer: [
    '空芯。白白浪费了一整个回合。',
    '这发是蓝的。现在脉冲炮归我了。',
    '谢谢你帮我排掉一颗安全芯。',
  ],
  dealerThink: [
    '正在演算最优数学期望……',
    '读取弹仓剩余红蓝比例……',
    '扫描桌面可用战术外设……',
  ],
  dealerUseItem: [
    '借用一点外设优势，优化胜率。',
    '这个道具刚好能改写条件概率。',
    '执行最优分支策略……',
  ],
  dealerShootSelfSafe: [
    '空弹。如我所算，继续连动。',
    '蓝芯概率更高——当然先打自己赚回合。',
  ],
  dealerShootSelfLive: [
    '滋……概率偏差，算我失算！',
    '核心短暂过载！别得意太早。',
  ],
  dealerHitPlayer: [
    '精准命中。你的护盾撑不了几下了。',
    '数学站在我这一边。',
    '过载直击！感受到电压了吗？',
  ],
  dealerBlankPlayer: [
    '啧，安全芯。便宜你了。',
    '居然是蓝的？看来今天你样本运气不错。',
  ],
  dealerLocked: [
    '电磁锁生效……机械臂离线一回合。',
    '行动被锁定，尽快出你的连招吧。',
  ],
};

export function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function formatScore(n) {
  return Math.round(n).toLocaleString('zh-CN') + ' CR';
}

export function getPlayerRank(score, waves, won, mathRate) {
  if (!won && waves === 0) return { title: '电刑常客', comment: '第一轮就被 AI 送走——下次记得数清剩余蓝芯比例，蓝多时果断射自己赚连动！' };
  if (!won && score === 0 && waves >= 3) return { title: '极限贪刀王', comment: '明明已经打穿主线 3 轮，却偏要 ×2 冲无尽——凯利公式提醒你：永远别把破产概率拉满！' };
  if (!won) return { title: '半路短路', comment: '离主线通关只差一步之遥，再开一把把概率算透！' };
  if (score >= 500000) return { title: '贝叶斯之神', comment: `NUL-09 的算力已经被你彻底干烧（数学决策准确率 ${mathRate}），整个暗室都记住你的代号。` };
  if (score >= 200000) return { title: '概率博弈大师', comment: '你把条件概率与桌面道具连招玩成了艺术，AI 连夜申请升级固件。' };
  if (score >= 100000) return { title: '暗室收割者', comment: '稳准狠，无尽翻倍后还能安全撤离，你是真正懂期望值的狠人。' };
  return { title: '主线通关者', comment: '成功连破 3 轮安全撤离！下次敢不敢点一下「积分 ×2」挑战无尽协议？' };
}
