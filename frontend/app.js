const canvas = document.getElementById('board'), ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
let size = 19, grid = [], human = 'B', busy = false, moves = 0;
let lastMove = null;
let history = [];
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
  consecutivePasses = 0;
  isGameOver = false;
  draw();
  updateLabels();
}

function saveSnapshot() {
  history.push({
    grid: grid.map(row => [...row]),
    moves: moves,
    lastMove: lastMove ? { ...lastMove } : null
  });
}

function restoreSnapshot() {
  if (history.length === 0) return;
  const snap = history.pop();
  grid = snap.grid;
  moves = snap.moves;
  lastMove = snap.lastMove;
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
    playStoneSound();
  } else {
    lastMove = null;
  }
  moves++;
  draw();
  updateLabels();
}

function lock(v) {
  busy = v;
  ['new', 'undo', 'pass', 'score', 'resign', 'size', 'side', 'strength', 'komi'].forEach(id => {
    if ($(id)) $(id).disabled = v;
  });
}

function setPlayControlsDisabled(disabled) {
  ['undo', 'pass', 'score', 'resign'].forEach(id => {
    if ($(id)) $(id).disabled = disabled;
  });
}

async function calculateScore() {
  if (busy || isGameOver) return;
  lock(true);
  msg('KataGo \u6b63\u5728\u8a08\u7b97\u76e4\u9762\u76ee\u6578\u8207\u52dd\u8ca0\uff0c\u8acb\u7a0d\u5019...');
  try {
    let r = await api('score');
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
    lock(false);
    if (isGameOver) setPlayControlsDisabled(true);
  }
}

function resignGame() {
  if (busy || isGameOver) return;
  if (!confirm('\u78ba\u5b9a\u8981\u6295\u5b50\u8a8d\u8f38\u55ce\uff1f')) return;
  isGameOver = true;
  setPlayControlsDisabled(true);
  let winner = human === 'B' ? '\u767d\u68cb\uff08AI\uff09' : '\u9ed1\u68cb\uff08AI\uff09';
  msg('\u3010\u68cb\u5c40\u7d50\u675f\u3011\u4f60\u5df2\u6295\u5b50\u8a8d\u8f38\uff0c' + winner + '\u4e2d\u76e4\u52dd\u3002\u8acb\u6309\u300c\u958b\u59cb\u65b0\u68cb\u5c40\u300d\u91cd\u65b0\u5c0d\u5f08\u3002');
}

async function newGame() {
  lock(true);
  try {
    size = +$('size').value;
    human = $('side').value;
    blank();
    let r = await api('new', {
      size,
      human,
      strength: $('strength').value,
      komi: +$('komi').value
    });
    if (r.aiMove && r.aiMove.toLowerCase() !== 'pass') {
      place(r.aiMove, human === 'B' ? 'W' : 'B');
    }
    msg('\u65b0\u68cb\u5c40\u958b\u59cb\u3002\u8f2a\u5230\u4f60\u843d\u5b50\u3002');
    $('status').textContent = 'KataGo \u5df2\u9023\u7dda';
  } catch (e) {
    msg(e.message);
    $('status').textContent = '\u5f15\u64ce\u932f\u8aa4';
  } finally {
    lock(false);
  }
}

async function play(x, y) {
  if (busy || isGameOver || grid[y][x] !== '.') return;
  let v = coordName(x, y);
  saveSnapshot();
  place(v, human);
  msg('\u4f60\u4e0b ' + v + '\uff1bAI \u601d\u8003\u4e2d...');
  lock(true);
  try {
    let r = await api('move', { vertex: v });
    if (r.aiMove && r.aiMove.toLowerCase() !== 'pass') {
      place(r.aiMove, human === 'B' ? 'W' : 'B');
      msg('\u4f60\u4e0b ' + v + '\uff1bAI ' + r.aiMove);
    } else {
      lastMove = null;
      moves++;
      consecutivePasses++;
      draw();
      updateLabels();
      msg('\u4f60\u4e0b ' + v + '\uff1bAI \u9078\u64c7\u865b\u624b\uff08Pass\uff09');
    }
  } catch (e) {
    restoreSnapshot();
    msg('\u7121\u6cd5\u843d\u5b50\uff1a' + e.message);
  } finally {
    lock(false);
  }
}

async function undoMove() {
  if (busy || isGameOver) return;
  if (history.length === 0) {
