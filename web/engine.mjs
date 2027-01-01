// Bind the Blood slice ABI once. All DSP, timing, analysis and WAV encoding live in Blood.
export async function openStudio(bytes,voices) {
  const {instance:{exports:x}}=await WebAssembly.instantiate(bytes);
  x.__wasm_call_ctors();
  function alloc(size) {
    const p=x.blood_alloc(size,16)>>>0;
    if (!p) throw Error('Not enough memory for this session.');
    return p;
  }
  const memory=()=>x.memory.buffer;
  const score=readScore(x);
  const bank=alloc(voices.byteLength);
  new Uint8Array(memory(),bank,voices.byteLength).set(new Uint8Array(voices));
  const n=score.frames;
  let samples=0;
  const offsets=score.tracks.map(t=>{ const p=samples; samples+=t.samples; return p });
  const rows=alloc(samples*4), bus=alloc(n*3*4), bins=4096, scratch=alloc(bins*4);
  function row(i) {
    return new Float32Array(memory(),rows+offsets[i]*4,score.tracks[i].samples);
  }
  function track(i) {
    if(!x.bt_track(i,rows+offsets[i]*4,score.tracks[i].samples,scratch,bins,bank,voices.byteLength)) throw Error('Invalid track buffer');
    return new Float32Array(memory(),scratch,bins).slice();
  }
  function mix(mask) {
    if(!x.bt_mix(rows,samples,mask,bus,3*n)) throw Error('Invalid output buffer');
    return new Float32Array(memory(),bus,2*n);
  }
  function wav() {
    const size=n*4+44, p=alloc(size);
    try {
      const written=x.bt_wav(bus,n*2,p,size);
      if(written!==size) throw Error('WAV encoding failed.');
      return new Uint8Array(memory(),p,size).slice();
    } finally { x.blood_free(p,size) }
  }
  return {score,row,track,mix,wav};
}

export function readScore(x){
  let capacity=384*1024;
  for(;;){
    const size=capacity,info=x.blood_alloc(size,16);
    if(!info)throw Error('Not enough memory for score metadata');
    try{
      const len=x.bt_view(info,capacity);
      if(len<=capacity)return JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer,info,len)));
      capacity=len;
    }finally{x.blood_free(info,size)}
  }
}

// The export worker receives the selected BPM at click time. Blood
// schedules, synthesizes and mixes the whole score at that tempo.
export async function scoreWav(bytes,voices,bpm,mask){
  const {instance:{exports:x}}=await WebAssembly.instantiate(bytes);
  x.__wasm_call_ctors();
  const size=x.bt_tempo_frames(bpm)*4+44;
  const bank=x.blood_alloc(voices.byteLength,16),dst=x.blood_alloc(size,16);
  if(!bank||!dst)throw Error('Not enough memory for WAV export');
  new Uint8Array(x.memory.buffer,bank,voices.byteLength).set(new Uint8Array(voices));
  if(x.bt_score_wav(bpm,mask,bank,voices.byteLength,dst,size)!==size)throw Error('WAV export failed');
  return new Uint8Array(x.memory.buffer,dst,size).slice();
}
