import { BadRequestException,Inject,Injectable,ServiceUnavailableException } from '@nestjs/common';
import { constants,createReadStream } from 'node:fs';
import { mkdir,open,statfs,stat,rm,chmod,copyFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';
import { execFile,spawn } from 'node:child_process';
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
  async image(id:string,buffer:Buffer,kind:'folder'|'video'='folder'){
    await this.init();try{
      const input=sharp(buffer,{limitInputPixels:0,failOn:'error',animated:false});const info=await input.metadata();if(!['jpeg','png','webp'].includes(info.format||''))throw new Error();
      if(kind==='folder')await input.rotate().resize(600,900,{fit:'cover',position:'attention'}).webp({quality:88}).toFile(this.path(id,'webp'));else await input.rotate().resize(960,540,{fit:'cover',position:'attention'}).webp({quality:88}).toFile(this.path(id,'webp'));await chmod(this.path(id,'webp'),0o640);
    }catch{await this.remove(id,'webp');throw new BadRequestException('Usa una imagen JPEG, PNG o WebP válida.');}
  }
  preparedPath(id:string){this.path(id,'part');return join(this.root,'media',`.${id}.prepared`);}
  async prepare(id:string,expectedBytes:number,ext:'mp4'|'mkv'='mp4',report?:(stage:string,percent?:number)=>void){
    const input=this.path(id,'part'),source=await this.inspect(id,input,ext);
    if(source.bytes!==expectedBytes)throw new BadRequestException('El tamaño final no coincide.');
    const output=this.preparedPath(id);
    const copyVideo=source.video.codec_name==='h264'&&source.video.pix_fmt==='yuv420p';
    const copyAudio=source.audios.every(a=>a.codec_name==='aac');
    if(ext==='mp4'&&copyVideo&&copyAudio&&source.faststart){
      await this.space(source.bytes);
      return {info:{duration:source.duration,bytes:source.bytes,sha256:source.sha256},path:input};
    }
    if(ext==='mp4'&&!source.faststart&&this.config.VIDEO_FASTSTART==='false')throw new BadRequestException('El MP4 requiere faststart; la preparación automática está desactivada.');
    await rm(output,{force:true});
    await this.space(source.bytes+Math.max(16*1024**2,Math.ceil(source.bytes*.05)));
    const stage=copyVideo?'Preparando MP4':'Convirtiendo video a H.264';
    report?.(stage,0);
    await this.runConvert(input,output,copyVideo,source.audios.map(audio=>audio.codec_name==='aac'),source.duration,percent=>report?.(stage,percent));
    report?.('Verificando MP4');
    const result=await this.inspect(id,output,'mp4');
    if(!result.faststart||result.video?.codec_name!=='h264'||result.audios.some(a=>a.codec_name!=='aac')||result.audios.length!==source.audios.length||Math.abs(result.duration-source.duration)>.25)throw new BadRequestException('FFmpeg produjo una versión no reproducible o con duración inválida.');
    const handle=await open(output,'r+');try{await handle.sync();}finally{await handle.close();}
    return {info:{duration:result.duration,bytes:result.bytes,sha256:source.sha256},path:output};
  }
  private async runConvert(input:string,output:string,copyVideo:boolean,copyAudio:boolean[],duration:number,report:(percent:number)=>void){
    const args=['-nostdin','-hide_banner','-loglevel','error','-y','-protocol_whitelist','file','-i',input,'-map','0:V:0','-map','0:a?','-sn','-dn','-map_metadata','0','-progress','pipe:1','-nostats'];
    if(copyVideo)args.push('-c:v','copy');
    else args.push('-c:v','libx264','-threads:v',String(Math.min(4,availableParallelism())),'-preset','veryfast','-profile:v','high','-pix_fmt','yuv420p','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2');
    copyAudio.forEach((copy,index)=>{
      args.push(`-c:a:${index}`,copy?'copy':'aac');
      if(!copy)args.push(`-b:a:${index}`,'192k');
    });
    args.push('-movflags','+faststart','-f','mp4',output);
    try{
      await new Promise<void>((resolve,reject)=>{
        const child=spawn('ffmpeg',args,{stdio:['ignore','pipe','ignore']});
        let stalled=false,lastTime=-1,lastFrame=0,lastSize=0;
        // Reset only on forward motion, not repeated FFmpeg heartbeats.
        const watchdog=setTimeout(()=>{
          stalled=true;
          child.kill('SIGKILL');
        },10*60_000);
        createInterface({input:child.stdout}).on('line',line=>{
          const [key,raw]=line.split('=');
          const value=Number(raw);
          if(!Number.isFinite(value))return;
          if(key==='out_time_us'&&value>lastTime){
            lastTime=value;
            report(Math.min(99,Math.floor(value/1_000_000/duration*100)));
          }else if(key==='frame'&&value>lastFrame)lastFrame=value;
          else if(key==='total_size'&&value>lastSize)lastSize=value;
          else return;
          watchdog.refresh();
        });
        child.once('error',error=>{clearTimeout(watchdog);reject(error);});
        child.once('close',code=>{
          clearTimeout(watchdog);
          if(stalled)reject(new BadRequestException('FFmpeg lleva 10 minutos sin avanzar. El original se conserva para reintentar.'));
          else if(code!==0)reject(new Error('FFmpeg failed'));
          else resolve();
        });
      });
    }catch(e){
      await rm(output,{force:true});
      if(e instanceof BadRequestException)throw e;
      if((e as NodeJS.ErrnoException).code==='ENOENT')throw new ServiceUnavailableException('Falta ffmpeg en el servidor.');
      throw new BadRequestException('No se pudo generar una versión MP4 compatible. El original se conserva para reintentar.');
    }
  }
  async inspect(id:string,path=this.path(id,'part'),ext:'mp4'|'mkv'='mp4'){
    const bytes=(await stat(path)).size;let faststart=true;
    if(ext==='mp4'){
      const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);let pos=0,moov=false,mdat=false,ftyp=false,atoms=0;
      try{while(pos+8<=bytes){if(++atoms>100000)throw new Error();const h=Buffer.alloc(16);const {bytesRead}=await f.read(h,0,16,pos);if(bytesRead<8)throw new Error();const type=h.toString('ascii',4,8);let size=h.readUInt32BE(0),header=8;if(size===1){if(bytesRead<16)throw new Error();const big=h.readBigUInt64BE(8);if(big>BigInt(Number.MAX_SAFE_INTEGER))throw new Error();size=Number(big);header=16;}else if(size===0)size=bytes-pos;if(size<header||pos+size>bytes)throw new Error();if(pos===0){if(type!=='ftyp')throw new Error();ftyp=true;}if(type==='moov')moov=true;if(type==='mdat'){if(!moov)faststart=false;mdat=true;}pos+=size;}if(!ftyp||!moov||!mdat||pos!==bytes)throw new Error();}catch{throw new BadRequestException('El archivo no es un MP4 completo válido.');}finally{await f.close();}
    }
    let data:{format?:{duration?:string;format_name?:string};streams?:{codec_type:string;codec_name:string;pix_fmt?:string;disposition?:{attached_pic?:number}}[]};try{const r=await exec('ffprobe',['-v','error','-protocol_whitelist','file','-show_entries','format=duration,format_name:stream=codec_type,codec_name,pix_fmt:stream_disposition=attached_pic','-of','json',path],{timeout:60000,maxBuffer:1024*1024});data=JSON.parse(r.stdout);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')throw new ServiceUnavailableException('Falta ffprobe en el servidor. Instala el paquete ffmpeg de Debian.');throw new BadRequestException('No se pudo validar el contenedor con ffprobe.');}
    if(ext==='mkv'&&!data.format?.format_name?.split(',').includes('matroska'))throw new BadRequestException('El archivo no es un contenedor Matroska válido.');
    const streams=data.streams||[],videos=streams.filter(s=>s.codec_type==='video'&&!s.disposition?.attached_pic),audios=streams.filter(s=>s.codec_type==='audio');const duration=Number(data.format?.duration);
    if(videos.length!==1)throw new BadRequestException('El archivo debe contener exactamente una pista de video principal.');if(!Number.isFinite(duration)||duration<=0)throw new BadRequestException('No se pudo determinar una duración válida.');
    const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);
    return {duration,bytes,sha256:hash.digest('hex'),faststart,video:videos[0],audios};
  }
  async thumbnail(id:string,prepared:string,duration:number){
    const output=this.path(id,'webp');
    const resize='scale=960:540:force_original_aspect_ratio=increase,crop=960:540,setsar=1';
    const candidates=[
      {seek:duration*.12,seconds:4,filter:resize+',signalstats,metadata=mode=select:key=lavfi.signalstats.YAVG:value=24:function=greater,thumbnail=12'},
      {seek:duration*.4,seconds:2,filter:resize},
      {seek:0,seconds:2,filter:resize}
    ];
    for(const {seek,seconds,filter} of candidates){
      await rm(output,{force:true});
      try{
        await exec('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-y','-ss',seek.toFixed(3),'-t',String(seconds),'-protocol_whitelist','file','-i',prepared,'-map','0:V:0','-frames:v','1','-vf',filter,'-c:v','libwebp','-quality','82','-f','webp',output],{timeout:40000,killSignal:'SIGKILL',maxBuffer:1024*1024});
        await chmod(output,0o640);
        return true;
      }catch(error){
        if((error as NodeJS.ErrnoException).code==='ENOENT'&&!(error as NodeJS.ErrnoException).path?.endsWith('.webp'))break;
      }
    }
    await rm(output,{force:true});
    return false;
  }
  async preserveOriginal(id:string,ext:'mp4'|'mkv',bytes:number){await this.init();await this.space(bytes);await copyFile(this.path(id,'part'),this.originalPath(id,ext));await chmod(this.originalPath(id,ext),0o640);}
}
export function byteRange(value:string|undefined,size:number):{start:number;end:number}|null|'invalid'{
  if(!value)return null;const m=/^bytes=(\d*)-(\d*)$/.exec(value);if(!m||!m[1]&&!m[2])return 'invalid';
  let start:number,end:number;if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return 'invalid';start=Math.max(0,size-suffix);end=size-1;}else{start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return 'invalid';return {start,end};
}
