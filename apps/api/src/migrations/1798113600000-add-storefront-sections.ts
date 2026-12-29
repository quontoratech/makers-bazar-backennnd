import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class AddStorefrontSections1798113600000 implements MigrationInterface {
    async up(queryRunner: QueryRunner): Promise<void> {
        const timestamp = queryRunner.connection.options.type === 'postgres' ? 'timestamp' : 'datetime';
        await queryRunner.createTable(new Table({
            name: 'marketplace_storefront_section',
            columns: [
                { name: 'id', type: 'integer', isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
                { name: 'createdAt', type: timestamp, default: 'CURRENT_TIMESTAMP' },
                { name: 'updatedAt', type: timestamp, default: 'CURRENT_TIMESTAMP' },
                { name: 'channelId', type: 'varchar' },
                { name: 'pageKey', type: 'varchar' },
                { name: 'categoryCards', type: 'text' },
                { name: 'updatedByUserId', type: 'varchar', isNullable: true },
            ],
        }), true);
        const table = await queryRunner.getTable('marketplace_storefront_section');
        if (!table?.indices.some(index => index.name === 'IDX_storefront_section_channel_page')) {
            await queryRunner.createIndex('marketplace_storefront_section', new TableIndex({
                name: 'IDX_storefront_section_channel_page', columnNames: ['channelId', 'pageKey'], isUnique: true,
            }));
        }
    }
    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.dropTable('marketplace_storefront_section', true);
    }
}
