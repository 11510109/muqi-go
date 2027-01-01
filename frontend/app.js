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
    msg(res.scoreText || res.message);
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
});

// 網頁載入後自動初始化棋盤並開始新局
blank();
newGame();
