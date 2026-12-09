import { MigrationInterface,QueryRunner,TableColumn } from 'typeorm';

export class VideoOriginalName1791550000000 implements MigrationInterface {
  async up(q:QueryRunner){
    if(!await q.hasColumn('videos','originalName')){
      await q.addColumn('videos',new TableColumn({name:'originalName',type:'varchar',length:'255',isNullable:true}));
    }
  }
  async down(q:QueryRunner){
    if(await q.hasColumn('videos','originalName'))await q.dropColumn('videos','originalName');
  }
}
