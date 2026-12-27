import { sound } from './audio.js';
import {
  DIALOGUE,
  ITEMS,
  ITEM_KEYS,
  PASSIVE_CHIPS,
  PROTOCOLS,
  formatScore,
  getPlayerRank,
  pickRandom,
} from './gameData.js';
import { RouletteScene3D } from './scene3d.js';

const STORAGE_KEY = 'overload_roulette_save_v2';
const MAX_LOG_ITEMS = 4;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('overload_roulette_save_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        bestBounty: Number(parsed.bestBounty) || 0,
        bestWave: Number(parsed.bestWave) || 0,
        bestRank: parsed.bestRank || '初入暗室',
        runs: Number(parsed.runs) || 0,
      };
    }
  } catch (_) {}
  return { bestBounty: 0, bestWave: 0, bestRank: '初入暗室', runs: 0 };
}

function writeSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch (_) {}
  try {
    const sdk = window.bilibiliToy || window.BilibiliToySDK;
    if (sdk && typeof sdk.setLeaderboardScore === 'function' && save.bestBounty > 0) {
      sdk.setLeaderboardScore({ key: 'best_score', score: Math.round(save.bestBounty) });
    }
  } catch (_) {}
}

class OverloadRouletteGame {
  constructor() {
    this.save = loadSave();
    this.state = 'title';
    this.hijackMode = false;
    this.hijackSourceIndex = -1;
    this.mathHudVisible = false;

    // Multi-line battle log (newest first, max 4 retained)
    this.logs = [];

    // Run stats
    this.wave = 1;
    this.bounty = 10000;
    this.bountyMult = 1.0;
    this.maxHp = 3;
    this.playerHp = 3;
    this.dealerHp = 3;
    this.playerItems = [];
    this.dealerItems = [];
    this.chamber = [];
    this.protocol = null;
    this.passives = [];
    this.insulatorReady = false;
    this.surgeFirstLiveUsed = false;
    this.blindHidden = false;

    // Turn modifiers
    this.overclockActive = false;
    this.dealerEmpLocked = false;
    this.playerEmpLocked = false;
    this.knownNextShell = null;
    this.dealerKnownNextShell = null;

    // Telemetry + Math Decision Audit
    this.shotsFired = 0;
    this.shotsHitDealer = 0;
    this.selfSafeCount = 0;
    this.wavesCleared = 0;
    this.mathDecisionsTotal = 0;
    this.mathDecisionsOptimal = 0;

    this._cacheDom();
    this._initScene();
    this._bindUI();
    this._populateRulesModal();
    this._refreshTitleRecords();
  }

  _cacheDom() {
    const $ = (id) => document.getElementById(id);
    this.dom = {
      canvas: $('scene-canvas'),
      damageFlash: $('damage-flash'),
      glitchOverlay: $('glitch-overlay'),
      topHud: $('top-hud'),
      bottomHud: $('bottom-hud'),
      dealerHp: $('dealer-hp'),
      dealerStatus: $('dealer-status-badge'),
      dealerItemsStrip: $('dealer-items-strip'),
      stageLabel: $('stage-label'),
      waveStepper: $('wave-stepper'),
      protocolBadge: $('protocol-badge'),
      bountyValue: $('bounty-value'),
      multBadge: $('mult-badge'),
      liveCount: $('live-count'),
      blankCount: $('blank-count'),
      hudBest: $('hud-best'),
      battleLog: $('battle-log'),
      mathHud: $('math-hud'),
      mathPLive: $('math-p-live'),
      mathPBlank: $('math-p-blank'),
      mathEntropy: $('math-entropy'),
      mathAdvice: $('math-advice'),
      centerBanner: $('center-banner'),
      centerBannerTitle: $('center-banner-title'),
      centerBannerSub: $('center-banner-sub'),
      scanCallout: $('scan-callout'),
      hijackBar: $('hijack-bar'),
      hijackChoices: $('hijack-choices'),
      btnHijackCancel: $('btn-hijack-cancel'),
      tooltip: $('tooltip'),
      tipIcon: $('tip-icon'),
      tipName: $('tip-name'),
      tipKey: $('tip-key'),
      tipDesc: $('tip-desc'),
      playerHp: $('player-hp'),
      playerBuffs: $('player-buffs'),
      passivesStrip: $('passives-strip'),
      playerItemsBar: $('player-items-bar'),
      btnShootDealer: $('btn-shoot-dealer'),
      btnShootSelf: $('btn-shoot-self'),
      btnMath: $('btn-math'),
      btnMute: $('btn-mute'),
      btnRules: $('btn-rules'),
      btnRestartTop: $('btn-restart-top'),
      titleScreen: $('title-screen'),
      titleBestBounty: $('title-best-bounty'),
      titleBestWave: $('title-best-wave'),
      titleBestRank: $('title-best-rank'),
      btnStart: $('btn-start'),
      doubleModal: $('double-modal'),
      doubleKicker: $('double-kicker'),
      doubleTitle: $('double-title'),
      doubleCurrentPot: $('double-current-pot'),
      doubleNextPot: $('double-next-pot'),
      btnCashout: $('btn-cashout'),
      btnDouble: $('btn-double'),
      chipModal: $('chip-modal'),
      chipChoices: $('chip-choices'),
      endModal: $('end-modal'),
      endKicker: $('end-kicker'),
      endTitle: $('end-title'),
      endRankBadge: $('end-rank-badge'),
      endComment: $('end-comment'),
      statBounty: $('stat-bounty'),
      statWaves: $('stat-waves'),
      statAcc: $('stat-acc'),
      statSelfSafe: $('stat-self-safe'),
      statMathAcc: $('stat-math-acc'),
      endNewRecord: $('end-new-record'),
      btnPlayAgain: $('btn-play-again'),
      btnBackTitle: $('btn-back-title'),
      rulesModal: $('rules-modal'),
      btnRulesClose: $('btn-rules-close'),
      rulesItemsList: $('rules-items-list'),
    };
  }

  _initScene() {
    this.scene3d = new RouletteScene3D(this.dom.canvas, {
      onHoverChange: (item, screen, changed) => this._handleHover(item, screen, changed),
      onClickPlayerItem: (idx) => this.usePlayerItem(idx),
      onClickDealerItem: (idx) => this._executeHijackOnDealerItem(idx),
      onClickDealerTarget: () => {
        if (this.state === 'player' && !this.hijackMode) {
          this.playerShoot('dealer');
        }
      },
    });
  }

