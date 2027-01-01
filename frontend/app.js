const canvas = document.getElementById('board'), ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
let size = 19, grid = [], moveNumGrid = [], human = 'B', busy = false, moves = 0;
let lastMove = null;
let previewMove = null; // 手機觸控防誤觸預覽座標 {x, y}
let capturedB = 0;      // 黑方提掉的白子總數
let capturedW = 0;      // 白方提掉的黑子總數
let handicapStones = []; // 讓子開局座標陣列
let history = [];
let moveRecords = [];
let gameResult = '';
let consecutivePasses = 0;
let isGameOver = false;
let showNumbers = false;
let isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

// SGF 復盤模式狀態
let isReviewMode = false;
let reviewMoves = [];
let reviewIndex = 0;

let audioCtx = null;
function playStoneSound() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(850, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.045);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  } catch (e) {}
}

function resetBoardArrays() {
  grid = Array.from({ length: size }, () => Array(size).fill('.'));
  moveNumGrid = Array.from({ length: size }, () => Array(size).fill(0));
  moves = 0;
  lastMove = null;
  previewMove = null;
  capturedB = 0;
  capturedW = 0;
}

function blank() {
  resetBoardArrays();
  handicapStones = [];
  history = [];
  moveRecords = [];
  gameResult = '';
  consecutivePasses = 0;
  isGameOver = false;
  isReviewMode = false;
  if ($('reviewBar')) $('reviewBar').classList.remove('active');
  draw();
  updateLabels();
}

function saveSnapshot() {
  history.push({
    grid: grid.map(row => [...row]),
    moveNumGrid: moveNumGrid.map(row => [...row]),
    moves: moves,
    lastMove: lastMove ? { ...lastMove } : null,
    capturedB: capturedB,
    capturedW: capturedW,
    recordLen: moveRecords.length
  });
}

function restoreSnapshot() {
  if (history.length === 0) return;
  const snap = history.pop();
  grid = snap.grid;
  moveNumGrid = snap.moveNumGrid;
  moves = snap.moves;
  lastMove = snap.lastMove;
  capturedB = snap.capturedB;
  capturedW = snap.capturedW;
  moveRecords.length = snap.recordLen;
  previewMove = null;
  gameResult = '';
  consecutivePasses = 0;
  draw();
  updateLabels();
}

function coordName(x, y) {
  let letters = 'ABCDEFGHJKLMNOPQRST';
  return letters[x] + (size - y);
}

function parseVertex(v) {
  if (!v || v.toLowerCase() === 'pass') return null;
  let letters = 'ABCDEFGHJKLMNOPQRST';
  let x = letters.indexOf(v[0].toUpperCase());
  let y = size - parseInt(v.slice(1), 10);
  return (x >= 0 && y >= 0 && x < size && y < size) ? { x, y } : null;
}

function captureDeadStones(x, y, color) {
  const opp = color === 'B' ? 'W' : 'B';
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const visited = Array.from({ length: size }, () => Array(size).fill(false));
  let totalCaptured = 0;

  for (const [dx, dy] of dirs) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
    if (grid[ny][nx] !== opp || visited[ny][nx]) continue;

    const group = [];
    const queue = [[nx, ny]];
    visited[ny][nx] = true;
    let liberties = 0;
    const seenLib = new Set();

    while (queue.length > 0) {
      const [cx, cy] = queue.shift();
      group.push([cx, cy]);

      for (const [ddx, ddy] of dirs) {
        const nnx = cx + ddx, nny = cy + ddy;
        if (nnx < 0 || nnx >= size || nny < 0 || nny >= size) continue;

        const cell = grid[nny][nnx];
        if (cell === '.') {
          const key = nnx + ',' + nny;
          if (!seenLib.has(key)) {
            seenLib.add(key);
            liberties++;
          }
        } else if (cell === opp && !visited[nny][nnx]) {
          visited[nny][nnx] = true;
          queue.push([nnx, nny]);
        }
      }
    }

    if (liberties === 0) {
      totalCaptured += group.length;
      for (const [gx, gy] of group) {
        grid[gy][gx] = '.';
        moveNumGrid[gy][gx] = 0;
      }
    }
  }

  // 累計提子數
  if (totalCaptured > 0) {
    if (color === 'B') capturedB += totalCaptured;
    else capturedW += totalCaptured;
  }
}

function draw() {
  let dpr = window.devicePixelRatio || 1;
  let css = Math.min(760, Math.max(280, canvas.parentElement.clientWidth));
  canvas.width = css * dpr;
  canvas.height = css * dpr;
  canvas.style.width = css + 'px';
  canvas.style.height = css + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let w = css;
  let pad = w / (size + 1.6);
  let step = (w - 2 * pad) / (size - 1);

  ctx.clearRect(0, 0, w, w);
  ctx.fillStyle = '#c99551';
  ctx.fillRect(0, 0, w, w);

  ctx.strokeStyle = '#50351d';
  ctx.lineWidth = Math.max(1, w / 650);
  for (let i = 0; i < size; i++) {
    let p = pad + i * step;
    ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(w - pad, p); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, w - pad); ctx.stroke();
  }

  const letters = 'ABCDEFGHJKLMNOPQRST';
  const fontSize = Math.max(9, Math.min(13, step * 0.36));
  ctx.fillStyle = '#3e2712';
  ctx.font = 'bold ' + fontSize + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < size; i++) {
    let p = pad + i * step;
    let colLabel = letters[i];
    let rowLabel = String(size - i);
    ctx.fillText(colLabel, p, pad * 0.42);
    ctx.fillText(colLabel, p, w - pad * 0.42);
    ctx.fillText(rowLabel, pad * 0.42, p);
    ctx.fillText(rowLabel, w - pad * 0.42, p);
  }

