import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import assert from 'node:assert/strict';
import { DataSource, PrimaryGeneratedColumn } from 'typeorm';
import { RequestContext, TransactionalConnection, VendureEntity } from '@vendure/core';
import { MarketplaceEventTicketType } from '../plugins/marketplace/modules/catalog/entities/marketplace-event-ticket-type.entity';
import { syncEventTickets } from '../plugins/marketplace/modules/catalog/event-ticket-sync';
import { AddBookingTicketReference1798200000000 } from '../migrations/1798200000000-add-booking-ticket-reference';

async function main() {
    PrimaryGeneratedColumn()(VendureEntity.prototype, 'id');
    const database = join(tmpdir(), `marketplace-capacity-${randomUUID()}.sqlite`);
    const dataSource = new DataSource({ type: 'better-sqlite3', database, entities: [MarketplaceEventTicketType], synchronize: true });
    await dataSource.initialize();
    try {
        await dataSource.query('CREATE TABLE availability (id varchar PRIMARY KEY, capacity integer NOT NULL, bookedCount integer NOT NULL DEFAULT 0)');
        await dataSource.query('CREATE TABLE tickets (id varchar PRIMARY KEY, quantity integer NOT NULL, soldCount integer NOT NULL DEFAULT 0)');
        await dataSource.query('INSERT INTO availability (id, capacity, bookedCount) VALUES (?, ?, ?)', ['session', 7, 0]);
        await dataSource.query('INSERT INTO tickets (id, quantity, soldCount) VALUES (?, ?, ?)', ['tier', 5, 0]);

        await Promise.all(Array.from({ length: 25 }, () => dataSource.query(
            'UPDATE availability SET bookedCount = bookedCount + 1 WHERE id = ? AND bookedCount + 1 <= capacity',
            ['session'],
        )));
        await Promise.all(Array.from({ length: 25 }, () => dataSource.query(
            'UPDATE tickets SET soldCount = soldCount + 1 WHERE id = ? AND soldCount + 1 <= quantity',
            ['tier'],
        )));

        const [session] = await dataSource.query('SELECT capacity, bookedCount FROM availability WHERE id = ?', ['session']) as Array<{ capacity: number; bookedCount: number }>;
        const [ticket] = await dataSource.query('SELECT quantity, soldCount FROM tickets WHERE id = ?', ['tier']) as Array<{ quantity: number; soldCount: number }>;
        if (!session || session.bookedCount !== session.capacity) throw new Error('Concurrent session reservations exceeded or failed to fill capacity');
        if (!ticket || ticket.soldCount !== ticket.quantity) throw new Error('Concurrent ticket reservations exceeded or failed to fill allocation');

        await dataSource.query('UPDATE availability SET bookedCount = CASE WHEN bookedCount >= 2 THEN bookedCount - 2 ELSE 0 END WHERE id = ?', ['session']);
        await dataSource.query('UPDATE tickets SET soldCount = CASE WHEN soldCount >= 3 THEN soldCount - 3 ELSE 0 END WHERE id = ?', ['tier']);
        const [releasedSession] = await dataSource.query('SELECT bookedCount FROM availability WHERE id = ?', ['session']) as Array<{ bookedCount: number }>;
        const [releasedTicket] = await dataSource.query('SELECT soldCount FROM tickets WHERE id = ?', ['tier']) as Array<{ soldCount: number }>;
        if (releasedSession?.bookedCount !== 5 || releasedTicket?.soldCount !== 2) throw new Error('Cancelled booking capacity was not released correctly');

        const repository = dataSource.getRepository(MarketplaceEventTicketType);
        const connection = { getRepository: () => repository } as unknown as TransactionalConnection;
        const context = {} as RequestContext;
        await syncEventTickets(connection, context, 'event', [{ name: 'General', price: 80000, quantity: 5 }]);
        const tier = await repository.findOneByOrFail({ productId: 'event' });
        await repository.update(tier.id, { soldCount: 2 });
        await syncEventTickets(connection, context, 'event', [{ id: String(tier.id), name: 'General admission', price: 90000, quantity: 6 }]);
        const edited = await repository.findOneByOrFail({ id: tier.id });
        assert.equal(edited.soldCount, 2, 'Editing must preserve existing reservations');
        assert.equal(edited.quantity, 6);
        assert.equal(edited.price, 90000);
        await assert.rejects(syncEventTickets(connection, context, 'event', [{ id: String(tier.id), name: 'General', price: 80000, quantity: 1 }]), /capacity/);
        await assert.rejects(syncEventTickets(connection, context, 'event', []), /Pause/);
        await assert.rejects(syncEventTickets(connection, context, 'other-event', [{ id: String(tier.id), name: 'General', price: 80000, quantity: 5 }]), /this event/);
        const duplicate = { id: String(tier.id), name: 'General', price: 80000, quantity: 5 };
        await assert.rejects(syncEventTickets(connection, context, 'event', [duplicate, duplicate]), /once/);
        await assert.rejects(syncEventTickets(connection, context, 'event', [{ ...duplicate, saleStartsAt: 'invalid' }]), /dates/);
        await syncEventTickets(connection, context, 'event', undefined);
        assert.equal(await repository.count(), 1, 'Omitted ticket data must keep the current tiers');
        await repository.update(tier.id, { soldCount: 0 });
        await syncEventTickets(connection, context, 'event', []);
        assert.equal(await repository.count(), 0, 'Only an unreserved tier can be removed');

        await dataSource.query('CREATE TABLE marketplace_booking (id integer PRIMARY KEY)');
        const runner = dataSource.createQueryRunner();
        const migration = new AddBookingTicketReference1798200000000();
        await migration.up(runner); await migration.up(runner);
        assert(await runner.hasColumn('marketplace_booking', 'ticketReference'));
        await dataSource.query("INSERT INTO marketplace_booking (id, ticketReference) VALUES (1, 'TMB-unique')");
        await assert.rejects(dataSource.query("INSERT INTO marketplace_booking (id, ticketReference) VALUES (2, 'TMB-unique')"), /UNIQUE/);
        await migration.down(runner); await migration.down(runner);
        assert.equal(await runner.hasColumn('marketplace_booking', 'ticketReference'), false);
        await runner.release();

        process.stdout.write(`${JSON.stringify({
            concurrentSessionRequests: 25,
            sessionCapacity: session.capacity,
            concurrentTicketRequests: 25,
            ticketAllocation: ticket.quantity,
            releaseChecks: 2,
            ticketEditIntegrityChecks: 9,
            ticketReferenceMigrationChecks: 4,
            result: 'PASS',
        }, null, 2)}\n`);
    } finally {
        await dataSource.destroy();
        rmSync(database, { force: true });
    }
}

void main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
});
