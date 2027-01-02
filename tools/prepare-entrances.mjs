// A late entrance can be minutes into a score. Save its physical state
// once so a fresh worker never has to race the playhead through that rest.
import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {QUANTUM} from '../web/rt-stream.mjs';
import {snapshot} from '../web/rt-time.mjs';

export function entrances(groups){
  return groups.map(g=>Math.floor(g.due/QUANTUM)*QUANTUM);
}
export function saveEntrances(dst,states){
  const header=Float64Array.of(states.length,...states.map(s=>s.length));
  const bytes=Buffer.concat([header,...states].map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)));
  writeFileSync(dst+'/rt-entrances.bin',gzipSync(bytes));
}
export function captureEntrances(frame,parts,starts,states){
  for(let i=0;i<starts.length;i++)if(frame===starts[i])states[i]=snapshot(parts[i]);
}
