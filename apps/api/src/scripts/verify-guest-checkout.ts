import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Order, RequestContext } from '@vendure/core';
import { DataSource, Table } from 'typeorm';
import { MarketplaceOrderAccessStrategy, guestCheckoutSupportsProduct } from '../plugins/marketplace/modules/vendor/config/marketplace-order-access.strategy';
import { AddGuestOrderSession1798330200000 } from '../migrations/1798330200000-add-guest-order-session';

async function main() {
    const strategy = new MarketplaceOrderAccessStrategy();
    const ctx = (userId?: string, sessionId?: string) => ({ activeUserId: userId, session: sessionId ? { id: sessionId } : undefined }) as RequestContext;
    const guest = { customFields: { marketplaceGuestSessionId: 'guest-session-a' }, customer: {} } as unknown as Order;
    const registered = { customFields: {}, customer: { user: { id: 'customer-a' } } } as unknown as Order;
    assert.equal(strategy.canAccessOrder(ctx(undefined, 'guest-session-a'), guest), true);
    assert.equal(strategy.canAccessOrder(ctx(undefined, 'guest-session-b'), guest), false);
    assert.equal(strategy.canAccessOrder(ctx(), guest), false);
    assert.equal(strategy.canAccessOrder(ctx('customer-a', 'guest-session-a'), guest), false);
    assert.equal(strategy.canAccessOrder(ctx('customer-a'), registered), true);
    assert.equal(strategy.canAccessOrder(ctx('customer-b'), registered), false);
    assert.equal(strategy.canAccessOrder(ctx(undefined, 'guest-session-a'), registered), false);
    assert.equal(strategy.canAccessOrder(ctx(), { customFields: {}, customer: {} } as Order), false);
    assert.equal(guestCheckoutSupportsProduct('PHYSICAL'), true);
    assert.equal(guestCheckoutSupportsProduct('PERISHABLE'), true);
    for (const type of ['DIGITAL', 'SERVICE', 'WORKSHOP', 'EVENT', '', undefined]) assert.equal(guestCheckoutSupportsProduct(type), false);
    const db = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
    await db.initialize();
    try {
        const runner = db.createQueryRunner();
        await runner.createTable(new Table({ name: 'order', columns: [{ name: 'id', type: 'integer', isPrimary: true }, { name: 'code', type: 'varchar' }] }));
        await runner.query('INSERT INTO "order" (id, code) VALUES (1, ?)', ['existing-order']);
        const migration = new AddGuestOrderSession1798330200000();
        await migration.up(runner); await migration.up(runner);
        assert.equal(await runner.hasColumn('order', 'customFieldsMarketplaceguestsessionid'), true);
        assert.equal((await runner.query('SELECT code FROM "order" WHERE id=1'))[0].code, 'existing-order');
        await migration.down(runner); await migration.down(runner);
        assert.equal(await runner.hasColumn('order', 'customFieldsMarketplaceguestsessionid'), false);
        assert.equal((await runner.query('SELECT code FROM "order" WHERE id=1'))[0].code, 'existing-order');
        await runner.release();
    } finally { await db.destroy(); }
    console.log('Guest checkout verified: anonymous receipt isolation, registered owner access, account-bound product restrictions, and reversible migration without changing existing orders.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
