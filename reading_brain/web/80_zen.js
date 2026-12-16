/* ---------- zen (静心模式) ---------- */
let zenAnimOn = store.get("rb_zenanim", true);
let zenRAF = 0, zenT0 = 0, zenPts = null, zenW = 0, zenH = 0, zenCtx = null;

const ZEN_SUBS = [
  "把喧嚣关在门外，这里只有你和 " + ENTRIES.length.toLocaleString() + " 句划过的话。",
  "不必检索什么，发一会儿呆也很好。",
  "书不会催你，它们只是在等你。",
  "你划下的每一句，都是某个时刻的你自己。",
  "让 " + REAL_BOOKS + " 本书替你安静地亮着灯。",
  "读过的书不会白读，它们正在下面聚成星球。"
];
function zenGreeting(){
  const h = new Date().getHours();
  if(h >= 5 && h < 8) return "早安。";
  if(h < 11) return "上午好。";
  if(h < 14) return "午安。";
  if(h < 18) return "下午好。";
  if(h < 23) return "晚上好。";
  return "夜深了。";
}
function zenPickQuote(){
  const el = document.getElementById("zenQuote");
  for(let tries = 0; tries < 40; tries++){
    const e = ENTRIES[Math.floor(Math.random()*ENTRIES.length)];
    if(e.text.length >= 12 && e.text.length <= 80){
      el.innerHTML = "「"+escapeHtml(e.text)+"」<br><b>——《"+escapeHtml(BOOKS[e.b].t)+"》"+(BOOKS[e.b].a? "　"+escapeHtml(BOOKS[e.b].a) : "")+"</b>";
      return;
    }
  }
  el.textContent = "";
}
function zenBuild(){
  const idx = [];
  GRAPH.nodes.forEach(function(nd,i){ if(nd.n>0) idx.push(i); });
  const N = idx.length || 1;
  const golden = Math.PI*(3-Math.sqrt(5));
  return idx.map(function(gi,k){
    const y = 1 - 2*(k+0.5)/N;
    const r = Math.sqrt(Math.max(0,1-y*y));
    const th = golden*k;
    const sa = Math.random()*Math.PI*2, sr = 1.9+Math.random()*1.3;
    return {gi:gi,
      sx:Math.cos(sa)*sr, sy:(Math.random()*2-1)*1.6, sz:Math.sin(sa)*sr,
      tx:Math.cos(th)*r, ty:y, tz:Math.sin(th)*r,
      delay:(k/N)*2.2 + Math.random()*0.3};
  });
}
function zenResize(){
  const cv = document.getElementById("zenCanvas");
  if(!cv) return;
  const dpr = window.devicePixelRatio || 1;
  zenW = window.innerWidth; zenH = window.innerHeight;
  cv.width = zenW*dpr; cv.height = zenH*dpr;
  cv.style.width = zenW+"px"; cv.style.height = zenH+"px";
  zenCtx = cv.getContext("2d");
  zenCtx.setTransform(dpr,0,0,dpr,0,0);
}
function easeC(t){ return t<0.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2; }
function zenFrame(now){
  zenRAF = 0;
  if(!document.documentElement.classList.contains("zen") || !zenAnimOn) return;
  const ctx = zenCtx; if(!ctx) return;
  const t = (now - zenT0)/1000;
  ctx.clearRect(0,0,zenW,zenH);
  const dark = document.documentElement.getAttribute("data-theme")==="dark";
  const nodeRGB = dark? "228,226,219" : "40,56,66";
  const accRGB = dark? "226,98,79" : "194,59,46";
  const cx = zenW/2, cy = zenH*0.68;
  const R = Math.min(zenW,zenH)*0.23;
  const rot = t*0.14;
  const cosA = Math.cos(rot), sinA = Math.sin(rot);
  const proj = [];
  for(let k=0;k<zenPts.length;k++){
    const p = zenPts[k];
    const pr = easeC(Math.max(0, Math.min(1, (t-p.delay)/2.6)));
    const x = p.sx+(p.tx-p.sx)*pr, y = p.sy+(p.ty-p.sy)*pr, z = p.sz+(p.tz-p.sz)*pr;
    const X = x*cosA + z*sinA, Z = -x*sinA + z*cosA;
    const sx = cx + X*R, sy = cy + y*R*0.94;
    proj[k] = {x:sx, y:sy, z:Z, pr:pr};
  }
  ctx.lineWidth = 0.7;
  for(let e=0;e<GRAPH.edges.length;e+=2){
    const a = zenIdxMap[GRAPH.edges[e][0]], b = zenIdxMap[GRAPH.edges[e][1]];
    if(a===undefined || b===undefined) continue;
    const pa = proj[a], pb = proj[b];
    if(pa.pr<0.95 || pb.pr<0.95 || pa.z<0.05 || pb.z<0.05) continue;
    ctx.strokeStyle = "rgba("+nodeRGB+","+(0.05+(Math.min(pa.z,pb.z))*0.05)+")";
    ctx.beginPath(); ctx.moveTo(pa.x,pa.y); ctx.lineTo(pb.x,pb.y); ctx.stroke();
  }
  for(let k=0;k<proj.length;k++){
    const q = proj[k];
    const depth = (q.z+1)/2;
    const rr = 1.3 + depth*1.7 + (1-q.pr)*0.6;
    const al = 0.18 + depth*0.5;
    ctx.fillStyle = (k%29===0)? "rgba("+accRGB+","+(al*0.95)+")" : "rgba("+nodeRGB+","+al+")";
    ctx.beginPath(); ctx.arc(q.x,q.y,rr,0,Math.PI*2); ctx.fill();
  }
  zenRAF = requestAnimationFrame(zenFrame);
}
let zenIdxMap = {};
function zenStartAnim(){
  if(zenRAF) return;
  if(!zenPts){
    zenPts = zenBuild();
    zenIdxMap = {};
    zenPts.forEach(function(p,k){ zenIdxMap[p.gi] = k; });
  }
  zenResize();
  zenT0 = performance.now();
  zenRAF = requestAnimationFrame(zenFrame);
}
function zenStopAnim(){
  if(zenRAF){ cancelAnimationFrame(zenRAF); zenRAF = 0; }
  if(zenCtx) zenCtx.clearRect(0,0,zenW,zenH);
}
function zenAnimBtnSync(){
  const b = document.getElementById("zenAnimBtn");
  if(b) b.textContent = zenAnimOn? "星球动画：开" : "星球动画：关";
  const c = document.getElementById("zenAnimChk");
  if(c) c.checked = !!zenAnimOn;
}
function zenSetAnim(v){
  zenAnimOn = !!v;
  store.set("rb_zenanim", zenAnimOn);
  zenAnimBtnSync();
  if(document.documentElement.classList.contains("zen")){
    if(zenAnimOn){ zenPts = null; zenStartAnim(); } else zenStopAnim();
  }
}
function zenEnter(){
  document.documentElement.classList.add("zen");
  const z = document.getElementById("zen");
  z.classList.toggle("nobg", !store.get("rb_bg",""));
  document.getElementById("zenGreet").textContent = zenGreeting();
  document.getElementById("zenSub").textContent = ZEN_SUBS[Math.floor(Math.random()*ZEN_SUBS.length)];
  zenPickQuote();
  zenAnimBtnSync();
  zenPts = null;
  if(zenAnimOn) zenStartAnim();
  const q = document.getElementById("zenQ");
  q.value = "";
  setTimeout(function(){ q.focus(); }, 60);
}
function zenExit(){
  document.documentElement.classList.remove("zen");
  zenStopAnim();
}
document.getElementById("zenBtn").addEventListener("click", zenEnter);
document.getElementById("zenExitBtn").addEventListener("click", zenExit);
document.getElementById("zenAnimBtn").addEventListener("click", function(){ zenSetAnim(!zenAnimOn); });
document.getElementById("zenAnimChk").addEventListener("change", function(){ zenSetAnim(this.checked); });
document.getElementById("zenQuote").addEventListener("click", zenPickQuote);
document.getElementById("zenQ").addEventListener("keydown", function(ev){
  if(ev.isComposing || ev.keyCode === 229) return;
  if(ev.key === "Enter" && this.value.trim()){
    const q = this.value.trim();
    zenExit();
    doSearch(q);
  }
});
window.addEventListener("resize", function(){
  if(document.documentElement.classList.contains("zen") && zenAnimOn) zenResize();
});
zenAnimBtnSync();
