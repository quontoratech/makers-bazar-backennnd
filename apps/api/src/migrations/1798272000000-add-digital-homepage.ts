import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class AddDigitalHomepage1798272000000 implements MigrationInterface {
    async up(queryRunner: QueryRunner): Promise<void> {
        const timestamp = queryRunner.connection.options.type === 'postgres' ? 'timestamp' : 'datetime';
        await queryRunner.createTable(new Table({ name: 'marketplace_digital_homepage', columns: [
            { name: 'id', type: 'integer', isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
            { name: 'createdAt', type: timestamp, default: 'CURRENT_TIMESTAMP' },
            { name: 'updatedAt', type: timestamp, default: 'CURRENT_TIMESTAMP' },
            { name: 'channelId', type: 'varchar' }, { name: 'settings', type: 'text' },
            { name: 'updatedByUserId', type: 'varchar', isNullable: true },
        ] }), true);
        const table = await queryRunner.getTable('marketplace_digital_homepage');
        if (!table?.indices.some(index => index.name === 'IDX_digital_homepage_channel')) {
            await queryRunner.createIndex('marketplace_digital_homepage', new TableIndex({ name: 'IDX_digital_homepage_channel', columnNames: ['channelId'], isUnique: true }));
        }
    }
    async down(queryRunner: QueryRunner): Promise<void> { await queryRunner.dropTable('marketplace_digital_homepage', true); }
}
