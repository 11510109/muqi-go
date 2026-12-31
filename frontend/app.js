const canvas = document.getElementById('board'), ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
let size = 19, grid = [], moveNumGrid = [], human = 'B', busy = false, moves = 0;
let lastMove = null;
let history = [];
let moveRecords = [];
let gameResult = '';
let consecutivePasses = 0;
let isGameOver = false;
let showNumbers = false;

// SGF 復盤模式狀態
let isReviewMode = false;
let reviewMoves = []; // [{color: 'B'|'W', x: number, y: number, pass: boolean}]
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
}

function blank() {
  resetBoardArrays();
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
  moveRecords.length = snap.recordLen;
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
      for (const [gx, gy] of group) {
        grid[gy][gx] = '.';
        moveNumGrid[gy][gx] = 0;
      }
    }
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

  let stars = size === 19 ? [3, 9, 15] : size === 13 ? [3, 6, 9] :;
  ctx.fillStyle = '#50351d';
  for (let x of stars) {
    for (let y of stars) {
      ctx.beginPath();
      ctx.arc(pad + x * step, pad + y * step, Math.max(2, w / 180), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 繪製棋子與手數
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

      // 若開啟「顯示手數」，在棋子上畫出數字
      if (showNumbers && moveNumGrid[y][x] > 0) {
        let isLast = (lastMove && lastMove.x === x && lastMove.y === y);
        ctx.fillStyle = isLast ? '#ff5252' : (c === 'B' ? '#f5f5f5' : '#111111');
        ctx.fillText(String(moveNumGrid[y][x]), px, py + 0.5);
      }
    }
  }

  // 若未開啟手數顯示，才在最後一手畫紅點（避免遮住數字）
  if (!showNumbers && lastMove && grid[lastMove.y] && grid[lastMove.y][lastMove.x] !== '.') {
    let px = pad + lastMove.x * step;
    let py = pad + lastMove.y * step;
    ctx.fillStyle = '#e53935';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3, step * 0.14), 0, Math.PI * 2);
    ctx.fill();
  }
}

function updateLabels() {
  $('count').textContent = moves + ' \u624b';
  if (isReviewMode) {
    $('turn').textContent = '\u68cb\u8b5c\u5fa9\u76e4\u4e2d';
    if ($('reviewProgress')) {
      $('reviewProgress').textContent = reviewIndex + ' / ' + reviewMoves.length + ' \u624b';
    }
  } else {
    $('turn').textContent = human === 'B' ? '\u4f60\u57f7\u9ed1\u68cb' : '\u4f60\u57f7\u767d\u68cb';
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
  if (!r.ok || !j.ok) throw Error(j.error || '\u4f3a\u670d\u5668\u932f\u8aa4');
  return j;
}

function place(v, color) {
  let p = parseVertex(v);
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
  ['new', 'undo', 'pass', 'score', 'resign', 'sgf', 'loadSgf', 'size', 'side', 'strength', 'komi'].forEach(id => {
    if ($(id)) $(id).disabled = v;
  });
}

function setPlayControlsDisabled(disabled) {
  ['undo', 'pass', 'score', 'resign'].forEach(id => {
    if ($(id)) $(id).disabled = disabled;
  });
}

// --- 匯出並下載 SGF 棋譜 ---
function downloadSGF() {
  const sourceMoves = isReviewMode ? reviewMoves.map(m => ({
    color: m.color,
    vertex: m.pass ? 'pass' : coordName(m.x, m.y)
  })) : moveRecords;

  if (sourceMoves.length === 0) {
    msg('\u76ee\u524d\u9084\u6c92\u6709\u843d\u5b50\u7d00\u9304\uff0c\u7121\u6cd5\u4e0b\u8f09\u68cb\u8b5c\u3002');
    return;
  }
  const sgfLetters = 'abcdefghijklmnopqrs';
  const now = new Date();
  const dateStr = now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0');

  const komiVal = $('komi') ? $('komi').value : '7.5';
  const strengthText = $('strength') ? $('strength').value : 'normal';
  const pb = human === 'B' ? 'Human' : 'KataGo (' + strengthText + ')';
  const pw = human === 'W' ? 'Human' : 'KataGo (' + strengthText + ')';

  let sgf = '(;FF[4]GM[1]CA[UTF-8]AP[MuqiGo:1.0]';
  sgf += 'SZ[' + size + ']';
  sgf += 'KM[' + komiVal + ']';
  sgf += 'PB[' + pb + ']';
  sgf += 'PW[' + pw + ']';
  sgf += 'DT[' + dateStr + ']';
  if (gameResult) sgf += 'RE[' + gameResult + ']';

  for (const m of sourceMoves) {
    let coord = '';
    if (m.vertex && m.vertex.toLowerCase() !== 'pass') {
      const p = parseVertex(m.vertex);
