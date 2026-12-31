const canvas = document.getElementById('board'), ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
let size = 19, grid = [], human = 'B', busy = false, moves = 0;
let lastMove = null;
let history = [];
let moveRecords = []; // 新增：記錄完整對局著法 [{color: 'B'|'W', vertex: 'D4'|'pass'}]
let gameResult = '';  // 新增：記錄終局結果（例如 'B+3.5' 或 'W+R'）
let consecutivePasses = 0;
let isGameOver = false;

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

function blank() {
  grid = Array.from({ length: size }, () => Array(size).fill('.'));
  moves = 0;
  lastMove = null;
  history = [];
  moveRecords = [];
  gameResult = '';
  consecutivePasses = 0;
  isGameOver = false;
  draw();
  updateLabels();
}

function saveSnapshot() {
  history.push({
    grid: grid.map(row => [...row]),
    moves: moves,
    lastMove: lastMove ? { ...lastMove } : null,
    recordLen: moveRecords.length
  });
}

function restoreSnapshot() {
  if (history.length === 0) return;
  const snap = history.pop();
  grid = snap.grid;
  moves = snap.moves;
  lastMove = snap.lastMove;
  moveRecords.length = snap.recordLen; // 悔棋時同步裁切棋譜紀錄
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
      }
    }
  }
}

function draw() {
  let dpr = window.devicePixelRatio || 1;
  let css = Math.min(760, Math.max(300, canvas.parentElement.clientWidth));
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
    }
  }

  if (lastMove && grid[lastMove.y] && grid[lastMove.y][lastMove.x] !== '.') {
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
  $('turn').textContent = human === 'B' ? '\u4f60\u57f7\u9ed1\u68cb' : '\u4f60\u57f7\u767d\u68cb';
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
  if (p) {
    grid[p.y][p.x] = color;
    captureDeadStones(p.x, p.y, color);
    lastMove = { x: p.x, y: p.y };
    consecutivePasses = 0;
    moveRecords.push({ color, vertex: v });
    playStoneSound();
  } else {
    lastMove = null;
    moveRecords.push({ color, vertex: 'pass' });
  }
  moves++;
  draw();
  updateLabels();
}

function lock(v) {
  busy = v;
  ['new', 'undo', 'pass', 'score', 'resign', 'sgf', 'size', 'side', 'strength', 'komi'].forEach(id => {
    if ($(id)) $(id).disabled = v;
  });
}

function setPlayControlsDisabled(disabled) {
  ['undo', 'pass', 'score', 'resign'].forEach(id => {
    if ($(id)) $(id).disabled = disabled;
  });
}

// --- 匯出並下載標準 SGF 棋譜 ---
function downloadSGF() {
  if (moveRecords.length === 0) {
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
  if (gameResult) {
    sgf += 'RE[' + gameResult + ']';
  }

  for (const m of moveRecords) {
    let coord = '';
    if (m.vertex && m.vertex.toLowerCase() !== 'pass') {
      const p = parseVertex(m.vertex);
      if (p) {
        coord = sgfLetters[p.x] + sgfLetters[p.y];
      }
    }
    sgf += ';' + m.color + '[' + coord + ']';
  }
  sgf += ')';

  const blob = new Blob([sgf], { type: 'application/x-go-sgf;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'muqi-go-' + size + 'x' + size + '-' + dateStr + '.sgf';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  msg('\u5df2\u4e0b\u8f09 SGF \u68cb\u8b5c\u6a94\u6848\u3002');
}

async function calculateScore() {
  if (busy || isGameOver) return;
  lock(true);
  msg('KataGo \u6b63\u5728\u8a08\u7b97\u76e4\u9762\u76ee\u6578\u8207\u52dd\u8ca0\uff0c\u8acb\u7a0d\u5019...');
  try {
    let r = await api('score');
    if (r.score) gameResult = r.score;
    let winRateHint = '';
    if (r.score && (r.score.startsWith('B+') || r.score.startsWith('W+'))) {
      let side = r.score[0] === 'B' ? '\u9ed1\u68cb' : '\u767d\u68cb';
      let pts = parseFloat(r.score.slice(2));
      if (!isNaN(pts)) {
        let pct = Math.min(99.5, Math.round(50 + pts * 4.5));
        winRateHint = '\uff08' + side + '\u4f30\u7b97\u52dd\u7387\u7d04 ' + pct + '%\uff09';
      }
    }
    msg('\u3010\u7d42\u5c40\u5224\u5b9a\u3011' + r.scoreText + ' ' + winRateHint);
  } catch (e) {
    msg('\u6578\u5b50\u5931\u6557\uff1a' + e.message);
  } finally {
  if (busy || isGameOver) return;
  if (history.length === 0) {
