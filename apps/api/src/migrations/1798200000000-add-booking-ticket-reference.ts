import { MigrationInterface, QueryRunner, TableColumn, TableIndex } from 'typeorm';
export class AddBookingTicketReference1798200000000 implements MigrationInterface {
    async up(runner: QueryRunner): Promise<void> {
        if (!await runner.hasColumn('marketplace_booking', 'ticketReference')) await runner.addColumn('marketplace_booking', new TableColumn({ name: 'ticketReference', type: 'varchar', isNullable: true }));
        const table = await runner.getTable('marketplace_booking');
        if (!table?.indices.some(index => index.name === 'IDX_booking_ticket_reference')) await runner.createIndex('marketplace_booking', new TableIndex({ name: 'IDX_booking_ticket_reference', columnNames: ['ticketReference'], isUnique: true }));
    }
    async down(runner: QueryRunner): Promise<void> {
        const table = await runner.getTable('marketplace_booking');
        const index = table?.indices.find(item => item.name === 'IDX_booking_ticket_reference');
        if (index) await runner.dropIndex('marketplace_booking', index);
        if (await runner.hasColumn('marketplace_booking', 'ticketReference')) await runner.dropColumn('marketplace_booking', 'ticketReference');
    }
}
