const canvas=document.getElementById('board'),ctx=canvas.getContext('2d');
const $=id=>document.getElementById(id);
let size=19,grid=[],human='B',busy=false,moves=0;
let lastMove=null;
let history=[];
let consecutivePasses=0; // 記錄連續虛手次數（連續兩次自動觸發終局數子）

// --- 1. Web Audio API 合成木頭落子音效（免外部音檔） ---
let audioCtx = null;
function playStoneSound() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;

    // 模擬木頭敲擊的短促高頻與低頻共振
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
  } catch (e) { /* 忽略不支援音效的瀏覽器錯誤 */ }
}

function blank(){
  grid=Array.from({length:size},()=>Array(size).fill('.'));
  moves=0;
  lastMove=null;
  history=[];
  consecutivePasses=0;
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

function coordName(x,y){let letters='ABCDEFGHJKLMNOPQRST';return letters[x]+(size-y)}
function parseVertex(v){if(!v||v.toLowerCase()==='pass')return null;let letters='ABCDEFGHJKLMNOPQRST',x=letters.indexOf(v[0].toUpperCase()),y=size-parseInt(v.slice(1),10);return x>=0&&y>=0&&x<size&&y<size?{x,y}:null}

// --- 2. 數氣與提子 ---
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
          const key = `${nnx},${nny}`;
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

// --- 3. 繪製棋盤（含四邊座標刻度與最後一手紅點） ---
function draw(){
  let dpr=window.devicePixelRatio||1,css=Math.min(760,Math.max(300,canvas.parentElement.clientWidth));
  canvas.width=css*dpr;canvas.height=css*dpr;canvas.style.width=css+'px';canvas.style.height=css+'px';
  ctx.setTransform(dpr,0,0,dpr,0,0);

  let w=css;
  // 留出足夠的邊距給外圍座標刻度
  let pad = w / (size + 1.6);
  let step = (w - 2 * pad) / (size - 1);

  ctx.clearRect(0,0,w,w);
  ctx.fillStyle='#c99551';
  ctx.fillRect(0,0,w,w);

  // 畫棋盤格線
  ctx.strokeStyle='#50351d';
  ctx.lineWidth=Math.max(1,w/650);
  for(let i=0;i<size;i++){
    let p=pad+i*step;
    ctx.beginPath();ctx.moveTo(pad,p);ctx.lineTo(w-pad,p);ctx.stroke();
    ctx.beginPath();ctx.moveTo(p,pad);ctx.lineTo(p,w-pad);ctx.stroke();
  }

  // 畫座標刻度 (A~T 與 1~19)
  const letters = 'ABCDEFGHJKLMNOPQRST';
  const fontSize = Math.max(9, Math.min(13, step * 0.36));
  ctx.fillStyle = '#3e2712';
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < size; i++) {
    let p = pad + i * step;
    let colLabel = letters[i];
    let rowLabel = String(size - i);

    // 上下英文座標
    ctx.fillText(colLabel, p, pad * 0.42);
    ctx.fillText(colLabel, p, w - pad * 0.42);

    // 左右數字座標
    ctx.fillText(rowLabel, pad * 0.42, p);
    ctx.fillText(rowLabel, w - pad * 0.42, p);
  }

  // 畫星位
  let stars=size===19?[3,9,15]:size===13?[3,6,9]:[2,4,6];
  ctx.fillStyle='#50351d';
  for(let x of stars)for(let y of stars){
    ctx.beginPath();ctx.arc(pad+x*step,pad+y*step,Math.max(2,w/180),0,Math.PI*2);ctx.fill();
  }

  // 畫棋子
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let c=grid[y][x];if(c==='.')continue;
    let px=pad+x*step,py=pad+y*step,r=step*.44;
    let g=ctx.createRadialGradient(px-r*.35,py-r*.4,r*.08,px,py,r);
    if(c==='B'){g.addColorStop(0,'#666');g.addColorStop(.45,'#171717');g.addColorStop(1,'#030303')}
    else{g.addColorStop(0,'#fff');g.addColorStop(.7,'#eee');g.addColorStop(1,'#aaa')}
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle=c==='B'?'#090909':'#777';ctx.lineWidth=1;ctx.stroke();
  }

  // 畫最後一手紅點標記
  if (lastMove && grid[lastMove.y] && grid[lastMove.y][lastMove.x] !== '.') {
    let px = pad + lastMove.x * step;
    let py = pad + lastMove.y * step;
    ctx.fillStyle = '#e53935';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3, step * 0.14), 0, Math.PI * 2);
    ctx.fill();
  }
}

function updateLabels(){ $('count').textContent=moves+' 手';$('turn').textContent=human==='B'?'你執黑棋':'你執白棋'}
function msg(s){$('message').textContent=s}
async function api(path,data={}){let r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});let j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'伺服器錯誤');return j}