  _bindUI() {
    this.dom.btnStart.addEventListener('click', () => {
      sound.startAmbience();
      this.startNewRun();
    });
    this.dom.btnShootDealer.addEventListener('click', () => this.playerShoot('dealer'));
    this.dom.btnShootSelf.addEventListener('click', () => this.playerShoot('self'));
    this.dom.btnHijackCancel.addEventListener('click', () => this._cancelHijack());

    this.dom.btnMath.addEventListener('click', () => this.toggleMathHud());
    this.dom.btnMute.addEventListener('click', () => {
      const m = sound.toggleMute();
      this.dom.btnMute.textContent = m ? '🔇' : '🔊';
    });
    this.dom.btnRules.addEventListener('click', () => this.dom.rulesModal.classList.remove('hidden'));
    this.dom.btnRulesClose.addEventListener('click', () => this.dom.rulesModal.classList.add('hidden'));
    this.dom.rulesModal.addEventListener('click', (e) => {
      if (e.target === this.dom.rulesModal) this.dom.rulesModal.classList.add('hidden');
    });
    this.dom.btnRestartTop.addEventListener('click', () => this.startNewRun());

    this.dom.btnCashout.addEventListener('click', () => this._finishRun(true));
    this.dom.btnDouble.addEventListener('click', () => this._enterDoubleOrNothing());

    this.dom.btnPlayAgain.addEventListener('click', () => this.startNewRun());
    this.dom.btnBackTitle.addEventListener('click', () => {
      this.dom.endModal.classList.add('hidden');
      this.dom.topHud.classList.add('hidden');
      this.dom.bottomHud.classList.add('hidden');
      this.dom.battleLog.classList.add('hidden');
      this.dom.mathHud.classList.add('hidden');
      this.dom.titleScreen.classList.remove('hidden');
      this.state = 'title';
      this.scene3d.canInteract = false;
      this.scene3d.setGunPose('table');
      this._refreshTitleRecords();
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'm') {
        const m = sound.toggleMute();
        this.dom.btnMute.textContent = m ? '🔇' : '🔊';
      } else if (k === 'p' && this.state !== 'title') {
        this.toggleMathHud();
      } else if (k === 'h') {
        this.dom.rulesModal.classList.toggle('hidden');
      } else if (k === 'escape') {
        this.dom.rulesModal.classList.add('hidden');
        if (this.hijackMode) this._cancelHijack();
      } else if (k === 'r' && (this.state === 'end' || this.state === 'player')) {
        this.startNewRun();
      } else if (this.state === 'player' && !this.hijackMode) {
        if (k === 'q') this.playerShoot('dealer');
        else if (k === 'e') this.playerShoot('self');
        else if (k >= '1' && k <= '8') {
          const idx = Number(k) - 1;
          if (idx < this.playerItems.length) this.usePlayerItem(idx);
        }
      }
    });
  }

  toggleMathHud() {
    this.mathHudVisible = !this.mathHudVisible;
    this.dom.btnMath.classList.toggle('active', this.mathHudVisible);
    this.dom.mathHud.classList.toggle('hidden', !this.mathHudVisible || this.state === 'title');
    this._updateMathHud();
  }

  _updateMathHud() {
    if (!this.mathHudVisible) return;
    if (this.blindHidden) {
      this.dom.mathPLive.textContent = '已屏蔽';
      this.dom.mathPBlank.textContent = '已屏蔽';
      this.dom.mathEntropy.textContent = '心算模式';
      this.dom.mathAdvice.textContent = '量子迷雾生效中：依据历史日志心算剩余红蓝！';
      return;
    }
    const total = this.chamber.length;
    if (total === 0) {
      this.dom.mathPLive.textContent = '--';
      this.dom.mathPBlank.textContent = '--';
      this.dom.mathEntropy.textContent = '0.00 bit';
      this.dom.mathAdvice.textContent = '等待新一轮装弹…';
      return;
    }

    let pLive;
    if (this.knownNextShell !== null) {
      pLive = this.knownNextShell ? 1 : 0;
    } else {
      const liveRem = this.chamber.filter(Boolean).length;
      pLive = liveRem / total;
    }
    const pBlank = 1 - pLive;
    const h = (pLive > 0 && pLive < 1)
      ? -(pLive * Math.log2(pLive) + pBlank * Math.log2(pBlank))
      : 0;

    this.dom.mathPLive.textContent = (pLive * 100).toFixed(1) + '%';
    this.dom.mathPBlank.textContent = (pBlank * 100).toFixed(1) + '%';
    this.dom.mathEntropy.textContent = h.toFixed(2) + ' bit';

    if (pLive === 1) {
      this.dom.mathAdvice.textContent = '确定红芯！建议叠加超频直接射向对手';
    } else if (pLive === 0) {
      this.dom.mathAdvice.textContent = '确定蓝芯！射向自己白嫖连续行动';
    } else if (pLive > 0.5) {
      this.dom.mathAdvice.textContent = '红芯占优：数学期望支持【射向对手】';
    } else if (pLive < 0.5) {
      this.dom.mathAdvice.textContent = '蓝芯占优：数学期望支持【射向自己】赚连动';
    } else {
      this.dom.mathAdvice.textContent = '熵值最高 (1 bit)：优先用透视镜或退弹阀破局';
    }
  }

  _populateRulesModal() {
    this.dom.rulesItemsList.innerHTML = ITEM_KEYS.map((k) => {
      const it = ITEMS[k];
      return `<div class="rules-item-row"><b>${it.icon} ${it.name}</b><br><span>${it.desc}</span></div>`;
    }).join('');
  }

  _refreshTitleRecords() {
    this.dom.titleBestBounty.textContent = formatScore(this.save.bestBounty);
    this.dom.titleBestWave.textContent = `${this.save.bestWave} 轮`;
    this.dom.titleBestRank.textContent = this.save.bestRank;
    this.dom.hudBest.textContent = formatScore(this.save.bestBounty);
  }

  _handleHover(item, screen, changed) {
    if (!item) {
      this.dom.tooltip.classList.add('hidden');
      document.querySelectorAll('.item-btn.hovered').forEach((el) => el.classList.remove('hovered'));
      return;
    }
    const def = ITEMS[item.id];
    if (!def) return;
    if (changed) sound.playHover();
    this.dom.tipIcon.textContent = def.icon;
    this.dom.tipName.textContent = item.owner === 'dealer' ? `[对手] ${def.name}` : def.name;
    this.dom.tipKey.textContent = item.owner === 'player' ? `[${item.index + 1}]` : (this.hijackMode ? '点击窃取' : '敌方');
    this.dom.tipDesc.textContent = def.desc;
    this.dom.tooltip.classList.remove('hidden');

    const pad = 16;
    const tw = this.dom.tooltip.offsetWidth || 240;
    const th = this.dom.tooltip.offsetHeight || 80;
    const x = Math.min(window.innerWidth - tw - pad, Math.max(pad, screen.x + 18));
    const y = Math.min(window.innerHeight - th - pad, Math.max(pad, screen.y - th - 12));
    this.dom.tooltip.style.left = x + 'px';
    this.dom.tooltip.style.top = y + 'px';

    document.querySelectorAll('.item-btn').forEach((btn, idx) => {
      btn.classList.toggle('hovered', item.owner === 'player' && idx === item.index);
    });
  }

  _pushLog(kind, tag, text) {
    this.logs.unshift({ kind, tag, text });
    if (this.logs.length > MAX_LOG_ITEMS) this.logs.length = MAX_LOG_ITEMS;
    this.dom.battleLog.classList.remove('hidden');
    this.dom.battleLog.innerHTML = this.logs.map((entry, idx) => (
      `<div class="log-entry ${entry.kind} age-${idx}"><span class="log-tag">${entry.tag} ›</span><span>${entry.text}</span></div>`
    )).join('');
  }

  _say(text) {
    this._pushLog('dealer', 'NUL-09', text);
  }

  async _showBanner(title, sub, duration = 1250, danger = false) {
    this.dom.centerBannerTitle.textContent = title;
    this.dom.centerBannerSub.textContent = sub;
    this.dom.centerBanner.classList.toggle('danger', danger);
    this.dom.centerBanner.classList.remove('hidden');
    await wait(duration);
    this.dom.centerBanner.classList.add('hidden');
  }

  _showCallout(text, kind = 'blank', duration = 2200) {
    this.dom.scanCallout.textContent = text;
    this.dom.scanCallout.className = kind;
    this.dom.scanCallout.classList.remove('hidden');
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => {
      this.dom.scanCallout.classList.add('hidden');
    }, duration);
  }

  _flashScreen(type = 'red') {
    const el = this.dom.damageFlash;
    el.classList.toggle('cyan-flash', type === 'cyan');
    el.classList.add('active');
    if (type === 'red') {
      this.dom.glitchOverlay.classList.remove('active');
      void this.dom.glitchOverlay.offsetWidth;
      this.dom.glitchOverlay.classList.add('active');
    }
    setTimeout(() => el.classList.remove('active'), 240);
  }

  hasPassive(id) {
    return this.passives.includes(id);
  }

  _rollRandomItem(allowAdvanced = true) {
    const pool = ITEM_KEYS.filter((k) => {
      if (!allowAdvanced && (k === 'hijack' || k === 'inverter' || k === 'gambleChip')) return false;
      return true;
    });
    const totalW = pool.reduce((sum, k) => sum + ITEMS[k].weight, 0);
    let r = Math.random() * totalW;
    for (const k of pool) {
      r -= ITEMS[k].weight;
      if (r <= 0) return k;
    }
    return pool[0];
  }

  startNewRun() {
    this.dom.titleScreen.classList.add('hidden');
    this.dom.doubleModal.classList.add('hidden');
    this.dom.chipModal.classList.add('hidden');
    this.dom.endModal.classList.add('hidden');
    this.dom.rulesModal.classList.add('hidden');
    this.dom.topHud.classList.remove('hidden');
    this.dom.bottomHud.classList.remove('hidden');
    if (this.mathHudVisible) this.dom.mathHud.classList.remove('hidden');

    this.logs = [];
    this.wave = 1;
    this.bounty = 10000;
    this.bountyMult = 1.0;
    this.passives = [];
    this.shotsFired = 0;
    this.shotsHitDealer = 0;
    this.selfSafeCount = 0;
    this.wavesCleared = 0;
    this.mathDecisionsTotal = 0;
    this.mathDecisionsOptimal = 0;
    this.hijackMode = false;
    this.dom.hijackBar.classList.add('hidden');

    this._startWave(1);
  }

  _updateWaveStepper() {
    if (this.wave <= 3) {
      this.dom.waveStepper.classList.remove('hidden');
      const dots = this.dom.waveStepper.querySelectorAll('.step-dot');
      dots.forEach((dot, i) => {
        const num = i + 1;
        dot.classList.toggle('done', num < this.wave);
        dot.classList.toggle('active', num === this.wave);
      });
    } else {
      this.dom.waveStepper.classList.add('hidden');
    }
  }

  async _startWave(waveNum) {
    this.state = 'loading';
    this.scene3d.canInteract = false;
    this.wave = waveNum;
    this.overclockActive = false;
    this.dealerEmpLocked = false;
    this.playerEmpLocked = false;
    this.knownNextShell = null;
    this.dealerKnownNextShell = null;
    this.scene3d.setOverclock(false);
    this.scene3d.setDealerEmpLocked(false);

    if (waveNum === 1) {
      this.maxHp = 3;
      this.protocol = null;
    } else if (waveNum === 2) {
      this.maxHp = 4;
      this.protocol = null;
    } else {
      this.maxHp = Math.min(6, 4 + Math.floor((waveNum - 1) / 2));
      this.protocol = pickRandom(PROTOCOLS);
    }

    this.playerHp = this.maxHp;
    this.dealerHp = this.maxHp;
    this.insulatorReady = this.hasPassive('insulator');
    this.playerItems = [];
    this.dealerItems = [];

    if (this.hasPassive('overdrive')) {
      this.playerItems.push('overclock', 'inverter');
    }

    const waveTitle = waveNum <= 3
      ? ['主线 1/3 · 热身局', '主线 2/3 · 高压局', '主线 3/3 · 终局协议'][waveNum - 1]
      : `无尽第 ${waveNum} 轮 · 极限协议`;
    this.dom.stageLabel.textContent = waveTitle;
    this._updateWaveStepper();

    if (this.protocol) {
      this.dom.protocolBadge.textContent = `协议：${this.protocol.name}`;
      this.dom.protocolBadge.title = this.protocol.desc;
      this.dom.protocolBadge.classList.remove('hidden');
    } else {
      this.dom.protocolBadge.classList.add('hidden');
    }

    this._renderHud();
    if (waveNum === 1) {
      this._pushLog('system', '目标', '连破 3 轮 AI 护盾即主线通关（支持点右上角 Σ 开关概率分析）');
      this._say(pickRandom(DIALOGUE.intro));
    } else {
      this._pushLog('system', '进入新轮', `${waveTitle}${this.protocol ? ` · 激活【${this.protocol.name}】` : ''}`);
      this._say(this.protocol ? `协议【${this.protocol.name}】生效：${this.protocol.desc}` : '下一轮开始，别眨眼。');
    }

    await this._showBanner(
      waveTitle,
      this.protocol ? `协议【${this.protocol.name}】· ${this.protocol.desc}` : `击穿对手 ${this.maxHp} 格护盾晋级 · 破 3 轮通关`,
      this.protocol ? 1850 : 1200,
      waveNum >= 3
    );

    await this._reloadChamber(true);
  }

  async _reloadChamber(isWaveStart = false) {
    this.state = 'loading';
    this.scene3d.canInteract = false;
    this.knownNextShell = null;
    this.dealerKnownNextShell = null;
    this.overclockActive = false;
    this.scene3d.setOverclock(false);
    this.surgeFirstLiveUsed = false;
    this.blindHidden = false;

    const baseItems = this.wave === 1 ? 2 : (this.wave === 2 ? 3 : 4);
    const protoExtra = this.protocol?.id === 'blackmarket' ? 1 : 0;
    const playerExtra = this.hasPassive('smuggler') ? 1 : 0;
    const allowAdv = this.wave >= 2;

    const pGive = baseItems + protoExtra + playerExtra;
    const dGive = baseItems + protoExtra;
    for (let i = 0; i < pGive && this.playerItems.length < 8; i++) {
      this.playerItems.push(this._rollRandomItem(allowAdv));
    }
    for (let i = 0; i < dGive && this.dealerItems.length < 8; i++) {
      this.dealerItems.push(this._rollRandomItem(allowAdv));
    }
    this.scene3d.syncItems(this.playerItems, this.dealerItems);

    const minShells = this.wave === 1 ? 3 : 4;
    const maxShells = this.wave === 1 ? 5 : Math.min(8, 5 + this.wave);
    const total = minShells + Math.floor(Math.random() * (maxShells - minShells + 1));
    let live = Math.max(1, Math.min(total - 1, Math.floor(total / 2) + (Math.random() < 0.45 ? 1 : 0)));
    if (this.protocol?.id === 'volatile' && live < total - 1) live += 1;
    const blank = total - live;

    const arr = [];
    for (let i = 0; i < live; i++) arr.push(true);
    for (let i = 0; i < blank; i++) arr.push(false);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    this.chamber = arr;

    this.scene3d.setGunPose('load');
    this.scene3d.showLoadShells(live, blank);
    for (let i = 0; i < total; i++) {
      sound.playShellDrop(i < live, i * 0.085);
    }

    this._pushLog('system', '装弹公示', `🔴 ${live} 过载红芯 / 🔵 ${blank} 安全蓝芯（红芯初始概率 ${((live / total) * 100).toFixed(0)}%）`);
    if (!isWaveStart) this._say(pickRandom(DIALOGUE.reload));
    this._renderHud();

    await this._showBanner(
      '弹仓装填公示',
      `🔴 ${live} 颗过载红芯   ·   🔵 ${blank} 颗安全蓝芯`,
      1550,
      live > blank
    );

    sound.playChamberSpin();
    this.scene3d.vacuumLoadShellsIntoGun();
    await wait(650);

    if (this.hasPassive('firstSight') && this.chamber.length > 0) {
      this.knownNextShell = this.chamber[0];
      const msg = this.knownNextShell ? '首弹预知：第 1 发是【🔴 过载红芯】' : '首弹预知：第 1 发是【🔵 安全蓝芯】';
      this._pushLog('player', '芯片', msg);
      this._showCallout('👁️ ' + msg, this.knownNextShell ? 'live' : 'blank', 2600);
    }

    this._beginPlayerTurn();
  }

  _beginPlayerTurn() {
    if (this.playerHp <= 0 || this.dealerHp <= 0) return;
    if (this.chamber.length === 0) {
      this._reloadChamber(false);
      return;
    }
    if (this.playerEmpLocked) {
      this.playerEmpLocked = false;
      this._pushLog('system', 'EMP', '你的操作臂被电磁锁跳过一回合');
      this._showCallout('⛓ 你的操作臂被电磁锁跳过一回合！', 'live', 1700);
      setTimeout(() => this._beginDealerTurn(), 1100);
      return;
    }

    this.state = 'player';
    this.scene3d.canInteract = true;
    this.scene3d.setTurnTheme(true);
    this.scene3d.setGunPose('table');
    this._renderHud();
  }

  _renderHud() {
    this.dom.dealerHp.innerHTML = '';
    for (let i = 0; i < this.maxHp; i++) {
      const pip = document.createElement('span');
      pip.className = 'hp-pip dealer' + (i < this.dealerHp ? ' filled' : '');
      this.dom.dealerHp.appendChild(pip);
    }
    this.dom.dealerStatus.classList.toggle('hidden', !this.dealerEmpLocked);

    this.dom.dealerItemsStrip.innerHTML = this.dealerItems.length
      ? this.dealerItems.map((id) => `<span class="mini-chip">${ITEMS[id].icon} ${ITEMS[id].name}</span>`).join('')
      : '<span class="items-empty">无道具</span>';

    this.dom.playerHp.innerHTML = '';
    for (let i = 0; i < this.maxHp; i++) {
      const pip = document.createElement('span');
      pip.className = 'hp-pip player' + (i < this.playerHp ? ' filled' : '') + (this.insulatorReady && i === this.playerHp - 1 ? ' shielded' : '');
      this.dom.playerHp.appendChild(pip);
    }

    const buffs = [];
    if (this.overclockActive) buffs.push('⚡ 超频×2');
    if (this.insulatorReady) buffs.push('🛡️ 绝缘盾');
    if (this.knownNextShell !== null) {
      buffs.push(this.knownNextShell ? '🔍 下一发:红芯' : '🔍 下一发:蓝芯');
    }
    this.dom.playerBuffs.innerHTML = buffs.map((b) => `<span class="buff-tag">${b}</span>`).join('');

    this.dom.passivesStrip.innerHTML = this.passives.map((pid) => {
      const p = PASSIVE_CHIPS.find((c) => c.id === pid);
      return p ? `<span class="passive-pill" title="${p.desc}">${p.icon} ${p.name}</span>` : '';
    }).join('');

    this.dom.bountyValue.textContent = formatScore(this.bounty * this.bountyMult);
    this.dom.multBadge.textContent = `×${this.bountyMult.toFixed(2).replace(/\.00$/, '.0')}`;
    this.dom.hudBest.textContent = formatScore(this.save.bestBounty);

    const liveRem = this.chamber.filter(Boolean).length;
    const blankRem = this.chamber.length - liveRem;
    if (this.blindHidden) {
      this.dom.liveCount.textContent = '?';
      this.dom.blankCount.textContent = '?';
    } else {
      this.dom.liveCount.textContent = String(liveRem);
      this.dom.blankCount.textContent = String(blankRem);
    }

    const canAct = this.state === 'player' && !this.hijackMode;
    this.dom.btnShootDealer.disabled = !canAct;
    this.dom.btnShootSelf.disabled = !canAct;

    if (!this.playerItems.length) {
      this.dom.playerItemsBar.innerHTML = '<span class="items-empty">本轮桌面道具已用尽（下次装弹自动补给）</span>';
    } else {
      this.dom.playerItemsBar.innerHTML = '';
      this.playerItems.forEach((id, idx) => {
        const def = ITEMS[id];
        const btn = document.createElement('button');
        btn.className = 'item-btn';
        btn.disabled = !canAct;
        btn.innerHTML = `<span class="item-hotkey">${idx + 1}</span><span>${def.icon} ${def.name}</span>`;
        btn.title = def.desc;
        btn.addEventListener('mouseenter', () => this.scene3d.highlightPlayerSlot(idx));
        btn.addEventListener('mouseleave', () => this.scene3d.highlightPlayerSlot(null));
        btn.addEventListener('click', () => this.usePlayerItem(idx));
        this.dom.playerItemsBar.appendChild(btn);
      });
    }

    this._updateMathHud();
  }

  async usePlayerItem(idx) {
    if (this.state !== 'player' || this.hijackMode) return;
    const itemId = this.playerItems[idx];
    if (!itemId) return;

    if (itemId === 'overclock' && this.overclockActive) {
      this._showCallout('⚡ 脉冲炮已处于超频状态，无需重复叠加！', 'live', 1600);
      return;
    }
    if (itemId === 'emp' && this.dealerEmpLocked) {
      this._showCallout('⛓ 对手已经被电磁锁锁死了！', 'blank', 1600);
      return;
    }
    if (itemId === 'coolant' && this.playerHp >= this.maxHp) {
      this._showCallout('🧪 护盾电量已满，先留着吧！', 'blank', 1600);
      return;
    }
    if (itemId === 'hijack') {
      const stealable = this.dealerItems.filter((k) => k !== 'hijack');
      if (!stealable.length) {
        this._showCallout('🦾 对手桌上没有可窃取的道具！', 'blank', 1600);
        return;
      }
      this._enterHijackMode(idx);
      return;
    }

    this.playerItems.splice(idx, 1);
    this.scene3d.syncItems(this.playerItems, this.dealerItems);
    this.dom.tooltip.classList.add('hidden');
    await this._applyItemEffect('player', itemId);
    if (this.state === 'player') this._renderHud();
  }

  _enterHijackMode(sourceIdx) {
    this.hijackMode = true;
    this.hijackSourceIndex = sourceIdx;
    this.scene3d.hijackMode = true;
    this.dom.hijackBar.classList.remove('hidden');
    this.dom.hijackChoices.innerHTML = '';
    this.dealerItems.forEach((id, dIdx) => {
      if (id === 'hijack') return;
      const def = ITEMS[id];
      const btn = document.createElement('button');
      btn.className = 'hijack-item-btn';
      btn.textContent = `${def.icon} 窃取【${def.name}】`;
      btn.title = def.desc;
      btn.addEventListener('click', () => this._executeHijackOnDealerItem(dIdx));
      this.dom.hijackChoices.appendChild(btn);
    });
    this._renderHud();
  }

  _cancelHijack() {
    this.hijackMode = false;
    this.hijackSourceIndex = -1;
    this.scene3d.hijackMode = false;
    this.dom.hijackBar.classList.add('hidden');
    this._renderHud();
  }

  async _executeHijackOnDealerItem(dealerIdx) {
    if (!this.hijackMode) return;
    const stolenId = this.dealerItems[dealerIdx];
    if (!stolenId || stolenId === 'hijack') return;

    this.playerItems.splice(this.hijackSourceIndex, 1);
    this.dealerItems.splice(dealerIdx, 1);
    this.hijackMode = false;
    this.hijackSourceIndex = -1;
    this.scene3d.hijackMode = false;
    this.dom.hijackBar.classList.add('hidden');
    this.dom.tooltip.classList.add('hidden');
    this.scene3d.syncItems(this.playerItems, this.dealerItems);

    sound.playItemUse('hijack');
    this.scene3d.triggerPulseBurst(0xe879f9);
    this._pushLog('player', '你', `使用【黑客抓手】窃取了对手的【${ITEMS[stolenId].name}】`);
    this._showCallout(`🦾 成功窃取对手的【${ITEMS[stolenId].name}】！`, 'blank', 1800);
    await wait(500);
    await this._applyItemEffect('player', stolenId);
    if (this.state === 'player') this._renderHud();
  }

  async _applyItemEffect(actor, itemId) {
    const isPlayer = actor === 'player';
    sound.playItemUse(itemId);
    this.scene3d.triggerPulseBurst(ITEMS[itemId].color);

    if (itemId === 'scanner') {
      const next = this.chamber[0];
      if (isPlayer) {
        this.knownNextShell = next;
        this._pushLog('player', '透视镜', next ? '扫描结果：下一发是【🔴 过载红芯】' : '扫描结果：下一发是【🔵 安全蓝芯】');
        this._showCallout(
          next ? '🔍 透视结果：下一发是【🔴 过载红芯】！' : '🔍 透视结果：下一发是【🔵 安全蓝芯】！',
          next ? 'live' : 'blank',
          2600
        );
      } else {
        this.dealerKnownNextShell = next;
        this._say('使用【透视镜】扫描完成……我知道下一发是什么了。');
      }
      await wait(450);
    } else if (itemId === 'overclock') {
      this.overclockActive = true;
      this.scene3d.setOverclock(true);
      this.scene3d.setTurnTheme(isPlayer);
      this._pushLog(isPlayer ? 'player' : 'dealer', isPlayer ? '你' : 'NUL-09', '启动【超频线圈】：下发红芯伤害 ×2');
      this._showCallout(isPlayer ? '⚡ 脉冲炮已超频：下一发过载造成 2 点伤害！' : '⚡ 对手启动了超频线圈！危险！', 'live', 1900);
      await wait(450);
    } else if (itemId === 'ejector') {
      const ejected = this.chamber.shift();
      this.knownNextShell = null;
      this.dealerKnownNextShell = null;
      this.scene3d.spawnEjectedShell(ejected);
      this._pushLog(isPlayer ? 'player' : 'dealer', isPlayer ? '你' : 'NUL-09', `【退弹阀】退出了：${ejected ? '🔴 过载红芯' : '🔵 安全蓝芯'}`);
      if (isPlayer && ejected && this.hasPassive('defuser') && this.playerHp < this.maxHp) {
        this.playerHp = Math.min(this.maxHp, this.playerHp + 1);
        this._showCallout('🔧 退出了【🔴 过载红芯】！拆弹专家回复 +1 护盾！', 'blank', 2100);
      } else {
        this._showCallout(
          ejected ? '⏏ 已退出一颗【🔴 过载红芯】' : '⏏ 已退出一颗【🔵 安全蓝芯】',
          ejected ? 'live' : 'blank',
          1900
        );
      }
      this._renderHud();
      await wait(650);
      if (this.chamber.length === 0) {
        await this._reloadChamber(false);
      }
    } else if (itemId === 'emp') {
      if (isPlayer) {
        this.dealerEmpLocked = true;
        this.scene3d.setDealerEmpLocked(true);
        this._pushLog('player', '你', '使用【电磁锁】锁死对手下回合');
        this._say(pickRandom(DIALOGUE.dealerLocked));
        this._showCallout('⛓ 电磁锁生效：对手下回合强制跳过！', 'blank', 2000);
      } else {
        this.playerEmpLocked = true;
        this._pushLog('dealer', 'NUL-09', '对你释放【电磁锁】，将跳过你的下个回合！');
        this._showCallout('⛓ 警告！对手用电磁锁锁住了你的下个回合！', 'live', 2000);
      }
      await wait(550);
    } else if (itemId === 'coolant') {
      if (isPlayer) {
        this.playerHp = Math.min(this.maxHp, this.playerHp + 1);
        this._flashScreen('cyan');
        this._pushLog('player', '你', '使用【冷却液】回复护盾 +1');
        this._showCallout('🧪 冷却液注入：护盾电量 +1！', 'blank', 1600);
      } else {
        this.dealerHp = Math.min(this.maxHp, this.dealerHp + 1);
        this._say('注入【冷却液】，护盾已修复 +1。');
      }
      this._renderHud();
      await wait(450);
    } else if (itemId === 'inverter') {
      if (this.chamber.length > 0) {
        this.chamber[0] = !this.chamber[0];
        if (isPlayer && this.knownNextShell !== null) {
          this.knownNextShell = this.chamber[0];
        } else if (!isPlayer && this.dealerKnownNextShell !== null) {
          this.dealerKnownNextShell = this.chamber[0];
        } else if (isPlayer) {
          this.knownNextShell = null;
        }
        this._pushLog(isPlayer ? 'player' : 'dealer', isPlayer ? '你' : 'NUL-09', '启动【极性反转】：当前弹仓下一发红蓝互换！');
        this._showCallout(
          isPlayer ? '⇄ 极性反转完成：当前弹仓这一发已秘密翻转！' : '⇄ 对手启动了极性反转器……小心！',
          'blank',
          1900
        );
      }
      await wait(450);
    } else if (itemId === 'gambleChip') {
      const lucky = Math.random() < 0.5;
      if (isPlayer) {
        if (lucky) {
          this.playerHp = Math.min(this.maxHp, this.playerHp + 2);
          this._flashScreen('cyan');
          this._pushLog('player', '熔断芯片', '超频成功！护盾 +2');
          this._showCallout('🎲 熔断芯片触发成功！护盾 +2！', 'blank', 2000);
        } else {
          this.playerHp = Math.max(0, this.playerHp - 1);
          this._flashScreen('red');
          sound.playOverloadBlast(false);
          this._pushLog('player', '熔断芯片', '超频反噬！护盾 -1');
          this._showCallout('🎲 熔断反噬！护盾 -1！', 'live', 2000);
          this._renderHud();
          if (this.playerHp <= 0) {
            await wait(700);
            this._finishRun(false);
            return;
          }
        }
      } else {
        if (lucky) {
          this.dealerHp = Math.min(this.maxHp, this.dealerHp + 2);
          this._say('熔断芯片运转良好，护盾 +2。');
        } else {
          this.dealerHp = Math.max(0, this.dealerHp - 1);
          this.scene3d.dealerHitTimer = 0.4;
          sound.playOverloadBlast(false);
          this._say('滋……芯片反噬！护盾 -1！');
          this._renderHud();
          if (this.dealerHp <= 0) {
            await wait(700);
            this._onWaveCleared();
            return;
          }
        }
      }
      this._renderHud();
      await wait(550);
    }
  }

  _recordMathDecision(target) {
    // Score whether the player chose the expected-value optimal target given available public/scanned probability
    const total = this.chamber.length;
    if (total === 0) return;
    let pLive;
    if (this.knownNextShell !== null) {
      pLive = this.knownNextShell ? 1 : 0;
    } else {
      pLive = this.chamber.filter(Boolean).length / total;
    }
    if (Math.abs(pLive - 0.5) < 0.001) return; // 50/50 tie is neutral
    this.mathDecisionsTotal += 1;
    const optimal = pLive > 0.5 ? 'dealer' : 'self';
    if (target === optimal) this.mathDecisionsOptimal += 1;
  }

  async playerShoot(target) {
    if (this.state !== 'player' || this.hijackMode) return;
    if (this.chamber.length === 0) return;

    this._recordMathDecision(target);

    this.state = 'anim';
    this.scene3d.canInteract = false;
    this.dom.tooltip.classList.add('hidden');
    this._renderHud();

    this.scene3d.setGunPose(target === 'dealer' ? 'aimDealer' : 'aimSelf');
    await wait(540);

    const isLive = this.chamber.shift();
    this.knownNextShell = null;
    this.dealerKnownNextShell = null;
    this.shotsFired += 1;

    if (this.protocol?.id === 'blind') {
      this.blindHidden = true;
    }

    const wasOverclock = this.overclockActive;
    this.overclockActive = false;
    this.scene3d.setOverclock(false);

    let dmg = 1;
    if (wasOverclock) dmg += 1;
    if (isLive && this.protocol?.id === 'surge' && !this.surgeFirstLiveUsed) {
      this.surgeFirstLiveUsed = true;
      dmg += 1;
    }
    if (isLive && target === 'dealer' && this.hasPassive('lastStand') && this.playerHp === 1) {
      dmg += 1;
    }

    this.scene3d.triggerFireEffect(target, isLive, dmg >= 2);
    if (isLive) sound.playOverloadBlast(dmg >= 2);
    else sound.playBlankClick();

    let keepTurn = false;

    if (target === 'dealer') {
      if (isLive) {
        this.shotsHitDealer += 1;
        this.dealerHp = Math.max(0, this.dealerHp - dmg);
        this.bounty += 4000 * dmg + (this.protocol?.id === 'volatile' ? 8000 : 0);
        this._pushLog('player', '你', `射向对手 → 🔴 过载命中 -${dmg}！`);
        if (dmg >= 2 && this.hasPassive('vampiric') && this.playerHp < this.maxHp) {
          this.playerHp = Math.min(this.maxHp, this.playerHp + 1);
          this._showCallout(`⚡ 过载命中对手 -${dmg}！电弧虹吸回复 +1 护盾！`, 'live', 1900);
        } else {
          this._showCallout(`⚡ 高压命中对手！造成 ${dmg} 点伤害！`, 'live', 1600);
        }
        this._say(pickRandom(DIALOGUE.playerHitDealer));
      } else {
        this._pushLog('player', '你', '射向对手 → 🔵 安全蓝芯（空响，回合移交）');
        this._showCallout('○ 安全蓝芯（空响）· 回合移交对手', 'blank', 1500);
        this._say(pickRandom(DIALOGUE.playerBlankDealer));
      }
    } else {
      if (isLive) {
        if (this.insulatorReady) {
          this.insulatorReady = false;
          this._flashScreen('cyan');
          this._pushLog('player', '你', '射向自己 → 🔴 过载被【纳米绝缘层】完美抵挡！');
          this._showCallout('🛡️ 纳米绝缘层触发！完美抵挡过载伤害！', 'blank', 2000);
        } else {
          this.playerHp = Math.max(0, this.playerHp - dmg);
          this._flashScreen('red');
          this._pushLog('player', '你', `射向自己 → 🔴 过载自伤 -${dmg}！`);
          this._showCallout(`⚡ 过载自伤 -${dmg}！`, 'live', 1600);
        }
        this._say(pickRandom(DIALOGUE.playerSelfLive));
      } else {
        this.selfSafeCount += 1;
        keepTurn = true;
        this._flashScreen('cyan');
        let extraText = '🔵 安全蓝芯！零伤害并继续连动！';
        if (this.protocol?.id === 'greed') {
          this.bountyMult += 0.25;
          extraText = '🔵 安全蓝芯连动！连动溢价倍率 +0.25×！';
        }
        if (this.hasPassive('bountyHunter')) {
          this.bounty += 12000;
          extraText += '（积分 +12,000 CR）';
        }
        this._pushLog('player', '你', '射向自己 → 🔵 安全蓝芯！触发连续行动');
        this._showCallout(extraText, 'blank', 1900);
        this._say(pickRandom(DIALOGUE.playerSelfSafe));
      }
    }

    this._renderHud();
    await wait(950);

    if (this.dealerHp <= 0) {
      await this._onWaveCleared();
      return;
    }
    if (this.playerHp <= 0) {
      this._finishRun(false);
      return;
    }
    if (this.chamber.length === 0) {
      await this._reloadChamber(false);
      return;
    }

    if (keepTurn) {
      this._beginPlayerTurn();
    } else if (this.dealerEmpLocked) {
      this.dealerEmpLocked = false;
      this.scene3d.setDealerEmpLocked(false);
      this._pushLog('system', 'EMP', '对手被电磁锁跳过回合，继续轮到你！');
      this._showCallout('⛓ 对手被电磁锁跳过回合！继续轮到你！', 'blank', 1900);
      await wait(700);
      this._beginPlayerTurn();
    } else {
      this._beginDealerTurn();
    }
  }

  async _beginDealerTurn() {
    if (this.playerHp <= 0 || this.dealerHp <= 0) return;
    if (this.chamber.length === 0) {
      await this._reloadChamber(false);
      return;
    }

    this.state = 'dealer';
    this.scene3d.canInteract = false;
    this.scene3d.setTurnTheme(false);
    this.scene3d.setGunPose('table');
    this._renderHud();

    this._say(pickRandom(DIALOGUE.dealerThink));
    await wait(850);

    let itemsUsed = 0;
    while (itemsUsed < 2 && this.chamber.length > 0 && this.dealerHp > 0 && this.playerHp > 0) {
      const liveRem = this.chamber.filter(Boolean).length;
      const totalRem = this.chamber.length;
      const pLive = liveRem / totalRem;
      let chosenIdx = -1;

      if (this.dealerHp < this.maxHp) {
        chosenIdx = this.dealerItems.indexOf('coolant');
      }
      if (chosenIdx < 0 && this.dealerKnownNextShell === null && liveRem > 0 && liveRem < totalRem) {
        chosenIdx = this.dealerItems.indexOf('scanner');
      }
      if (chosenIdx < 0 && this.dealerKnownNextShell === false) {
        chosenIdx = this.dealerItems.indexOf('inverter');
      }
      if (chosenIdx < 0 && (this.dealerKnownNextShell === true || pLive === 1)) {
        if (!this.overclockActive) chosenIdx = this.dealerItems.indexOf('overclock');
        if (chosenIdx < 0 && !this.playerEmpLocked && totalRem >= 2) {
          chosenIdx = this.dealerItems.indexOf('emp');
        }
      }
      if (chosenIdx < 0 && this.dealerKnownNextShell === null && pLive === 0.5 && totalRem > 1) {
        chosenIdx = this.dealerItems.indexOf('ejector');
      }

      if (chosenIdx < 0) break;

      const id = this.dealerItems.splice(chosenIdx, 1)[0];
      this.scene3d.syncItems(this.playerItems, this.dealerItems);
      this._renderHud();
      await this._applyItemEffect('dealer', id);
      itemsUsed += 1;
      if (this.state !== 'dealer') return;
      await wait(450);
    }

    if (this.chamber.length === 0) {
      await this._reloadChamber(false);
      return;
    }

    const liveRem = this.chamber.filter(Boolean).length;
    const totalRem = this.chamber.length;
    const pLive = liveRem / totalRem;
    let target = 'player';
    if (this.dealerKnownNextShell === true) {
      target = 'player';
    } else if (this.dealerKnownNextShell === false) {
      target = 'dealer';
    } else if (pLive < 0.5) {
      target = 'dealer';
    } else if (pLive === 0.5) {
      target = Math.random() < 0.65 ? 'player' : 'dealer';
    }

    this.scene3d.setGunPose(target === 'player' ? 'dealerAimPlayer' : 'dealerAimSelf');
    await wait(680);

    const isLive = this.chamber.shift();
    this.dealerKnownNextShell = null;
    this.knownNextShell = null;
    if (this.protocol?.id === 'blind') this.blindHidden = true;

    const wasOverclock = this.overclockActive;
    this.overclockActive = false;
    this.scene3d.setOverclock(false);

    let dmg = 1;
    if (wasOverclock) dmg += 1;
    if (isLive && this.protocol?.id === 'surge' && !this.surgeFirstLiveUsed) {
      this.surgeFirstLiveUsed = true;
      dmg += 1;
    }

    this.scene3d.triggerFireEffect(target === 'player' ? 'player' : 'dealer', isLive, dmg >= 2);
    if (isLive) sound.playOverloadBlast(dmg >= 2);
    else sound.playBlankClick();

    let dealerKeepsTurn = false;

    if (target === 'player') {
      if (isLive) {
        if (this.insulatorReady) {
          this.insulatorReady = false;
          this._flashScreen('cyan');
          this._pushLog('dealer', 'NUL-09', '射向你 → 🔴 过载被你的绝缘层挡下！');
          this._showCallout('🛡️ 纳米绝缘层抵挡了对手的过载直击！', 'blank', 2000);
        } else {
          this.playerHp = Math.max(0, this.playerHp - dmg);
          this._flashScreen('red');
          this._pushLog('dealer', 'NUL-09', `射向你 → 🔴 过载命中，护盾 -${dmg}！`);
          this._showCallout(`⚡ 对手命中你！护盾 -${dmg}！`, 'live', 1700);
          this._say(pickRandom(DIALOGUE.dealerHitPlayer));
        }
      } else {
        this._pushLog('dealer', 'NUL-09', '射向你 → 🔵 安全蓝芯（空响，轮到你反击）');
        this._showCallout('○ 对手开了空枪（安全蓝芯）！轮到你反击！', 'blank', 1700);
        this._say(pickRandom(DIALOGUE.dealerBlankPlayer));
      }
    } else {
      if (isLive) {
        this.dealerHp = Math.max(0, this.dealerHp - dmg);
        this._pushLog('dealer', 'NUL-09', `射向自己 → 🔴 失算自伤 -${dmg}！`);
        this._showCallout(`⚡ 对手算错自伤 -${dmg}！好机会！`, 'live', 1700);
        this._say(pickRandom(DIALOGUE.dealerShootSelfLive));
      } else {
        dealerKeepsTurn = true;
        this._pushLog('dealer', 'NUL-09', '射向自己 → 🔵 安全蓝芯，对手连动！');
        this._showCallout('○ 对手自射安全蓝芯 · 对手连动！', 'blank', 1500);
        this._say(pickRandom(DIALOGUE.dealerShootSelfSafe));
      }
    }

    this._renderHud();
    await wait(950);

    if (this.dealerHp <= 0) {
      await this._onWaveCleared();
      return;
    }
    if (this.playerHp <= 0) {
      this._finishRun(false);
      return;
    }
    if (this.chamber.length === 0) {
      await this._reloadChamber(false);
      return;
    }

    if (dealerKeepsTurn) {
      this._beginDealerTurn();
    } else {
      this._beginPlayerTurn();
    }
  }

  async _onWaveCleared() {
    this.wavesCleared = this.wave;
    sound.playWinChime();
    this.scene3d.setGunPose('table');
    this.bounty = Math.round(this.bounty * 1.45 + 12000 * this.wave);
    this._renderHud();

    if (this.wave < 3) {
      await this._showBanner(
        `主线 ${this.wave}/3 轮击穿对手！`,
        `博弈积分升至 ${formatScore(this.bounty * this.bountyMult)} · 进入第 ${this.wave + 1}/3 轮`,
        1750,
        false
      );
      this._startWave(this.wave + 1);
      return;
    }

    // Wave >= 3 -> CLEAR VICTORY / ENDLESS ×2 CHOICE!
    this.state = 'double';
    this.scene3d.canInteract = false;
    const currentTotal = Math.round(this.bounty * this.bountyMult);
    if (this.wave === 3) {
      this.dom.doubleKicker.textContent = 'MAIN CLEAR // 主线 3/3 轮全部击穿';
      this.dom.doubleTitle.textContent = '🏆 主线通关！撤离还是积分 ×2？';
    } else {
      this.dom.doubleKicker.textContent = `ENDLESS CLEAR // 无尽第 ${this.wave} 轮击穿`;
      this.dom.doubleTitle.textContent = `🔥 连破 ${this.wave} 轮！继续 ×2 冲榜？`;
    }
    this.dom.doubleCurrentPot.textContent = formatScore(currentTotal);
    this.dom.doubleNextPot.textContent = `目标积分 ${formatScore(currentTotal * 2)} + 永久芯片`;
    this.dom.doubleModal.classList.remove('hidden');
  }

  _enterDoubleOrNothing() {
    this.dom.doubleModal.classList.add('hidden');
    this.bountyMult *= 2;
    this.state = 'chip';

    const unowned = PASSIVE_CHIPS.filter((c) => !this.passives.includes(c.id));
    const pool = unowned.length >= 3 ? unowned : PASSIVE_CHIPS;
    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 3);

    this.dom.chipChoices.innerHTML = '';
    shuffled.forEach((chip) => {
      const btn = document.createElement('button');
      btn.className = 'chip-option';
      btn.innerHTML = `
        <div class="chip-icon">${chip.icon}</div>
        <div class="chip-name">${chip.name}</div>
        <div class="chip-desc">${chip.desc}</div>
      `;
      btn.addEventListener('click', () => {
        sound.playWinChime();
        if (!this.passives.includes(chip.id)) this.passives.push(chip.id);
        this.dom.chipModal.classList.add('hidden');
        this._startWave(this.wave + 1);
      });
      this.dom.chipChoices.appendChild(btn);
    });
    this.dom.chipModal.classList.remove('hidden');
  }

  _finishRun(cashedOut) {
    this.state = 'end';
    this.scene3d.canInteract = false;
    this.dom.doubleModal.classList.add('hidden');
    this.dom.chipModal.classList.add('hidden');
    this.dom.hijackBar.classList.add('hidden');

    const finalBounty = cashedOut ? Math.round(this.bounty * this.bountyMult) : 0;
    if (cashedOut) sound.playWinChime();
    else sound.playLoseSting();

    const mathRateStr = this.mathDecisionsTotal > 0
      ? `${Math.round((this.mathDecisionsOptimal / this.mathDecisionsTotal) * 100)}% (${this.mathDecisionsOptimal}/${this.mathDecisionsTotal})`
      : '暂无非均等决策';

    const rank = getPlayerRank(finalBounty, this.wavesCleared, cashedOut, mathRateStr);
    let isNewRecord = false;
    this.save.runs += 1;
    if (finalBounty > this.save.bestBounty) {
      this.save.bestBounty = finalBounty;
      this.save.bestRank = rank.title;
      isNewRecord = true;
    }
    if (this.wavesCleared > this.save.bestWave) {
      this.save.bestWave = this.wavesCleared;
    }
    writeSave(this.save);

    this.dom.endKicker.textContent = cashedOut ? 'EXTRACTION SUCCESS // 主线通关撤离' : 'SIGNAL LOST // 护盾归零';
    this.dom.endTitle.textContent = cashedOut ? '🏆 通关成功，积分已锁定！' : '电路过载，挑战终止';
    this.dom.endRankBadge.textContent = `【${rank.title}】`;
    this.dom.endComment.textContent = rank.comment;
    this.dom.statBounty.textContent = formatScore(finalBounty);
    this.dom.statWaves.textContent = this.wavesCleared <= 3 ? `${this.wavesCleared} / 3 轮` : `${this.wavesCleared} 轮（无尽）`;
    this.dom.statAcc.textContent = `${this.shotsHitDealer} / ${this.shotsFired}`;
    this.dom.statSelfSafe.textContent = `${this.selfSafeCount} 次`;
    this.dom.statMathAcc.textContent = mathRateStr;
    this.dom.endNewRecord.classList.toggle('hidden', !isNewRecord);
    this.dom.endModal.classList.remove('hidden');
    this._renderHud();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__OVERLOAD_GAME__ = new OverloadRouletteGame();
});
