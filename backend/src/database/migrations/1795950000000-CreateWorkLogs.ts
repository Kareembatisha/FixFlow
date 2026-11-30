import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateWorkLogs1795950000000 implements MigrationInterface {
    name = 'CreateWorkLogs1795950000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "work_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "workOrderId" uuid NOT NULL, "authorId" uuid NOT NULL, "note" text NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_f4f3234af57451baa20576887be" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_2f2fa8077015e1cb4469747176" ON "work_logs" ("workOrderId") `);
        await queryRunner.query(`ALTER TABLE "work_logs" ADD CONSTRAINT "FK_2f2fa8077015e1cb44697471765" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "work_logs" ADD CONSTRAINT "FK_4c6a9756f7527c77eda35147a6c" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "work_logs" DROP CONSTRAINT "FK_4c6a9756f7527c77eda35147a6c"`);
        await queryRunner.query(`ALTER TABLE "work_logs" DROP CONSTRAINT "FK_2f2fa8077015e1cb44697471765"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2f2fa8077015e1cb4469747176"`);
        await queryRunner.query(`DROP TABLE "work_logs"`);
    }

}
