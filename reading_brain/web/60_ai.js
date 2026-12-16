/* ---------- AI 分析面板 ---------- */
const AI_MODEL = "claude-sonnet-5-5";   // 想换模型改这里（见 https://docs.claude.com 的模型列表）
function renderAI(){
  const key = store.get("rb_apikey","");
  view.innerHTML = '<div class="ph"><h1>AI 分析</h1><p>用你自己的 Claude API Key，对某个主题下的划线做观点归纳。结果可以存为专题。</p></div>' +
    '<div class="aipanel">' +
      '<div class="ahead"><b>用你自己的 Claude API Key 做实时分析</b></div>' +
      '<div style="font-size:12.5px;color:var(--muted);line-height:1.8">输入一个主题词，先在本地检索出相关的划线（最多 120 条），再发给 Claude 归纳成几种倾向、估算比例、配上反方书单。Key 只保存在这台电脑的浏览器里；点「分析」时，浏览器直接把这些划线发给 Anthropic 的接口，不经过其他服务器。费用记在你自己的 API 账户上，一次分析通常只要几美分。</div>' +
      '<div class="aikeyrow">' +
        '<input id="aiKey" type="password" placeholder="sk-ant-..." value="'+escapeHtml(key)+'">' +
        '<button class="minibtn" id="aiSaveKey">保存</button>' +
      '</div>' +
      '<div class="searchrow" style="margin-top:12px">' +
        '<input id="aiQ" type="search" placeholder="输入主题词，如：爱情、孤独、金钱观…">' +
        '<button class="btn" id="aiGo">分析</button>' +
      '</div>' +
      '<div class="aistatus" id="aiStatus"></div>' +
      '<div class="airesult" id="aiResult"></div>' +
    '</div>';
  document.getElementById("aiSaveKey").addEventListener("click", function(){
    store.set("rb_apikey", document.getElementById("aiKey").value.trim());
    toast("Key 已保存到本地浏览器");
  });
  document.getElementById("aiGo").addEventListener("click", runAIAnalysis);
  document.getElementById("aiQ").addEventListener("keydown", function(ev){
    if(ev.key==="Enter") runAIAnalysis();
  });
}

async function runAIAnalysis(){
  const key = document.getElementById("aiKey").value.trim();
  const q = document.getElementById("aiQ").value.trim();
  const statusEl = document.getElementById("aiStatus");
  const resultEl = document.getElementById("aiResult");
  if(!key){ statusEl.textContent = "请先填写并保存你的 API Key。"; statusEl.className="aistatus err"; return; }
  if(!q){ statusEl.textContent = "请输入一个主题词。"; statusEl.className="aistatus err"; return; }
  store.set("rb_apikey", key);

  const res = runSearch(q);
  const picked = res.results.slice(0, 120);
  if(!picked.length){
    statusEl.textContent = "本地检索没找到跟「"+q+"」相关的划线，换个词试试。"; statusEl.className="aistatus err"; return;
  }
  const material = picked.map(function(r){
    const b = BOOKS[r.e.b];
    return "《"+b.t+"》"+(b.a?"("+b.a+")":"")+"："+r.e.text;
  }).join("\n");

  statusEl.innerHTML = '<span class="spin"></span>正在请求 Claude 分析 '+picked.length+' 条相关划线…';
  statusEl.className = "aistatus";
  resultEl.innerHTML = "";

  const prompt = "以下是我在" + picked.length + "条读书划线里，围绕主题「"+q+"」检索到的原文摘录（格式：《书名》(作者)：原文）。" +
    "请你：1) 把这些划线体现出的观点归纳成3到5种有代表性的倾向/立场，每种给一个简短标签和一段2-3句的概括；" +
    "2) 给每种倾向估算一个大致占比（百分比，加总约100%，不必精确，合理估算即可）；" +
    "3) 每种倾向下引用1-2条原文摘录作为例证（严格使用材料里出现过的原文，标注书名作者）；" +
    "4) 针对每种倾向，从你自己的知识库里推荐1本真实存在的书或1位思想家作为反方/补充视角，简述其对立或补充的论点（明确这是你的知识，不是这批材料里的内容）。" +
    "请只输出JSON，不要任何其他文字，格式为：" +
    '{"stances":[{"label":"倾向标签","pct":40,"summary":"概括","quotes":[{"text":"原文","book":"书名","author":"作者"}],"counter":{"book":"书名","author":"作者","desc":"论点简述"}}]}' +
    "\n\n原文材料：\n" + material;

  try{
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: 4000,
        messages: [{role:"user", content: prompt}]
      })
    });
    const data = await resp.json();
    if(!resp.ok){
      statusEl.textContent = "请求失败："+(data.error && data.error.message ? data.error.message : resp.status);
      statusEl.className = "aistatus err";
      return;
    }
    let text = (data.content && data.content[0] && data.content[0].text) || "";
    text = text.trim().replace(/^```json\s*/,"").replace(/^```\s*/,"").replace(/```\s*$/,"");
    let parsed;
    try{ parsed = JSON.parse(text); }
    catch(e){ statusEl.textContent = "分析完成，但返回格式解析失败，原文如下："; statusEl.className="aistatus err";
      resultEl.innerHTML = "<pre style=\"white-space:pre-wrap;font-size:13px\">"+escapeHtml(text)+"</pre>"; return; }

    statusEl.textContent = "完成 · 基于 "+picked.length+" 条本地划线 + Claude 实时分析";
    statusEl.className = "aistatus ok";
    let html = "";
    (parsed.stances||[]).forEach(function(s,si){
      const color = topicColor(si);
      html += '<div class="stance">' +
        '<div class="shead"><span class="sdot" style="background:'+color+'"></span><span class="stitle">'+escapeHtml(s.label||"")+'</span><span class="spct">约 '+(s.pct||"?")+'%</span></div>' +
        '<p class="sabs">'+escapeHtml(s.summary||"")+'</p>';
      (s.quotes||[]).forEach(function(q){
        html += '<p class="squote">「'+escapeHtml(q.text||"")+'」 <b>——'+escapeHtml(q.book||"")+(q.author?'·'+escapeHtml(q.author):'')+'</b></p>';
      });
      if(s.counter){
        html += '<div class="counterbox">' +
          '<div class="clabel"><span class="aitag">AI建议 · 非本地库</span>反方视角</div>' +
          '<p class="cbook"><b>'+escapeHtml(s.counter.book||"")+'</b>'+(s.counter.author?' — '+escapeHtml(s.counter.author):'')+'</p>' +
          '<p class="cdesc">'+escapeHtml(s.counter.desc||"")+'</p>' +
          '</div>';
      }
      html += '</div>';
    });
    const today = new Date();
    window.__aiTopic = {title:q, n:picked.length, stances:parsed.stances||[], source:"ai",
      created:today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-"+String(today.getDate()).padStart(2,"0")};
    html += '<div class="aisave"><button class="btn" data-act="topic-save-ai">存为专题</button><span>存进「专题」页，以后可以换成卡片、导图、大纲来看。</span></div>';
    resultEl.innerHTML = html;
  } catch(err){
    statusEl.textContent = "请求出错："+err.message+"（可能是网络问题，或者 Key 无效）";
    statusEl.className = "aistatus err";
  }
}
