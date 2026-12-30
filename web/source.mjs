const $=id=>document.getElementById(id);
const files=['switchboard','score','voice','kit','floor','keys','dsp','studio','viewer','browser','main'];
const file=$('file'),listing=$('listing');
for(const name of files) file.add(new Option(name+'.blood',name));
let request=0;
async function show(name){
  const id=++request;
  listing.textContent='Loading…';
  try{
    const response=await fetch('./'+file.value+'.blood.txt');
    if(!response.ok) throw Error('Cannot load source');
    const text=await response.text();
    if(id!==request) return;
    const lines=text.trimEnd().split('\n');
    listing.replaceChildren();
    let selected;
    for(const line of lines){
      const row=document.createElement('div');
      if(name && line.includes('.track("'+name+'"')){
        selected=row;
        row.className='selected';
      }
      // Preserve the original line exactly, even when it contains HTML.
      const tokens=line.split(/(\/\/.*|"(?:[^"\\]|\\.)*"|\b(?:pub|fn|let|mut|if|else|namespace|for|in|while|struct|enum|return|assert|match|const)\b)/g);
      tokens.forEach((token,i)=>{
        if(i%2===0) row.append(token);
        else {
          const node=document.createElement(token.startsWith('/')?'i':token.startsWith('"')?'em':'b');
          node.textContent=token;
          row.append(node);
        }
      });
      listing.append(row);
    }
    listing.scrollTop=selected?Math.max(0,selected.offsetTop-listing.offsetTop-listing.clientHeight*.35):0;
    listing.scrollLeft=0;
  }catch(e){ listing.textContent=e.message }
}
export function viewCode(on,name){
  $('tracks').hidden=on;
  $('source').hidden=!on;
  $('arrange').setAttribute('aria-pressed',!on);
  $('code').setAttribute('aria-pressed',on);
  if(name) file.value=files[0];
  if(on && (name||!listing.children.length)) show(name);
}
$('arrange').onclick=()=>viewCode(false);
$('code').onclick=()=>viewCode(true);
file.onchange=()=>show();
