// The small second instance owns canvas geometry independent of the render worker.
const $=id=>document.getElementById(id);
export const colors=['#ff354f','#ff797b','#ffaf68','#ffda95','#b79af9','#8ba9fa','#67c6d3','#96d3b1','#a5c278','#e4abdc','#e49f79','#80d8b8','#ffc25c'];
const icons={
  Tenor:'M4 4h4c2 0 3 1 3 3v9a2 2 0 0 0 4 0v-3l-2-3 8-2-1 4v4a7 7 0 0 1-14 0V7H3Zm4 5h1m-1 3h1m-1 3h1m6-2 5-1',
  CarHorn:'M2 10h6l6-5v14l-6-5H2ZM17 9q3 3 0 6m3-9q5 6 0 12',
  Motor:'M3 9h3l3-3h7v3h3v3h2V9h1v10h-3v-3h-2l-3 3H8l-3-4H3Zm0 3H1m0-3v6M10 3h6m-3 0v3',
  Lead:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8',
  Choir:'M2 17v-2a4 4 0 0 1 4-4m16 6v-2a4 4 0 0 0-4-4M6 9a2.5 2.5 0 1 1 .9-4.8M18 9a2.5 2.5 0 1 0-.9-4.8M9 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 21v-1a6 5 0 0 1 12 0v1',
  Brass:'M2 10h11l8-5v14l-8-5H6a2 2 0 1 1 0-4M2 8v4m6-5v3m4-3v3m-2 4v2a2 2 0 1 1-4 0v-2m10-5v6',
  Clav:'M2 5h20v14H2ZM7 13v6m5-6v6m5-6v6M6 5v8h2V5m8 0v8h2V5',
  Bass:'M16 4l4 4M9 14l9-11h3v3l-11 9M11 10c-2-2-4-1-4 1-1 2-5 1-5 5a6 6 0 0 0 6 6c4 0 3-4 5-5 2 0 3-2 1-4M6 16l2 2',
  Kick:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M5 18l-2 3m16-3 2 3M12 21v-6m-1-1a1 1 0 1 1 2 0 1 1 0 1 1-2 0',
  Snare:'M3 10h18v10H3ZM6 10l3 10 3-10 3 10 3-10M4 2l12 5M21 2 9 7',
  Hat:'M12 2v19M2 10l8-3h4l8 3ZM2 13h20M8 22l4-4 4 4',
  Default:'M3 10v4m4-9v14m5-12v10m5-13v16m4-10v4'
};
Object.assign(icons,{Piano:icons.Clav,DoubleBass:icons.Bass,Guitar:'M12 7l5-5 3 3-5 5c2 4-2 5-3 7s-2 5-6 4c-3-1-5-4-4-7s4-2 5-5c1-2 3-3 5-2Zm-3 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm-3 3 2 2m5-7 6-6',Speech:icons.Lead,Gang:icons.Choir,Stomp:icons.Kick,Slack:icons.Snare,Jingle:icons.Hat});
Object.assign(icons,{PhysicalTenor:icons.Tenor,brass_section:icons.Brass,upright_bass:icons.Bass,tenor_sax:icons.Tenor,kick:icons.Kick,snare:icons.Snare,hat_closed:icons.Hat,crash:icons.Hat});
function el(type,cls,text){
  const node=document.createElement(type);
  node.className=cls;
  node.textContent=text;
  return node;
}
function fit(canvas){
  const dpr=Math.min(3,devicePixelRatio);
  canvas.width=Math.round(canvas.clientWidth*dpr);
  canvas.height=Math.round(canvas.clientHeight*dpr);
  return canvas.getContext('2d');
}
export function display(x,score,monitor,openCode){
  const width=360, lines=54, size=width*lines, bins=4096, maxWidth=8192;
  const ptr=x.blood_alloc(size*4,16), src=x.blood_alloc(bins*4,16), dst=x.blood_alloc(maxWidth*4,16);
  const hero=$('ribbon'),ctx=hero.getContext('2d');
  const timeline=$('timeline'),channels=$('channels');
  let previous=-1;
  function ribbon(t,energy){
    if(Math.abs(previous-t)<1/24) return;
    previous=t;
    x.bt_ribbon(t,energy,lines,ptr,size);
    const wave=new Float32Array(x.memory.buffer,ptr,size);
    const w=hero.width,h=hero.height;
    ctx.clearRect(0,0,w,h);
    ctx.lineWidth=Math.max(0.8,devicePixelRatio*0.64);
    ctx.strokeStyle='#fa1838bb';
    ctx.globalCompositeOperation='lighter';
    for(let j=0;j<lines;j++){
      ctx.beginPath();
      for(let i=0;i<width;i++) ctx.lineTo(w*i/(width-1),wave[j*width+i]*h);
      ctx.stroke();
    }
  }
  function draw({canvas,peaks,color}){
    if(!peaks || !canvas.clientWidth) return;
    const c=fit(canvas),w=Math.min(maxWidth,canvas.width),h=canvas.height;
    new Float32Array(x.memory.buffer,src,bins).set(peaks);
    x.bt_scope(src,bins,dst,w);
    const heights=new Float32Array(x.memory.buffer,dst,w);
    c.scale(canvas.width/w,1);
    c.fillStyle=color;
    for(let j=0;j<w;j++){
      const half=heights[j]*h*.405;
      c.fillRect(j,h/2-half,1,2*half);
    }
  }
  $('title').textContent=score.title;
  $('credit').textContent=score.credit;
  $('meta').replaceChildren(...[score.bpm+' BPM',score.beats+'/4',score.bars+' bars'].map(v=>el('span','',v)));
  $('count').textContent=score.tracks.length+' tracks';
  $('detail').textContent=score.rate/1000+' kHz · Stereo';
  timeline.style.setProperty('--bar',100/score.bars+'%');
  const sections=score.sections.map(({bar,label},i)=>{
    const next=score.sections[i+1]?.bar??score.bars;
    const s=el('span','',label);
    s.title=label;
    s.style.width=100*(next-bar)/score.bars+'%';
    if(i===0) s.style.marginLeft=100*bar/score.bars+'%';
    $('sections').append(s);
    return s;
  });
  const rows=score.tracks.map(({name,patch},i)=>{
    const color=colors[i%colors.length];
    const row=el('div','track',''),canvas=el('canvas','lane','');
    for(const node of [row,canvas]) node.style.setProperty('--color',color);
    const label=el('button','label','');
    label.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+(icons[patch.split('.').pop()]||icons.Default)+'"/></svg>';
    label.append(el('span','',name));
    label.title='View '+name+' source'+(!patch.startsWith('Patch.')?' · Blood Sound: '+patch:'');
    label.onclick=()=>openCode(name);
    row.append(label);
    function control(action){
      const b=el('button','switch '+action.toLowerCase(),action[0]);
      b.title=action+' '+name;
      b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-pressed','false');
      b.onclick=()=>monitor(action,1<<i);
      b.disabled=true;
      row.append(b);
      return b;
    }
    const mute=control('Mute'),solo=control('Solo');
    channels.append(row);
    timeline.append(canvas);
    return {row,canvas,color,mute,solo};
  });
  function resize(){
    fit(hero);
    previous=-1;
    ribbon(0,0);
    if(!timeline.clientWidth) return;
    $('ruler').replaceChildren();
    const step=Math.max(1,2**Math.ceil(Math.log2(score.bars*(timeline.clientWidth<460?26:38)/timeline.clientWidth)));
    for(let j=0;j<score.bars;j+=step){
      if((score.bars-j)*timeline.clientWidth/score.bars<22) break;
      const n=el('span','',j+1);
      n.style.width=100*step/score.bars+'%';
      $('ruler').append(n);
    }
    for(const s of sections){
      s.classList.remove('initial');
      s.textContent=s.title;
      if(s.scrollWidth>s.clientWidth){
        s.textContent=s.title[0];
        s.classList.add('initial');
      }
    };
    rows.forEach(draw);
  }
  // Swap the static arrangement for the controls in the same paint.
  document.querySelectorAll('#startup, #tracks [data-preview]').forEach(node=>node.remove());
  const observer=new ResizeObserver(resize);
  observer.observe(hero);
  observer.observe(timeline);
  resize();
  return {
    ribbon,
    dispose(){
      observer.disconnect();
      for(const {row,canvas} of rows){row.remove();canvas.remove()}
      $('sections').replaceChildren();
      $('ruler').replaceChildren();
    },
    peaks(i,peaks){rows[i].peaks=peaks;draw(rows[i])},
    monitor(all,muted,solo){
      const mask=x.bt_monitor(all,muted,solo);
      rows.forEach((r,i)=>{
        const bit=1<<i;
        r.mute.disabled=r.solo.disabled=false;
        r.mute.setAttribute('aria-pressed',!!(bit&muted));
        r.solo.setAttribute('aria-pressed',!!(bit&solo));
        for(const node of [r.row,r.canvas]) node.classList.toggle('off',!(mask&bit));
      });
      $('reset').hidden=!(muted||solo);
      return mask;
    }
  };
}
