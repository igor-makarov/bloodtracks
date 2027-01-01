import {produce} from './rt-stream.mjs';
self.onmessage=({data})=>{
  try{produce(data,()=>self.postMessage({type:'ready'}))}
  catch(e){self.postMessage({type:'error',message:e.message})}
};
