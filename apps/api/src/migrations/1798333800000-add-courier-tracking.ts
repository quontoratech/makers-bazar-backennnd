import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddCourierTracking1798333800000 implements MigrationInterface {
    private readonly columns = [
        { name: 'customFieldsMarketplacecouriername', type: 'varchar' },
        { name: 'customFieldsMarketplacetrackingurl', type: 'text' },
    ];
    async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of this.columns) if (!await queryRunner.hasColumn('order', column.name)) {
            await queryRunner.addColumn('order', new TableColumn({ ...column, isNullable: true }));
        }
    }
    async down(queryRunner: QueryRunner): Promise<void> {
        for (const column of [...this.columns].reverse()) if (await queryRunner.hasColumn('order', column.name)) await queryRunner.dropColumn('order', column.name);
    }
}
