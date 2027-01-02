// Track bits in rt.other always mean "use the other release". The controls
// present absolute instrument names regardless of the starting URL.
export function modelControls(session,select,retry){
  const {rt,comparison,score,screen}=session;
  const nav=document.querySelector('.take-nav');
  const description=nav.querySelector('.take-description');
  const presets=[nav.querySelector('[data-original]'),nav.querySelector('[data-comparison]')];
  const rows=[];
  let waiting=true,unavailable=false,requested;
  description.setAttribute('role','status');
  description.textContent='Loading alternate instruments…';
  function choose(bits){
    const other=comparison?bits^rt.available:bits;
    if(rt.other!==other)select(other);
    update();
  }
  presets.forEach((link,i)=>{
    link.onclick=e=>{
      if(unavailable||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      e.preventDefault();
      if(waiting){
        requested=i;
        description.textContent='Preparing '+link.textContent+'…';
        return;
      }
      choose(i?rt.available:0);
    };
  });
  function update(){
    const bits=comparison?rt.other^rt.available:rt.other;
    const total=rows.length;
    let count=0;
    for(const {i,button,label} of rows){
      const bit=1<<i;
      const alt=!!(bits&bit);
      if(alt)count++;
      if(button.getAttribute('aria-pressed')===String(alt))continue;
      const {patch,name}=(rt.other&bit?session.peerScore:score).tracks[i];
      button.setAttribute('aria-pressed',alt);
      button.title='Switch '+name+' to '+(alt?'Original':'Blood Sound');
      button.lastElementChild.textContent=alt?'Blood Sound':'Original';
      label.title='View '+name+' source · '+patch;
      screen.peaks(i,(rt.other&bit?session.peerPeaks:session.peaks)[i]);
    }
    presets.forEach((link,i)=>{
      const active=i?count===total:!count;
      if(active)link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    });
    description.textContent=count&&count<total?count+' of '+total+' on Blood Sound':'Switch individual instruments below.';
    const suffix=count===total?' · Blood Sound':'';
    document.getElementById('credit').textContent=score.credit.replace(/ · Blood Sound$/,'')+suffix;
    if(document.body.dataset.page==='studio')document.title=score.title+suffix+' · Bloodtracks';
  }
  return {
    ready(){
      if(!waiting)return;
      waiting=unavailable=false;
      if(rows.length){
        for(const {button} of rows)button.disabled=false;
        update();
        return;
      }
      const tracks=document.querySelectorAll('#channels .track');
      score.tracks.forEach(({name},i)=>{
        if(!(rt.available&(1<<i)))return;
        const row=tracks[i],button=document.createElement('button');
        button.className='model';
        button.setAttribute('aria-label','Blood Sound for '+name);
        button.innerHTML='<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M2 5h12l-3-3M14 11H2l3 3"/></svg><span></span>';
        button.onclick=()=>choose((comparison?rt.available:0)^rt.other^(1<<i));
        row.classList.add('has-model');
        row.querySelector('.label').after(button);
        rows.push({i,button,label:row.querySelector('.label')});
      });
      if(requested!==undefined)choose(requested?rt.available:0);
      else update();
    },
    failed(){
      const button=document.createElement('button');
      button.textContent='Retry instruments';
      waiting=unavailable=true;
      requested=undefined;
      for(const {button} of rows)button.disabled=true;
      button.onclick=()=>{unavailable=false;description.textContent='Loading alternate instruments…';retry()};
      description.replaceChildren(button);
    }
  };
}