function place(v,color){
  let p=parseVertex(v);
  if(p){
    grid[p.y][p.x]=color;
    captureDeadStones(p.x, p.y, color);
    lastMove = { x: p.x, y: p.y };
    consecutivePasses = 0;
    playStoneSound(); // 播放落子音效
  } else {
    lastMove = null;
  }
  moves++;
  draw();
  updateLabels();
}

function lock(v){
  busy=v;
  ['new','undo','pass','score','size','side','strength','komi'].forEach(id=>{
    if($(id)) $(id).disabled=v;
  });
}

// --- 4. 終局數子與勝率估算 ---
async function calculateScore() {
  if (busy) return;
  lock(true);
  msg('KataGo 正在計算盤面目數與勝負，請稍候...');
  try {
    let r = await api('score');
    // 根據目數差推算大致勝率顯示
    let winRateHint = '';
    if (r.score && (r.score.startsWith('B+') || r.score.startsWith('W+'))) {
      let side = r.score[0] === 'B' ? '黑棋' : '白棋';
      let pts = parseFloat(r.score.slice(2));
      if (!isNaN(pts)) {
        // 簡易勝率對照（圍棋領先 10 目以上通常勝率 >95%）
        let pct = Math.min(99.5, Math.round(50 + pts * 4.5));
        winRateHint = `（${side}估算勝率約 ${pct}%）`;
      }
    }
    msg(`【終局判定】${r.scoreText} ${winRateHint}`);
  } catch (e) {
    msg('數子失敗：' + e.message);
  } finally {
    lock(false);
  }
}

async function newGame(){
  lock(true);
  try{
    size=+$('size').value;
    human=$('side').value;
    blank();
    let r=await api('new',{size,human,strength:$('strength').value,komi:+$('komi').value});
    if(r.aiMove&&r.aiMove.toLowerCase()!=='pass')place(r.aiMove,human==='B'?'W':'B');
    msg('新棋局開始。輪到你落子。');
    $('status').textContent='KataGo 已連線';
  }catch(e){
    msg(e.message);$('status').textContent='引擎錯誤';
  }finally{
    lock(false);
  }
}

async function play(x,y){
  if(busy||grid[y][x]!=='.')return;
  let v=coordName(x,y);
  saveSnapshot();
  place(v,human);
  msg('你下 '+v+'；AI 思考中...');
  lock(true);
  try{
    let r=await api('move',{vertex:v});
    if(r.aiMove&&r.aiMove.toLowerCase()!=='pass'){
      place(r.aiMove,human==='B'?'W':'B');
      msg('你下 '+v+'；AI '+r.aiMove);
    } else {
      lastMove=null; moves++; consecutivePasses++; draw(); updateLabels();
      msg('你下 '+v+'；AI 選擇虛手（Pass）');
    }
  }catch(e){
    restoreSnapshot();
    msg('無法落子：'+e.message);
  }finally{
    lock(false);
  }
}

async function undoMove() {
  if (busy) return;
  if (history.length === 0) {
    msg('目前沒有可以悔棋的步數。');
    return;
  }
  lock(true);
  try {
    await api('undo');
    restoreSnapshot();
    msg('已悔棋，請重新落子。');
  } catch (e) {
    msg('悔棋失敗：' + e.message);
  } finally {
    lock(false);
  }
}

// 點擊座標換算（配合新的邊距 pad 調整）
canvas.addEventListener('click',e=>{
  let rect=canvas.getBoundingClientRect();
  let cssW = canvas.width/(window.devicePixelRatio||1);
  let pad = cssW/(size+1.6);
  let step = (cssW-2*pad)/(size-1);
  let x=Math.round((e.clientX-rect.left-pad)/step);
  let y=Math.round((e.clientY-rect.top-pad)/step);
  if(x>=0&&y>=0&&x<size&&y<size)play(x,y);
});

$('new').onclick=newGame;
$('undo').onclick=undoMove;
if($('score')) $('score').onclick=calculateScore;

$('pass').onclick=async()=>{
  saveSnapshot();
  lock(true);
  try{
    let r=await api('pass');
    lastMove=null;
    moves++;
    consecutivePasses++;
    if(r.aiMove&&r.aiMove.toLowerCase()!=='pass'){
      place(r.aiMove,human==='B'?'W':'B');
      msg('你已虛手；AI '+r.aiMove);
    } else {
      moves++; consecutivePasses++; draw(); updateLabels();
      msg('雙方皆虛手，正在自動進行終局數子...');
      lock(false);
      await calculateScore(); // 雙方連續虛手自動結算勝負
      return;
    }
  }catch(e){
    restoreSnapshot();
    msg(e.message);
  }finally{
    lock(false);
  }
};

window.addEventListener('resize',draw);blank();fetch('/api/health').then(r=>r.json()).then(()=>{ $('status').textContent='KataGo 待命';msg('請設定棋盤與執棋方，按「開始新棋局」。')}).catch(()=>{$('status').textContent='尚未連線';msg('無法連接後端，請確認 C++ 伺服器已啟動。')});
