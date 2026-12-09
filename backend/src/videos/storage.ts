import { BadRequestException,Inject,Injectable,ServiceUnavailableException } from '@nestjs/common';
import { constants,createReadStream } from 'node:fs';
import { mkdir,open,statfs,stat,rm,chmod,copyFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { CONFIG,Config } from '../common/config';
const exec=promisify(execFile);
export const CHUNK=8*1024*1024;
@Injectable()
export class VideoStorage {
  readonly root:string;
  constructor(@Inject(CONFIG)private readonly config:Config){this.root=resolve(config.VIDEO_STORAGE_DIR||join(config.PHOTO_STORAGE_DIR||'storage/gallery','../videos'));}
  path(id:string,kind:'mp4'|'mkv'|'part'|'webp'|'original'){if(!/^[0-9a-f-]{36}$/.test(id))throw new BadRequestException('Identificador inválido.');if(kind==='original')return join(this.root,'original',`${id}.original`);return join(this.root,kind==='part'?'partial':kind==='webp'?'images':'media',`${id}.${kind}`);}
  originalPath(id:string,ext:'mp4'|'mkv'){return join(this.root,'original',`${id}.${ext}`);}
  async init(){for(const sub of ['', 'media','images','partial','original'])await mkdir(join(this.root,sub),{recursive:true,mode:sub==='partial'||sub==='original'?0o700:0o750});}
  async free(){await this.init();const d=await statfs(this.root);return {total:d.blocks*d.bsize,available:d.bavail*d.bsize};}
  async space(bytes:number){const d=await this.free();if(d.available-bytes<(this.config.VIDEO_RESERVE_BYTES??1024**3))throw new BadRequestException('No hay suficiente espacio libre. Se conserva una reserva para el servidor.');}
  async remove(id:string,kind:'mp4'|'mkv'|'part'|'webp'|'original'){await rm(this.path(id,kind),{force:true});}
  async image(id:string,buffer:Buffer){
    await this.init();try{
      const input=sharp(buffer,{limitInputPixels:0,failOn:'error',animated:false});const info=await input.metadata();if(!['jpeg','png','webp'].includes(info.format||''))throw new Error();
      await input.rotate().resize(600,900,{fit:'inside',withoutEnlargement:false}).extend({top:0,bottom:0,left:0,right:0,background:'#ede8df'}).webp({quality:88}).toFile(this.path(id,'webp'));await chmod(this.path(id,'webp'),0o640);
    }catch{await this.remove(id,'webp');throw new BadRequestException('Usa una imagen JPEG, PNG o WebP válida.');}
  }
  preparedPath(id:string){this.path(id,'part');return join(this.root,'media',`.${id}.prepared`);}
  async prepare(id:string,expectedBytes:number,ext:'mp4'|'mkv'='mp4'){
    const input=this.path(id,'part'),source=await this.inspect(id,input,ext);
    if(source.bytes!==expectedBytes)throw new BadRequestException('El tamaño final no coincide.');
    const output=this.preparedPath(id);await rm(output,{force:true});await this.space(source.bytes+Math.max(16*1024**2,Math.ceil(source.bytes*.05)));
    const compatibleVideo=source.video?.codec_name==='h264'&&(!source.video.pix_fmt||source.video.pix_fmt.includes('420'));const compatibleAudio=!source.audios.length||source.audios.every((a:any)=>a.codec_name==='aac');
    if(ext==='mp4'){
      if(compatibleVideo&&compatibleAudio&&source.faststart)return {info:{duration:source.duration,bytes:source.bytes,sha256:source.sha256,originalBytes:source.bytes},path:input};
      if(this.config.VIDEO_FASTSTART==='false')throw new BadRequestException('El MP4 requiere faststart; la preparación automática está desactivada.');
      if(compatibleVideo&&compatibleAudio)await this.runConvert(input,output,false,true);else await this.runConvert(input,output,false,false);
    }else if(compatibleVideo&&compatibleAudio){
      await this.runRemux(input,output,source);
    }else if(compatibleVideo&&!compatibleAudio){
      await this.runConvert(input,output,true,false);
    }else{
      await this.runConvert(input,output,false,false);
    }
    const result=await this.inspect(id,output,'mp4');
    if(!result.faststart||result.video?.codec_name!=='h264'||result.audios.some((a:any)=>a.codec_name!=='aac')||Math.abs(result.duration-source.duration)>.25)throw new BadRequestException('FFmpeg produjo una versión no reproducible o con duración inválida.');
    const handle=await open(output,'r+');try{await handle.sync();}finally{await handle.close();}
    return {info:{duration:result.duration,bytes:result.bytes,sha256:source.sha256,originalBytes:source.bytes},path:output};
  }
  private async runRemux(input:string,output:string,source:any){
    try{await exec('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-y','-i',input,'-map','0:v:0','-map','0:a:0?','-sn','-dn','-map_metadata','0','-c','copy','-threads','1','-movflags','+faststart','-f','mp4',output],{timeout:25*60000,killSignal:'SIGKILL',maxBuffer:1024*1024});}catch(e){await rm(output,{force:true});if((e as NodeJS.ErrnoException).code==='ENOENT')throw new ServiceUnavailableException('Falta ffmpeg en el servidor.');throw new BadRequestException('No se pudo remultiplexar el MKV conservando sus pistas compatibles.');}
  }
  private async runConvert(input:string,output:string,copyVideo:boolean,faststartOnly=false){
    const args=['-nostdin','-hide_banner','-loglevel','error','-y','-i',input,'-map','0:v:0','-map','0:a:0?','-sn','-dn','-map_metadata','0','-threads','1'];
    if(faststartOnly)args.push('-c','copy');else if(copyVideo)args.push('-c:v','copy','-c:a','aac','-b:a','192k');else args.push('-c:v','libx264','-profile:v','high','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k');
    args.push('-movflags','+faststart','-f','mp4',output);
    try{await exec('ffmpeg',args,{timeout:25*60000,killSignal:'SIGKILL',maxBuffer:1024*1024});}catch(e){await rm(output,{force:true});if((e as NodeJS.ErrnoException).code==='ENOENT')throw new ServiceUnavailableException('Falta ffmpeg en el servidor.');throw new BadRequestException('No se pudo generar una versión MP4 compatible. El original se conserva para reintentar.');}
  }
  async inspect(id:string,path=this.path(id,'part'),ext:'mp4'|'mkv'='mp4'){
    const bytes=(await stat(path)).size;let faststart=true;
    if(ext==='mp4'){
      const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);let pos=0,moov=false,mdat=false,ftyp=false,atoms=0;
      try{while(pos+8<=bytes){if(++atoms>100000)throw new Error();const h=Buffer.alloc(16);const {bytesRead}=await f.read(h,0,16,pos);if(bytesRead<8)throw new Error();const type=h.toString('ascii',4,8);let size=h.readUInt32BE(0),header=8;if(size===1){if(bytesRead<16)throw new Error();const big=h.readBigUInt64BE(8);if(big>BigInt(Number.MAX_SAFE_INTEGER))throw new Error();size=Number(big);header=16;}else if(size===0)size=bytes-pos;if(size<header||pos+size>bytes)throw new Error();if(pos===0){if(type!=='ftyp')throw new Error();ftyp=true;}if(type==='moov')moov=true;if(type==='mdat'){if(!moov)faststart=false;mdat=true;}pos+=size;}if(!ftyp||!moov||!mdat||pos!==bytes)throw new Error();}catch{throw new BadRequestException('El archivo no es un MP4 completo válido.');}finally{await f.close();}
    }
    let data:any;try{const r=await exec('ffprobe',['-v','error','-protocol_whitelist','file','-show_entries','format=duration:stream=codec_type,codec_name,pix_fmt,width,height','-of','json',path],{timeout:60000,maxBuffer:1024*1024});data=JSON.parse(r.stdout);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')throw new ServiceUnavailableException('Falta ffprobe en el servidor. Instala el paquete ffmpeg de Debian.');throw new BadRequestException('No se pudo validar el contenedor con ffprobe.');}
    const streams=data.streams||[],videos=streams.filter((s:any)=>s.codec_type==='video'),audios=streams.filter((s:any)=>s.codec_type==='audio');const duration=Number(data.format?.duration);
    if(videos.length<1||videos.length>1)throw new BadRequestException('El archivo debe contener exactamente una pista de video principal.');if(!Number.isFinite(duration)||duration<=0)throw new BadRequestException('No se pudo determinar una duración válida.');
    const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);
    return {duration,bytes,sha256:hash.digest('hex'),faststart,video:videos[0],audios};
  }
  async thumbnail(id:string,prepared:string,duration:number){
    const output=this.path(id,'webp');await rm(output,{force:true});const seek=Math.max(1,Math.min(duration*.12,duration-1));
    try{await exec('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-y','-i',prepared,'-ss',seek.toFixed(3),'-frames:v','1','-vf','scale=600:900:force_original_aspect_ratio=decrease,pad=600:900:(ow-iw)/2:(oh-ih)/2:color=#ede8df','-c:v','libwebp','-quality','82','-f','webp',output],{timeout:120000,killSignal:'SIGKILL',maxBuffer:1024*1024});await chmod(output,0o640);return true;}catch(e){await rm(output,{force:true});return false;}
  }
  async preserveOriginal(id:string,ext:'mp4'|'mkv'){await this.init();await copyFile(this.path(id,'part'),this.originalPath(id,ext));await chmod(this.originalPath(id,ext),0o640);}
}
export function byteRange(value:string|undefined,size:number):{start:number;end:number}|null|'invalid'{
  if(!value)return null;const m=/^bytes=(\d*)-(\d*)$/.exec(value);if(!m||!m[1]&&!m[2])return 'invalid';
  let start:number,end:number;if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return 'invalid';start=Math.max(0,size-suffix);end=size-1;}else{start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return 'invalid';return {start,end};
}
