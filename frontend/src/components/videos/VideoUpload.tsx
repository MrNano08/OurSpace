import { useSyncExternalStore } from 'react';
import { navigate } from '../../services/navigation';
import { Modal,ErrorText } from '../Modal';
import { type Catalog,bytes } from './types';
import { cancelVideoTransfer,editVideoDraft,getVideoDraft,resetVideoDraft,startVideoTransfer,subscribeVideoDraft,useVideoDraft } from './upload-state';

export function VideoUploadShortcut(){
  const draft=useVideoDraft();
  if(!draft.busy&&!draft.upload&&!draft.file&&!draft.title&&!draft.description&&!draft.folderSelected)return null;
  return <div className="video-upload-indicator"><button className="secondary" onClick={()=>navigate('videos',{upload:'1'})}>
    {draft.busy?draft.progress<0?draft.status:`${draft.status} · ${Math.floor(draft.progress)} %`:'Abrir subida de video'}
  </button></div>;
}

export function VideoUpload({catalog,onClose,onCancelled}:{catalog:Catalog;onClose:()=>void;onCancelled:()=>void}){
  const {file,title,description,folder,busy,processing,status,error,progress,upload}=useSyncExternalStore(subscribeVideoDraft,getVideoDraft);
  async function cancel(){
    if(window.confirm('¿Cancelar la transferencia y eliminar el archivo parcial?')&&await cancelVideoTransfer())onCancelled();
  }
  function discard(){
    if(window.confirm('¿Descartar el borrador y borrar la selección conservada?')){resetVideoDraft();onClose();}
  }
  return <Modal title={upload?'Reanudar video':'Agregar video'} dismissible={false} onClose={onClose} closeLabel="Minimizar"><form className="form-stack video-upload-form" onSubmit={e=>{e.preventDefault();startVideoTransfer(catalog);}}>
    <p className="muted">El servidor conserva el original MP4 o MKV. Las pistas incompatibles se convierten para reproducirlas en el navegador.</p>
    {(!upload||upload.received<upload.bytes)&&<label>Archivo MP4 o MKV{file&&<span className="field-help">Conservado · {file.name} · {bytes(file.size)}</span>}<input type="file" accept=".mp4,.mkv,video/mp4,video/x-matroska,video/matroska,application/octet-stream" disabled={busy} onChange={e=>{const selected=e.target.files?.[0];if(selected)editVideoDraft({file:selected,title:title||selected.name.replace(/\.(mp4|mkv)$/i,'').slice(0,120)});}}/></label>}
    <label>Título<input value={title} maxLength={120} required disabled={busy||!!upload} onChange={e=>editVideoDraft({title:e.target.value})}/></label>
    <label>Descripción<textarea value={description} maxLength={5000} disabled={busy||!!upload} onChange={e=>editVideoDraft({description:e.target.value})}/></label>
    <label>Carpeta<select value={folder} disabled={busy||!!upload} onChange={e=>editVideoDraft({folder:e.target.value,folderSelected:true})}><option value="">Sin carpeta</option>{catalog.folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <progress aria-label={processing?status:"Progreso de transferencia"} max={100} value={progress<0?undefined:progress}/><p role="status">{progress>=0&&progress.toFixed(1)+' % · '}{status||'Listo para comenzar'}</p><ErrorText text={error}/>
    <div className="video-actions"><button className="primary" disabled={busy}>{busy?(processing?'Procesando…':'Transfiriendo…'):upload?'Continuar':'Subir video'}</button><button className="secondary" type="button" onClick={onClose}>Minimizar</button>{(upload||busy)&&!processing&&<button className="danger" type="button" onClick={()=>void cancel()}>Cancelar transferencia</button>}{!busy&&!upload&&<button className="text-button" type="button" onClick={discard}>Descartar borrador</button>}</div>
  </form></Modal>;
}
