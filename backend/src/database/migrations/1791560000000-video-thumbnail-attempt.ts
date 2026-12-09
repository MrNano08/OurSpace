import { MigrationInterface,QueryRunner,TableColumn } from 'typeorm';

export class VideoThumbnailAttempt1791560000000 implements MigrationInterface {
  async up(q:QueryRunner){
    if(!await q.hasColumn('videos','thumbnailAttempted')){
      await q.addColumn('videos',new TableColumn({name:'thumbnailAttempted',type:'boolean',default:false}));
    }
  }
  async down(q:QueryRunner){
    if(await q.hasColumn('videos','thumbnailAttempted'))await q.dropColumn('videos','thumbnailAttempted');
  }
}
