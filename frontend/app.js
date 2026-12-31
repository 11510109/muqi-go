const canvas=document.getElementById('board'),ctx=canvas.getContext('2d');
const $=id=>document.getElementById(id);
let size=19,grid=[],human='B',busy=false,moves=0;

function blank(){grid=Array.from({length:size},()=>Array(size).fill('.'));moves=0;draw();updateLabels()}
function coordName(x,y){let letters='ABCDEFGHJKLMNOPQRST';return letters[x]+(size-y)}
function parseVertex(v){if(!v||v.toLowerCase()==='pass')return null;let letters='ABCDEFGHJKLMNOPQRST',x=letters.indexOf(v[0].toUpperCase()),y=size-parseInt(v.slice(1),10);return x>=0&&y>=0&&x<size&&y<size?{x,y}:null}

// 新增：檢查並提掉無氣的對手死子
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

    // 氣數為 0，將這整塊死子從棋盤上拿掉
    if (liberties === 0) {
      for (const [gx, gy] of group) {
        grid[gy][gx] = '.';
      }
    }
  }
}

function draw(){let dpr=window.devicePixelRatio||1,css= Math.min(760,Math.max(300,canvas.parentElement.clientWidth));canvas.width=css*dpr;canvas.height=css*dpr;canvas.style.width=css+'px';canvas.style.height=css+'px';ctx.setTransform(dpr,0,0,dpr,0,0);let w=css,pad=w/(size+1),step=(w-2*pad)/(size-1);ctx.clearRect(0,0,w,w);ctx.fillStyle='#c99551';ctx.fillRect(0,0,w,w);ctx.strokeStyle='#50351d';ctx.lineWidth=Math.max(1,w/650);for(let i=0;i<size;i++){let p=pad+i*step;ctx.beginPath();ctx.moveTo(pad,p);ctx.lineTo(w-pad,p);ctx.stroke();ctx.beginPath();ctx.moveTo(p,pad);ctx.lineTo(p,w-pad);ctx.stroke()}let stars=size===19?[3,9,15]:size===13?[3,6,9]:[2,4,6];ctx.fillStyle='#50351d';for(let x of stars)for(let y of stars){ctx.beginPath();ctx.arc(pad+x*step,pad+y*step,Math.max(2,w/180),0,Math.PI*2);ctx.fill()}for(let y=0;y<size;y++)for(let x=0;x<size;x++){let c=grid[y][x];if(c==='.')continue;let px=pad+x*step,py=pad+y*step,r=step*.44;let g=ctx.createRadialGradient(px-r*.35,py-r*.4,r*.08,px,py,r);if(c==='B'){g.addColorStop(0,'#666');g.addColorStop(.45,'#171717');g.addColorStop(1,'#030303')}else{g.addColorStop(0,'#fff');g.addColorStop(.7,'#eee');g.addColorStop(1,'#aaa')}ctx.fillStyle=g;ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);ctx.fill();ctx.strokeStyle=c==='B'?'#090909':'#777';ctx.lineWidth=1;ctx.stroke()}}
function updateLabels(){ $('count').textContent=moves+' 手';$('turn').textContent=human==='B'?'你執黑棋':'你執白棋'}
function msg(s){$('message').textContent=s}
async function api(path,data={}){let r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});let j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'伺服器錯誤');return j}

// 修改：落子後自動呼叫 captureDeadStones 提子
function place(v,color){
  let p=parseVertex(v);
  if(p){
    grid[p.y][p.x]=color;
    captureDeadStones(p.x, p.y, color);
  }
  moves++;
  draw();
  updateLabels();
}

function lock(v){busy=v;['new','undo','pass','size','side','strength','komi'].forEach(id=>$(id).disabled=v)}
async function newGame(){lock(true);try{size=+$('size').value;human=$('side').value;blank();let r=await api('new',{size,human,strength:$('strength').value,komi:+$('komi').value});if(r.aiMove&&r.aiMove.toLowerCase()!=='pass')place(r.aiMove,human==='B'?'W':'B');msg('新棋局開始。輪到你落子。');$('status').textContent='KataGo 已連線'}catch(e){msg(e.message);$('status').textContent='引擎錯誤'}finally{lock(false)}}
async function play(x,y){if(busy||grid[y][x]!=='.')return;let v=coordName(x,y);lock(true);try{let r=await api('move',{vertex:v});place(v,human);if(r.aiMove&&r.aiMove.toLowerCase()!=='pass')place(r.aiMove,human==='B'?'W':'B');msg('你下 '+v+'；AI '+r.aiMove); }catch(e){msg(e.message)}finally{lock(false)}}
canvas.addEventListener('click',e=>{let rect=canvas.getBoundingClientRect(),pad=canvas.width/(window.devicePixelRatio||1)/(size+1),step=(canvas.width/(window.devicePixelRatio||1)-2*pad)/(size-1),x=Math.round((e.clientX-rect.left-pad)/step),y=Math.round((e.clientY-rect.top-pad)/step);if(x>=0&&y>=0&&x<size&&y<size)play(x,y)});
$('new').onclick=newGame;$('undo').onclick=newGame;$('pass').onclick=async()=>{lock(true);try{let r=await api('pass');moves++;if(r.aiMove&&r.aiMove.toLowerCase()!=='pass')place(r.aiMove,human==='B'?'W':'B');else moves++;draw();updateLabels();msg('你已虛手；AI '+r.aiMove)}catch(e){msg(e.message)}finally{lock(false)}};
window.addEventListener('resize',draw);blank();fetch('/api/health').then(r=>r.json()).then(()=>{ $('status').textContent='KataGo 待命';msg('請設定棋盤與執棋方，按「開始新棋局」。')}).catch(()=>{$('status').textContent='尚未連線';msg('無法連接後端，請確認 C++ 伺服器已啟動。')});
