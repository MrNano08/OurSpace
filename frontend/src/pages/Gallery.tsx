import { useEffect,useState,useRef,type FormEvent } from 'react';
import { Images,Plus,Heart,LockKeyhole,Clock3,Download,Trash2,Pencil,MapPin,FolderHeart,ChevronLeft,ChevronRight,ImageOff } from 'lucide-react';
import { api,type Photo,type GallerySection,type GalleryPage,type User,type Album } from '../services/api';
import { dateFormat,localDateInput,parseDateInput } from '../services/format';
import { Albums } from './Albums';
import { Modal,ErrorText } from '../components/Modal';
const fileUrl=(p:Photo,size:'thumb'|'medium'|'original')=>`/api/gallery/${p.id}/file/${size}`;
const captureText=(p:Photo)=>p.capturedAt?new Intl.DateTimeFormat('es-CR',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}).format(new Date(p.capturedAt+'Z')):'';
const originText=(p:Photo)=>p.dateSource==='exif'?`Indicada por la cámara · no verificada${p.captureOffset?' · UTC'+p.captureOffset:' · sin zona horaria'}`:p.dateSource==='manual'?'Indicada manualmente · sin zona horaria':'';
export function Gallery({user,revision,onChange,focusId,onClearFocus}:{user:User;revision:number;onChange:()=>void;focusId:string|null;onClearFocus:()=>void}){
 const [section,setSection]=useState<GallerySection>('available'),[cursors,setCursors]=useState<(string|undefined)[]>([undefined]),[data,setData]=useState<GalleryPage|null>(null),[error,setError]=useState(''),[upload,setUpload]=useState(false),[selected,setSelected]=useState<string|null>(null);
 const [albums,setAlbums]=useState<Album[]>([]),[albumId,setAlbumId]=useState(''),[tag,setTag]=useState(''),[tagDraft,setTagDraft]=useState(''),[managing,setManaging]=useState(false),[albumError,setAlbumError]=useState('');
 useEffect(()=>{let live=true;api<Album[]>('/collections/albums').then(a=>{if(live){setAlbums(a);setAlbumError('');if(albumId&&!a.some(x=>x.id===albumId)){setAlbumId('');setCursors([undefined]);}}}).catch(e=>{if(live)setAlbumError(e.message);});return()=>{live=false;};},[revision,albumId]);
 const cursor=cursors.at(-1);
 const path=(page?:string)=>`/gallery?section=${section}${page?'&cursor='+encodeURIComponent(page):''}${albumId?'&albumId='+albumId:''}${tag?'&tag='+encodeURIComponent(tag):''}`;
 const loaded=useRef<{query:string;revision:number}|null>(null);
 const [paging,setPaging]=useState(false),[viewerError,setViewerError]=useState('');
 const query=path(cursor);
 useEffect(()=>{
   if(loaded.current?.query===query&&loaded.current.revision===revision)return;
   let live=true;
   setError('');
   api<GalleryPage>(query).then(d=>{
     if(live){
       if(!d.items.length&&cursor){setCursors(v=>v.slice(0,-1));return;}
       loaded.current={query,revision};setData(d);
     }
   }).catch(e=>{if(live)setError(e.message);});
   return()=>{live=false;};
 },[query,cursor,revision]);
 const current=focusId||selected;
 const currentIndex=data?.items.findIndex(p=>p.id===current)??-1;
 const selectedPhoto=currentIndex>=0?data?.items[currentIndex]:undefined;
 const canPrevious=currentIndex>=0&&(currentIndex>0||cursors.length>1);
 const canNext=currentIndex>=0&&(currentIndex<(data?.items.length??0)-1||Boolean(data?.nextCursor));
 async function navigatePhoto(direction:-1|1){
   if(paging||currentIndex<0)return;
   setViewerError('');
   const adjacent=data?.items[currentIndex+direction];
   if(adjacent){setSelected(adjacent.id);onClearFocus();return;}
   const nextCursors=direction===1?[...cursors,data?.nextCursor||undefined]:cursors.slice(0,-1);
   if(!nextCursors.length||direction===1&&!data?.nextCursor)return;
   setPaging(true);
   try{
     const nextQuery=path(nextCursors.at(-1));
     const page=await api<GalleryPage>(nextQuery);
     const photo=direction===1?page.items[0]:page.items.at(-1);
     if(!photo)throw new Error('Ya no hay fotos en esa página.');
     loaded.current={query:nextQuery,revision};
     setData(page);setCursors(nextCursors);setSelected(photo.id);onClearFocus();
   }catch(e){setViewerError((e as Error).message);}
   finally{setPaging(false);}
 }
 function choose(s:GallerySection){if(s!==section||cursor){loaded.current=null;setData(null);}setSection(s);setCursors([undefined]);}
 return <><header className="page-heading split"><div><span className="eyebrow">MOMENTOS QUE SE QUEDAN</span><h1>Nuestras fotos</h1><p className="muted">Un pedacito de nuestra historia, a nuestro ritmo.</p></div><button className="primary" onClick={()=>setUpload(true)}><Plus size={17}/> Agregar fotos</button></header>
 <div className="gallery-tools"><button className="text-button" onClick={()=>setManaging(true)}><FolderHeart size={17}/> Álbumes</button></div><ErrorText text={albumError}/><div className="gallery-tabs tabs" aria-label="Secciones de la galería"><button className={section==='all'?'active':''} onClick={()=>choose('all')}>Todas</button><button className={section==='available'?'active':''} onClick={()=>choose('available')}><Images size={16}/> Fotos</button><button className={section==='protected'?'active':''} onClick={()=>choose('protected')}><LockKeyhole size={16}/> Con contraseña</button><button className={section==='upcoming'?'active':''} onClick={()=>choose('upcoming')}><Clock3 size={16}/> Próximamente</button><button className={section==='favorites'?'active':''} onClick={()=>choose('favorites')}><Heart size={16}/> Mis favoritas</button></div>
 <form className="gallery-filters" onSubmit={e=>{e.preventDefault();if(tag!==tagDraft.trim()||cursor){setTag(tagDraft.trim());setCursors([undefined]);setData(null);}}}><label>Álbum<select value={albumId} onChange={e=>{setAlbumId(e.target.value);setCursors([undefined]);setData(null);}}><option value="">Todos los álbumes</option>{albums.map(a=><option key={a.id} value={a.id}>{a.name}{a.ownerId===user.id?' · tuyo':''}</option>)}</select></label><label>Etiqueta<input value={tagDraft} onChange={e=>setTagDraft(e.target.value)} maxLength={40} placeholder="Ej. playa"/></label><button className="secondary">Filtrar</button>{(tag||albumId)&&<button type="button" className="text-button" onClick={()=>{setTag('');setTagDraft('');setAlbumId('');setCursors([undefined]);}}>Limpiar filtros</button>}</form>
 <datalist id="gallery-album-names">{albums.filter(a=>a.ownerId===user.id).map(a=><option key={a.id} value={a.name}/>)}</datalist>
 <p className="field-help gallery-hint">{section==='upcoming'?'Cada foto tiene su momento.':section==='favorites'?'Tus favoritas son personales.':section==='protected'?'Fotos protegidas.':'Nuestros recuerdos, del más reciente al más antiguo.'}</p><ErrorText text={error}/>{error&&<button className="secondary" onClick={onChange}>Reintentar</button>}{!data&&!error&&<p className="loading">Abriendo la galería…</p>}{data?.items.length===0&&<section className="paper empty"><Images size={36}/><h3>{section==='available'?'Nuestra historia empieza con una foto.':'Todavía no hay fotos en esta sección.'}</h3><p>Agrega un momento que quieras guardar.</p></section>}
 <div className="photo-grid">{data?.items.map(p=><button className="photo-tile" key={p.id} onClick={()=>setSelected(p.id)} aria-label={p.accessible?(p.description||'Abrir foto'):p.lockReason==='date'?'Ver fecha de apertura':'Desbloquear foto'}>{p.accessible?<PrivateImage photo={p} size="thumb"/>:<LockedArt future={p.lockReason==='date'}/>}<span className="photo-caption">{p.accessible?<><span>{p.favorite?'♡ ':''}{p.description||'Un momento nuestro'}</span>{p.protected&&<small>{p.ownerId===user.id?'Tu foto · con contraseña':'Foto desbloqueada'}</small>}{p.unlockAt!==null&&p.unlockAt>Date.now()&&<small>Abre {dateFormat(p.unlockAt)}</small>}</>:<><span>{p.lockReason==='date'?'Próximamente':'Un pequeño secreto'}</span><small>{p.lockReason==='date'&&p.unlockAt?dateFormat(p.unlockAt):'Toca para desbloquear'}</small></>}</span></button>)}</div>
 {(cursors.length>1||data?.nextCursor)&&<div className="pagination"><button className="icon-button" disabled={cursors.length===1} aria-label="Fotos anteriores" onClick={()=>setCursors(v=>v.slice(0,-1))}><ChevronLeft size={18}/></button><span>Página {cursors.length}</span><button className="icon-button" disabled={!data?.nextCursor} aria-label="Más fotos" onClick={()=>{if(data?.nextCursor)setCursors(v=>[...v,data.nextCursor!]);}}><ChevronRight size={18}/></button></div>}
 <p className="page-footer">Solo para nosotros. <span>♡</span></p>{managing&&<Albums user={user} items={albums} onClose={()=>setManaging(false)} onChange={onChange} onSelect={id=>{setAlbumId(id);choose('all');setManaging(false);}}/>}{upload&&<UploadPhotos onClose={()=>setUpload(false)} onSaved={s=>{choose(s);onChange();}}/>}{current&&<PhotoViewer key={current} id={current} user={user} revision={revision} onChange={onChange} onClose={()=>{setSelected(null);onClearFocus();}} initial={selectedPhoto} previous={canPrevious} next={canNext} position={currentIndex} total={data?.items.length||0} paging={paging} navigationError={viewerError} onNavigate={navigatePhoto}/>}</>;
}
function LockedArt({future}:{future:boolean}){return <span className={`locked-art ${future?'future':''}`} aria-hidden="true"><span className="locked-orb one"/><span className="locked-orb two"/><span className="locked-symbol">{future?<Clock3 size={28}/>:<LockKeyhole size={28}/>}</span><span className="locked-star">✧</span></span>;}
function PrivateImage({photo,size}:{photo:Photo;size:'thumb'|'medium'}){
  const [failed,setFailed]=useState(false);
  return failed?<span className="photo-unavailable"><ImageOff size={25}/><span>No se pudo cargar la foto.</span><span>Vuelve a abrirla para intentar de nuevo.</span></span>:<img src={fileUrl(photo,size)} alt={photo.description||'Un recuerdo nuestro'} loading={size==='thumb'?'lazy':'eager'} decoding="async" onError={()=>setFailed(true)}/>;
}
function PhotoViewer({id,user,revision,onChange,onClose,initial,previous,next,position,total,paging,navigationError,onNavigate}:{id:string;user:User;revision:number;onChange:()=>void;onClose:()=>void;initial?:Photo;previous:boolean;next:boolean;position:number;total:number;paging:boolean;navigationError:string;onNavigate:(direction:-1|1)=>void}){
  const [photo,setPhoto]=useState<Photo|null>(initial??null),[error,setError]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[unlocked,setUnlocked]=useState(false),[editing,setEditing]=useState(false),[deleting,setDeleting]=useState(false),[reload,setReload]=useState(0);
  useEffect(()=>{if(initial){setPhoto(initial);return;}let live=true;api<Photo>('/gallery/'+id).then(p=>{if(live){setPhoto(p);setError('');}}).catch(e=>{if(live){setPhoto(null);setError(e.message);}});return()=>{live=false;};},[id,revision,reload,initial]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(busy||paging||editing||deleting||e.target instanceof HTMLElement&&e.target.matches('input,textarea,select,[contenteditable]'))return;if(e.key==='ArrowLeft'&&previous){e.preventDefault();onNavigate(-1);}if(e.key==='ArrowRight'&&next){e.preventDefault();onNavigate(1);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[previous,next,onNavigate,busy,paging,editing,deleting]);
  const touchStart=useRef<{x:number;y:number}|null>(null);
  function finishSwipe(event:React.TouchEvent){
    const start=touchStart.current,end=event.changedTouches[0];
    touchStart.current=null;
    if(!start||!end||busy||paging)return;
    const dx=end.clientX-start.x,dy=end.clientY-start.y;
    if(Math.abs(dx)<45||Math.abs(dx)<Math.abs(dy)*1.5)return;
    if(dx>0&&previous)onNavigate(-1);
    if(dx<0&&next)onNavigate(1);
  }
  async function unlock(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{setPhoto(await api<Photo>('/gallery/'+id+'/unlock','POST',{password}));setPassword('');setUnlocked(true);onChange();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function favorite(){if(!photo)return;setBusy(true);setError('');try{await api('/collections/favorites/'+id,'POST',{favorite:!photo.favorite});setPhoto({...photo,favorite:!photo.favorite});onChange();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function remove(){setBusy(true);setError('');try{await api('/gallery/'+id,'DELETE');onChange();onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Modal title={editing?'Detalles de la foto':deleting?'¿Eliminar esta foto?':photo?.accessible?'Un recuerdo nuestro':'Un momento por descubrir'} onClose={()=>{if(!busy&&!paging)onClose();}}><div className="photo-viewer">{!editing&&!deleting&&<div className="viewer-nav"><button className="icon-button" aria-label="Foto anterior" disabled={!previous||busy||paging} onClick={()=>onNavigate(-1)}><ChevronLeft size={20}/></button><span>{position>=0?`${position+1} de ${total}`:null}</span><button className="icon-button" aria-label="Foto siguiente" disabled={!next||busy||paging} onClick={()=>onNavigate(1)}><ChevronRight size={20}/></button></div>}<ErrorText text={error||navigationError}/>{!photo&&!error&&<p>Cargando…</p>}{!photo&&error&&<button className="secondary" onClick={()=>setReload(n=>n+1)}>Reintentar</button>}{photo&&(deleting?<><p>Se eliminarán la foto original, sus versiones y sus detalles para ambos. Esta acción no se puede deshacer.</p><div className="dialog-actions"><button className="secondary" disabled={busy} onClick={()=>setDeleting(false)}>Conservar</button><button className="danger" disabled={busy} onClick={()=>void remove()}>Eliminar foto</button></div></>:editing?<PhotoDetails photo={photo} onSaved={p=>{setPhoto(p);setEditing(false);onChange();}} onCancel={()=>setEditing(false)} onBusy={setBusy}/>:photo.accessible?<><div className="viewer-image" onTouchStart={e=>{const t=e.touches[0];touchStart.current=e.touches.length===1?{x:t.clientX,y:t.clientY}:null;}} onTouchEnd={finishSwipe} onTouchCancel={()=>{touchStart.current=null;}}><PrivateImage key={photo.id} photo={photo} size="medium"/></div>{(unlocked||photo.protected&&photo.ownerId!==user.id)&&<p className="unlocked-label" role="status">Foto desbloqueada</p>}{photo.description&&<p className="message-text">{photo.description}</p>}<div className="photo-facts">{photo.capturedAt&&<p><Clock3 size={15}/><span>{captureText(photo)}<small>{originText(photo)}</small></span></p>}{photo.location&&<p><MapPin size={15}/><span>{photo.location}</span></p>}{photo.album&&<p><FolderHeart size={15}/><span>{photo.album}</span></p>}{Boolean(photo.tags?.length)&&<div className="photo-tags">{photo.tags!.map(t=><span key={t}>{t}</span>)}</div>}</div>{photo.ownerId===user.id&&(photo.protected||photo.unlockAt!==null&&photo.unlockAt>Date.now())&&<p className="field-help">Como creador puedes verla. {photo.unlockAt!==null&&photo.unlockAt>Date.now()?`La otra persona podrá abrirla desde ${dateFormat(photo.unlockAt)}. `:''}{photo.protected?'También necesitará la contraseña que elegiste.':''}</p>}<div className="viewer-actions"><button className="secondary" aria-pressed={Boolean(photo.favorite)} disabled={busy} onClick={()=>void favorite()}><Heart size={15} fill={photo.favorite?'currentColor':'none'}/> {photo.favorite?'Quitar de favoritas':'Guardar favorita'}</button><a className="secondary" href={fileUrl(photo,'original')} download><Download size={15}/> Descargar original</a>{photo.ownerId===user.id&&<><button className="secondary" onClick={()=>setEditing(true)}><Pencil size={15}/> Detalles</button><button className="icon-button" aria-label="Eliminar foto" onClick={()=>setDeleting(true)}><Trash2 size={18}/></button></>}</div></>:<><LockedArt future={photo.lockReason==='date'}/>{photo.lockReason==='date'?<div className="locked-copy"><h3>Todo a su tiempo.</h3><p>Podrás abrirla el {photo.unlockAt?dateFormat(photo.unlockAt):'día indicado'}.</p>{photo.protected&&<p>Después necesitarás su contraseña.</p>}</div>:<form className="form-stack" onSubmit={unlock}><p>Hay una foto esperando por ti.</p><label>Contraseña de esta foto<input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)} minLength={4} maxLength={128} required autoFocus/></label><button className="primary" disabled={busy}>{busy?'Comprobando…':'Desbloquear foto'}</button></form>}</>)}</div></Modal>;
}
function PhotoDetails({photo,onSaved,onCancel,onBusy}:{photo:Photo;onSaved:(p:Photo)=>void;onCancel:()=>void;onBusy:(b:boolean)=>void}){
  const [description,setDescription]=useState(photo.description||''),[location,setLocation]=useState(photo.location||''),[album,setAlbum]=useState(photo.album||''),[tags,setTags]=useState(photo.tags?.join(', ')||''),[capturedAt,setCapturedAt]=useState(photo.capturedAt||''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function save(e:FormEvent){e.preventDefault();setBusy(true);onBusy(true);setError('');try{const p=await api<Photo>('/gallery/'+photo.id,'PATCH',{description,location,album,tags:parseTags(tags),capturedAt:cameraValue(capturedAt)});onSaved(p);}catch(e){setError((e as Error).message);}finally{setBusy(false);onBusy(false);}}
  return <form className="form-stack" onSubmit={save}><MetadataInputs {...{description,setDescription,location,setLocation,album,setAlbum,tags,setTags,capturedAt,setCapturedAt}}/><p className="field-help">Si corriges la fecha, se guardará como indicada manualmente. Puedes dejarla vacía si no la conoces.</p><ErrorText text={error}/><div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Volver</button><button className="primary" disabled={busy}>{busy?'Guardando…':'Guardar detalles'}</button></div></form>;
}
const parseTags=(value:string)=>value.split(',').map(s=>s.trim()).filter(Boolean);
const cameraValue=(value:string)=>!value?null:value.length===16?value+':00':value;
function MetadataInputs(p:{description:string;setDescription:(s:string)=>void;location:string;setLocation:(s:string)=>void;album:string;setAlbum:(s:string)=>void;tags:string;setTags:(s:string)=>void;capturedAt:string;setCapturedAt:(s:string)=>void}){return <><label>Descripción · opcional<textarea rows={3} value={p.description} onChange={e=>p.setDescription(e.target.value)} maxLength={2000}/></label><div className="form-row"><label>Lugar · opcional<input value={p.location} onChange={e=>p.setLocation(e.target.value)} maxLength={200}/></label><label>Álbum · opcional<input list="gallery-album-names" value={p.album} onChange={e=>p.setAlbum(e.target.value)} maxLength={80}/></label></div><label>Etiquetas · opcional<input value={p.tags} onChange={e=>p.setTags(e.target.value)} maxLength={410} placeholder="playa, paseo, juntos"/><span className="field-help">Hasta 10, separadas por comas.</span></label><label>Fecha de captura · opcional<input type="datetime-local" step="1" value={p.capturedAt} onChange={e=>p.setCapturedAt(e.target.value)} min="1900-01-01T00:00:00" max="2099-12-31T23:59:59"/></label></>;}
function UploadPhotos({onClose,onSaved}:{onClose:()=>void;onSaved:(s:GallerySection)=>void}){const [files,setFiles]=useState<File[]>([]),[description,setDescription]=useState(''),[location,setLocation]=useState(''),[album,setAlbum]=useState(''),[tags,setTags]=useState(''),[capturedAt,setCapturedAt]=useState(''),[protect,setProtect]=useState(false),[password,setPassword]=useState(''),[later,setLater]=useState(false),[at,setAt]=useState(localDateInput(Date.now()+86400000)),[error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[saved,setSaved]=useState(0);
 async function submit(e:FormEvent){
   e.preventDefault();setError('');
   if(!files.length){setError('Selecciona al menos una foto.');return;}
   const unlockAt=later?parseDateInput(at):null;
   if(later&&(!unlockAt||unlockAt<=Date.now())){setError('Elige una fecha futura.');return;}
   const metadata={description,location,album,tags:parseTags(tags),...(capturedAt?{capturedAt:cameraValue(capturedAt)}:{}),password:protect?password:null,unlockAt};
   const failed:File[]=[];
   let firstError='';
   setBusy(true);
   try{
     for(const [i,file] of files.entries()){
       setProgress(`Foto ${i+1} de ${files.length} · ${file.name}`);
       const form=new FormData();form.append('metadata',JSON.stringify(metadata));form.append('file',file);
       try{await api('/gallery','POST',form);setSaved(n=>n+1);}
       catch(e){failed.push(file);firstError||=`${file.name} · ${(e as Error).message}`;}
     }
     setFiles(failed);
     if(failed.length)setError(`${failed.length} foto(s) pendientes. ${firstError}`);
     if(!failed.length)setPassword('');
     if(failed.length<files.length)onSaved(later?'upcoming':protect?'protected':'available');
   }finally{setBusy(false);setProgress('');}
 }

 return <Modal title="Guardar un momento" onClose={()=>{if(!busy)onClose()}}><form className="form-stack" onSubmit={submit}><label>Fotos<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={e=>setFiles(Array.from(e.target.files||[]))}/></label><p className="field-help">Las fotos JPEG, PNG y WebP se guardan una a una.</p><fieldset className="upload-fields" disabled={busy}><MetadataInputs {...{description,setDescription,location,setLocation,album,setAlbum,tags,setTags,capturedAt,setCapturedAt}}/><label className="checkbox-label"><input type="checkbox" checked={protect} onChange={e=>setProtect(e.target.checked)}/> Proteger con contraseña</label>{protect&&<label>Contraseña<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={4} maxLength={128} required/></label>}<label className="checkbox-label"><input type="checkbox" checked={later} onChange={e=>setLater(e.target.checked)}/> Abrir en otra fecha</label>{later&&<label>Fecha y hora de apertura en Costa Rica<input type="datetime-local" value={at} onChange={e=>setAt(e.target.value)} required/></label>}</fieldset><ErrorText text={error}/>{progress&&<p role="status" className="field-help">{progress}</p>}{saved>0&&<p className="success">{saved} foto(s) guardadas.</p>}<div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{saved?'Listo':'Cerrar'}</button><button className="primary" disabled={busy||!files.length}>{busy?'Guardando…':error?'Subir pendientes':'Guardar fotos'}</button></div></form></Modal>;
}
