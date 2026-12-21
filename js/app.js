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
        if (s.age >= 3) { s.screen = 'end'; s.endMode = 'civil'; return; }
        s.age += 1;
        s.phase = 'ageStart';
        s.leaderDrawn = false;
        s.extra = false;
      });
    },
    supremacy(winner) { commit(s => { s.screen = 'end'; s.endMode = 'supremacy'; s.winner = winner; }); }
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

  function screenEnd() {
    const l = leader();
    if (S.endMode === 'supremacy') {
      return `
        <section class="stage">
          <h2>遊戲結束</h2>
          <p class="result">${S.winner === 'leader' ? `${esc(l.name)}以軍事或科學勝利。` : S.winner === 'player' ? '你以軍事或科學勝利！' : '軍事或科學霸權當場獲勝。'}</p>
          <p>不用算分。</p>
        </section>`;
    }
    return `
      <section class="stage">
        <h2>文明勝利：算分</h2>
        <p>你和領袖都照一般規則算分：</p>
        <ul class="plain">
          <li>藍、綠、黃牌上的分數</li>
          <li>公會：照一般規則比較兩邊城市（包括領袖城市）。領袖開局的 2 張奇蹟算已建造。</li>
          <li>奇蹟上的分數（領袖的 2 張奇蹟也算）</li>
          <li>進步標記的分數</li>
          <li>金幣每 3 元 1 分</li>
          <li>軍事分數</li>
          ${l.bonus ? `<li class="bonus">${esc(l.name)}：領袖再加 5 分</li>` : ''}
        </ul>
        <p class="small">同分時，藍牌分數高的一方獲勝；還是同分就共享勝利。</p>
      </section>`;
  }

  // The buttons that move the game on live in a bar fixed to the bottom of
  // the screen, so they are always reachable without scrolling.
  function actionBar() {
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
        <button class="btn" data-act="endAge">${S.age < 3 ? `時代 ${S.age === 1 ? 'I' : 'II'} 的牌拿完了` : '時代 III 結束，算分'}</button>
        <p class="small">有人達成軍事或科學勝利：</p>
        <button class="btn" data-act="supremacy" data-who="player">我勝利</button>
        <button class="btn" data-act="supremacy" data-who="leader">${esc(leader().name)}勝利</button>`;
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
    let body = '';
    switch (S.screen) {
      case 'pick': body = screenPick(); break;
      case 'leader': body = screenLeader(); break;
      case 'setup': body = screenSetup(); break;
      case 'game': body = screenGame(); break;
      case 'end': body = screenEnd(); break;
      default: body = screenHome();
    }
    $app().innerHTML = (S.screen === 'home' ? '' : `<div class="top">${header()}${opponent()}</div>`) +
      `<main>${body}</main>` + actionBar() + modalHtml();
    const view = [S.screen, S.phase, S.age, S.current, S.leaderDrawn].join('|');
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
      case 'newGame': modal = null; A.newGame(); break;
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
      case 'supremacy': modal = null; A.supremacy(el.dataset.who); break;
      case 'gameMenu': modal = 'gameMenu'; render(); break;
      case 'undo': undo(); break;
      case 'menu': modal = 'menu'; render(); break;
      case 'rules': modal = 'rules'; render(); break;
      case 'showLeader': modal = 'leader'; render(); break;
      case 'confirmNew': modal = 'confirmNew'; render(); break;
      case 'doNew': modal = null; S = freshState(); H = []; save(); A.newGame(); break;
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
    const el = e.target.closest && e.target.closest('[role=checkbox][data-act=check]');
    if (el && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); A.toggleCheck(+el.dataset.i); }
  });
  document.addEventListener('visibilitychange', keepAwake);
  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // exposed for tests
  window.__solo = { get S() { return S; }, get H() { return H; }, A, undo, render, DEC };
})();
