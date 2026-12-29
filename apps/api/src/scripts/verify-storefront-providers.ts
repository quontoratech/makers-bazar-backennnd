import 'reflect-metadata';
import assert from 'node:assert/strict';
import { RequestContext, TransactionalConnection } from '@vendure/core';
import { DataSource } from 'typeorm';
import { MarketplaceStorefrontProviderService } from '../plugins/marketplace/modules/catalog/services/marketplace-storefront-provider.service';
import { MarketplaceStorefrontProviders } from '../plugins/marketplace/modules/catalog/entities/marketplace-storefront-providers.entity';
import { MarketplaceCategoryService } from '../plugins/marketplace/modules/catalog/services/marketplace-category.service';
import { VendorProfile } from '../plugins/marketplace/modules/vendor/entities/vendor-profile.entity';
import { RoleApplicationService } from '../plugins/marketplace/modules/applications/services/role-application.service';
import { RoleApplication } from '../plugins/marketplace/modules/applications/entities/role-application.entity';
import { vendorPermission } from '../plugins/marketplace/permissions';
import { VendorService } from '../plugins/marketplace/modules/vendor/services/vendor.service';
import { AddStorefrontProviders1798120800000 } from '../migrations/1798120800000-add-storefront-providers';

async function main() {
    const records = new Map<string, any>();
    const approved = { status: 'APPROVED', paused: false, enforcementStatus: 'ACTIVE', channelId: '10', categories: ['services/photography'], ownerEmailAddress: 'private@example.test', ratingAverage: 4.8, ratingCount: 3 };
    let vendors: any[] = [
        { ...approved, id: '1', slug: 'studio', shopName: 'Studio', bannerUrl: '/studio.webp', description: 'Photography\nStory' },
        { ...approved, id: '2', slug: 'caterer', shopName: 'Caterer', categories: ['Services'] },
        { ...approved, id: '3', status: 'PENDING' }, { ...approved, id: '4', paused: true },
        { ...approved, id: '5', channelId: undefined }, { ...approved, id: '6', categories: ['Food'] },
        { ...approved, id: '7', enforcementStatus: 'RESTRICTED' }, { ...approved, id: '8', removedAt: new Date() },
    ];
    const settings = { findOne: async ({ where }: any) => records.get(`${where.channelId}:${where.pageKey}`) ?? null,
        upsert: async (value: any) => records.set(`${value.channelId}:${value.pageKey}`, structuredClone(value)) };
    const vendorRepo = { find: async ({ where }: any = {}) => where?.id ? vendors.filter(vendor => where.id.value.includes(vendor.id)) : vendors };
    const connection = { getRepository: (_ctx: unknown, entity: unknown) => entity === MarketplaceStorefrontProviders ? settings : entity === VendorProfile ? vendorRepo : undefined } as unknown as TransactionalConnection;
    const vendorService = { findOne: async (_ctx: unknown, id: string) => vendors.find(vendor => vendor.id === id) ?? null,
        findPublicById: async (_ctx: unknown, id: string, location?: { city?: string }) => location?.city === 'Excluded city' ? null : vendors.find(vendor => vendor.id === id && vendor.status === 'APPROVED' && !vendor.paused) ?? null } as unknown as VendorService;
    const categoryService = { categoryTree: async () => [{ code: 'services', name: 'Services', children: [{ code: 'services/photography', name: 'Photography', icon: 'Camera' }] }] } as unknown as MarketplaceCategoryService;
    const admin = { channelId: '1', activeUserId: 'admin', userHasPermissions: () => true } as unknown as RequestContext;
    const visitor = { channelId: '1', userHasPermissions: () => false } as unknown as RequestContext;
    const other = { ...admin, channelId: '2' } as unknown as RequestContext;
    const service = new MarketplaceStorefrontProviderService(connection, vendorService, categoryService);
    assert.deepEqual(await service.providersForPage(visitor, 'services'), []);
    await assert.rejects(service.options(visitor, 'services'), /Super-admin/);
    await assert.rejects(service.providersForPage(visitor, 'services', true), /Super-admin/);
    await assert.rejects(service.updateProviders(visitor, 'services', []), /Super-admin/);
    await assert.rejects(service.updateProviders(admin, 'organic', []), /supported/);
    assert.deepEqual((await service.options(admin, 'services')).map(provider => provider.vendorId), ['1', '2']);
    await service.updateProviders(admin, 'services', ['2', '1']);
    const cards = await service.providersForPage(visitor, 'services');
    assert.deepEqual(cards.map(provider => provider.vendorId), ['2', '1']);
    assert.equal(cards[1]?.icon, 'Camera'); assert.equal(cards[1]?.subtitle, 'Photography');
    assert.equal(cards[1]?.ratingCount, 3); assert(!('ownerEmailAddress' in cards[1]!));
    assert.deepEqual(await service.providersForPage(other, 'services'), [], 'Selections are channel scoped');
    assert.deepEqual(await service.providersForPage(visitor, 'services', false, { city: 'Excluded city' }), [], 'Respect visitor location');
    const before = JSON.stringify(records.get('1:services'));
    for (const id of ['3', '4', '5', '6', '7', '8', 'missing']) await assert.rejects(service.updateProviders(admin, 'services', ['1', id]), /approved/);
    await assert.rejects(service.updateProviders(admin, 'services', ['1', '1']), /only once/);
    await assert.rejects(service.updateProviders(admin, 'services', [' ']), /only once/);
    await assert.rejects(service.updateProviders(admin, 'services', Array(25).fill('1')), /up to 24/);
    assert.equal(JSON.stringify(records.get('1:services')), before, 'Invalid saves preserve the previous selection');
    vendors[0]!.shopName = 'Renamed studio'; vendors[0]!.bannerUrl = '/new.webp'; vendors[0]!.ratingCount = 4;
    const updated = await service.providersForPage(visitor, 'services'); assert.equal(updated[1]?.shopName, 'Renamed studio'); assert.equal(updated[1]?.imageUrl, '/new.webp'); assert.equal(updated[1]?.ratingCount, 4);
    vendors[0]!.enforcementStatus = 'RESTRICTED';
    assert.deepEqual((await service.providersForPage(visitor, 'services')).map(provider => provider.vendorId), ['2']);
    assert.equal((await service.providersForPage(admin, 'services', true))[1]?.isActive, false);
    vendors = vendors.filter(vendor => vendor.id !== '1');
    assert.equal((await service.providersForPage(admin, 'services', true))[1]?.shopName, 'Removed provider');
    await service.updateProviders(admin, 'services', []); assert.deepEqual(await service.providersForPage(visitor, 'services'), []);
    const owner = { ...approved, ownerUserId: 'owner-1', channelId: '10', shopName: 'Service vendor' };
    let application: any = null;
    const identityService = { connection: { getRepository: (_ctx: unknown, entity: unknown) => ({ findOne: async ({ where }: any) => {
        if (entity === RoleApplication) return application;
        if (entity === VendorProfile) return where.ownerUserId === owner.ownerUserId && where.channelId === owner.channelId ? owner : null;
        return null;
    } }) }, customerService: { findOneByUserId: async () => ({ firstName: 'Customer', lastName: 'Name' }) } };
    const ownerContext = { activeUserId: 'owner-1', channelId: '10', apiType: 'admin', userHasPermissions: (permissions: string[]) => permissions.includes(vendorPermission.Read) } as unknown as RequestContext;
    const identity = (ctx: RequestContext) => RoleApplicationService.prototype.getIdentity.call(identityService as unknown as RoleApplicationService, ctx);
    assert.equal((await identity(ownerContext))?.role, 'vendor', 'Direct provisioning must produce a vendor portal session');
    assert.equal((await identity({ ...ownerContext, channelId: '11' } as unknown as RequestContext))?.role, 'admin', 'Never identify a vendor in another channel');
    assert.equal((await identity({ ...ownerContext, activeUserId: 'another-owner' } as unknown as RequestContext))?.role, 'admin', 'Never grant another user vendor identity');
    assert.equal((await identity({ ...ownerContext, apiType: 'shop', userHasPermissions: () => false } as unknown as RequestContext))?.role, 'customer');
    application = { role: 'VENDOR', displayName: 'Application vendor', emailAddress: 'owner@example.test', mustChangePassword: true };
    assert.equal((await identity(ownerContext))?.mustChangePassword, true, 'Preserve onboarding password-change enforcement');
    const db = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [], synchronize: false }); await db.initialize();
    const runner = db.createQueryRunner();
    try {
        const migration = new AddStorefrontProviders1798120800000(); await migration.up(runner); await migration.up(runner);
        await runner.query(`INSERT INTO marketplace_storefront_providers (channelId,pageKey,vendorIds) VALUES ('1','services','[]')`);
        await assert.rejects(runner.query(`INSERT INTO marketplace_storefront_providers (channelId,pageKey,vendorIds) VALUES ('1','services','[]')`));
        await runner.query(`INSERT INTO marketplace_storefront_providers (channelId,pageKey,vendorIds) VALUES ('2','services','[]')`);
        await migration.down(runner); assert.equal(await runner.hasTable('marketplace_storefront_providers'), false);
    } finally { await runner.release(); await db.destroy(); }
    console.log('Featured provider checks passed: permissions, approval/category validation, channel/location isolation, order, live profile/review updates, unavailable providers, empty selection and migration.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