let stars = new Array();
  if (size === 19) stars = new Array(3, 9, 15);
  else if (size === 13) stars = new Array(3, 6, 9);
  else stars = new Array(2, 4, 6);
  for (let x of stars) {
    for (let y of stars) {
      ctx.beginPath();
      ctx.arc(pad + x * step, pad + y * step, Math.max(2, w / 180), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const numFontSize = Math.max(8, Math.floor(step * 0.38));
  ctx.font = 'bold ' + numFontSize + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let c = grid[y][x];
      if (c === '.') continue;
      let px = pad + x * step, py = pad + y * step, r = step * 0.44;
      let g = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, r * 0.08, px, py, r);
      if (c === 'B') {
        g.addColorStop(0, '#666');
        g.addColorStop(0.45, '#171717');
        g.addColorStop(1, '#030303');
      } else {
        g.addColorStop(0, '#fff');
        g.addColorStop(0.7, '#eee');
        g.addColorStop(1, '#aaa');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c === 'B' ? '#090909' : '#777';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (showNumbers && moveNumGrid[y][x] > 0) {
        let isLast = (lastMove && lastMove.x === x && lastMove.y === y);
        ctx.fillStyle = isLast ? '#ff5252' : (c === 'B' ? '#f5f5f5' : '#111111');
        ctx.fillText(String(moveNumGrid[y][x]), px, py + 0.5);
      }
    }
  }

  if (!showNumbers && lastMove && grid[lastMove.y] && grid[lastMove.y][lastMove.x] !== '.') {
    let px = pad + lastMove.x * step;
    let py = pad + lastMove.y * step;
    ctx.fillStyle = '#e53935';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3, step * 0.14), 0, Math.PI * 2);
    ctx.fill();
  }

  // 繪製手機觸控預覽落子準星
  if (previewMove && grid[previewMove.y] && grid[previewMove.y][previewMove.x] === '.') {
    let px = pad + previewMove.x * step;
    let py = pad + previewMove.y * step;
    let r = step * 0.44;

    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = human === 'B' ? '#111111' : '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 紅色定位準星線
    ctx.strokeStyle = '#d32f2f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px - step * 0.6, py); ctx.lineTo(px + step * 0.6, py);
    ctx.moveTo(px, py - step * 0.6); ctx.lineTo(px, py + step * 0.6);
    ctx.stroke();
  }
}

function updateLabels() {
  $('count').textContent = moves + ' 手';
  if ($('capB')) $('capB').textContent = '● 黑提 ' + capturedB + ' 子';
  if ($('capW')) $('capW').textContent = '○ 白提 ' + capturedW + ' 子';

  if (isReviewMode) {
    $('turn').textContent = '棋譜復盤中';
    if ($('reviewProgress')) {
      $('reviewProgress').textContent = reviewIndex + ' / ' + reviewMoves.length + ' 手';
    }
  } else {
    $('turn').textContent = human === 'B' ? '你執黑棋' : '你執白棋';
  }
}

function msg(s) {
  $('message').textContent = s;
}

async function api(path, data = {}) {
  let r = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  let j = await r.json();
  if (!r.ok || !j.ok) throw Error(j.error || '伺服器錯誤');
  return j;
}

function place(v, color) {
  let p = parseVertex(v);
  previewMove = null;
  moves++;
  if (p) {
    grid[p.y][p.x] = color;
    moveNumGrid[p.y][p.x] = moves;
    captureDeadStones(p.x, p.y, color);
    lastMove = { x: p.x, y: p.y };
    consecutivePasses = 0;
    moveRecords.push({ color, vertex: v });
    playStoneSound();
  } else {
    lastMove = null;
    moveRecords.push({ color, vertex: 'pass' });
  }
  draw();
  updateLabels();
}

function lock(v) {
  busy = v;
  ['new', 'undo', 'pass', 'score', 'resign', 'sgf', 'loadSgf', 'size', 'side', 'handicap', 'strength', 'komi'].forEach(id => {
    if ($(id)) $(id).disabled = v;
  });
}
async function newGame() {
  if (busy || isReviewMode) return;
  lock(true);
  msg('正在建立新棋局...');
  try {
    size = parseInt($('size') ? $('size').value : 19, 10);
    human = $('side') ? $('side').value : 'B';
    let handicap = parseInt($('handicap') ? $('handicap').value : 0, 10);
    let strength = $('strength') ? $('strength').value : 'normal';
    let komi = parseFloat($('komi') ? $('komi').value : 7.5);

    blank();
    let res = await api('new', { size, human, handicap, strength, komi });

    if (res.handicapStones && res.handicapStones.length > 0) {
      res.handicapStones.forEach(v => {
        let p = parseVertex(v);
        if (p) grid[p.y][p.x] = 'B';
      });
      draw();
    }

    if (res.aiMove) {
      let aiColor = human === 'B' ? 'W' : 'B';
      place(res.aiMove, aiColor);
    }
    msg(res.message || '新棋局開始');
  } catch (e) {
    msg('錯誤：' + e.message);
  } finally {
    lock(false);
  }
}

async function handleBoardClick(e) {
  if (busy || isGameOver || isReviewMode) return;
  let rect = canvas.getBoundingClientRect();
  let clientX = e.touches ? e.touches.clientX : e.clientX;
  let clientY = e.touches ? e.touches.clientY : e.clientY;
  let mx = clientX - rect.left;
  let my = clientY - rect.top;

  let w = rect.width;
  let pad = w / (size + 1.6);
  let step = (w - 2 * pad) / (size - 1);

  let x = Math.round((mx - pad) / step);
  let y = Math.round((my - pad) / step);
  if (x < 0 || x >= size || y < 0 || y >= size) return;
  if (grid[y][x] !== '.') return;

  if (isTouchDevice) {
    if (!previewMove || previewMove.x !== x || previewMove.y !== y) {
      previewMove = { x, y };
      draw();
      msg('再次點擊同一位置確認落子');
      return;
    }
  }

  let v = coordName(x, y);
  lock(true);
  saveSnapshot();
  place(v, human);
  msg('AI 思考中...');

  try {
    let res = await api('move', { vertex: v });
    if (res.aiMove) {
      let aiColor = human === 'B' ? 'W' : 'B';
      if (res.aiMove.toLowerCase() === 'resign') {
        isGameOver = true;
        msg('AI 認輸，你獲勝了！');
      } else {
        place(res.aiMove, aiColor);
        msg('輪到你落子');
      }
    }
  } catch (e) {
    restoreSnapshot();
    msg('落子失敗：' + e.message);
  } finally {
    lock(false);
  }
}

canvas.addEventListener('click', handleBoardClick);
window.addEventListener('resize', draw);

if ($('new')) $('new').addEventListener('click', newGame);

if ($('pass')) $('pass').addEventListener('click', async () => {
  if (busy || isGameOver || isReviewMode) return;
  lock(true);
  saveSnapshot();
  place('pass', human);
  msg('你選擇虛手，AI 思考中...');
  try {
    let res = await api('pass');
    if (res.aiMove) {
      let aiColor = human === 'B' ? 'W' : 'B';
      place(res.aiMove, aiColor);
      msg(res.aiMove.toLowerCase() === 'pass' ? '雙方皆虛手，可按「計算勝負」' : 'AI 落子完成');
    }
  } catch (e) {
    restoreSnapshot();
    msg('錯誤：' + e.message);
  } finally {
    lock(false);
  }
});

