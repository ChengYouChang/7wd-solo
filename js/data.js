// 七大奇蹟對決 單人模式（官方 Print & Play）資料
// 決策卡的顏色順序是「從箭頭那一端往內讀」；L = 領袖的顏色。
// 編號 d01–d12 依官方卡片 PDF 第 3 頁，左到右、上到下。

window.DATA = {
  colors: {
    green:  { name: '綠', label: '綠色（科學）', css: '#2e8b3e' },
    red:    { name: '紅', label: '紅色（軍事）', css: '#d42a2a' },
    blue:   { name: '藍', label: '藍色（市政）', css: '#1f57a6' },
    yellow: { name: '黃', label: '黃色（商業）', css: '#e9b318' },
    brown:  { name: '棕', label: '棕色（原物料）', css: '#7a4a24' },
    grey:   { name: '灰', label: '灰色（製造品）', css: '#8c8c8c' },
    purple: { name: '紫', label: '紫色（公會）', css: '#6c3a9a' }
  },

  progress: {
    Strategy: '戰略', Law: '法律', Mathematics: '數學', Economy: '經濟',
    Philosophy: '哲學', Agriculture: '農業'
  },

  symbols: {
    dot: { name: '圓點', img: 'assets/sym-dot.webp' },
    triangle: { name: '三角', img: 'assets/sym-triangle.webp' }
  },

  leaders: {
    caesar:    { name: '凱撒',       en: 'Caesar',    color: 'purple', progress: ['Strategy'],                extraTurn: [] },
    aristotle: { name: '亞里斯多德', en: 'Aristotle', color: 'grey',   progress: ['Law', 'Mathematics'],      extraTurn: ['dot'] },
    hammurabi: { name: '漢摩拉比',   en: 'Hammurabi', color: 'yellow', progress: ['Economy'],                 extraTurn: ['dot'],
                 bonus: '遊戲打完時代 III（文明勝利）時，領袖再加 5 分。' },
    cleopatra: { name: '克麗奧佩脫拉', en: 'Cleopatra', color: 'blue', progress: ['Philosophy', 'Agriculture'], extraTurn: ['triangle'] },
    bilkis:    { name: '比爾基斯',   en: 'Bilkis',    color: 'brown',  progress: ['Economy'],                 extraTurn: ['dot', 'triangle'] }
  },

  leaderOrder: ['caesar', 'aristotle', 'hammurabi', 'cleopatra', 'bilkis'],

  decisions: [
    { id: 'd01', dir: 'LtoR', order: ['green', 'red', 'L'], symbol: null },
    { id: 'd02', dir: 'RtoL', order: ['green', 'red', 'L'], symbol: null },
    { id: 'd03', dir: 'LtoR', order: ['green', 'red', 'L'], symbol: null },
    { id: 'd04', dir: 'RtoL', order: ['red', 'green', 'L'], symbol: null },
    { id: 'd05', dir: 'LtoR', order: ['green', 'red', 'L'], symbol: null },
    { id: 'd06', dir: 'RtoL', order: ['red', 'green', 'L'], symbol: null },
    { id: 'd07', dir: 'LtoR', order: ['red', 'green', 'L'], symbol: null },
    { id: 'd08', dir: 'RtoL', order: ['red', 'green', 'L'], symbol: null },
    { id: 'd09', dir: 'LtoR', order: ['red', 'green', 'L'], symbol: null },
    { id: 'd10', dir: 'RtoL', order: ['green', 'red', 'L'], symbol: null },
    { id: 'd11', dir: 'LtoR', order: ['L', 'red', 'green'], symbol: 'triangle' },
    { id: 'd12', dir: 'RtoL', order: ['L', 'green', 'red'], symbol: 'dot' }
  ]
};
