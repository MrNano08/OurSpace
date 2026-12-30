import { useSyncExternalStore } from 'react';
import { api,ApiError } from '../../services/api';
import { type Catalog,type Upload,bytes } from './types';

type Draft={
  file:File|null;title:string;description:string;folder:string;folderSelected?:boolean;
  busy:boolean;processing:boolean;status:string;error:string;progress:number;upload?:Upload;
};
const empty=():Draft=>({file:null,title:'',description:'',folder:'',busy:false,processing:false,status:'',error:'',progress:0});
let draft=empty();
let controller:AbortController|undefined;
let job:Promise<void>|undefined;
let owner:string|undefined;
let xhr:XMLHttpRequest|undefined;
let completed=0;
const listeners=new Set<()=>void>();
export const getVideoDraft=()=>draft;
export const useVideoDraft=()=>useSyncExternalStore(subscribeVideoDraft,getVideoDraft);
export const getVideoCompletion=()=>completed;
export function subscribeVideoDraft(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
export function editVideoDraft(patch:Partial<Draft>){draft={...draft,...patch};listeners.forEach(fn=>fn());}
export function resetVideoDraft(){controller?.abort();xhr?.abort();owner=undefined;draft=empty();listeners.forEach(fn=>fn());}
export function openVideoDraft(user:string,folder:string|null,resume?:Upload){
  if(owner!==user)resetVideoDraft();
  owner=user;
  if(draft.busy||draft.upload||draft.file||draft.title||draft.description||draft.folderSelected)return;
  draft=empty();
  editVideoDraft({upload:resume,title:resume?.title??'',description:resume?.description??'',folder:resume?.folderId??folder??'',progress:resume?resume.received/resume.bytes*100:0,error:resume?.error??''});
}
async function fingerprint(file:File){
  const start=await file.slice(0,1024*1024).arrayBuffer();
  const end=await file.slice(Math.max(0,file.size-1024*1024)).arrayBuffer();
  const sample=new Uint8Array(start.byteLength+end.byteLength);
  sample.set(new Uint8Array(start));
  sample.set(new Uint8Array(end),start.byteLength);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',sample)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function send(upload:Upload,part:Blob){
  return new Promise<void>((resolve,reject)=>{
    const request=xhr=new XMLHttpRequest();
    request.open('PUT','/api/videos/uploads/'+upload.id);
    request.timeout=180000;
    request.setRequestHeader('Content-Type','application/octet-stream');
    request.setRequestHeader('Upload-Offset',String(upload.received));
    request.upload.onprogress=e=>editVideoDraft({progress:(upload.received+e.loaded)/upload.bytes*100});
    request.onload=()=>{
      if(request.status>=200&&request.status<300){resolve();return;}
      let message='No se pudo guardar el bloque.';
      try{message=JSON.parse(request.responseText).message||message;}catch{}
      reject(new Error(message));
    };
    request.onerror=request.ontimeout=()=>reject(new Error('La conexión se interrumpió. Puedes reanudar desde el último bloque confirmado.'));
    request.onabort=()=>reject(new Error('Transferencia cancelada.'));
    request.send(part);
  });
}
export function startVideoTransfer(catalog:Catalog){
  if(job||draft.busy)return;
  const task=controller=new AbortController();
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',warn);
  editVideoDraft({busy:true,error:'',status:'Comprobando el archivo'});
  const initial=draft;
  job=(async()=>{
    try{
      let upload=initial.upload?await api<Upload>('/videos/uploads/'+initial.upload.id):undefined;
      task.signal.throwIfAborted();
      if(!upload||upload.received<upload.bytes){
        const file=initial.file;
        if(!file||!/\.(mp4|mkv)$/i.test(file.name)||!file.size)throw new Error('Selecciona un archivo MP4 o MKV válido.');
        if(file.size>catalog.maxBytes)throw new Error('El archivo supera el límite de '+bytes(catalog.maxBytes));
        const fp=await fingerprint(file);
        task.signal.throwIfAborted();
        if(upload&&(upload.bytes!==file.size||upload.filename!==file.name||upload.lastModified!==file.lastModified||upload.fingerprint!==fp))throw new Error('Selecciona el mismo archivo original para reanudar.');
        if(!upload){
          upload=await api<Upload>('/videos/uploads','POST',{title:initial.title,description:initial.description,folderId:initial.folder||null,filename:file.name,bytes:file.size,lastModified:file.lastModified,fingerprint:fp});
          if(controller===task&&owner)editVideoDraft({upload});
        }
        while(upload.received<upload.bytes){
          task.signal.throwIfAborted();
          editVideoDraft({status:'Transferencia en curso',progress:upload.received/upload.bytes*100});
          const end=Math.min(upload.received+catalog.chunkBytes,upload.bytes);
          await send(upload,file.slice(upload.received,end));
          task.signal.throwIfAborted();
          upload={...upload,received:end};
          editVideoDraft({upload,progress:end/upload.bytes*100});
        }
      }
      task.signal.throwIfAborted();
      editVideoDraft({processing:true,status:'Preparando video',progress:-1});
      const path='/videos/uploads/'+upload.id;
      await api(path+'/prepare','POST');
      while(!task.signal.aborted){
        const result=await api<{status:string;stage?:string;percent?:number;error?:string}>(path+'/result');
        task.signal.throwIfAborted();
        if(result.status==='processing')editVideoDraft({status:result.stage??'Procesando video',progress:result.percent??-1});
        if(result.status==='error')throw new Error(result.error||'No se pudo procesar el video.');
        if(result.status==='available'){
          completed++;
          draft=empty();
          editVideoDraft({status:'Disponible',progress:100});
          return;
        }
        await new Promise(resolve=>setTimeout(resolve,1500));
      }
    }catch(error){
      if(!task.signal.aborted)editVideoDraft({error:(error as Error).message,status:'Error',busy:false,processing:false,progress:draft.upload?draft.upload.received/draft.upload.bytes*100:0});
    }finally{
      window.removeEventListener('beforeunload',warn);
      xhr=undefined;
      controller=undefined;
      job=undefined;
    }
  })();
}
export async function cancelVideoTransfer(){
  if(draft.processing)return false;
  controller?.abort();
  xhr?.abort();
  await job;
  try{
    if(draft.upload)await api('/videos/uploads/'+draft.upload.id,'DELETE');
  }catch(error){
    if(!(error instanceof ApiError&&error.status===404)){
      editVideoDraft({busy:false,status:'Error',error:(error as Error).message});
      return false;
    }
  }
  draft=empty();
  editVideoDraft({});
  return true;
}