if ($('undo')) $('undo').addEventListener('click', async () => {
  if (busy || moves === 0 || isReviewMode) return;
  lock(true);
  try {
    await api('undo');
    restoreSnapshot();
    isGameOver = false;
    msg('已悔棋');
  } catch (e) {
    msg('悔棋失敗：' + e.message);
  } finally {
    lock(false);
  }
});

if ($('score')) $('score').addEventListener('click', async () => {
  if (busy || isReviewMode) return;
  lock(true);
  msg('正在計算終局勝負...');
  try {
    let res = await api('score');
    isGameOver = true;
    let text = res.scoreText || res.message;
    msg(text);
    // 判斷玩家是否獲勝
    let playerWin = null;
    if (res.score && (res.score[0] === 'B' || res.score[0] === 'W')) {
      playerWin = (res.score[0] === human);
    }
    showResultModal(text, 'KataGo 已完成盤面點目與死活判定', playerWin);
  } catch (e) {
    msg('計算失敗：' + e.message);
  } finally {
    lock(false);
  }
});

if ($('resign')) $('resign').addEventListener('click', () => {
  if (busy || isGameOver || isReviewMode) return;
  isGameOver = true;
  msg('你已認輸，本局結束');
  showResultModal('你已投子認輸', '勝敗乃兵家常事，隨時可以再挑戰一局！', false);
});

// 網頁載入後自動初始化棋盤並開始新局
blank();
newGame();
// ===== 終局與投子專屬結算畫面 =====
function showResultModal(title, subtitle, isWin) {
  let old = document.getElementById('goResultModal');
  if (old) old.remove();

  const overlay = document.createElement('div');
  overlay.id = 'goResultModal';
  overlay.style.cssText = `
    position: fixed; inset: 0; background: rgba(0, 0, 0, 0.65);
    display: flex; align-items: center; justify-content: center;
    z-index: 9999; animation: fadeIn 0.25s ease;
  `;

  const accentColor = isWin === true ? '#2e7d32' : (isWin === false ? '#c62828' : '#ef6c00');
  const badgeText = isWin === true ? '🏆 勝利' : (isWin === false ? '🏳️ 敗北 / 投子' : '⚖️ 終局結算');

  overlay.innerHTML = `
    <div style="
      background: #fdf8f0; border: 3px solid #8d5b2c; border-radius: 14px;
      padding: 28px 32px; max-width: 340px; width: 88%; text-align: center;
      box-shadow: 0 12px 32px rgba(0,0,0,0.45); font-family: sans-serif; color: #3e2712;
    ">
      <div style="
        display: inline-block; background: ${accentColor}; color: #fff;
        padding: 4px 14px; border-radius: 20px; font-size: 13px; font-weight: bold; margin-bottom: 12px;
      ">${badgeText}</div>
      <h2 style="margin: 6px 0 10px; font-size: 24px; color: #2b1a0a;">${title}</h2>
      <p style="margin: 0 0 18px; font-size: 15px; color: #5d4037; line-height: 1.5;">${subtitle}</p>
      <div style="
        background: #efe4d2; border-radius: 8px; padding: 10px; margin-bottom: 20px;
        font-size: 14px; display: flex; justify-content: space-around;
      ">
        <span>總手數：<b>${moves}</b></span>
        <span>黑提：<b>${capturedB}</b></span>
        <span>白提：<b>${capturedW}</b></span>
      </div>
      <div style="display: flex; gap: 10px; justify-content: center;">
        <button id="modalReviewBtn" style="
          flex: 1; padding: 10px; border: 1px solid #8d5b2c; background: #fff;
          color: #5d4037; border-radius: 8px; font-weight: bold; cursor: pointer;
        ">查看棋盤</button>
        <button id="modalNewBtn" style="
          flex: 1; padding: 10px; border: none; background: #8d5b2c;
          color: #fff; border-radius: 8px; font-weight: bold; cursor: pointer;
        ">再來一局</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  document.getElementById('modalReviewBtn').onclick = () => overlay.remove();
  document.getElementById('modalNewBtn').onclick = () => {
    overlay.remove();
    newGame();
  };
}
function showResultModal(title, subtitle, isWin) {
  let old = document.getElementById('goResultModal');
  if (old) old.remove();

  const overlay = document.createElement('div');
  overlay.id = 'goResultModal';
  overlay.style.cssText = `
    position: fixed; inset: 0; background: rgba(0, 0, 0, 0.65);
    display: flex; align-items: center; justify-content: center;
    z-index: 9999;
  `;

  const accentColor = isWin === true ? '#2e7d32' : (isWin === false ? '#c62828' : '#ef6c00');
  const badgeText = isWin === true ? '🏆 勝利' : (isWin === false ? '🏳️ 敗北 / 投子' : '⚖️ 終局結算');

  overlay.innerHTML = `
    <div style="
      background: #fdf8f0; border: 3px solid #8d5b2c; border-radius: 14px;
      padding: 28px 32px; max-width: 340px; width: 88%; text-align: center;
      box-shadow: 0 12px 32px rgba(0,0,0,0.45); font-family: sans-serif; color: #3e2712;
    ">
      <div style="
        display: inline-block; background: ${accentColor}; color: #fff;
        padding: 4px 14px; border-radius: 20px; font-size: 13px; font-weight: bold; margin-bottom: 12px;
      ">${badgeText}</div>
      <h2 style="margin: 6px 0 10px; font-size: 24px; color: #2b1a0a;">${title}</h2>
      <p style="margin: 0 0 18px; font-size: 15px; color: #5d4037; line-height: 1.5;">${subtitle}</p>
      <div style="
        background: #efe4d2; border-radius: 8px; padding: 10px; margin-bottom: 20px;
        font-size: 14px; display: flex; justify-content: space-around;
      ">
        <span>總手數：<b>${moves}</b></span>
        <span>黑提：<b>${capturedB}</b></span>
        <span>白提：<b>${capturedW}</b></span>
      </div>
      <div style="display: flex; gap: 10px; justify-content: center;">
        <button id="modalReviewBtn" style="
          flex: 1; padding: 10px; border: 1px solid #8d5b2c; background: #fff;
          color: #5d4037; border-radius: 8px; font-weight: bold; cursor: pointer;
        ">查看棋盤</button>
        <button id="modalNewBtn" style="
          flex: 1; padding: 10px; border: none; background: #8d5b2c;
          color: #fff; border-radius: 8px; font-weight: bold; cursor: pointer;
        ">再來一局</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  document.getElementById('modalReviewBtn').onclick = () => overlay.remove();
  document.getElementById('modalNewBtn').onclick = () => {
    overlay.remove();
    if ($('new')) $('new').click();
    else if (typeof newGame === 'function') newGame();
  };
}

