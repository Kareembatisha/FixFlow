import { MigrationInterface, QueryRunner } from "typeorm";

export class AddReportIndexes1796158449911 implements MigrationInterface {
    name = 'AddReportIndexes1796158449911'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE INDEX "IDX_9b60d09e7fd4ea588293b3024d" ON "service_requests"  ("createdAt") `);
        await queryRunner.query(`CREATE INDEX "IDX_95589f252d90ff307600981a4d" ON "work_orders"  ("technicianId") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_95589f252d90ff307600981a4d"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9b60d09e7fd4ea588293b3024d"`);
    }

}
