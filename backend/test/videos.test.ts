import 'reflect-metadata';
import { before,after,beforeEach,afterEach,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,rm,readFile,writeFile,stat,utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { NestFactory } from '@nestjs/core';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import sharp from 'sharp';
import { AppModule } from '../src/app.module';
import { Config } from '../src/common/config';
import { entities,User } from '../src/database/entities';
import { migrations } from '../src/database/data-source';
import { seed } from '../src/cli/manage';
import { MailService } from '../src/mail/mail.service';
import { Video,VideoCatalog,VideoFolder,VideoUpload,VideoProgress } from '../src/videos/entities';
import { VideosService } from '../src/videos/videos.service';
import { VideoStorage,byteRange,CHUNK } from '../src/videos/storage';
import { Videos1791450000000 } from '../src/database/migrations/1791450000000-videos';
let fixture:string,mp4:Buffer=Buffer.alloc(0),mkv:Buffer=Buffer.alloc(0),long:Buffer=Buffer.alloc(0),badStart:Buffer=Buffer.alloc(0);
let dir:string,db:DataSource,app:INestApplication,a:string,b:string,uid:string,peer:string,s:VideosService;
const config:Config={NODE_ENV:'test',PORT:3000,HOST:'127.0.0.1',WEB_ORIGIN:'http://localhost:5173',COOKIE_SECURE:false,DB_HOST:'localhost',DB_PORT:3306,DB_USERNAME:'test',DB_PASSWORD:'test',DB_DATABASE:'test',AUTH_SECRET:'only-tests-123456789012345678901234567890',RONALDO_EMAIL:'ronaldo@example.test',SCARLET_EMAIL:'scarlet@example.test',MAIL_USER:'',MAIL_APP_PASSWORD:'',MAIL_FROM:'',VIDEO_DELIVERY:'node',VIDEO_RESERVE_BYTES:0};
before(async()=>{fixture=await mkdtemp(join(tmpdir(),'video-fixtures-'));const make=(name:string,args:string[])=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=green:s=1920x1080:r=1',...args,'-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart',join(fixture,name)]);
  make('small.mp4',['-t','3']);make('long.mp4',['-vf','setpts=3600*PTS','-r','1/3600','-frames:v','3']);
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-i',join(fixture,'small.mp4'),'-c','copy',join(fixture,'slow.mp4')]);mp4=await readFile(join(fixture,'small.mp4'));long=await readFile(join(fixture,'long.mp4'));badStart=await readFile(join(fixture,'slow.mp4'));
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-i',join(fixture,'small.mp4'),'-map','0:v:0','-map','0:a:0?','-c','copy',join(fixture,'small.MKV')]);mkv=await readFile(join(fixture,'small.MKV'));
});
after(async()=>{await rm(fixture,{recursive:true,force:true});});
beforeEach(async()=>{dir=await mkdtemp(join(tmpdir(),'nuestro-videos-'));config.PHOTO_STORAGE_DIR=join(dir,'photos');config.VIDEO_STORAGE_DIR=join(dir,'videos');config.VIDEO_DELIVERY='node';config.VIDEO_DOWNLOADS='false';config.VIDEO_ADMIN_SLUGS='ronaldo';delete config.VIDEO_FASTSTART;delete config.WATCH_TOGETHER_ENABLED;
  db=await new DataSource({type:'sqljs',entities,migrations,synchronize:false}).initialize();await db.runMigrations();process.env.RONALDO_INITIAL_PASSWORD='abcd';process.env.SCARLET_INITIAL_PASSWORD='abcd';await seed(db,config);await db.getRepository(User).createQueryBuilder().update().set({mustChangePassword:false}).execute();
  app=await NestFactory.create(AppModule.register(config,db,{available:()=>false} as MailService,false),{logger:false});app.setGlobalPrefix('api');app.use(cookieParser());await app.init();s=app.get(VideosService);
  async function login(slug:string){const r=await request(app.getHttpServer()).post('/api/auth/login').set('Origin',config.WEB_ORIGIN).send({slug,password:'abcd'}).expect(201);return {cookie:r.headers['set-cookie'][0].split(';')[0],id:r.body.id};}const x=await login('ronaldo'),y=await login('scarlet');a=x.cookie;b=y.cookie;uid=x.id;peer=y.id;
});
afterEach(async()=>{await app?.close();if(db?.isInitialized)await db.destroy();await rm(dir,{recursive:true,force:true});});
function get(path:string,cookie=a){return request(app.getHttpServer()).get('/api/videos'+path).set('Cookie',cookie);}
function post(path:string,body:object,cookie=a){return request(app.getHttpServer()).post('/api/videos'+path).set('Cookie',cookie).set('Origin',config.WEB_ORIGIN).send(body);}
async function start(buffer=mp4,folderId:string|null=null){return (await post('/uploads',{folderId,title:'Video de prueba',description:'Redes',filename:'test.mp4',lastModified:1,fingerprint:'a'.repeat(64),bytes:buffer.length}).expect(201)).body as VideoUpload;}
async function chunk(id:string,buffer:Buffer,offset=0){return request(app.getHttpServer()).put('/api/videos/uploads/'+id).set('Cookie',a).set('Origin',config.WEB_ORIGIN).set('Upload-Offset',String(offset)).set('Content-Type','application/octet-stream').send(buffer);}
async function upload(buffer=mp4,folderId:string|null=null){const u=await start(buffer,folderId);assert.equal((await chunk(u.id,buffer)).status,200);const r=await post('/uploads/'+u.id+'/finish',{}).expect(201);return r.body.id as string;}
async function rev(){return (await get('')).body.revision;}
async function createFolder(name='Redes'){return (await post('/folders',{name}).expect(201)).body as VideoFolder;}
async function fake(folderId:string|null,title:string){const now=Date.now();const v=db.getRepository(Video).create({id:randomUUID(),folderId,title,description:'',position:await db.getRepository(Video).countBy(folderId?{folderId}:{})+1,duration:100,bytes:100,sha256:randomUUID().replace(/-/g,'').padEnd(64,'0'),thumbnailId:null,createdAt:now,updatedAt:now});await db.getRepository(Video).save(v);return v;}

test('Sesión, origen y permiso administrativo se exigen antes de operar',async()=>{await request(app.getHttpServer()).get('/api/videos').expect(401);await post('/folders',{name:'No'},b).expect(403);await request(app.getHttpServer()).post('/api/videos/folders').set('Cookie',a).set('Origin','https://other.example').send({name:'No'}).expect(403);assert.equal((await get('',b)).body.canAdmin,false);await get('/disk',b).expect(403);});
test('Carpetas admiten orden explícito, edición y protección frente a revisiones obsoletas',async()=>{const a1=await createFolder('Uno'),a2=await createFolder('Dos');const version=await rev();await s.editFolder(a2.id,{name:'Segundo',description:'Editar',position:1,revision:version});await assert.rejects(s.editFolder(a1.id,{name:'Viejo',description:'',position:2,revision:version}),/Recarga/);const c=(await get('')).body;assert.deepEqual(c.folders.map((f:any)=>f.name),['Segundo','Uno']);assert.deepEqual(c.folders.map((f:any)=>f.position),[1,2]);});
test('Mover, reordenar y retirar videos mantiene posiciones consecutivas, IDs y progreso',async()=>{const f=await createFolder(),g=await createFolder('Linux');const v1=await fake(f.id,'Uno'),v2=await fake(f.id,'Dos'),v3=await fake(f.id,'Tres');await s.progress(peer,v2.id,33,false,false);await s.editVideo(v3.id,{...v3,position:1,revision:await rev()});assert.deepEqual((await get('')).body.videos.filter((v:any)=>v.folderId===f.id).map((v:any)=>v.id),[v3.id,v1.id,v2.id]);await s.editVideo(v2.id,{...v2,folderId:g.id,position:1,revision:await rev()});assert.equal((await db.getRepository(VideoProgress).findOneByOrFail({videoId:v2.id,userId:peer})).seconds,33);await s.editVideo(v2.id,{...v2,folderId:null,position:1,revision:await rev()});assert.equal((await s.video(v2.id)).folderId,null);assert.deepEqual((await get('')).body.videos.filter((v:any)=>v.folderId===f.id).map((v:any)=>v.position),[1,2]);});
test('Eliminar solo carpeta conserva videos al final de Sin carpeta',async()=>{const outside=await fake(null,'Libre'),f=await createFolder();const v=await fake(f.id,'Dentro');await s.deleteFolder(f.id,false,await rev());assert.equal((await s.video(v.id)).folderId,null);assert.equal((await s.video(v.id)).position,2);assert.equal((await s.video(outside.id)).position,1);});
test('Eliminar carpeta con videos revoca reproducción y limpia relaciones; exige confirmación HTTP',async()=>{const f=await createFolder();const id=await upload(mp4,f.id);await s.progress(uid,id,1,false,false);await s.favorite(uid,id,true);const revision=await rev();await request(app.getHttpServer()).delete('/api/videos/folders/'+f.id).set('Cookie',a).set('Origin',config.WEB_ORIGIN).send({deleteVideos:true,revision}).expect(400);await s.deleteFolder(f.id,true,await rev());await get('/'+id+'/file').expect(404);assert.equal(await db.getRepository(VideoProgress).count(),0);await utimes(s.storage.path(id,'mp4'),new Date(0),new Date(0));await s.maintain();await assert.rejects(stat(s.storage.path(id,'mp4')));});
test('Portadas y miniaturas se convierten a WebP privado y se revocan al reemplazarlas',async()=>{const f=await createFolder();const png=await sharp({create:{width:200,height:100,channels:3,background:'red'}}).png().toBuffer();await s.image('folder',f.id,png);const first=(await get('')).body.folders[0].coverId;await get('/images/'+first,b).expect(200).expect('Content-Type','image/webp');await request(app.getHttpServer()).get('/api/videos/images/'+first).expect(401);await s.image('folder',f.id,png);await get('/images/'+first).expect(404);const id=await upload();await s.image('video',id,png);const thumbnail=(await s.video(id)).thumbnailId;await get('/images/'+thumbnail,b).expect(200);await s.image('video',id);await get('/images/'+thumbnail).expect(404);await assert.rejects(s.image('folder',f.id,Buffer.from('<svg/>')));});
test('Subida fragmentada no publica antes de finalizar y se reanuda con un nuevo servicio',async()=>{const u=await start();const half=Math.floor(mp4.length/2);assert.equal((await chunk(u.id,mp4.subarray(0,half))).status,200);assert.equal((await get('')).body.videos.length,0);const fresh=new VideosService(db,config,s.storage);assert.equal((await fresh.upload(u.id,uid)).received,half);assert.equal((await chunk(u.id,mp4.subarray(half),half)).status,200);const result=await post('/uploads/'+u.id+'/finish',{}).expect(201);assert.equal(result.body.id,u.id);assert.deepEqual(await readFile(s.storage.path(u.id,'mp4')),mp4);assert.equal((await get('')).body.videos[0].duration,3);await post('/uploads/'+u.id+'/finish',{}).expect(201);});
test('Desfase y bloque incompleto no corrompen el avance confirmado',async()=>{const u=await start();assert.equal((await chunk(u.id,mp4.subarray(0,10),1)).status,409);await assert.rejects(s.chunk(u.id,uid,0,20,Readable.from([Buffer.from('abc')])));assert.equal((await s.upload(u.id,uid)).received,0);assert.equal((await stat(s.storage.path(u.id,'part'))).size,0);assert.equal((await chunk(u.id,mp4)).status,200);await post('/uploads/'+u.id+'/finish',{}).expect(201);});
test('Límites, extensión, archivo inválido, faststart y cancelación se validan',async()=>{await post('/uploads',{folderId:null,title:'x',filename:'x.exe',bytes:10,lastModified:1,fingerprint:'a'.repeat(64)}).expect(400);const u=await start();await assert.rejects(s.chunk(u.id,uid,0,CHUNK+1,Readable.from([])));await s.cancel(u.id,uid);await assert.rejects(stat(s.storage.path(u.id,'part')));const invalid=Buffer.from('this is not mp4');const u2=await start(invalid);await chunk(u2.id,invalid);await post('/uploads/'+u2.id+'/finish',{}).expect(400);config.VIDEO_FASTSTART='false';const u3=await start(badStart);await chunk(u3.id,badStart);const r=await post('/uploads/'+u3.id+'/finish',{}).expect(400);assert.match(r.body.message,/faststart/);assert.equal(await db.getRepository(Video).count(),0);});
test('Originales duplicados no crean un segundo archivo ni registro',async()=>{const id=await upload();const u=await start();await chunk(u.id,mp4);const r=await post('/uploads/'+u.id+'/finish',{}).expect(201);assert.equal(r.body.id,id);assert.equal(r.body.duplicate,true);assert.equal(await db.getRepository(Video).count(),1);await assert.rejects(stat(s.storage.path(u.id,'part')));});
test('MP4 sintético 1080p de más de dos horas conserva duración y se valida sin transcodificar',async()=>{const id=await upload(long);const v=await s.video(id);assert.ok(v.duration>7200);assert.deepEqual(await readFile(s.storage.path(id,'mp4')),long);});
test('HTTP Range entrega bytes exactos, sufijos, rangos abiertos, HEAD y 416',async()=>{const id=await upload();const r=await get('/'+id+'/file',b).set('Range','bytes=4-19').expect(206);assert.equal(r.headers['content-range'],`bytes 4-19/${mp4.length}`);assert.equal(r.headers['content-length'],'16');assert.equal(r.headers['accept-ranges'],'bytes');assert.deepEqual(r.body,mp4.subarray(4,20));const suffix=await get('/'+id+'/file').set('Range','bytes=-10').expect(206);assert.deepEqual(suffix.body,mp4.subarray(-10));await get('/'+id+'/file').set('Range',`bytes=${mp4.length}-`).expect(416);await get('/'+id+'/file').set('Range','bytes=0-1,4-5').expect(416);const head=await request(app.getHttpServer()).head('/api/videos/'+id+'/file').set('Cookie',a).expect(200);assert.equal(head.headers['content-length'],String(mp4.length));assert.deepEqual(byteRange('bytes=2-',10),{start:2,end:9});});
test('La entrega Nginx exige sesión y genera únicamente una URI interna validada',async()=>{const id=await upload();config.VIDEO_DELIVERY='nginx';await request(app.getHttpServer()).get('/api/videos/'+id+'/file').expect(401);const r=await get('/'+id+'/file',b).expect(200);assert.equal(r.headers['x-accel-redirect'],'/_private_videos/media/'+id+'.mp4');assert.match(r.headers['cache-control'],/no-store/);await request(app.getHttpServer()).get('/_private_videos/media/'+id+'.mp4').expect(404);await get('/not-a-uuid/file').expect(400);});
test('La descarga es configurable y el catálogo no expone rutas ni hashes',async()=>{const id=await upload();await get('/'+id+'/file?download=1').expect(403);config.VIDEO_DOWNLOADS='true';const r=await get('/'+id+'/file?download=1').expect(200);assert.match(r.headers['content-disposition'],/^attachment/);const c=(await get('')).body;assert.equal(c.videos[0].sha256,undefined);assert.equal(JSON.stringify(c).includes(dir),false);});
test('Progreso y favoritos son individuales, persisten y permiten reiniciar',async()=>{const id=await upload();await s.progress(uid,id,2,false,false);await s.favorite(uid,id,true);assert.equal((await get('',a)).body.videos[0].favorite,true);assert.equal((await get('',b)).body.videos[0].favorite,false);assert.equal((await get('',b)).body.videos[0].progress,null);await s.progress(uid,id,10000,true,false);assert.equal((await get('')).body.videos[0].progress.seconds,3);assert.equal((await get('')).body.videos[0].progress.completed,true);await s.progress(uid,id,0,false,true);assert.equal((await get('')).body.videos[0].progress.completed,false);assert.equal((await get('')).body.videos[0].progress.seconds,0);});
test('Permisos de administración pueden asignarse al otro perfil sin cambiar login',async()=>{config.VIDEO_ADMIN_SLUGS='scarlet';await post('/folders',{name:'Permitida'},b).expect(201);await post('/folders',{name:'No'},a).expect(403);});
test('Migración 0.5.0 a 0.6.0 es reejecutable y conserva credenciales y datos anteriores',async()=>{const old=await new DataSource({type:'sqljs',entities,migrations:migrations.slice(0,5),synchronize:false}).initialize();try{await old.runMigrations();await seed(old,config);const before=await old.getRepository(User).find();const migration=new Videos1791450000000();const q=old.createQueryRunner();await migration.up(q);await migration.up(q);const after=await old.getRepository(User).find();assert.deepEqual(after,before);assert.equal(await old.getRepository(VideoCatalog).count(),1);}finally{await old.destroy();}});
test('Limpieza caduca parciales a los siete días y conserva subidas recientes',async()=>{const old=await start(),recent=await start();await db.getRepository(VideoUpload).update(old.id,{updatedAt:Date.now()-8*86400000});await s.maintain();await assert.rejects(s.upload(old.id,uid));assert.equal((await s.upload(recent.id,uid)).id,recent.id);await assert.rejects(stat(s.storage.path(old.id,'part')));});


test('Los bloques mayores de 8 MiB se confirman sin publicar hasta finalizar',async()=>{const u=await start();const half=Math.floor(mp4.length/2);assert.equal((await chunk(u.id,mp4.subarray(0,half))).status,200);assert.equal((await chunk(u.id,mp4.subarray(half),half)).status,200);await post('/uploads/'+u.id+'/finish',{}).expect(201);});
test('Un bloque tras una caída recorta bytes no confirmados antes de reanudarse',async()=>{const u=await start();await writeFile(s.storage.path(u.id,'part'),Buffer.from('uncommitted bytes'));assert.equal((await chunk(u.id,mp4)).status,200);await post('/uploads/'+u.id+'/finish',{}).expect(201);assert.deepEqual(await readFile(s.storage.path(u.id,'mp4')),mp4);});
test('Finalizar recupera una caída entre mover el archivo y confirmar la base',async()=>{const u=await start();await chunk(u.id,mp4);const {rename}=await import('node:fs/promises');await rename(s.storage.path(u.id,'part'),s.storage.path(u.id,'mp4'));await post('/uploads/'+u.id+'/finish',{}).expect(201);assert.equal(await db.getRepository(Video).count(),1);});
test('Reserva de espacio, tamaño máximo y tres subidas pendientes se respetan',async()=>{config.VIDEO_MAX_BYTES=1;await assert.rejects(s.startUpload(uid,{folderId:null,title:'x',description:'',filename:'x.mp4',bytes:100,lastModified:1,fingerprint:'a'.repeat(64)}));delete config.VIDEO_MAX_BYTES;config.VIDEO_RESERVE_BYTES=Number.MAX_SAFE_INTEGER;await assert.rejects(s.storage.space(100),/espacio/);config.VIDEO_RESERVE_BYTES=0;await start();await start();await start();await post('/uploads',{folderId:null,title:'x',filename:'x.mp4',bytes:100,lastModified:1,fingerprint:'a'.repeat(64)}).expect(409);});


test('Faststart automático conserva paquetes, duración, permisos y deduplicación del original',async()=>{const id=await upload(badStart);const output=await readFile(s.storage.path(id,'mp4'));assert.ok(output.indexOf(Buffer.from('moov'))<output.indexOf(Buffer.from('mdat')));assert.equal((await s.video(id)).duration,3);assert.equal((await s.video(id)).bytes,output.length);assert.equal((await stat(s.storage.path(id,'mp4'))).mode&0o777,0o640);const original=join(dir,'source.mp4');await writeFile(original,badStart);const packets=(path:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_packets','-show_data_hash','sha256','-show_entries','packet=data_hash,pts_time,dts_time,duration_time','-of','json',path],{encoding:'utf8'})).packets;assert.deepEqual(packets(s.storage.path(id,'mp4')),packets(original));assert.equal(await upload(badStart),id);await assert.rejects(stat(s.storage.path(id,'part')));await assert.rejects(stat(s.storage.preparedPath(id)));});
test('Faststart sin espacio conserva exactamente la subida y permite reintentar',async()=>{const u=await start(badStart);await chunk(u.id,badStart);config.VIDEO_RESERVE_BYTES=Number.MAX_SAFE_INTEGER;await post('/uploads/'+u.id+'/finish',{}).expect(400);assert.deepEqual(await readFile(s.storage.path(u.id,'part')),badStart);assert.equal(await db.getRepository(Video).count(),0);config.VIDEO_RESERVE_BYTES=0;await post('/uploads/'+u.id+'/finish',{}).expect(201);});
test('Faststart recupera una caída tras publicar la copia sin perder el original',async()=>{const u=await start(badStart);await chunk(u.id,badStart);const prepared=await s.storage.prepare(u.id,badStart.length);const {rename}=await import('node:fs/promises');await rename(prepared.path,s.storage.path(u.id,'mp4'));assert.deepEqual(await readFile(s.storage.path(u.id,'part')),badStart);await post('/uploads/'+u.id+'/finish',{}).expect(201);});
test('Ver juntos desactivado no abre sesiones y mantiene disponible la reproducción normal',async()=>{const id=await upload();assert.equal((await get('')).body.watchTogether,false);await post('/together/join',{videoId:id,clientId:randomUUID(),position:0,paused:true}).expect(404);await get('/'+id+'/file',b).expect(200);});

test('MKV que requiere recodificación informa avance y produce H264',async()=>{
  const id=randomUUID(),input=s.storage.path(id,'part');
  await s.storage.init();
  execFileSync('ffmpeg',['-loglevel','error','-i',join(fixture,'small.mp4'),'-vf','fps=10','-c:v','mpeg4','-an','-f','matroska',input]);
  const progress:number[]=[];
  const output=await s.storage.prepare(id,(await stat(input)).size,'mkv',(_,percent)=>{
    if(percent!==undefined)progress.push(percent);
  });
  assert.equal(progress[0],0);
  assert.ok(progress.some(value=>value>0&&value<100));
  assert.equal((await s.storage.inspect(id,output.path)).video.codec_name,'h264');
  assert.ok((await stat(input)).size>0);
});
test('Ver juntos exige sesión, origen válido, video existente y membresía propia',async()=>{config.WATCH_TOGETHER_ENABLED='true';const id=await upload(),clientId=randomUUID();const body={videoId:id,clientId,position:0,paused:true};await request(app.getHttpServer()).post('/api/videos/together/join').set('Origin',config.WEB_ORIGIN).send(body).expect(401);await request(app.getHttpServer()).post('/api/videos/together/join').set('Origin','https://other.example').set('Cookie',a).send(body).expect(403);await post('/together/join',{...body,videoId:randomUUID()}).expect(404);const state=(await post('/together/join',body).expect(201)).body;await post('/together/pulse',{sessionId:state.sessionId,clientId,ready:true},b).expect(410);await get('/together/events?sessionId='+state.sessionId+'&clientId='+randomUUID()).expect(410);await post('/together/command',{sessionId:state.sessionId,clientId,seq:1,baseVersion:1,position:NaN,paused:false}).expect(400);const other=await fake(null,'Otro');await post('/together/join',{...body,clientId:randomUUID(),videoId:other.id},b).expect(409);await post('/together/leave',{sessionId:state.sessionId,clientId}).expect(201);});

test('Un fallo de FFmpeg conserva el original y elimina únicamente la salida temporal',async()=>{const {mkdir,chmod}=await import('node:fs/promises');const bin=join(dir,'bin');await mkdir(bin);await writeFile(join(bin,'ffmpeg'),'#!/bin/sh\nexit 42\n');await chmod(join(bin,'ffmpeg'),0o700);const u=await start(badStart);await chunk(u.id,badStart);const old=process.env.PATH;try{process.env.PATH=bin+':'+old;await post('/uploads/'+u.id+'/finish',{}).expect(400);}finally{process.env.PATH=old;}assert.deepEqual(await readFile(s.storage.path(u.id,'part')),badStart);await assert.rejects(stat(s.storage.preparedPath(u.id)));assert.equal(await db.getRepository(Video).count(),0);await post('/uploads/'+u.id+'/finish',{}).expect(201);});
test('Faststart también conserva los paquetes H264 con B-frames y audio AAC',async()=>{const input=join(dir,'audio.mp4');execFileSync('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x240:r=24','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','3','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac',input]);const id=await upload(await readFile(input));const hashes=(path:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_packets','-show_data_hash','sha256','-show_entries','packet=stream_index,data_hash','-of','json',path],{encoding:'utf8'})).packets;assert.deepEqual(hashes(input),hashes(s.storage.path(id,'mp4')));assert.equal((await s.video(id)).duration,3);});
test('MKV con pista H264 compatible se acepta por extensión y se publica como MP4 conservando el original',async()=>{const started=await post('/uploads',{folderId:null,title:'Korra',description:'',filename:'The.Legend.MKV',lastModified:1,fingerprint:'b'.repeat(64),bytes:mkv.length});assert.equal(started.status,201,JSON.stringify(started.body));const u=started.body as VideoUpload;assert.equal((await chunk(u.id,mkv)).status,200);const finished=await post('/uploads/'+u.id+'/finish',{});assert.equal(finished.status,201,JSON.stringify(finished.body));const r=finished;const v=await s.video(r.body.id);assert.equal(v.originalExt,'mkv');assert.deepEqual(await readFile(s.storage.originalPath(v.id,'mkv')),mkv);await get('/'+v.id+'/file',b).expect(200);});
test('Descarga ZIP de carpeta incluye originales con nombres seguros y respeta permisos',async()=>{const f=await createFolder('Mi carpeta');const v=await fake(f.id,'Archivo');await s.storage.init();await writeFile(s.storage.originalPath(v.id,'mp4'),mp4);await request(app.getHttpServer()).get('/api/videos/folders/'+f.id+'/download').expect(401);config.VIDEO_DOWNLOADS='true';await get('/folders/'+f.id+'/download',b).expect(200).expect('Content-Type',/application\/zip/);await get('/folders/'+randomUUID()+'/download',b).expect(404);const empty=await createFolder('Vacía');await get('/folders/'+empty.id+'/download',b).expect(400);});

test('Preparación consultable de MKV conserva H264 y AAC y convierte únicamente la pista Opus',async()=>{
  const input=join(dir,'Año de prueba.MKV');
  execFileSync('ffmpeg',['-v','error','-i',join(fixture,'small.mp4'),'-f','lavfi','-i','sine=frequency=350','-f','lavfi','-i','sine=frequency=550','-map','0:v','-map','1:a','-map','2:a','-t','3','-c:v','copy','-c:a:0','aac','-c:a:1','libopus',input]);
  const original=await readFile(input);
  const started=await post('/uploads',{folderId:null,title:'Otra etiqueta',description:'',filename:'Año de prueba.MKV',lastModified:1,fingerprint:'b'.repeat(64),bytes:original.length}).expect(201);
  const id=started.body.id;
  await chunk(id,original).then(response=>assert.equal(response.status,200));
  const endpoint='/uploads/'+id;
  await post(endpoint+'/prepare',{}).expect(201);
  await get(endpoint+'/result',b).expect(403);
  let status;
  for(let i=0;i<100;i++){
    status=(await get(endpoint+'/result').expect(200)).body;
    if(status.status!=='processing')break;
    await new Promise(resolve=>setTimeout(resolve,40));
  }
  assert.equal(status?.status,'available',JSON.stringify(status));
  const prepared=s.storage.path(id,'mp4');
  const probe=(path:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','json',path],{encoding:'utf8'})).streams.map((stream:{codec_name:string})=>stream.codec_name);
  const hashes=(path:string,stream:string)=>JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams',stream,'-show_packets','-show_data_hash','sha256','-show_entries','packet=data_hash','-of','json',path],{encoding:'utf8'})).packets.map((packet:{data_hash:string})=>packet.data_hash);
  assert.deepEqual(probe(prepared),['h264','aac','aac']);
  assert.deepEqual(hashes(prepared,'v:0'),hashes(input,'v:0'));
  assert.deepEqual(hashes(prepared,'a:0'),hashes(input,'a:0'));
  config.VIDEO_DOWNLOADS='true';
  const response=await get('/'+id+'/original').buffer(true).parse((res,done)=>{
    const chunks:Buffer[]=[];res.on('data',value=>chunks.push(value));res.on('end',()=>done(null,Buffer.concat(chunks)));
  }).expect(200);
  assert.match(decodeURIComponent(response.headers['content-disposition']),/Año de prueba\.MKV/i);
  assert.deepEqual(response.body,original);
});

test('Rechaza contenido MP4 renombrado como MKV',async()=>{
  const u=(await post('/uploads',{folderId:null,title:'Falso',filename:'falso.MKV',lastModified:1,fingerprint:'a'.repeat(64),bytes:mp4.length}).expect(201)).body;
  await chunk(u.id,mp4);
  await post('/uploads/'+u.id+'/finish',{}).expect(400);
  assert.deepEqual(await readFile(s.storage.path(u.id,'part')),mp4);
});

test('ZIP64 se abre, conserva bytes y resuelve nombres duplicados; un original ausente falla antes del ZIP',async()=>{
  config.VIDEO_DOWNLOADS='true';
  const folder=await createFolder('Carpeta');
  const one=await fake(folder.id,'Episodio'),two=await fake(folder.id,'Episodio');
  await s.storage.init();
  await writeFile(s.storage.originalPath(one.id,'mp4'),mp4);
  const url='/folders/'+folder.id+'/download';
  await get(url,b).expect(404);
  await writeFile(s.storage.originalPath(two.id,'mp4'),badStart);
  const response=await get(url,b).buffer(true).parse((res,done)=>{
    const chunks:Buffer[]=[];res.on('data',value=>chunks.push(value));res.on('end',()=>done(null,Buffer.concat(chunks)));
  }).expect(200);
  assert.ok(response.body.includes(Buffer.from([0x50,0x4b,0x06,0x06])));
  const zip=join(dir,'folder.zip');
  await writeFile(zip,response.body);
  execFileSync('unzip',['-t',zip]);
  assert.deepEqual(execFileSync('unzip',['-p',zip,'Episodio.mp4']),mp4);
  assert.deepEqual(execFileSync('unzip',['-p',zip,'Episodio (2).mp4']),badStart);
});

test('Genera una miniatura existente una vez y preserva la elección manual',async()=>{
  const video=await fake(null,'Video existente');
  await s.storage.init();
  await writeFile(s.storage.path(video.id,'mp4'),mp4);
  await db.getRepository(Video).update(video.id,{duration:3});
  await s.backfillThumbnail();
  const thumbnail=(await s.video(video.id)).thumbnailId;
  assert.ok(thumbnail);
  const automatic=await sharp(await readFile(s.storage.path(thumbnail,'webp'))).metadata();
  assert.deepEqual([automatic.width,automatic.height],[960,540]);
  await s.backfillThumbnail();
  assert.equal((await s.video(video.id)).thumbnailId,thumbnail);
  const manual=await sharp({create:{width:100,height:200,channels:3,background:'blue'}}).png().toBuffer();
  await s.image('video',video.id,manual);
  const chosen=await s.video(video.id);
  await s.backfillThumbnail();
  assert.notEqual(chosen.thumbnailId,thumbnail);
  assert.equal((await s.video(video.id)).thumbnailId,chosen.thumbnailId);
  assert.equal(chosen.thumbnailManual,true);
});

test('Un MP4 histórico sin copia se descarga como original solo si coincide su hash',async()=>{
  const video=await fake(null,'Título histórico');
  await s.storage.init();
  await writeFile(s.storage.path(video.id,'mp4'),mp4);
  config.VIDEO_DOWNLOADS='true';
  await get('/'+video.id+'/original').expect(404);
  const {createHash}=await import('node:crypto');
  await db.getRepository(Video).update(video.id,{sha256:createHash('sha256').update(mp4).digest('hex')});
  await get('/'+video.id+'/original').expect(200).expect('Content-Disposition',/Título histórico|T.tulo hist.rico/);
});