// 自動偵測伺服器回傳的 AI 認輸與終局算分結果
const _origApi = api;
api = async function(path, data = {}) {
  const res = await _origApi(path, data);
  if (res.aiMove && res.aiMove.toLowerCase() === 'resign') {
    isGameOver = true;
    showResultModal('AI 投子認輸！', '恭喜你精彩擊敗了 KataGo！', true);
  } else if (path === 'score' && res.scoreText) {
    isGameOver = true;
    let playerWin = null;
    if (res.score && (res.score[0] === 'B' || res.score[0] === 'W')) {
      playerWin = (res.score[0] === human);
    }
    showResultModal(res.scoreText, 'KataGo 已完成盤面點目與死活判定', playerWin);
  }
  return res;
};

// 自動偵測玩家點擊「投子／認輸」按鈕
if ($('resign')) {
  $('resign').addEventListener('click', () => {
    showResultModal('你已投子認輸', '勝敗乃兵家常事，隨時可以再挑戰一局！', false);
  });
}
// ===== 局勢分析與點空（領地視覺化）模組 =====
let territoryGrid = null;
let showTerritory = false;

// 攔截原本的 draw()，在棋盤最上層疊加點空方塊
const _origDrawForTerritory = draw;
draw = function() {
  _origDrawForTerritory();
  if (!showTerritory || !territoryGrid || territoryGrid.length !== size * size) return;

  let dpr = window.devicePixelRatio || 1;
  let w = canvas.width / dpr;
  let pad = w / (size + 1.6);
  let step = (w - 2 * pad) / (size - 1);

  ctx.save();
  for (let y = 0; y < size; y++) {
   // 攔截原本的 draw()，只在「空點」疊加點空方塊，不蓋住棋子
const _origDrawForTerritory = draw;
draw = function() {
  _origDrawForTerritory();
  if (!showTerritory || !territoryGrid || territoryGrid.length !== size * size) return;

  let dpr = window.devicePixelRatio || 1;
  let w = canvas.width / dpr;
  let pad = w / (size + 1.6);
  let step = (w - 2 * pad) / (size - 1);

  ctx.save();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // ✅ 只要這格已經有棋子，就跳過不畫方塊，避免蓋住棋子
      if (grid[y][x] !== '.') continue;

      let val = territoryGrid[y * size + x];
      if (Math.abs(val) < 0.35) continue;

      let px = pad + x * step;
      let py = pad + y * step;
      let boxSize = step * 0.34 * Math.min(1, Math.abs(val) * 1.2);

      ctx.fillStyle = val < 0
        ? 'rgba(15, 15, 15, 0.82)'
        : 'rgba(255, 255, 255, 0.92)';
      ctx.fillRect(px - boxSize / 2, py - boxSize / 2, boxSize, boxSize);

      ctx.strokeStyle = val < 0 ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px - boxSize / 2, py - boxSize / 2, boxSize, boxSize);
    }
  }
  ctx.restore();
};
  }
  ctx.restore();
};

// 自動建立局勢分析浮動面板與控制按鈕
(function initAnalysisUI() {
  const panel = document.createElement('div');
  panel.id = 'analysisPanel';
  panel.style.cssText = `
    max-width: 760px; margin: 10px auto; padding: 10px 14px;
    background: #fdf8f0; border: 1.5px solid #c99551; border-radius: 10px;
    font-family: sans-serif; color: #3e2712; box-shadow: 0 2px 8px rgba(0,0,0,0.08);
  `;

  panel.innerHTML = `
    <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between;">
      <div style="display: flex; gap: 8px;">
        <button id="btnAnalyze" style="
          padding: 6px 14px; background: #2e7d32; color: #fff; border: none;
          border-radius: 6px; font-weight: bold; cursor: pointer;
        ">📊 局勢分析</button>
        <button id="btnTerritory" style="
          padding: 6px 14px; background: #5d4037; color: #fff; border: none;
          border-radius: 6px; font-weight: bold; cursor: pointer;
        ">🗺️ 點空顯示：關</button>
      </div>
      <span id="analysisText" style="font-size: 14px; font-weight: bold;">點擊「局勢分析」查看勝率與目數差</span>
    </div>
    <div style="
      margin-top: 8px; height: 14px; background: #eee; border-radius: 7px;
      overflow: hidden; display: flex; border: 1px solid #8d5b2c;
    ">
      <div id="barBlack" style="width: 50%; background: #1c1c1c; transition: width 0.35s;"></div>
      <div id="barWhite" style="width: 50%; background: #fafafa; transition: width 0.35s;"></div>
    </div>
  `;

  canvas.parentElement.insertAdjacentElement('afterend', panel);

  const btnAnalyze = document.getElementById('btnAnalyze');
  const btnTerritory = document.getElementById('btnTerritory');
  const analysisText = document.getElementById('analysisText');
  const barBlack = document.getElementById('barBlack');
  const barWhite = document.getElementById('barWhite');

  btnAnalyze.addEventListener('click', async () => {
    if (busy) return;
    btnAnalyze.disabled = true;
    analysisText.textContent = 'KataGo 正在評估盤面局勢...';
    try {
      const res = await api('analyze');
      const bWinPct = (res.blackWin * 100).toFixed(1);
      const wWinPct = (res.whiteWin * 100).toFixed(1);
      const lead = res.blackLead;
      const leadStr = Math.abs(lead) < 0.2
        ? '雙方均勢'
        : (lead > 0 ? `黑領先 ${lead.toFixed(1)} 目` : `白領先 ${Math.abs(lead).toFixed(1)} 目`);

      barBlack.style.width = bWinPct + '%';
      barWhite.style.width = wWinPct + '%';
      analysisText.textContent = `黑勝率 ${bWinPct}% ｜ 白勝率 ${wWinPct}%（${leadStr}）`;

      if (res.ownership && res.ownership.length === size * size) {
        territoryGrid = res.ownership;
        showTerritory = true;
        btnTerritory.textContent = '🗺️ 點空顯示：開';
        draw();
      }
    } catch (e) {
      analysisText.textContent = '分析失敗：' + e.message;
    } finally {
      btnAnalyze.disabled = false;
    }
  });

  btnTerritory.addEventListener('click', () => {
    if (!territoryGrid) {
      btnAnalyze.click();
      return;
    }
    showTerritory = !showTerritory;
    btnTerritory.textContent = showTerritory ? '🗺️ 點空顯示：開' : '🗺️ 點空顯示：關';
    draw();
  });
})();
// ===== 局後覆盤模組（免改後端） =====
let savedGameState = null;

