/* 极简二维码生成器（字节模式，纠错等级 M，版本 1–10），无依赖、离线可用。
   用法：const m = rbQR("https://..."); m.size; m.get(x,y) → true 为黑块 */
function rbQR(text){
  const data = Array.from(new TextEncoder().encode(text));
  // [每块纠错码字数, 块数1, 每块数据码字数1, 块数2, 每块数据码字数2]，纠错等级 M
  const T = [null,[10,1,16,0,0],[16,1,28,0,0],[26,1,44,0,0],[18,2,32,0,0],[24,2,43,0,0],
    [16,4,27,0,0],[18,4,31,0,0],[22,2,38,2,39],[22,3,36,2,37],[26,4,43,1,44]];
  let ver = 0;
  for(let v=1; v<=10; v++){
    const t=T[v], cap=t[1]*t[2]+t[3]*t[4], need = 4 + (v<10?8:16) + data.length*8;
    if(need <= cap*8){ ver=v; break; }
  }
  if(!ver) throw new Error("text too long");
  const t = T[ver], dataCap = t[1]*t[2]+t[3]*t[4];
  // ---- 位流
  const bits = [];
  const put = function(val, len){ for(let i=len-1;i>=0;i--) bits.push((val>>>i)&1); };
  put(4,4); put(data.length, ver<10?8:16); data.forEach(function(b){ put(b,8); });
  put(0, Math.min(4, dataCap*8-bits.length));
  while(bits.length%8) bits.push(0);
  const cw = [];
  for(let i=0;i<bits.length;i+=8){ let b=0; for(let j=0;j<8;j++) b=(b<<1)|bits[i+j]; cw.push(b); }
  for(let p=0; cw.length<dataCap; p++) cw.push(p%2?0x11:0xEC);
  // ---- Reed-Solomon（GF(256)，本原多项式 0x11D）
  const EXP=new Array(512), LOG=new Array(256);
  for(let i=0,x=1;i<255;i++){ EXP[i]=x; LOG[x]=i; x<<=1; if(x&256) x^=0x11D; }
  for(let i=255;i<512;i++) EXP[i]=EXP[i-255];
  const mul=function(a,b){ return (a&&b)? EXP[LOG[a]+LOG[b]] : 0; };
  const ecLen=t[0];
  let gen=[1];
  for(let i=0;i<ecLen;i++){
    const g=new Array(gen.length+1).fill(0);
    for(let j=0;j<gen.length;j++){ g[j]^=gen[j]; g[j+1]^=mul(gen[j], EXP[i]); }
    gen=g;
  }
  const rs=function(block){
    const r=new Array(ecLen).fill(0);
    block.forEach(function(b){
      const f=b^r[0]; r.shift(); r.push(0);
      for(let j=0;j<ecLen;j++) r[j]^=mul(gen[j+1], f);
    });
    return r;
  };
  const blocks=[], ecs=[]; let off=0;
  [[t[1],t[2]],[t[3],t[4]]].forEach(function(g){
    for(let i=0;i<g[0];i++){ const b=cw.slice(off,off+g[1]); off+=g[1]; blocks.push(b); ecs.push(rs(b)); }
  });
  const fin=[];
  const maxD=Math.max(t[2],t[4]);
  for(let i=0;i<maxD;i++) blocks.forEach(function(b){ if(i<b.length) fin.push(b[i]); });
  for(let i=0;i<ecLen;i++) ecs.forEach(function(e){ fin.push(e[i]); });
  // ---- 矩阵
  const N=ver*4+17;
  const M=[], F=[];
  for(let i=0;i<N;i++){ M.push(new Array(N).fill(false)); F.push(new Array(N).fill(false)); }
  const set=function(x,y,v){ M[y][x]=v; F[y][x]=true; };
  const finder=function(cx,cy){
    for(let dy=-4;dy<=4;dy++) for(let dx=-4;dx<=4;dx++){
      const x=cx+dx, y=cy+dy; if(x<0||y<0||x>=N||y>=N) continue;
      const d=Math.max(Math.abs(dx),Math.abs(dy));
      set(x,y, d!==2 && d!==4);
    }
  };
  finder(3,3); finder(N-4,3); finder(3,N-4);
  if(ver>=2){
    const na=Math.floor(ver/7)+2, step=Math.ceil((ver*4+4)/(na*2-2))*2;
    const pos=[6];
    for(let p=N-7; pos.length<na; p-=step) pos.splice(1,0,p);
    for(let i=0;i<na;i++) for(let j=0;j<na;j++){
      if((i===0&&j===0)||(i===0&&j===na-1)||(i===na-1&&j===0)) continue;
      for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) set(pos[i]+dx,pos[j]+dy, Math.max(Math.abs(dx),Math.abs(dy))!==1);
    }
  }
  for(let i=0;i<N;i++){ if(!F[6][i]) set(i,6,i%2===0); if(!F[i][6]) set(6,i,i%2===0); }
  // 预留格式区、版本区
  for(let i=0;i<9;i++){ if(!F[8][i]) set(i,8,false); if(!F[i][8]) set(8,i,false); }
  for(let i=0;i<8;i++){ set(N-1-i,8,false); set(8,N-1-i,false); }
  set(8,N-8,true); // 暗块
  if(ver>=7){
    let rem=ver; for(let i=0;i<12;i++) rem=(rem<<1)^((rem>>>11)*0x1F25);
    const vb=(ver<<12)|rem;
    for(let i=0;i<18;i++){ const b=((vb>>>i)&1)===1, a=N-11+i%3, c=Math.floor(i/3); set(a,c,b); set(c,a,b); }
  }
  // 放数据
  const allBits=[]; fin.forEach(function(b){ for(let i=7;i>=0;i--) allBits.push((b>>>i)&1); });
  let k=0;
  for(let right=N-1; right>=1; right-=2){
    if(right===6) right=5;
    for(let vert=0; vert<N; vert++){
      for(let j=0;j<2;j++){
        const x=right-j, up=((right+1)&2)===0, y= up? N-1-vert : vert;
        if(!F[y][x]){ M[y][x] = k<allBits.length ? allBits[k]===1 : false; k++; }
      }
    }
  }
  const MASKS=[function(x,y){return (x+y)%2===0;},function(x,y){return y%2===0;},function(x,y){return x%3===0;},
    function(x,y){return (x+y)%3===0;},function(x,y){return (Math.floor(x/3)+Math.floor(y/2))%2===0;},
    function(x,y){return x*y%2+x*y%3===0;},function(x,y){return (x*y%2+x*y%3)%2===0;},
    function(x,y){return ((x+y)%2+x*y%3)%2===0;}];
  const drawFormat=function(G,mask){
    const d=(0<<3)|mask; // M 级 = 00
    let rem=d; for(let i=0;i<10;i++) rem=(rem<<1)^((rem>>>9)*0x537);
    const b=((d<<10)|rem)^0x5412;
    const bit=function(i){ return ((b>>>i)&1)===1; };
    for(let i=0;i<=5;i++) G[i][8]=bit(i);
    G[7][8]=bit(6); G[8][8]=bit(7); G[8][7]=bit(8);
    for(let i=9;i<15;i++) G[8][14-i]=bit(i);
    for(let i=0;i<8;i++) G[8][N-1-i]=bit(i);
    for(let i=8;i<15;i++) G[N-15+i][8]=bit(i);
    G[N-8][8]=true;
  };
  const penalty=function(G){
    let p=0;
    for(let pass=0;pass<2;pass++) for(let i=0;i<N;i++){
      let run=1;
      for(let j=1;j<=N;j++){
        const a = j<N ? (pass? G[j][i]:G[i][j]) : null, b = pass? G[j-1][i]:G[i][j-1];
        if(a===b) run++; else { if(run>=5) p+=run-2; run=1; }
      }
    }
    for(let y=0;y<N-1;y++) for(let x=0;x<N-1;x++){ const c=G[y][x]; if(c===G[y][x+1]&&c===G[y+1][x]&&c===G[y+1][x+1]) p+=3; }
    let dark=0; G.forEach(function(r){ r.forEach(function(c){ if(c) dark++; }); });
    p += Math.floor(Math.abs(dark*20-N*N*10)/(N*N))*10;
    return p;
  };
  let best=null, bestP=Infinity;
  for(let m=0;m<8;m++){
    const G=M.map(function(r){ return r.slice(); });
    for(let y=0;y<N;y++) for(let x=0;x<N;x++) if(!F[y][x] && MASKS[m](x,y)) G[y][x]=!G[y][x];
    drawFormat(G,m);
    const p=penalty(G);
    if(p<bestP){ bestP=p; best=G; }
  }
  return {size:N, get:function(x,y){ return best[y][x]; }};
}
