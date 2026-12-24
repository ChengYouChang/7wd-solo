(function () {
  'use strict';

  const D = window.DATA;
  const KEY = '7wd-solo-v1';
  const MAX_HISTORY = 200;
  const DEC = Object.fromEntries(D.decisions.map(d => [d.id, d]));

  // ---------- state ----------
  let S = freshState();
  let H = [];          // undo stack: JSON snapshots of S
  let modal = null;
  let scorePad = null;  // UI-only: null | { side: 'player' | 'leader', key: string }
  let lastView = '';    // UI-only: 'leader' | 'rules' | 'menu' | 'confirmNew'

  function freshState() {
    return { screen: 'home' };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const v = JSON.parse(raw);
      if (v && v.S && v.S.screen) { S = v.S; H = Array.isArray(v.H) ? v.H : []; }
    } catch (e) { /* ignore broken save */ }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ S, H })); } catch (e) { /* storage full or blocked */ }
  }

  // Every game action goes through commit() so it can be undone.
  function commit(fn) {
    H.push(JSON.stringify(S));
    if (H.length > MAX_HISTORY) H.shift();
    S.notice = null;
    fn(S);
    save();
    render();
  }

  function undo() {
    if (!H.length) return;
    S = JSON.parse(H.pop());
    S.anim = null;
    scorePad = null;
    save();
    render();
  }

  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- game actions ----------
  const A = {
    newGame() {
      commit(s => { Object.keys(s).forEach(k => delete s[k]); s.screen = 'pick'; });
    },
    pickLeader(id, random) {
      commit(s => { s.leader = id; s.screen = 'leader'; s.anim = random ? 'flip' : null; });
    },
    randomLeader() {
      const ids = D.leaderOrder;
      A.pickLeader(ids[Math.floor(Math.random() * ids.length)], true);
    },
    backToPick() { commit(s => { s.screen = 'pick'; s.anim = null; }); },
    toSetup() { commit(s => { s.screen = 'setup'; s.anim = null; s.checks = s.checks || []; }); },
    toggleCheck(i) {
      // Checklist ticks are not worth an undo step.
      S.checks = S.checks || [];
      S.checks[i] = !S.checks[i];
      save();
      render();
    },
    startGame() {
      commit(s => {
        s.screen = 'game';
        s.age = 1;
        s.phase = 'ageStart';
        s.deck = shuffle(D.decisions.map(d => d.id));
        s.discard = [];
        s.current = null;
        s.leaderDrawn = false;
        s.extra = false;
        s.turns = 0;
      });
    },
    ageFirst(who) {
      commit(s => {
        s.phase = who === 'leader' ? 'leader' : 'player';
        s.leaderDrawn = false;
      });
    },
    draw() {
      commit(s => {
        if (s.current) s.discard.push(s.current);
        s.current = null;
        if (!s.deck.length) {
          // The next deck order was fixed when the last card came out, so undo + redraw gives the same card.
          s.deck = s.nextDeck || shuffle(s.discard);
          s.nextDeck = null;
          s.discard = [];
          s.notice = '決策卡翻完了，已把 12 張重新洗成新牌庫。';
        }
        s.current = s.deck.pop();
        if (!s.deck.length) s.nextDeck = shuffle(D.decisions.map(d => d.id));
        s.leaderDrawn = true;
        s.turns = (s.turns || 0) + 1;
        const c = DEC[s.current];
        s.extra = !!(c.symbol && D.leaders[s.leader].extraTurn.includes(c.symbol));
      });
    },
    leaderDone() { commit(s => { s.phase = 'player'; s.leaderDrawn = false; s.extra = false; }); },
    playerDone() { commit(s => { s.phase = 'leader'; s.leaderDrawn = false; s.extra = false; }); },
    endAge() {
      commit(s => {
        s.lastActor = s.phase === 'leader' ? 'leader' : 'player';
        if (s.age >= 3) {
          s.screen = 'end';
          s.endMode = 'civil';
          s.scores = { player: {}, leader: {} };
          s.scoreCoinMode = 'vp';
          return;
        }
        s.age += 1;
        s.phase = 'ageStart';
        s.leaderDrawn = false;
        s.extra = false;
      });
    },
    supremacy(winner, kind) {
      commit(s => {
        s.screen = 'end';
        s.endMode = 'supremacy';
        s.winner = winner;
        s.supremacyKind = kind || null;
      });
    },
    openScoreboard() {
      commit(s => {
        s.screen = 'end';
        s.endMode = 'civil';
        s.scores = s.scores || { player: {}, leader: {} };
        s.scoreCoinMode = s.scoreCoinMode || 'vp';
      });
    },
    toggleCoinMode() {
      S.scoreCoinMode = S.scoreCoinMode === 'coins' ? 'vp' : 'coins';
      save();
      render();
    },
    clearScores() {
      commit(s => {
        s.scores = { player: {}, leader: {} };
      });
    }
  };

  // ---------- helpers ----------
  const $app = () => document.getElementById('app');
  const leader = () => D.leaders[S.leader];

  function esc(t) {
    return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function chip(colorKey, extra) {
    const c = D.colors[colorKey];
    return `<span class="chip"><i style="background:${c.css}"></i>${esc(c.label)}${extra ? `<em>${esc(extra)}</em>` : ''}</span>`;
  }

  function symImg(key, cls) {
    const s = D.symbols[key];
    return `<img class="sym ${cls || ''}" src="${s.img}" alt="${esc(s.name)}">`;
  }

  function leaderFacts(id) {
    const l = D.leaders[id];
    const prog = l.progress.map(p => D.progress[p]).join('、');
    const extra = l.extraTurn.length
      ? `決策卡出現 ${l.extraTurn.map(k => symImg(k, 'inline')).join(' 或 ')} 時多一回合`
      : '沒有多一回合的符號';
    return `
      <ul class="facts">
        <li><b>偏好顏色：</b>${chip(l.color)}</li>
        <li><b>起始進步標記：</b>${esc(prog)}</li>
        <li><b>多一回合：</b>${extra}</li>
        ${l.bonus ? `<li><b>額外分數：</b>${esc(l.bonus)}</li>` : ''}
      </ul>`;
  }

  function header() {
    const deckInfo = S.screen === 'game' ? `<span class="pill">牌庫 ${S.deck.length}/12</span>` : '';
    const ageInfo = S.screen === 'game' ? `<span class="pill age">時代 ${['', 'I', 'II', 'III'][S.age]}</span>` : '';
    return `
      <header class="bar">
        <span class="brand">七大奇蹟對決・單人</span>
        <div class="bar-right">
          ${ageInfo}${deckInfo}
          <button class="icon" data-act="undo" ${H.length ? '' : 'disabled'} aria-label="上一步">↶</button>
          <button class="icon" data-act="menu" aria-label="選單">☰</button>
        </div>
      </header>`;
  }

  // The opponent stays on screen once chosen, like a player across the table.
  function opponent() {
    const l = leader();
    if (!l || S.screen === 'leader') return '';
    const active = S.screen === 'game' && S.phase === 'leader';
    const waiting = S.screen === 'game' && S.phase === 'player';
    const state = active ? '領袖行動中' : waiting ? '等你行動' : '你的對手';
    const syms = l.extraTurn.length ? l.extraTurn.map(k => symImg(k, 'inline')).join('') : '<span class="none">無</span>';
    return `
      <div class="opponent ${active ? 'active' : ''} ${waiting ? 'waiting' : ''}">
        <button class="opp-card" data-act="showLeader" aria-label="看${esc(l.name)}的領袖卡">
          <img src="assets/cards/l-${S.leader}.webp" alt="">
        </button>
        <div class="opp-info">
          <div class="opp-state">${state}</div>
          <div class="opp-name">${esc(l.name)}</div>
          <div class="opp-row">${chip(l.color)}</div>
          <div class="opp-row">多一回合 ${syms}</div>
        </div>
      </div>`;
  }

  // ---------- screens ----------
  function screenHome() {
    return `
      <section class="home">
        <img class="hero" src="assets/cards/l-back.webp" alt="7 Wonders Duel Solo">
        <h1>七大奇蹟對決・單人模式</h1>
        <p>桌上照常擺牌，這個網頁幫你翻決策卡、操作領袖。</p>
        <button class="btn ghost" data-act="rules">規則速查</button>
      </section>`;
  }

  function screenPick() {
    const thumbs = D.leaderOrder.map(id => `
      <button class="thumb" data-act="pick" data-id="${id}">
        <img src="assets/cards/l-${id}.webp" alt="${esc(D.leaders[id].name)}">
        <span>${esc(D.leaders[id].name)}</span>
      </button>`).join('');
    return `
      <section>
        <h2>選擇對手</h2>
        <p class="hint">點下方按鈕隨機抽，或直接點一位指定：</p>
        <div class="thumbs">${thumbs}</div>
      </section>`;
  }

  function screenLeader() {
    const flip = S.anim === 'flip';
    return `
      <section>
        <div class="flipwrap ${flip ? 'flipping' : ''}">
          <div class="flipper">
            <img class="card leader-card front" src="assets/cards/l-${S.leader}.webp" alt="${esc(leader().name)}">
            ${flip ? '<img class="card leader-card back" src="assets/cards/l-back.webp" alt="">' : ''}
          </div>
        </div>
        <h2 class="center">${esc(leader().name)} <small>${esc(leader().en)}</small></h2>
        ${leaderFacts(S.leader)}
      </section>`;
  }

  function setupItems() {
    const l = leader();
    const prog = l.progress.map(p => D.progress[p]).join('、');
    return [
      '照一般規則擺好時代 I 的卡牌結構，你坐在面對第一排的那一側。',
      '結構左邊是你的城市，右邊是領袖的城市；領袖卡放在領袖城市。',
      l.progress.includes('Agriculture')
        ? '你拿 7 元，領袖 0 元；領袖的農業標記立刻給領袖 6 元，所以領袖從 6 元開始。'
        : '你拿 7 元，領袖 0 元。',
      `把領袖的進步標記（${esc(prog)}）給領袖，再照一般規則在版圖上擺進步標記。`,
      '奇蹟：洗勻翻 3 張，你選 2 張、第 3 張給領袖。再做一次，你 4 張、領袖 2 張。',
      `領袖的 2 張奇蹟視為已建造，只馬上結算這 4 種效果：
        <ul class="sub">
          <li>軍事：照數量把指示物往你這邊推。推進掠奪區時，你照標記失去金幣，再把那個掠奪標記移出遊戲。</li>
          <li>金幣：從銀行給領袖。</li>
          <li>你失去金幣：你照數量付給銀行。</li>
          <li>進步標記：從開局棄掉的進步標記隨機抽 1 個給領袖。抽到農業時領袖拿 6 元。</li>
        </ul>
        其他效果不管；奇蹟上的分數最後照算。`
    ];
  }

  function screenSetup() {
    const items = setupItems();
    const checks = S.checks || [];
    const list = items.map((t, i) => `
      <li class="${checks[i] ? 'done' : ''}" data-act="check" data-i="${i}"
          role="checkbox" tabindex="0" aria-checked="${!!checks[i]}">
        <span class="check" aria-hidden="true">${checks[i] ? '✓' : ''}</span>
        <div>${t}</div>
      </li>`).join('');
    return `
      <section>
        <h2>開局設置</h2>
        <p class="hint">決策卡由網頁幫你洗好，不用準備。</p>
        <ol class="checklist">${list}</ol>
      </section>`;
  }

  function decisionPanel(c) {
    const l = leader();
    const dirText = c.dir === 'LtoR'
      ? '<span class="arrow">→</span> 從結構<b>左邊</b>往右找'
      : '<span class="arrow">←</span> 從結構<b>右邊</b>往左找';
    const label = k => {
      const key = k === 'L' ? l.color : k;
      const notes = [];
      if (k === 'L') notes.push('領袖色');
      if (key === 'purple' && S.age < 3) notes.push('時代 III 才有');
      return chip(key, notes.join('，'));
    };
    const order = c.order.map(k => `<li>${label(k)}</li>`).join('');
    const strat = l.progress.includes('Strategy')
      ? '<li><b>戰略：</b>領袖每張紅牌多 1 個盾牌。</li>' : '';
    return `
      <div class="panel">
        <div class="dir">${dirText}</div>
        <ol class="order">${order}
          <li class="fallback">都沒有：拿這個方向上第一張能拿的牌</li>
        </ol>
        <details class="after">
          <summary>領袖拿牌之後</summary>
          <ul>
            ${strat}
            <li>翻開因此露出來的蓋牌。</li>
            <li>領袖免費建造，牌放進領袖城市。</li>
            <li>紅牌：推軍事指示物，進掠奪區你就失去金幣。${l.progress.includes('Strategy') ? '' : '領袖有戰略標記時盾牌 +1。'}</li>
            <li>黃牌、公會、進步標記給的金幣都給領袖。</li>
            <li>湊成科學配對：照這個方向，從你看過去的進步標記那排拿第一個。</li>
          </ul>
        </details>
      </div>`;
  }

  function screenGame() {
    let body = '';
    const l = leader();

    if (S.phase === 'ageStart') {
      if (S.age === 1) {
        body = `
          <div class="stage">
            <h2>時代 I 開始</h2>
            <p>時代 I 永遠由領袖先手。</p>
          </div>`;
      } else {
        body = `
          <div class="stage">
            <h2>時代 ${S.age === 2 ? 'II' : 'III'} 開始</h2>
            <ol class="plain">
              <li>照一般規則擺好時代 ${S.age === 2 ? 'II' : 'III'} 的卡牌結構。</li>
              <li><b>領袖軍事落後：</b>領袖決定，它一定選自己先手。</li>
              <li><b>你軍事落後：</b>你決定誰先手。</li>
              <li><b>指示物在正中間：</b>上一時代最後行動的是${S.lastActor === 'leader' ? '<b>領袖</b>，所以領袖先手' : S.lastActor === 'player' ? '<b>你</b>，所以你決定' : '那一方，由他決定'}。</li>
            </ol>
          </div>`;
      }
    } else if (S.phase === 'leader') {
      if (!S.leaderDrawn) {
        body = `
          <div class="stage">
            <button class="deckbtn" data-act="draw" aria-label="翻決策卡">
              <img class="card dec-card" src="assets/cards/d-back.webp" alt="">
              <span>點一下翻決策卡</span>
            </button>
          </div>`;
      } else {
        const c = DEC[S.current];
        body = `
          <div class="stage">
            <img class="card dec-card reveal" src="assets/cards/d-${c.id}.webp" alt="決策卡">
            ${decisionPanel(c)}
            ${S.extra
              ? `<div class="extra">${symImg(c.symbol)}<div><b>多一回合！</b>符號和${esc(l.name)}相同，領袖拿完牌後再翻一張。<br><small>如果領袖拿的是這個時代最後一張，多一回合作廢，改按「時代 結束」。</small></div></div>`
              : ''}
          </div>`;
      }
    } else if (S.phase === 'player') {
      body = `
        <div class="stage">
          <h2>你的回合</h2>
          <ul class="plain">
            <li>照一般規則行動：建造、棄牌換錢或蓋奇蹟。</li>
            <li>缺的資源向銀行買，價格要把<b>領袖城市</b>的棕色、灰色牌也算進去。</li>
            ${l.progress.includes('Economy')
              ? '<li class="warn"><b>經濟：</b>你買資源付的錢全部給領袖，不是給銀行。</li>'
              : '<li>領袖之後拿到經濟標記的話，你買資源的錢要給領袖。</li>'}
            <li>你的奇蹟讓你多一回合的話，就繼續行動，做完再按下面。這個時代最後一張牌被拿走時，多一回合作廢。</li>
          </ul>
        </div>`;
    }

    return `<section class="game">${S.notice ? `<div class="notice">${esc(S.notice)}</div>` : ''}${body}</section>`;
  }

  const SCORE_ROWS = [
    { key: 'blue',     label: '藍牌', cls: 'row-blue',     icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="6" y="3" width="16" height="22" rx="2" fill="#1f57a6" stroke="#2b1e10" stroke-width="1.6"/></svg>' },
    { key: 'green',    label: '綠牌', cls: 'row-green',    icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="6" y="3" width="16" height="22" rx="2" fill="#2e8b3e" stroke="#2b1e10" stroke-width="1.6"/></svg>' },
    { key: 'yellow',   label: '黃牌', cls: 'row-yellow',   icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="6" y="3" width="16" height="22" rx="2" fill="#e9b318" stroke="#2b1e10" stroke-width="1.6"/></svg>' },
    { key: 'purple',   label: '紫牌', cls: 'row-purple',   icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="6" y="3" width="16" height="22" rx="2" fill="#6c3a9a" stroke="#2b1e10" stroke-width="1.6"/></svg>' },
    { key: 'wonder',   label: '奇蹟', cls: 'row-wonder',   icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><polygon points="14,3 3,22 14,25" fill="#efc332" stroke="#2b1e10" stroke-width="1.4" stroke-linejoin="round"/><polygon points="14,3 25,22 14,25" fill="#85511d" stroke="#2b1e10" stroke-width="1.4" stroke-linejoin="round"/></svg>' },
    { key: 'progress', label: '進步', cls: 'row-progress', icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="10.5" fill="#2b7a3d" stroke="#2b1e10" stroke-width="1.6"/><circle cx="14" cy="14" r="6.8" fill="none" stroke="#a6dca8" stroke-width="1.3"/></svg>' },
    { key: 'coin',     label: '金幣', cls: 'row-coin',     icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="10.5" fill="#e5b82e" stroke="#2b1e10" stroke-width="1.6"/><circle cx="14" cy="14" r="6.8" fill="none" stroke="#9e7410" stroke-width="1.4"/></svg>' },
    { key: 'military', label: '軍事', cls: 'row-military', icon: '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="10.5" fill="#b3261e" stroke="#2b1e10" stroke-width="1.6"/><path d="M9 9l10 10M19 9L9 19" stroke="#f6ebcd" stroke-width="2.2" stroke-linecap="round"/><path d="M8 12l4-4M20 12l-4-4" stroke="#f6ebcd" stroke-width="1.4" stroke-linecap="round"/></svg>' }
  ];

  const ICON_CITY = '<svg viewBox="0 0 36 22" aria-hidden="true"><path d="M3 19V11l4-3 4 3v8zM12 19v-9h3V7l2-2 2 2v3h3v9zM22 19l6-11 6 11z" fill="#f6ebcd"/></svg>';
  const ICON_BONUS = '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="10.5" fill="#b8892f" stroke="#2b1e10" stroke-width="1.6"/><path d="M14 7.5l2 4.2 4.6.6-3.4 3.2.8 4.6L14 17.9 10 20.1l.8-4.6-3.4-3.2 4.6-.6z" fill="#fff8e6"/></svg>';
  const ICON_LAUREL = '<svg viewBox="0 0 36 36" aria-hidden="true"><g fill="#f2c94c" stroke="#2b1e10" stroke-width="0.9"><path d="M16 29c-6-1.5-10-6.5-10-13 0-4.5 2-8.5 5.5-10.5l1.2 1.8C10 9 8.5 12.2 8.5 16c0 5.2 3.2 9.2 8.2 10.6z"/><path d="M20 29c6-1.5 10-6.5 10-13 0-4.5-2-8.5-5.5-10.5l-1.2 1.8c2.7 1.7 4.2 4.9 4.2 8.7 0 5.2-3.2 9.2-8.2 10.6z"/><ellipse cx="7.5" cy="14" rx="2.3" ry="4" transform="rotate(-22 7.5 14)"/><ellipse cx="8.2" cy="20" rx="2.3" ry="4" transform="rotate(-48 8.2 20)"/><ellipse cx="12" cy="25" rx="2.2" ry="3.8" transform="rotate(-70 12 25)"/><ellipse cx="10.2" cy="9.2" rx="2.1" ry="3.5" transform="rotate(10 10.2 9.2)"/><ellipse cx="28.5" cy="14" rx="2.3" ry="4" transform="rotate(22 28.5 14)"/><ellipse cx="27.8" cy="20" rx="2.3" ry="4" transform="rotate(48 27.8 20)"/><ellipse cx="24" cy="25" rx="2.2" ry="3.8" transform="rotate(70 24 25)"/><ellipse cx="25.8" cy="9.2" rx="2.1" ry="3.5" transform="rotate(-10 25.8 9.2)"/></g></svg>';

  const SCORE_ROW_MAP = Object.fromEntries(SCORE_ROWS.map(r => [r.key, r]));
  const SCORE_CELL_ORDER = [
    ...SCORE_ROWS.map(r => ({ side: 'player', key: r.key })),
    ...SCORE_ROWS.map(r => ({ side: 'leader', key: r.key }))
  ];

  function getTerms(scores, side, key) {
    const v = scores && scores[side] ? scores[side][key] : null;
    if (Array.isArray(v)) return v;
    if (typeof v === 'number' && !Number.isNaN(v)) return [v];
    return [];
  }

  function sumTerms(terms) {
    let total = 0;
    for (let i = 0; i < terms.length; i++) total += terms[i];
    return total;
  }

  function rowPoints(scores, side, key, coinMode) {
    const sum = sumTerms(getTerms(scores, side, key));
    if (key === 'coin' && coinMode === 'coins') return Math.floor(sum / 3);
    return sum;
  }

  function cellMeta(scores, side, key, coinMode) {
    const terms = getTerms(scores, side, key);
    const hasVal = terms.length > 0;
    const raw = sumTerms(terms);
    const vp = key === 'coin' && coinMode === 'coins' ? Math.floor(raw / 3) : raw;
    let main = hasVal ? String(raw) : '0';
    let sub = '';
    if (key === 'coin' && coinMode === 'coins') {
      main = hasVal ? `${raw}元` : '0元';
      sub = `= ${vp} 分`;
    } else if (terms.length >= 2) {
      sub = terms.join('+');
    }
    return { terms, hasVal, raw, vp, main, sub };
  }

  function padFormulaText(scores, side, key, coinMode) {
    const m = cellMeta(scores, side, key, coinMode);
    if (key === 'military') {
      return m.hasVal ? `軍事 ${m.raw} 分` : '點選軍事分數';
    }
    if (key === 'coin' && coinMode === 'coins') {
      if (!m.hasVal) return '點硬幣面額累加（每 3 元 1 分）';
      return m.terms.length >= 2
        ? `${m.terms.join(' + ')} = ${m.raw}元 → ${m.vp}分`
        : `${m.raw}元 → ${m.vp}分`;
    }
    if (!m.hasVal) return '點下方數字累加';
    return m.terms.length >= 2 ? `${m.terms.join(' + ')} = ${m.raw}` : `目前 ${m.raw} 分`;
  }

  function calcScore() {
    const l = leader();
    const scores = S.scores || { player: {}, leader: {} };
    const coinMode = S.scoreCoinMode || 'vp';
    const bonus = l && l.bonus ? 5 : 0;
    let playerTotal = 0;
    let leaderTotal = bonus;
    let hasAny = false;

    for (const r of SCORE_ROWS) {
      if (getTerms(scores, 'player', r.key).length || getTerms(scores, 'leader', r.key).length) {
        hasAny = true;
      }
      playerTotal += rowPoints(scores, 'player', r.key, coinMode);
      leaderTotal += rowPoints(scores, 'leader', r.key, coinMode);
    }

    const playerBlue = rowPoints(scores, 'player', 'blue', coinMode);
    const leaderBlue = rowPoints(scores, 'leader', 'blue', coinMode);

    let winner = null; // 'player' | 'leader' | 'tie' | null
    let tiebreaker = false;
    let text = '';

    if (!hasAny) {
      text = bonus
        ? `點選任一格即可按鍵累加（已計入${l.name} +5 分）`
        : '點選任一格即可按鍵累加分數';
    } else if (playerTotal > leaderTotal) {
      winner = 'player';
      text = `你獲勝！（${playerTotal} : ${leaderTotal}，贏 ${playerTotal - leaderTotal} 分）`;
    } else if (leaderTotal > playerTotal) {
      winner = 'leader';
      text = `${l.name}獲勝（${playerTotal} : ${leaderTotal}，差 ${leaderTotal - playerTotal} 分）`;
    } else if (playerBlue > leaderBlue) {
      winner = 'player';
      tiebreaker = true;
      text = `同分 ${playerTotal} 分，你藍牌較高獲勝（藍牌 ${playerBlue} : ${leaderBlue}）`;
    } else if (leaderBlue > playerBlue) {
      winner = 'leader';
      tiebreaker = true;
      text = `同分 ${playerTotal} 分，${l.name}藍牌較高獲勝（藍牌 ${playerBlue} : ${leaderBlue}）`;
    } else {
      winner = 'tie';
      tiebreaker = true;
      text = `平手！雙方共享勝利（${playerTotal} : ${leaderTotal}）`;
    }

    return {
      playerTotal, leaderTotal, playerBlue, leaderBlue,
      bonus, hasAny, winner, tiebreaker, text
    };
  }

  function syncCellDom(side, key) {
    const scores = S.scores || { player: {}, leader: {} };
    const coinMode = S.scoreCoinMode || 'vp';
    const btn = document.querySelector(`.score-cell-btn[data-side="${side}"][data-key="${key}"]`);
    if (!btn) return;
    const m = cellMeta(scores, side, key, coinMode);
    btn.classList.toggle('empty', !m.hasVal);
    const valEl = btn.querySelector('.cell-val');
    if (valEl) valEl.textContent = m.main;
    let subEl = btn.querySelector('.cell-sub');
    if (m.sub) {
      if (!subEl) {
        subEl = document.createElement('span');
        subEl.className = 'cell-sub';
        btn.appendChild(subEl);
      }
      subEl.textContent = m.sub;
    } else if (subEl) {
      subEl.remove();
    }
  }

  function syncScoreDom(changedCells) {
    const scores = S.scores || { player: {}, leader: {} };
    const coinMode = S.scoreCoinMode || 'vp';
    if (changedCells) {
      for (const c of changedCells) syncCellDom(c.side, c.key);
    }
    const r = calcScore();
    const pEl = document.querySelector('[data-total="player"]');
    const lEl = document.querySelector('[data-total="leader"]');
    const vEl = document.querySelector('[data-verdict]');
    const blueRow = document.querySelector('[data-score-row="blue"]');
    const clearBtn = document.querySelector('[data-act="clearScores"]');

    if (pEl) {
      pEl.textContent = String(r.playerTotal);
      pEl.classList.toggle('is-win', r.winner === 'player');
    }
    if (lEl) {
      lEl.textContent = String(r.leaderTotal);
      lEl.classList.toggle('is-win', r.winner === 'leader');
    }
    if (vEl) {
      vEl.textContent = r.text;
      vEl.className = 'score-verdict' + (r.winner ? ` win-${r.winner}` : '');
    }
    if (blueRow) {
      blueRow.classList.toggle('tiebreak', r.tiebreaker);
    }
    if (clearBtn) {
      clearBtn.disabled = !r.hasAny;
    }

    if (scorePad) {
      const { side, key } = scorePad;
      const m = cellMeta(scores, side, key, coinMode);
      const exprEl = document.querySelector('[data-pad-expr]');
      if (exprEl) exprEl.textContent = padFormulaText(scores, side, key, coinMode);
      const popBtn = document.querySelector('[data-act="popTerm"]');
      if (popBtn) popBtn.disabled = !m.hasVal;
      const clrBtn = document.querySelector('[data-act="clearCell"]');
      if (clrBtn) clrBtn.disabled = !m.hasVal;
      if (key === 'military') {
        document.querySelectorAll('[data-act="setMil"]').forEach(b => {
          b.classList.toggle('active', m.hasVal && m.raw === +b.dataset.val);
        });
      }
    }
  }

  function mutateScore(fn) {
    if (!scorePad) return;
    const { side, key } = scorePad;
    S.scores = S.scores || { player: {}, leader: {} };
    S.scores[side] = S.scores[side] || {};
    const changed = [{ side, key }];
    fn(side, key, changed);
    save();
    syncScoreDom(changed);
  }

  function scrollActiveCell() {
    if (!scorePad) return;
    const el = document.querySelector(`.score-cell-btn[data-side="${scorePad.side}"][data-key="${scorePad.key}"]`);
    if (el && el.scrollIntoView) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function scorePadHtml() {
    if (S.screen !== 'end' || S.endMode !== 'civil' || !scorePad || modal) return '';
    const { side, key } = scorePad;
    const l = leader();
    const scores = S.scores || { player: {}, leader: {} };
    const coinMode = S.scoreCoinMode || 'vp';
    const row = SCORE_ROW_MAP[key];
    const m = cellMeta(scores, side, key, coinMode);
    const sideName = side === 'player' ? '你' : l.name;
    const idx = SCORE_CELL_ORDER.findIndex(c => c.side === side && c.key === key);
    const isFirst = idx <= 0;
    const isLast = idx >= SCORE_CELL_ORDER.length - 1;

    let keysHtml = '';
    if (key === 'military') {
      const vals = [0, 2, 5, 10];
      keysHtml = `<div class="pad-keys mil-keys">${vals.map(v =>
        `<button type="button" class="pad-key mil-key ${m.hasVal && m.raw === v ? 'active' : ''}" data-act="setMil" data-val="${v}">${v} 分</button>`
      ).join('')}</div>`;
    } else if (key === 'coin' && coinMode === 'coins') {
      const vals = [1, 3, 6, 10, 20];
      keysHtml = `<div class="pad-keys coin-keys">${vals.map(v =>
        `<button type="button" class="pad-key" data-act="addTerm" data-val="${v}">+${v}元</button>`
      ).join('')}</div>`;
    } else {
      const vals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      keysHtml = `<div class="pad-keys">${vals.map(v =>
        `<button type="button" class="pad-key" data-act="addTerm" data-val="${v}">+${v}</button>`
      ).join('')}</div>`;
    }

    const popBtn = key === 'military'
      ? ''
      : `<button type="button" class="pad-ctl" data-act="popTerm" ${m.hasVal ? '' : 'disabled'}>⌫ 退一筆</button>`;
    const nextBtn = isLast
      ? '<button type="button" class="pad-ctl primary" data-act="closePad">完成 ✓</button>'
      : '<button type="button" class="pad-ctl primary" data-act="stepCell" data-dir="1">下一項 ↓</button>';

    return `
      <div class="scorepad-dock" role="region" aria-label="快速累加鍵盤">
        <div class="pad-head">
          <div class="pad-title">
            <span class="pad-icon">${row.icon}</span>
            <span class="pad-who">${esc(sideName)}・${row.label}</span>
          </div>
          <div class="pad-expr" data-pad-expr>${esc(padFormulaText(scores, side, key, coinMode))}</div>
          <button type="button" class="pad-close" data-act="closePad" aria-label="收起鍵盤">✕</button>
        </div>
        ${keysHtml}
        <div class="pad-controls">
          ${popBtn}
          <button type="button" class="pad-ctl" data-act="clearCell" ${m.hasVal ? '' : 'disabled'}>歸零</button>
          <button type="button" class="pad-ctl" data-act="stepCell" data-dir="-1" ${isFirst ? 'disabled' : ''}>↑ 上一項</button>
          ${nextBtn}
        </div>
      </div>`;
  }

  function screenEnd() {
    const l = leader();
    if (S.endMode === 'supremacy') {
      const kindLabel = S.supremacyKind === 'military' ? '軍事勝利'
        : S.supremacyKind === 'science' ? '科學勝利' : '軍事或科學勝利';
      const badgeCls = S.supremacyKind === 'military' ? 'sup-military'
        : S.supremacyKind === 'science' ? 'sup-science' : 'sup-any';
      const msg = S.winner === 'leader' ? `${esc(l.name)}達成${kindLabel}。`
        : S.winner === 'player' ? `你達成${kindLabel}！`
        : `${kindLabel}當場獲勝。`;
      return `
        <section class="stage">
          <h2>遊戲結束</h2>
          <div class="supremacy-card ${badgeCls}">
            <div class="sup-badge">${ICON_LAUREL}</div>
            <p class="result">${msg}</p>
            <p class="small">霸權勝利不用算分。</p>
          </div>
          <button class="btn ghost small" data-act="openScoreboard">仍要打開計分板</button>
        </section>`;
    }

    const scores = S.scores || { player: {}, leader: {} };
    const coinMode = S.scoreCoinMode || 'vp';
    const r = calcScore();

    const cellBtn = (side, row) => {
      const m = cellMeta(scores, side, row.key, coinMode);
      const isActive = scorePad && scorePad.side === side && scorePad.key === row.key;
      const sideName = side === 'player' ? '你' : l.name;
      return `
        <button type="button" class="score-cell-btn${m.hasVal ? '' : ' empty'}${isActive ? ' is-active' : ''}"
          data-act="pickCell" data-side="${side}" data-key="${row.key}"
          aria-label="${esc(sideName)}的${row.label}，目前 ${m.main}"
          aria-pressed="${!!isActive}">
          <span class="cell-val">${esc(m.main)}</span>
          ${m.sub ? `<span class="cell-sub">${esc(m.sub)}</span>` : ''}
        </button>`;
    };

    const rowsHtml = SCORE_ROWS.map(row => {
      const isCoin = row.key === 'coin';
      const coinToggle = isCoin
        ? `<button type="button" class="coin-toggle ${coinMode === 'coins' ? 'on' : ''}" data-act="toggleCoinMode" aria-label="切換金幣輸入方式">${coinMode === 'coins' ? '元÷3' : '填分'}</button>`
        : '';
      const tieCls = row.key === 'blue' && r.tiebreaker ? ' tiebreak' : '';

      return `
        <tr class="${row.cls}${tieCls}" data-score-row="${row.key}">
          <th scope="row">
            <div class="cat-cell">
              <span class="cat-icon">${row.icon}</span>
              <span class="cat-text">${row.label}${coinToggle}</span>
            </div>
          </th>
          <td class="score-cell">${cellBtn('player', row)}</td>
          <td class="score-cell">${cellBtn('leader', row)}</td>
        </tr>`;
    }).join('');

    const bonusRow = r.bonus ? `
      <tr class="row-bonus">
        <th scope="row">
          <div class="cat-cell">
            <span class="cat-icon">${ICON_BONUS}</span>
            <span class="cat-text">加分</span>
          </div>
        </th>
        <td class="score-static">—</td>
        <td class="score-static bonus-val">+${r.bonus}</td>
      </tr>` : '';

    return `
      <section class="stage end-stage">
        <div class="scorecard">
          <table class="scorepad" aria-label="七大奇蹟對決計分板">
            <thead>
              <tr>
                <th scope="col" class="th-city" aria-label="計分項目">${ICON_CITY}</th>
                <th scope="col" class="th-side">你</th>
                <th scope="col" class="th-side">${esc(l.name)}</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              ${bonusRow}
            </tbody>
            <tfoot>
              <tr class="row-total">
                <th scope="row" class="th-sigma" aria-label="總分">Σ</th>
                <td class="total-val ${r.winner === 'player' ? 'is-win' : ''}" data-total="player">${r.playerTotal}</td>
                <td class="total-val ${r.winner === 'leader' ? 'is-win' : ''}" data-total="leader">${r.leaderTotal}</td>
              </tr>
            </tfoot>
          </table>
          <div class="score-verdict${r.winner ? ` win-${r.winner}` : ''}" data-verdict>${esc(r.text)}</div>
        </div>
        <div class="score-tools">
          <details class="after score-rules">
            <summary>算分規則提醒</summary>
            <ul>
              <li>點任一格後，直接按卡片分數累加（例：藍牌點 +3、+4、+5）。</li>
              <li>公會：照一般規則比較兩邊城市（領袖開局的 2 張奇蹟算已建造）。</li>
              <li>奇蹟：領袖的 2 張奇蹟分數照算。</li>
              <li>金幣每 3 元 1 分（點「金幣」旁的按鈕可切換用 1/3/6 元硬幣累加）。</li>
              ${l.bonus ? `<li class="bonus">${esc(l.name)}：已自動為領袖加 5 分。</li>` : ''}
              <li>總分同分時，藍牌分數高的一方獲勝；仍同分則共享勝利。</li>
            </ul>
          </details>
          <button class="btn ghost small clear-btn" data-act="clearScores" ${r.hasAny ? '' : 'disabled'}>清空</button>
        </div>
      </section>`;
  }

  // The buttons that move the game on live in a bar fixed to the bottom of
  // the screen, so they are always reachable without scrolling.
  function actionBar() {
    if (S.screen === 'end' && S.endMode === 'civil' && scorePad && !modal) return '';
    const b = (act, label, cls, extra) =>
      `<button class="btn ${cls || ''}" data-act="${act}" ${extra || ''}>${label}</button>`;
    const more = '<button class="btn more" data-act="gameMenu" aria-label="時代結束或遊戲結束"><span>時代</span><span>結束</span></button>';
    let html = '';
    switch (S.screen) {
      case 'home': html = b('newGame', '開始新遊戲', 'primary'); break;
      case 'pick': html = b('random', '隨機抽一位領袖', 'primary'); break;
      case 'leader': html = b('backToPick', '換一位', 'ghost narrow') + b('toSetup', '下一步：開局設置', 'primary'); break;
      case 'setup': html = b('startGame', '開始時代 I', 'primary'); break;
      case 'end': html = b('newGame', '再玩一局', 'primary'); break;
      case 'game':
        if (S.phase === 'ageStart') {
          html = S.age === 1
            ? b('ageFirst', '開始：領袖先手', 'primary', 'data-who="leader"')
            : b('ageFirst', '我先手', '', 'data-who="player"') + b('ageFirst', '領袖先手', 'primary', 'data-who="leader"');
        } else if (S.phase === 'leader') {
          html = (!S.leaderDrawn ? b('draw', '翻決策卡', 'primary')
            : S.extra ? b('draw', '多一回合：再翻一張', 'primary')
            : b('leaderDone', '領袖拿好了，換我', 'primary')) + more;
        } else {
          html = b('playerDone', '我做完了，換領袖', 'primary') + more;
        }
        break;
    }
    return html ? `<nav class="actionbar">${html}</nav>` : '';
  }

  function modalHtml() {
    if (!modal) return '';
    let inner = '';
    if (modal === 'leader' && S.leader) {
      inner = `<img class="card leader-card" src="assets/cards/l-${S.leader}.webp" alt="">${leaderFacts(S.leader)}`;
    } else if (modal === 'rules') {
      inner = `
        <h2>規則速查</h2>
        <ul class="plain">
          <li>時代 I 領袖先手；時代 II、III 輪到領袖決定時，它都選自己先手。</li>
          <li>領袖每回合翻一張決策卡：照箭頭方向，依序找第 1、2、3 順位顏色的牌，拿第一張符合的。</li>
          <li>白色人像格 = 這位領袖的顏色。三種都沒有時，拿箭頭方向上第一張能拿的牌。</li>
          <li>決策卡的符號和領袖卡一樣時，領袖多一回合。</li>
          <li>領袖永遠免費建造；你缺資源時，價格要算進領袖城市的資源。</li>
          <li>領袖有經濟標記時，你買資源付的錢給領袖；有戰略標記時，領袖每張紅牌多 1 個盾牌。</li>
          <li>時代最後一張牌被拿走時，還沒用的多一回合作廢。</li>
          <li>領袖湊成科學配對：照箭頭方向拿第一個能拿的進步標記。</li>
          <li>領袖只有開局那 2 張奇蹟，不會再蓋奇蹟。</li>
          <li>決策卡翻完時，把用過的全部洗成新牌庫。</li>
          <li>結束方式和一般規則一樣：軍事、科學，或打完時代 III 算分。</li>
        </ul>`;
    } else if (modal === 'gameMenu') {
      inner = `
        <h2>時代或遊戲結束</h2>
        <button class="btn primary" data-act="endAge">${S.age < 3 ? `時代 ${S.age === 1 ? 'I' : 'II'} 的牌拿完了` : '時代 III 結束，算分'}</button>
        <p class="small">有人達成軍事勝利：</p>
        <div class="btn-row">
          <button class="btn" data-act="supremacy" data-who="player" data-kind="military">我勝利</button>
          <button class="btn" data-act="supremacy" data-who="leader" data-kind="military">${esc(leader().name)}勝利</button>
        </div>
        <p class="small">有人達成科學勝利：</p>
        <div class="btn-row">
          <button class="btn" data-act="supremacy" data-who="player" data-kind="science">我勝利</button>
          <button class="btn" data-act="supremacy" data-who="leader" data-kind="science">${esc(leader().name)}勝利</button>
        </div>`;
    } else if (modal === 'menu') {
      inner = `
        <h2>選單</h2>
        <button class="btn" data-act="rules">規則速查</button>
        ${S.leader ? '<button class="btn" data-act="showLeader">看領袖卡</button>' : ''}
        <button class="btn danger" data-act="confirmNew">開新遊戲</button>`;
    } else if (modal === 'confirmNew') {
      inner = `
        <h2>開新遊戲？</h2>
        <p>目前這局的進度會清掉，按「上一步」也回不來。</p>
        <button class="btn danger" data-act="doNew">清掉並開新遊戲</button>
        <button class="btn" data-act="closeModal">取消</button>`;
    }
    return `<div class="modal" data-act="closeModal"><div class="sheet" data-stop>${inner}
      <button class="btn ghost" data-act="closeModal">關閉</button></div></div>`;
  }

  // ---------- render ----------
  function render() {
    if (S.screen !== 'end' || S.endMode !== 'civil') scorePad = null;
    let body = '';
    switch (S.screen) {
      case 'pick': body = screenPick(); break;
      case 'leader': body = screenLeader(); break;
      case 'setup': body = screenSetup(); break;
      case 'game': body = screenGame(); break;
      case 'end': body = screenEnd(); break;
      default: body = screenHome();
    }
    const padOpen = !!(S.screen === 'end' && S.endMode === 'civil' && scorePad && !modal);
    const appEl = $app();
    appEl.classList.toggle('pad-open', padOpen);
    appEl.innerHTML = (S.screen === 'home' ? '' : `<div class="top">${header()}${opponent()}</div>`) +
      `<main>${body}</main>` + actionBar() + scorePadHtml() + modalHtml();
    const view = [S.screen, S.phase, S.age, S.current, S.leaderDrawn, S.endMode].join('|');
    if (view !== lastView) { lastView = view; window.scrollTo(0, 0); }
    // A flip animation plays once; don't replay it after a reload.
    if (S.anim) { S.anim = null; save(); }
    keepAwake();
  }

  function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    // Clicks inside a modal sheet should not close it unless they hit a real button.
    if (el.classList.contains('modal') && e.target.closest('[data-stop]')) return;
    const act = el.dataset.act;
    switch (act) {
      case 'newGame': modal = null; scorePad = null; A.newGame(); break;
      case 'pick': A.pickLeader(el.dataset.id, false); break;
      case 'random': A.randomLeader(); break;
      case 'backToPick': A.backToPick(); break;
      case 'toSetup': A.toSetup(); break;
      case 'check': A.toggleCheck(+el.dataset.i); break;
      case 'startGame': A.startGame(); break;
      case 'ageFirst': A.ageFirst(el.dataset.who); break;
      case 'draw': A.draw(); break;
      case 'leaderDone': A.leaderDone(); break;
      case 'playerDone': A.playerDone(); break;
      case 'endAge': modal = null; A.endAge(); break;
      case 'supremacy': modal = null; A.supremacy(el.dataset.who, el.dataset.kind); break;
      case 'openScoreboard': A.openScoreboard(); break;
      case 'toggleCoinMode': A.toggleCoinMode(); break;
      case 'clearScores': scorePad = null; A.clearScores(); break;
      case 'pickCell':
        scorePad = { side: el.dataset.side, key: el.dataset.key };
        render();
        scrollActiveCell();
        break;
      case 'closePad':
        scorePad = null;
        render();
        break;
      case 'stepCell': {
        if (!scorePad) break;
        const cur = SCORE_CELL_ORDER.findIndex(c => c.side === scorePad.side && c.key === scorePad.key);
        const next = cur + (+el.dataset.dir);
        if (next < 0) break;
        if (next >= SCORE_CELL_ORDER.length) {
          scorePad = null;
          render();
        } else {
          scorePad = { side: SCORE_CELL_ORDER[next].side, key: SCORE_CELL_ORDER[next].key };
          render();
          scrollActiveCell();
        }
        break;
      }
      case 'addTerm': {
        const val = +el.dataset.val;
        mutateScore((side, key) => {
          const terms = getTerms(S.scores, side, key).slice();
          if (sumTerms(terms) + val > 999) return;
          terms.push(val);
          S.scores[side][key] = terms;
        });
        break;
      }
      case 'setMil': {
        const val = +el.dataset.val;
        mutateScore((side, key, changed) => {
          S.scores[side][key] = [val];
          if (val > 0) {
            const other = side === 'player' ? 'leader' : 'player';
            S.scores[other] = S.scores[other] || {};
            if (getTerms(S.scores, other, 'military').length) {
              delete S.scores[other].military;
              changed.push({ side: other, key: 'military' });
            }
          }
        });
        break;
      }
      case 'popTerm':
        mutateScore((side, key) => {
          const terms = getTerms(S.scores, side, key).slice();
          terms.pop();
          if (terms.length) S.scores[side][key] = terms;
          else delete S.scores[side][key];
        });
        break;
      case 'clearCell':
        mutateScore((side, key) => {
          delete S.scores[side][key];
        });
        break;
      case 'gameMenu': modal = 'gameMenu'; render(); break;
      case 'undo': undo(); break;
      case 'menu': modal = 'menu'; render(); break;
      case 'rules': modal = 'rules'; render(); break;
      case 'showLeader': modal = 'leader'; render(); break;
      case 'confirmNew': modal = 'confirmNew'; render(); break;
      case 'doNew': modal = null; scorePad = null; S = freshState(); H = []; save(); A.newGame(); break;
      case 'closeModal': modal = null; render(); break;
    }
  }

  // Keep the phone screen on while a game is running.
  let wakeLock = null;
  async function keepAwake() {
    const want = S.screen === 'game' && document.visibilityState === 'visible';
    try {
      if (want && !wakeLock && navigator.wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!want && wakeLock) {
        await wakeLock.release();
        wakeLock = null;
      }
    } catch (e) { wakeLock = null; }
  }

  // ---------- boot ----------
  load();
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', e => {
    const chk = e.target.closest && e.target.closest('[role=checkbox][data-act=check]');
    if (chk && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); A.toggleCheck(+chk.dataset.i); return; }
    if (scorePad && !modal) {
      if (e.key === 'Escape') { e.preventDefault(); scorePad = null; render(); }
      else if (e.key === 'Backspace' && scorePad.key !== 'military') {
        e.preventDefault();
        mutateScore((side, key) => {
          const terms = getTerms(S.scores, side, key).slice();
          terms.pop();
          if (terms.length) S.scores[side][key] = terms;
          else delete S.scores[side][key];
        });
      }
    }
  });
  document.addEventListener('visibilitychange', keepAwake);
  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // exposed for tests
  window.__solo = { get S() { return S; }, get H() { return H; }, A, undo, render, DEC, calcScore };
})();