function buildBoardAtStep(stepIndex) {
  grid = Array.from({ length: size }, () => Array(size).fill('.'));
  moveNumGrid = Array.from({ length: size }, () => Array(size).fill(0));
  capturedB = 0;
  capturedW = 0;
  lastMove = null;
  moves = 0;

  // 若本局有讓子，先放回讓子黑棋
  if (Array.isArray(handicapStones) && handicapStones.length > 0) {
    handicapStones.forEach(v => {
      let p = parseVertex(v);
      if (p) grid[p.y][p.x] = 'B';
    });
  }

  for (let i = 0; i < stepIndex; i++) {
    const rec = reviewMoves[i];
    moves++;
    const p = parseVertex(rec.vertex);
    if (p) {
      grid[p.y][p.x] = rec.color;
      moveNumGrid[p.y][p.x] = moves;
      captureDeadStones(p.x, p.y, rec.color);
      lastMove = { x: p.x, y: p.y };
    } else {
      lastMove = null;
    }
  }

  draw();
  updateLabels();
  const prog = document.getElementById('revProgress');
  if (prog) prog.textContent = `${stepIndex} / ${reviewMoves.length} 手`;
}

function enterReviewMode() {
  if (isReviewMode) return;
  if (!moveRecords || moveRecords.length === 0) {
    msg('目前還沒有棋譜可以覆盤');
    return;
  }

  // 備份目前對局狀態，退出覆盤時可完整還原
  savedGameState = {
    grid: grid.map(r => [...r]),
    moveNumGrid: moveNumGrid.map(r => [...r]),
    moves,
    lastMove: lastMove ? { ...lastMove } : null,
    capturedB,
    capturedW,
    showNumbers
  };

  isReviewMode = true;
  showNumbers = true; // 覆盤時自動開啟手數顯示
  reviewMoves = moveRecords.map(m => ({ ...m }));
  reviewIndex = reviewMoves.length;

  const bar = document.getElementById('customReviewBar');
  if (bar) bar.style.display = 'flex';
  buildBoardAtStep(reviewIndex);
  msg('已進入覆盤模式，可使用下方按鈕逐步檢視棋局');
}

function exitReviewMode() {
  if (!isReviewMode) return;
  isReviewMode = false;

  if (savedGameState) {
    grid = savedGameState.grid;
    moveNumGrid = savedGameState.moveNumGrid;
    moves = savedGameState.moves;
    lastMove = savedGameState.lastMove;
    capturedB = savedGameState.capturedB;
    capturedW = savedGameState.capturedW;
    showNumbers = savedGameState.showNumbers;
    savedGameState = null;
  }

  const bar = document.getElementById('customReviewBar');
  if (bar) bar.style.display = 'none';
  draw();
  updateLabels();
  msg('已退出覆盤模式');
}

// 自動建立覆盤按鈕與控制列
(function initReviewUI() {
  const wrap = document.createElement('div');
  wrap.style.cssText = `
    max-width: 760px; margin: 10px auto; padding: 10px 14px;
    background: #fdf8f0; border: 1.5px solid #c99551; border-radius: 10px;
    font-family: sans-serif; color: #3e2712;
  `;

  wrap.innerHTML = `
    <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between;">
      <div style="display: flex; gap: 8px;">
        <button id="btnEnterReview" style="
          padding: 6px 14px; background: #1565c0; color: #fff; border: none;
          border-radius: 6px; font-weight: bold; cursor: pointer;
        ">🔍 局後覆盤</button>
        <button id="btnToggleNum" style="
          padding: 6px 12px; background: #6d4c41; color: #fff; border: none;
          border-radius: 6px; font-weight: bold; cursor: pointer;
        ">🔢 顯示手數</button>
      </div>
      <span style="font-size: 13px; color: #5d4037;">支援鍵盤左右方向鍵 ← → 切換手數</span>
    </div>

    <div id="customReviewBar" style="
      display: none; margin-top: 10px; padding-top: 10px; border-top: 1px dashed #c99551;
      flex-wrap: wrap; gap: 6px; align-items: center; justify-content: center;
    ">
      <button id="revFirst" style="padding: 5px 10px; border-radius: 5px; border: 1px solid #8d5b2c; background: #fff; cursor: pointer;">⏮ 開局</button>
      <button id="revPrev5" style="padding: 5px 10px; border-radius: 5px; border: 1px solid #8d5b2c; background: #fff; cursor: pointer;">⏪ -5手</button>
      <button id="revPrev"  style="padding: 5px 12px; border-radius: 5px; border: 1px solid #8d5b2c; background: #fff; font-weight: bold; cursor: pointer;">◀ 上一手</button>
      <span id="revProgress" style="min-width: 90px; text-align: center; font-weight: bold; font-size: 14px;">0 / 0 手</span>
      <button id="revNext"  style="padding: 5px 12px; border-radius: 5px; border: 1px solid #8d5b2c; background: #fff; font-weight: bold; cursor: pointer;">下一手 ▶</button>
      <button id="revNext5" style="padding: 5px 10px; border-radius: 5px; border: 1px solid #8d5b2c; background: #fff; cursor: pointer;">+5手 ⏩</button>
      <button id="revLast"  style="padding: 5px 10px; border-radius: 5px; border: 1px solid #8d5b2c; background: #fff; cursor: pointer;">終局 ⏭</button>
      <button id="revExit"  style="padding: 5px 12px; border-radius: 5px; border: none; background: #c62828; color: #fff; font-weight: bold; cursor: pointer; margin-left: 6px;">退出覆盤</button>
    </div>
  `;

  const anchor = document.getElementById('analysisPanel') || canvas.parentElement;
  anchor.insertAdjacentElement('afterend', wrap);

  document.getElementById('btnEnterReview').onclick = enterReviewMode;
  document.getElementById('btnToggleNum').onclick = () => {
    showNumbers = !showNumbers;
    draw();
  };

  document.getElementById('revFirst').onclick = () => { reviewIndex = 0; buildBoardAtStep(reviewIndex); };
  document.getElementById('revPrev5').onclick = () => { reviewIndex = Math.max(0, reviewIndex - 5); buildBoardAtStep(reviewIndex); };
  document.getElementById('revPrev').onclick  = () => { reviewIndex = Math.max(0, reviewIndex - 1); buildBoardAtStep(reviewIndex); };
  document.getElementById('revNext').onclick  = () => { reviewIndex = Math.min(reviewMoves.length, reviewIndex + 1); buildBoardAtStep(reviewIndex); };
  document.getElementById('revNext5').onclick = () => { reviewIndex = Math.min(reviewMoves.length, reviewIndex + 5); buildBoardAtStep(reviewIndex); };
  document.getElementById('revLast').onclick  = () => { reviewIndex = reviewMoves.length; buildBoardAtStep(reviewIndex); };
  document.getElementById('revExit').onclick  = exitReviewMode;

  // 支援鍵盤左右鍵快速覆盤
  window.addEventListener('keydown', (e) => {
    if (!isReviewMode) return;
    if (e.key === 'ArrowLeft') {
      reviewIndex = Math.max(0, reviewIndex - 1);
      buildBoardAtStep(reviewIndex);
    } else if (e.key === 'ArrowRight') {
      reviewIndex = Math.min(reviewMoves.length, reviewIndex + 1);
      buildBoardAtStep(reviewIndex);
    }
  });
})();
// ===== AI 覆盤抓戰犯與推薦選點模組 =====
let aiBestCandidates = []; // [{vertex: 'Q16', prob: 0.45}, ...]

