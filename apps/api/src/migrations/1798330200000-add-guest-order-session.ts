import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddGuestOrderSession1798330200000 implements MigrationInterface {
    private readonly column = 'customFieldsMarketplaceguestsessionid';
    async up(queryRunner: QueryRunner): Promise<void> {
        if (!await queryRunner.hasColumn('order', this.column)) {
            await queryRunner.addColumn('order', new TableColumn({ name: this.column, type: 'varchar', isNullable: true }));
        }
    }
    async down(queryRunner: QueryRunner): Promise<void> {
        if (await queryRunner.hasColumn('order', this.column)) await queryRunner.dropColumn('order', this.column);
    }
}
