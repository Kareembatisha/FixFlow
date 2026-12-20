import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateAttachments1796081690870 implements MigrationInterface {
    name = 'CreateAttachments1796081690870'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."attachments_category_enum" AS ENUM('before', 'after', 'other')`);
        await queryRunner.query(`CREATE TABLE "attachments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "workOrderId" uuid NOT NULL, "uploadedById" uuid NOT NULL, "originalName" character varying(255) NOT NULL, "storedName" character varying(255) NOT NULL, "mimeType" character varying(100) NOT NULL, "size" integer NOT NULL, "category" "public"."attachments_category_enum" NOT NULL DEFAULT 'other', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_7e4d0b39ec97b1c3eda954a2081" UNIQUE ("storedName"), CONSTRAINT "PK_5e1f050bcff31e3084a1d662412" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_1cf934d8cdb4a7332fdb307fe6" ON "attachments"  ("workOrderId") `);
        await queryRunner.query(`ALTER TABLE "attachments" ADD CONSTRAINT "FK_1cf934d8cdb4a7332fdb307fe6e" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attachments" ADD CONSTRAINT "FK_a436b9dc8304f58060e905eb705" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "attachments" DROP CONSTRAINT "FK_a436b9dc8304f58060e905eb705"`);
        await queryRunner.query(`ALTER TABLE "attachments" DROP CONSTRAINT "FK_1cf934d8cdb4a7332fdb307fe6e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_1cf934d8cdb4a7332fdb307fe6"`);
        await queryRunner.query(`DROP TABLE "attachments"`);
        await queryRunner.query(`DROP TYPE "public"."attachments_category_enum"`);
    }

}