// 攔截 draw()，在覆盤時畫出 AI 推薦選點圓圈
const _origDrawForReviewAI = draw;
draw = function() {
  _origDrawForReviewAI();
  if (!isReviewMode || !aiBestCandidates || aiBestCandidates.length === 0) return;

  let dpr = window.devicePixelRatio || 1;
  let w = canvas.width / dpr;
  let pad = w / (size + 1.6);
  let step = (w - 2 * pad) / (size - 1);
  const colors = ['#00c853', '#2979ff', '#ff9100']; // 第1選綠、第2選藍、第3選橘

  ctx.save();
  aiBestCandidates.forEach((item, idx) => {
    const p = parseVertex(item.vertex);
    if (!p || grid[p.y][p.x] !== '.') return;
    const px = pad + p.x * step;
    const py = pad + p.y * step;
    const r = step * 0.40;

    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = idx === 0 ? 'rgba(0, 200, 83, 0.28)' : 'rgba(41, 121, 255, 0.18)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = colors[idx] || '#00c853';
    ctx.stroke();

    ctx.fillStyle = '#111';
    ctx.font = 'bold ' + Math.max(10, Math.floor(step * 0.34)) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), px, py);
  });
  ctx.restore();
};

// 切換覆盤手數時，自動清除上一步的推薦圓圈
const _origBuildBoardAtStep = buildBoardAtStep;
buildBoardAtStep = function(stepIndex) {
  aiBestCandidates = [];
  _origBuildBoardAtStep(stepIndex);
  const diagBox = document.getElementById('aiReviewDiagText');
  if (diagBox) {
    diagBox.textContent = stepIndex > 0
      ? `第 ${stepIndex} 手（${reviewMoves[stepIndex - 1].color === 'B' ? '黑' : '白'} ${reviewMoves[stepIndex - 1].vertex}）：點擊「AI 診斷此步」抓戰犯`
      : '開局盤面：點擊「AI 診斷此步」查看 AI 第一手推薦';
  }
};

