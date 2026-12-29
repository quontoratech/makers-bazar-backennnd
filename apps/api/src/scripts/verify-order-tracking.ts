import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Order, RequestContext, TransactionalConnection } from '@vendure/core';
import { DataSource, Table } from 'typeorm';
import { AddCourierTracking1798333800000 } from '../migrations/1798333800000-add-courier-tracking';
import { normalizeShipmentTracking, safeCourierTrackingUrl } from '../plugins/marketplace/modules/order/shipment-tracking';
import { OrderType } from '@vendure/common/lib/generated-types';
import { MarketplaceOrderService } from '../plugins/marketplace/modules/order/services/marketplace-order.service';

async function main() {
    const previous = { marketplaceTrackingCode: 'OLD123' };
    assert.equal(normalizeShipmentTracking({}, previous).marketplaceTrackingCode, 'OLD123');
    assert.deepEqual(normalizeShipmentTracking({ trackingCode: ' ID123 ', courierName: ' Courier QA ', trackingUrl: ' https://courier.example/track?id=ID123 ' }, previous, true), {
        marketplaceTrackingCode: 'ID123', marketplaceCourierName: 'Courier QA', marketplaceTrackingUrl: 'https://courier.example/track?id=ID123',
    });
    assert.throws(() => normalizeShipmentTracking({ courierName: 'Courier' }, {}, true));
    assert.throws(() => normalizeShipmentTracking({ trackingCode: 'X'.repeat(161) }, {}));
    assert.throws(() => normalizeShipmentTracking({ trackingCode: 'ID\n123' }, {}));
    for (const trackingUrl of ['javascript:alert(1)', 'data:text/html,unsafe', 'http://courier.example/', 'https://user:password@courier.example/', 'not a url']) {
        assert.equal(safeCourierTrackingUrl(trackingUrl), undefined);
        assert.throws(() => normalizeShipmentTracking({ trackingCode: 'ID123', courierName: 'Courier', trackingUrl }, {}, true));
    }
    const database = new DataSource({ type: 'better-sqlite3', database: ':memory:' });
    await database.initialize();
    try {
        const runner = database.createQueryRunner();
        await runner.createTable(new Table({ name: 'order', columns: [{ name: 'id', type: 'integer', isPrimary: true }, { name: 'customFieldsMarketplacetrackingcode', type: 'varchar', isNullable: true }] }));
        await runner.query(`INSERT INTO "order" (id, "customFieldsMarketplacetrackingcode") VALUES (1, 'LEGACY123')`);
        const migration = new AddCourierTracking1798333800000();
        await migration.up(runner); await migration.up(runner);
        assert(await runner.hasColumn('order', 'customFieldsMarketplacecouriername'));
        assert(await runner.hasColumn('order', 'customFieldsMarketplacetrackingurl'));
        await migration.down(runner); await migration.down(runner);
        assert.equal((await runner.query('SELECT * FROM "order"'))[0].customFieldsMarketplacetrackingcode, 'LEGACY123');
    } finally { await database.destroy(); }
    const stamp = new Date('2026-12-27T00:00:00Z');
    const line = { productVariant: { product: { customFields: { marketplaceType: 'PERISHABLE' } } } };
    const makeSeller = (id: number, channel: number, status: string) => ({ id, code: `SELLER${id}`, state: 'PaymentAuthorized', active: false, lines: [line], channels: [{ id: channel }], customFields: { marketplaceStatus: status, marketplaceStatusUpdatedAt: stamp, marketplaceStatusNote: 'private note' }, updatedAt: stamp }) as unknown as Order;
    const shipments = [makeSeller(2, 2, 'CONFIRMED'), makeSeller(3, 3, 'DISPATCHED')];
    shipments[1]!.customFields = { ...shipments[1]!.customFields, marketplaceTrackingCode: 'COURIER123', marketplaceCourierName: 'Courier QA', marketplaceTrackingUrl: 'https://courier.example/track?id=COURIER123' } as typeof shipments[1]['customFields'];
    let root: Order | null = { id: 1, code: 'ORDERTRACK1234567', type: OrderType.Aggregate, state: 'PaymentAuthorized', active: false, orderPlacedAt: stamp, updatedAt: stamp, channels: [{ id: 1 }], lines: [line], sellerOrders: shipments, totalWithTax: 20000, payments: [], customer: { emailAddress: 'private@example.invalid', phoneNumber: 'private-phone', firstName: 'Private buyer' }, shippingAddress: { fullName: 'Private buyer', streetLine1: 'Private address' }, customFields: { marketplaceGuestSessionId: 'private-session', marketplaceCustomerNotes: 'private instructions' } } as unknown as Order;
    const conditions: string[] = [];
    const builder = { where(condition: string) { conditions.push(condition); return this; }, andWhere(condition: string) { conditions.push(condition); return this; }, orderBy() { return this; }, leftJoinAndSelect() { return this; }, getOne: async () => root, getMany: async () => shipments };
    const connection = { getRepository: (_ctx: unknown, entity: unknown) => entity === Order ? { createQueryBuilder: () => builder } : { find: async () => [{ channelId: '2', shopName: 'Maker A' }, { channelId: '3', shopName: 'Maker B' }] } } as unknown as TransactionalConnection;
    const service = Reflect.construct(MarketplaceOrderService, [connection, ...Array(20).fill(undefined)]) as MarketplaceOrderService;
    const ctx = { channelId: '1' } as unknown as RequestContext;
    const result = await service.trackPublicOrder(ctx, ' ordertrack1234567 ');
    assert.ok(result); assert.equal(result.status, 'PARTIALLY_DISPATCHED'); assert.equal(result.paymentStatus, 'AWAITING_CONFIRMATION');
    assert.equal(result.shipments[1]!.trackingCode, 'COURIER123');
    assert.equal(result.shipments[1]!.courierName, 'Courier QA');
    assert.equal(result.shipments[1]!.trackingUrl, 'https://courier.example/track?id=COURIER123');
    assert.deepEqual(Object.keys(result.shipments[1]!).sort(), ['vendorName','fulfillmentType','status','statusLabel','statusMessage','updatedAt','trackingCode','courierName','trackingUrl'].sort());
    assert.deepEqual(result.shipments.map(item => item.vendorName), ['Maker A', 'Maker B']);
    assert.ok(conditions.some(condition => condition.includes('orderChannels.id')));
    assert.ok(conditions.some(condition => condition.includes('order.active')));
    assert.ok(conditions.some(condition => condition.includes('order.orderPlacedAt IS NOT NULL')));
    assert.deepEqual(Object.keys(result).sort(), ['code', 'placedAt', 'status', 'statusLabel', 'statusMessage', 'paymentStatus', 'paymentLabel', 'updatedAt', 'shipments'].sort());
    assert.ok(!JSON.stringify(result).includes('private'), 'Public tracking must not return customer, address, notes, session or receipt information');
    // A correction must preserve fulfillment state and never replay status/financial effects.
    const serviceInternals = service as any;
    const originalMap = serviceInternals.mapOrders;
    serviceInternals.activeVendor = async () => ({ channelId: '3' });
    serviceInternals.mapOrders = async (_ctx: unknown, orders: Order[]) => orders.map(item => ({ id: item.id, state: item.state, ...item.customFields }));
    serviceInternals.transitionSellerStatusLocked = () => { throw new Error('Status transition must not run for a tracking correction'); };
    const originalRoot = root;
    const originalGetRepository = connection.getRepository.bind(connection);
    let saved = 0;
    (connection as any).getRepository = (_ctx: unknown, entity: unknown) => entity === Order ? { createQueryBuilder: () => builder, save: async () => { saved++; } } : originalGetRepository(_ctx as any, entity as any);
    root = shipments[1]!;
    const correction = { orderId: String(root.id), status: 'DISPATCHED', trackingOnly: true, courierName: 'Corrected courier', trackingCode: 'NEW456', trackingUrl: 'https://courier.example/track?id=NEW456' };
    await serviceInternals.updateVendorStatusLocked(ctx, correction);
    assert.equal(saved, 1);
    assert.equal((root.customFields as any).marketplaceStatus, 'DISPATCHED');
    assert.equal((root.customFields as any).marketplaceTrackingCode, 'NEW456');
    assert.equal(root.state, 'PaymentAuthorized');
    await assert.rejects(serviceInternals.updateVendorStatusLocked(ctx, { ...correction, status: 'DELIVERED' }));
    root = null;
    await assert.rejects(serviceInternals.updateVendorStatusLocked(ctx, correction), 'An order outside the vendor channel must be rejected');
    root = originalRoot;
    serviceInternals.mapOrders = originalMap;
    for (const shipment of shipments) shipment.customFields = { ...shipment.customFields, marketplaceStatus: 'DELIVERED' };
    assert.equal((await service.trackPublicOrder(ctx, 'ORDERTRACK1234567'))?.status, 'DELIVERED');
    shipments[0]!.customFields = { marketplaceStatus: 'CANCELLED' };
    assert.equal((await service.trackPublicOrder(ctx, 'ORDERTRACK1234567'))?.status, 'PARTIALLY_CANCELLED');
    root!.state = 'Cancelled';
    assert.equal((await service.trackPublicOrder(ctx, 'ORDERTRACK1234567'))?.status, 'CANCELLED');
    root = null;
    assert.equal(await service.trackPublicOrder(ctx, 'NOTFOUND12345678'), null);
    for (const invalid of ['', '123', '123456789', '<script>', 'x'.repeat(65)]) await assert.rejects(service.trackPublicOrder(ctx, invalid));
    console.log('Order tracking verified: courier validation, safe links, reversible migration, corrections without status side effects, closed public projection, live seller progress, aggregate status, cancellation, missing/invalid references and required channel/draft filters.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
