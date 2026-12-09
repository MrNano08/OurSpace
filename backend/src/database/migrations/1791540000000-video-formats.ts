import { MigrationInterface,QueryRunner,TableColumn } from 'typeorm';

export class VideoFormats1791540000000 implements MigrationInterface {
  async up(q:QueryRunner){
    if(await q.hasTable('videos')){
      const table=await q.getTable('videos');
      if(!table?.findColumnByName('originalExt'))await q.addColumn('videos',new TableColumn({name:'originalExt',type:'varchar',length:'10',isNullable:false,default:"'mp4'"}));
      if(!table?.findColumnByName('thumbnailManual'))await q.addColumn('videos',new TableColumn({name:'thumbnailManual',type:'boolean',isNullable:false,default:false}));
    }
    if(await q.hasTable('video_uploads')){
      const table=await q.getTable('video_uploads');
      if(!table?.findColumnByName('status'))await q.addColumn('video_uploads',new TableColumn({name:'status',type:'varchar',length:'24',isNullable:false,default:"'transfer'"}));
      if(!table?.findColumnByName('error'))await q.addColumn('video_uploads',new TableColumn({name:'error',type:'text',isNullable:true}));
    }
  }
  async down(q:QueryRunner){
    for(const [table,column] of [['video_uploads','error'],['video_uploads','status'],['videos','thumbnailManual'],['videos','originalExt']] as const){
      if(await q.hasColumn(table,column))await q.dropColumn(table,column);
    }
  }
}