// 在覆盤工具列加上「AI 診斷此步」按鈕與診斷結果列
(function attachAIReviewControls() {
  const bar = document.getElementById('customReviewBar');
  if (!bar) return;

  const btnDiag = document.createElement('button');
  btnDiag.id = 'btnAiDiagStep';
  btnDiag.textContent = '🤖 AI 診斷此步';
  btnDiag.style.cssText = `
    padding: 5px 12px; border-radius: 5px; border: none;
    background: #2e7d32; color: #fff; font-weight: bold; cursor: pointer; margin-left: 6px;
  `;
  bar.appendChild(btnDiag);

  const diagRow = document.createElement('div');
  diagRow.id = 'aiReviewDiagText';
  diagRow.style.cssText = `
    width: 100%; margin-top: 8px; padding: 8px 10px; background: #efe4d2;
    border-radius: 6px; font-size: 13.5px; font-weight: bold; color: #3e2712; text-align: center;
  `;
  diagRow.textContent = '切換到想檢討的手數後，點擊「🤖 AI 診斷此步」';
  bar.appendChild(diagRow);

  btnDiag.addEventListener('click', async () => {
    if (!isReviewMode || busy) return;
    btnDiag.disabled = true;
    diagRow.textContent = 'KataGo 正在比對實戰選點與 AI 最佳解...';

    try {
      const km = parseFloat($('komi') ? $('komi').value : 7.5);
      // 取得「落這一手之前」的歷史棋步，分析當時應該下哪裡
      const targetIdx = reviewIndex > 0 ? reviewIndex - 1 : 0;
      const prevMoves = reviewMoves.slice(0, targetIdx);

      const res = await api('review_step', {
        size,
        komi: km,
        handicapStones: handicapStones || [],
        moves: prevMoves,
        allMoves: reviewMoves
      });

      aiBestCandidates = res.topMoves || [];
      buildBoardAtStep(targetIdx); // 退回落子前一刻的盤面顯示推薦選點
      aiBestCandidates = res.topMoves || [];
      draw();

      const bPct = (res.blackWin * 100).toFixed(1);
      const wPct = (res.whiteWin * 100).toFixed(1);
      const bestStr = aiBestCandidates.length > 0
        ? aiBestCandidates.map((m, i) => `第${i + 1}選 ${m.vertex} (${(m.prob * 100).toFixed(0)}%)`).join('、')
        : '無明顯推薦點';

      if (reviewIndex > 0) {
        const played = reviewMoves[targetIdx];
        const sideName = played.color === 'B' ? '黑棋' : '白棋';
        const isHit = aiBestCandidates.some(m => m.vertex.toUpperCase() === played.vertex.toUpperCase());
        const verdict = isHit ? '✅ 實戰與 AI 英雄所見略同！' : `⚠️ 實戰下在 ${played.vertex}（可能是問題手）`;
        diagRow.innerHTML = `
          <div>第 ${reviewIndex} 手（${sideName}）前局勢：黑勝率 ${bPct}% ｜ 白勝率 ${wPct}%</div>
          <div style="margin-top: 4px; color: ${isHit ? '#1b5e20' : '#c62828'};">${verdict}</div>
          <div style="margin-top: 4px; color: #1565c0;">AI 推薦選點：${bestStr}</div>
        `;
      } else {
        diagRow.innerHTML = `開局 AI 推薦選點：${bestStr}`;
      }
    } catch (e) {
      diagRow.textContent = '診斷失敗：' + e.message;
    } finally {
      btnDiag.disabled = false;
    }
  });
})();
// ===== 覆盤限制與狀態同步（安全精簡版） =====
(function() {
  const revBtn = document.getElementById('btnEnterReview');
  if (!revBtn) return;

  revBtn.addEventListener('click', function(e) {
    if (!isGameOver) {
      e.stopImmediatePropagation();
      e.preventDefault();
      msg('⚠️ 請先完成對局或投子後，再使用局後覆盤！');
    }
  }, true);

  setInterval(() => {
    revBtn.style.opacity = isGameOver ? '1' : '0.45';
    revBtn.style.cursor = isGameOver ? 'pointer' : 'not-allowed';
  }, 500);
})();
// ===== 局後覆盤進度拉條（Slider）模組 =====
(function attachReviewSlider() {
  const bar = document.getElementById('customReviewBar');
  if (!bar) return;

  // 建立獨立一列的拉條容器
  const sliderWrap = document.createElement('div');
  sliderWrap.style.cssText = `
    width: 100%; display: flex; align-items: center; gap: 10px;
    margin-top: 8px; padding: 4px 6px; box-sizing: border-box;
  `;

  sliderWrap.innerHTML = `
    <span style="font-size: 12px; color: #5d4037; white-space: nowrap;">開局</span>
    <input id="revSlider" type="range" min="0" max="0" value="0" step="1" style="
      flex: 1; cursor: pointer; accent-color: #8d5b2c; height: 6px;
    " />
    <span id="revSliderMax" style="font-size: 12px; color: #5d4037; white-space: nowrap;">0 手</span>
  `;

  // 插入在覆盤工具列的最上方（按鈕列之前）
  bar.insertBefore(sliderWrap, bar.firstChild);

  const slider = document.getElementById('revSlider');
  const sliderMaxLabel = document.getElementById('revSliderMax');

  // 拖曳拉條時即時重繪該手盤面
  slider.addEventListener('input', () => {
    if (!isReviewMode) return;
    reviewIndex = parseInt(slider.value, 10);
    buildBoardAtStep(reviewIndex);
  });

  // 同步更新拉條最大值與當前位置（支援按鈕、鍵盤左右鍵切換時自動跟隨）
  const _origBuildForSlider = buildBoardAtStep;
  buildBoardAtStep = function(stepIndex) {
    _origBuildForSlider(stepIndex);
    const total = Array.isArray(reviewMoves) ? reviewMoves.length : 0;
    slider.max = total;
    slider.value = stepIndex;
    sliderMaxLabel.textContent = total + ' 手';
  };
})();
// ===== 局後覆盤：整盤勝率折線圖模組 =====
(function attachWinrateChart() {
  const bar = document.getElementById('customReviewBar');
  if (!bar) return;

  let winHistory = []; // 儲存每一手的黑方勝率 (0 ~ 1)
  let isScanning = false;

  // 1. 建立折線圖容器與「繪製整盤勝率曲線」按鈕
  const chartBox = document.createElement('div');
  chartBox.style.cssText = `
    width: 100%; margin-top: 8px; padding: 8px; background: #fffdf9;
    border: 1px solid #d7ccc8; border-radius: 8px; box-sizing: border-box;
  `;

  chartBox.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; gap: 8px; flex-wrap: wrap;">
      <button id="btnScanWinrate" style="
        padding: 4px 12px; background: #6a1b9a; color: #fff; border: none;
        border-radius: 5px; font-size: 13px; font-weight: bold; cursor: pointer;
      ">📈 繪製整盤勝率折線圖</button>
      <span id="winChartHint" style="font-size: 12px; color: #5d4037;">點擊折線圖任意位置可直接跳轉到該手</span>
    </div>
    <canvas id="winrateCanvas" style="width: 100%; height: 110px; display: block; cursor: crosshair; background: #faf3e8; border-radius: 5px;"></canvas>
  `;

  // 插入在拉條（sliderWrap）的上方
  bar.insertBefore(chartBox, bar.firstChild);

  const wCanvas = document.getElementById('winrateCanvas');
  const wCtx = wCanvas.getContext('2d');
  const btnScan = document.getElementById('btnScanWinrate');
  const hintLabel = document.getElementById('winChartHint');

  // 2. 繪製折線圖函式
  function drawWinrateChart() {
    const dpr = window.devicePixelRatio || 1;
    const rect = wCanvas.getBoundingClientRect();
    const cssW = Math.max(260, rect.width || 600);
    const cssH = 110;
    wCanvas.width = cssW * dpr;
    wCanvas.height = cssH * dpr;
    wCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    wCtx.clearRect(0, 0, cssW, cssH);

    // 畫 50% 均勢虛線
    wCtx.strokeStyle = '#bcaaa4';
    wCtx.lineWidth = 1;
    wCtx.setLineDash([4, 4]);
    wCtx.beginPath();
    wCtx.moveTo(0, cssH / 2);
    wCtx.lineTo(cssW, cssH / 2);
    wCtx.stroke();
    wCtx.setLineDash([]);

    // 標示 100% 黑 / 50% / 0% 白
    wCtx.fillStyle = '#8d6e63';
    wCtx.font = '10px sans-serif';
    wCtx.fillText('黑 100%', 4, 11);
    wCtx.fillText('50%', 4, cssH / 2 - 3);
    wCtx.fillText('白 100%', 4, cssH - 4);

    const total = Array.isArray(reviewMoves) ? reviewMoves.length : 0;
    if (total === 0) return;

    // 畫當前手數垂直紅線游標
    const curX = (reviewIndex / total) * cssW;
    wCtx.strokeStyle = 'rgba(211, 47, 47, 0.75)';
    wCtx.lineWidth = 1.5;
    wCtx.beginPath();
    wCtx.moveTo(curX, 0);
    wCtx.lineTo(curX, cssH);
    wCtx.stroke();

    if (winHistory.length === 0) return;

    // 畫黑方勝率折線
    wCtx.strokeStyle = '#1b5e20';
    wCtx.lineWidth = 2;
    wCtx.beginPath();
    winHistory.forEach((bWin, idx) => {
      if (bWin === null || bWin === undefined) return;
      const x = (idx / total) * cssW;
      const y = (1 - bWin) * (cssH - 12) + 6;
      if (idx === 0) wCtx.moveTo(x, y);
      else wCtx.lineTo(x, y);
    });
    wCtx.stroke();

    // 畫資料點與暴跌點（單手勝率波動超過 15% 標紅點）
    winHistory.forEach((bWin, idx) => {
      if (bWin === null || bWin === undefined) return;
      const x = (idx / total) * cssW;
      const y = (1 - bWin) * (cssH - 12) + 6;
      const prev = idx > 0 ? winHistory[idx - 1] : bWin;
      const isBlunder = Math.abs(bWin - prev) >= 0.15;

      wCtx.fillStyle = isBlunder ? '#d32f2f' : '#2e7d32';
      wCtx.beginPath();
      wCtx.arc(x, y, isBlunder ? 3.5 : 2, 0, Math.PI * 2);
      wCtx.fill();
    });
  }

  // 3. 點擊折線圖任意位置，直接跳轉到該手數
  wCanvas.addEventListener('click', (e) => {
    if (!isReviewMode || !reviewMoves || reviewMoves.length === 0) return;
    const rect = wCanvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    reviewIndex = Math.round(ratio * reviewMoves.length);
    buildBoardAtStep(reviewIndex);
  });

  // 4. 一鍵掃描整盤棋勝率曲線
  btnScan.addEventListener('click', async () => {
    if (!isReviewMode || isScanning || busy) return;
    const total = reviewMoves.length;
    if (total === 0) return;

    isScanning = true;
    btnScan.disabled = true;
    winHistory = new Array(total + 1).fill(null);

    try {
      const km = parseFloat($('komi') ? $('komi').value : 7.5);
      // 若手數超過 60 手，每隔 2 手取樣一次，兼顧速度與 Render 免費方案穩定性
      const stepStride = total > 60 ? 2 : 1;

      for (let i = 0; i <= total; i += stepStride) {
        if (!isReviewMode) break;
        hintLabel.textContent = `正在分析勝率曲線：${i} / ${total} 手...`;
        const res = await api('review_step', {
          size,
          komi: km,
          handicapStones: handicapStones || [],
          moves: reviewMoves.slice(0, i),
          allMoves: reviewMoves
        });
        winHistory[i] = res.blackWin;
        // 若是跳步取樣，中間點先用線性插值補齊讓折線連續
        if (stepStride === 2 && i >= 2 && winHistory[i - 2] !== null) {
          winHistory[i - 1] = (winHistory[i - 2] + res.blackWin) / 2;
        }
        drawWinrateChart();
      }

      // 確保最後一手有精準數值
      if (winHistory[total] === null && isReviewMode) {
        const resLast = await api('review_step', {
          size,
          komi: km,
          handicapStones: handicapStones || [],
          moves: reviewMoves,
          allMoves: reviewMoves
        });
        winHistory[total] = resLast.blackWin;
        drawWinrateChart();
      }

      hintLabel.textContent = '✅ 繪製完成！紅點為勝率劇烈波動處，點擊折線可直接跳轉';
    } catch (e) {
      hintLabel.textContent = '分析中斷：' + e.message;
    } finally {
      isScanning = false;
      btnScan.disabled = false;
    }
  });

  // 5. 切換覆盤手數或視窗縮放時，自動重繪紅線游標
  const _origBuildForChart = buildBoardAtStep;
  buildBoardAtStep = function(stepIndex) {
    _origBuildForChart(stepIndex);
    drawWinrateChart();
  };

  window.addEventListener('resize', () => {
    if (isReviewMode) drawWinrateChart();
  });
})();
// ===== 1. 勝率折線圖自訂顏色與高度模組 =====
(function enhanceWinrateChartStyle() {
  const wCanvas = document.getElementById('winrateCanvas');
  const btnScan = document.getElementById('btnScanWinrate');
  if (!wCanvas || !btnScan) return;

  let lineColor = '#1b5e20'; // 預設深綠色
  let chartHeight = 130;     // 預設高度 (px)
  wCanvas.style.height = chartHeight + 'px';

  // 在「繪製整盤勝率折線圖」按鈕旁邊加入顏色與高度控制項
  const ctrlWrap = document.createElement('div');
  ctrlWrap.style.cssText = 'display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #3e2712;';
  ctrlWrap.innerHTML = `
    <label style="display:flex;align-items:center;gap:3px;cursor:pointer;">
      線色：<input id="winLineColor" type="color" value="${lineColor}" style="width:22px;height:20px;border:none;padding:0;cursor:pointer;background:none;">
    </label>
    <label style="display:flex;align-items:center;gap:3px;">
      高度：<select id="winChartHeight" style="padding:2px 4px;border-radius:4px;border:1px solid #bcaaa4;font-size:12px;">
        <option value="90">精簡 (90px)</option>
        <option value="130" selected>標準 (130px)</option>
        <option value="180">加高 (180px)</option>
        <option value="240">特大 (240px)</option>
      </select>
    </label>
  `;
  btnScan.insertAdjacentElement('afterend', ctrlWrap);

  const colorInput = document.getElementById('winLineColor');
  const heightSelect = document.getElementById('winChartHeight');

  // 攔截 Canvas 2D strokeStyle，即時套用使用者選取的折線顏色
  const wCtx = wCanvas.getContext('2d');
  const origStroke = wCtx.stroke.bind(wCtx);
  wCtx.stroke = function() {
    if (this.lineWidth === 2) {
      this.strokeStyle = lineColor;
    }
    origStroke();
  };

  colorInput.addEventListener('input', () => {
    lineColor = colorInput.value;
    if (typeof reviewIndex !== 'undefined') buildBoardAtStep(reviewIndex);
  });

  heightSelect.addEventListener('change', () => {
    chartHeight = parseInt(heightSelect.value, 10);
    wCanvas.style.height = chartHeight + 'px';
    if (typeof reviewIndex !== 'undefined') buildBoardAtStep(reviewIndex);
  });
})();

// ===== 2. 前端同步強制限制「每次落子後只能悔棋一次」 =====
(function enforceSingleUndoLimit() {
  let hasUndoQuota = false;
  const undoBtn = $('undo');
  if (!undoBtn) return;

  function updateUndoBtnVisual() {
    const allowed = hasUndoQuota && !busy && !isReviewMode && moves > 0;
    undoBtn.style.opacity = allowed ? '1' : '0.45';
    undoBtn.style.cursor = allowed ? 'pointer' : 'not-allowed';
    undoBtn.title = allowed ? '悔棋（每次落子後限用一次）' : '每次落子後只能悔棋一次，無法連續悔棋';
  }

  // 攔截 API 請求：新局與悔棋後清空額度；落子或虛手後獲得一次額度
  const _prevApi = api;
  api = async function(path, data = {}) {
    const res = await _prevApi(path, data);
    if (path === 'new' || path === 'undo') {
      hasUndoQuota = false;
    } else if (path === 'move' || path === 'pass') {
      hasUndoQuota = true;
    }
    updateUndoBtnVisual();
    return res;
  };

  // 攔截悔棋按鈕點擊（捕獲階段），無額度時直接擋下
  undoBtn.addEventListener('click', (e) => {
    if (!hasUndoQuota) {
      e.stopImmediatePropagation();
      e.preventDefault();
      msg('⚠️ 每次落子後只能悔棋一次，無法連續悔棋！');
    }
  }, true);

  setInterval(updateUndoBtnVisual, 400);
})();
