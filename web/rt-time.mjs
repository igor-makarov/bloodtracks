// The directory is in score order. Each entry is a typed Blood snapshot
// for one partition. No pointers or WASM heap offsets survive a rebuild.
export function snapshot({x,handle}){
  let cap=16384;
  for(;;){
    const size=cap*8,p=x.blood_alloc(size,16);
    if(!p)throw Error('Cannot allocate checkpoint');
    try{
      const n=x.bt_rt_snapshot(handle,p,cap);
      if(!n)throw Error('Unable to save instrument state');
      if(n<=cap)return new Float64Array(x.memory.buffer,p,n).slice();
      cap=n;
    }finally{x.blood_free(p,size)}
  }
}
export function locate({x,handle},at,state,fresh=false){
  const n=state?.length||0,p=n?x.blood_alloc(n*8,16):0;
  if(n&&!p)throw Error('Cannot allocate checkpoint');
  try{
    if(n)new Float64Array(x.memory.buffer,p,n).set(state);
    if(!x.bt_rt_locate(handle,at,p,n,Number(fresh)))throw Error('Checkpoint does not match the instrument');
  }finally{if(p)x.blood_free(p,n*8)}
}

export function unpack(bytes,count){
  const data=new Float64Array(bytes);
  if(data[0]!==count)throw Error('Invalid partition count');
  const states=[];
  let at=count+1;
  for(let i=1;i<=count;i++){
    const n=data[i];
    if(!Number.isSafeInteger(n)||n<3||at+n>data.length)throw Error('Invalid checkpoint size');
    states.push(data.subarray(at,at+n));
    at+=n;
  }
  if(at!==data.length)throw Error('Invalid checkpoint payload');
  return states;
}

// Reconstruct the gap from a checkpoint to an arbitrary (even sub-quantum)
// target on producer threads. Layout is block-planar including the last
// short block. The transient input is released before normal playback.
export function historyPlan({layout,frame,selection,live=true,hybrid=false}){
  const {interval}=layout.seek;
  const full=!hybrid&&selection===layout.mask;
  // A changed mask cannot inherit the full mix's feedback delay. Four
  // seconds of the selected inputs rebuild the room below the noise floor.
  const base=Math.floor(Math.max(0,frame-(full||!selection?0:4*48000))/interval)*interval;
  const count=frame-base;
  const inputs=live?new Float32Array(new SharedArrayBuffer(count*layout.tracks.length*4)):null;
  return {base,count,inputs,selection,full};
}
export function fillHistory(engine,ids,p,plan,state){
  const {x,handle}=engine;
  const {base,count,inputs}=plan;
  if(base)locate(engine,base,state,plan.fresh);
  for(let pos=0;pos<count;pos+=128){
    const n=Math.min(128,count-pos);
    if(!x.bt_rt_sources(handle,p,ids.length*n,n))throw Error('Cannot reconstruct instrument history');
    if(!inputs)continue;
    const start=pos*(inputs.length/count);
    for(let j=0;j<ids.length;j++){
      if(plan.include!==undefined&&!(plan.include&(1<<ids[j])))continue;
      inputs.set(new Float32Array(x.memory.buffer,p+4*j*n,n),start+ids[j]*n);
    }
  }
}
export function replay(engine,plan,state,output){
  const {x,handle}=engine;
  const {base,count,inputs,selection,full}=plan;
  if(base)locate(engine,base,full?state:null);
  if(count){
    const tracks=inputs.length/count;
    const size=128*(tracks+2)*4;
    const p=x.blood_alloc(size,16),l=p+tracks*512,r=l+512;
    if(!p)throw Error('Cannot allocate mixer history');
    const scratch=new Float32Array(x.memory.buffer,p,128*tracks);
    for(let pos=0;pos<count;pos+=128){
      const n=Math.min(128,count-pos);
      scratch.set(inputs.subarray(pos*tracks,(pos+n)*tracks));
      if(!x.bt_rt_mix_block(handle,selection,p,n*tracks,l,n,r,n))throw Error('Cannot replay mixer history');
      if(output){
        output[0].set(new Float32Array(x.memory.buffer,l,n),pos);
        output[1].set(new Float32Array(x.memory.buffer,r,n),pos);
      }
    }
    x.blood_free(p,size);
  }
}
