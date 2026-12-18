
/* 书房 · navigation, reading preferences and focus mode */
const StudyRoom=(()=>{
  const get=id=>document.getElementById(id),html=document.documentElement;
  const paths={
    home:'M3 4h14v13H3zM6 2v4m8-4v4M3 8h14M7 12h3',
    search:'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0zm-1 5 5 5',
    books:'M3 3v14M6 3v14M9 5v12m3-13 3-1 3 13-3 1z',
    history:'M3 8a7 7 0 1 1 1 6M1 4l1 5 5-1m3-2v5l3 1',
    favs:'M5 3h10v14l-5-3-5 3z',
    annos:'M3 17l1-5L14 2l4 4L8 16zM12 4l4 4M3 17h14',
    tags:'M3 3h7l8 8-7 7-8-8zM7 6a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
    spaces:'M7 2h6v4H7zM2 14h6v4H2zm10 0h6v4h-6zM10 6v4M5 14v-4h10v4',
    notes:'M3 3h14v14H3zM7 3v14m3-10h4m-4 4h3',
    myq:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0zM7.5 7a2.5 2.5 0 0 1 5 0c0 2.2-2.5 2-2.5 4.5M10 14v.3',
    topics:'M2 6l8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4',
    graph:'M9 4a2 2 0 1 1 4 0 2 2 0 1 1-4 0zM2 14a2 2 0 1 1 4 0 2 2 0 1 1-4 0zm12 1a2 2 0 1 1 4 0 2 2 0 1 1-4 0zM5 12l5-6m2 0 3 7M6 14l8 1',
    insights:'M3 17h14M4 14v-4m4 4V6m4 8V3m4 11V8',
    ai:'M4 3h12v14H4zM7 7h6m-6 3h6m-6 3h3',
    echo:'M8.5 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0M6.4 6.4a5 5 0 0 0 0 7.2m7.2-7.2a5 5 0 0 1 0 7.2M4 4a8.5 8.5 0 0 0 0 12M16 4a8.5 8.5 0 0 1 0 12'
  };
  const groups=[['home','search','echo','history'],['books','favs','annos','tags'],['spaces','notes','myq','topics'],['graph','insights','ai']];
  const nav=get('nav'),buttons=new Map([...nav.querySelectorAll('button')].map(b=>[b.dataset.tab,b]));
  nav.replaceChildren();
  groups.forEach((g,i)=>{
    if(i)nav.append(document.createElement('hr'));
    g.forEach(k=>{
      const b=buttons.get(k),label=b.firstChild.textContent.trim();
      b.title=label;b.setAttribute('aria-label',label);
      b.firstChild.replaceWith(Object.assign(document.createElement('span'),{className:'navLabel',textContent:label}));
      b.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>');
      nav.append(b);
    });
  });
  const compact=()=>html.classList.toggle('rail',!!store.get('rz_rail',false));
  compact();
  get('menuBtn').onclick=()=>{
    if(innerWidth>860){
      closeSide();store.set('rz_rail',!html.classList.contains('rail'));compact();
      window.dispatchEvent(new Event('resize'));
    }
  };
  get('menuBtn').title='展开或收起导航';
  get('menuBtn').insertAdjacentHTML('afterend','<span id="rzPath"></span>');
  get('q').placeholder='检索书摘与批注';
  const prefs=[['size','字号',15,24,18,'px'],['width','每行字数',26,42,35,'em'],['leading','行高',1.5,2.2,1.85,'']];
  const pref=document.createElement('div');pref.className='sec';
  pref.innerHTML='<h5>正文排版</h5>'+prefs.map(([key,label,min,max,def])=>'<label class="rz-pref">'+label+'<input type="range" id="rz-'+key+'" min="'+min+'" max="'+max+'" step="'+(def<3 ? 0.05 : 1)+'"><output></output></label>').join('');
  get('setPanel').prepend(pref);
  prefs.forEach(([k,label,min,max,v,unit])=>{
    const el=get('rz-'+k);el.value=store.get('rz_'+k,v);
    function apply(){
      html.style.setProperty('--reading-'+k,el.value+unit);
      if(k==='width')html.style.setProperty('--rz-chars',el.value);
      el.nextElementSibling.textContent=el.value;
    }
    apply();el.oninput=()=>{apply();store.set('rz_'+k,Number(el.value));};
  });
  const focus=document.createElement('button');
  focus.className='iconbtn';focus.id='rzFocus';focus.title='专注模式 · Esc 返回';focus.setAttribute('aria-label',focus.title);
  focus.innerHTML='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/></svg>';
  get('themeBtn').after(focus);
  function focusMode(on){
    html.classList.toggle('rz-focus',on);focus.setAttribute('aria-pressed',String(on));
    window.dispatchEvent(new Event('resize'));
  }
  focus.onclick=()=>focusMode(!html.classList.contains('rz-focus'));
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&html.classList.contains('rz-focus')&&!e.defaultPrevented)focusMode(false);
  });
  function routeTo(name){
    html.dataset.section=name;
    if(html.classList.contains('rz-focus'))focusMode(false);
    const label=buttons.get(curTab)?.title||'日知';
    get('rzPath').textContent=name==='book'?'书库　/　书摘':label;
    for(const b of buttons.values()){
      if(b.dataset.tab===curTab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
    }
  }
  return {routeTo};
})();

