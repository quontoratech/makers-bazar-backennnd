import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Asset, RequestContext, TransactionalConnection } from '@vendure/core';
import { DataSource } from 'typeorm';
import { MarketplaceStorefrontSection } from '../plugins/marketplace/modules/catalog/entities/marketplace-storefront-section.entity';
import { MarketplaceStorefrontService } from '../plugins/marketplace/modules/catalog/services/marketplace-storefront.service';
import { MarketplaceCategoryService } from '../plugins/marketplace/modules/catalog/services/marketplace-category.service';
import { AddStorefrontSections1798113600000 } from '../migrations/1798113600000-add-storefront-sections';

async function main() {
    const records = new Map<string, any>();
    let categories = [
        { id: '10', name: 'Organic produce', code: 'food/produce', description: '', icon: 'Leaf', imageAssetId: '20', breadcrumb: ['Food', 'Organic produce'], children: [], active: true },
        { id: '11', name: 'Natural care', code: 'care/natural', description: '', breadcrumb: ['Care', 'Natural care'], children: [], active: true },
    ];
    const assets = [{ id: '20', preview: 'produce.webp', mimeType: 'image/webp', channelId: '1' }, { id: '21', preview: 'private.webp', mimeType: 'image/webp', channelId: '2' }, { id: '22', preview: 'video.mp4', mimeType: 'video/mp4', channelId: '1' }];
    const repo = {
        findOne: async ({ where }: any) => records.get(`${where.channelId}:${where.pageKey}`) ?? null,
        upsert: async (value: any) => records.set(`${value.channelId}:${value.pageKey}`, structuredClone(value)),
    };
    const assetRepo = {
        find: async ({ where }: any) => assets.filter(asset => asset.channelId === String(where.channels.id)),
        findOne: async ({ where }: any) => assets.find(asset => asset.id === String(where.id) && asset.channelId === String(where.channels.id)) ?? null,
    };
    const connection = { getRepository: (_ctx: unknown, entity: unknown) => entity === Asset ? assetRepo : entity === MarketplaceStorefrontSection ? repo : undefined } as unknown as TransactionalConnection;
    const categoryService = {
        categoryTree: async (_ctx: unknown, includeInactive: boolean) => categories.filter(category => includeInactive || category.active),
        resolveCategory: async (_ctx: unknown, id: string) => {
            const category = categories.find(item => item.id === id && item.active);
            if (!category) throw new Error('Choose an active category');
            return category;
        },
    } as unknown as MarketplaceCategoryService;
    const admin = { channelId: '1', activeUserId: 'admin-1', userHasPermissions: () => true } as unknown as RequestContext;
    const visitor = { channelId: '1', userHasPermissions: () => false } as unknown as RequestContext;
    const otherChannel = { ...admin, channelId: '2' } as unknown as RequestContext;
    const service = new MarketplaceStorefrontService(connection, categoryService);

    assert.deepEqual(await service.categoriesForPage(visitor, 'organic'), []);
    await assert.rejects(service.updateCategories(visitor, 'organic', []), /Super-admin/);
    await assert.rejects(service.categoriesForPage(visitor, 'organic', true), /Super-admin/);
    await assert.rejects(service.updateCategories(admin, 'unknown', []), /supported/);
    await service.updateCategories(admin, 'organic', [{ categoryId: '11' }, { categoryId: '10' }]);
    const cards = await service.categoriesForPage(visitor, 'organic');
    assert.deepEqual(cards.map(card => card.categoryId), ['11', '10'], 'Admin order must persist');
    assert.equal(cards[1]?.imageUrl, 'produce.webp', 'Use the real category image by default');
    assert.equal(cards[1]?.icon, 'Leaf', 'Icons must come from the current catalog category');
    assert.deepEqual(await service.categoriesForPage(otherChannel, 'organic'), [], 'Configuration must be channel scoped');
    await service.updateCategories(admin, 'services', [{ categoryId: '10' }]);
    assert.deepEqual((await service.categoriesForPage(visitor, 'services')).map(card => card.categoryId), ['10']);
    assert.equal((await service.categoriesForPage(visitor, 'organic')).length, 2, 'Services settings must not replace Organic settings');
    await service.updateCategories(admin, 'events', [{ categoryId: '11' }]);
    assert.deepEqual((await service.categoriesForPage(visitor, 'events')).map(card => card.categoryId), ['11']);
    assert.equal((await service.categoriesForPage(visitor, 'services')).length, 1, 'Events must not replace Services settings');
    const previous = JSON.stringify(records.get('1:organic'));
    await assert.rejects(service.updateCategories(admin, 'organic', [{ categoryId: '10' }, { categoryId: '10' }]), /only once/);
    await assert.rejects(service.updateCategories(admin, 'organic', [{ categoryId: 'missing' }]), /active/);
    await assert.rejects(service.updateCategories(admin, 'organic', [{ categoryId: '10', imageAssetId: '21' }]), /existing image/);
    await assert.rejects(service.updateCategories(admin, 'organic', [{ categoryId: '10', imageAssetId: '22' }]), /existing image/);
    assert.equal(JSON.stringify(records.get('1:organic')), previous, 'Invalid saves must preserve the previous configuration');
    categories[0]!.icon = 'Flower2';
    categories[0]!.name = 'Renamed fresh produce'; categories[0]!.code = 'food/fresh-produce';
    const renamed = await service.categoriesForPage(visitor, 'organic');
    assert.equal(renamed[1]?.icon, 'Flower2', 'Catalog icon changes must reflect on the public page');
    assert.equal(renamed[1]?.name, 'Renamed fresh produce'); assert.equal(renamed[1]?.code, 'food/fresh-produce');
    categories[0]!.active = false;
    assert.deepEqual((await service.categoriesForPage(visitor, 'organic')).map(card => card.categoryId), ['11']);
    assert.equal((await service.categoriesForPage(admin, 'organic', true))[1]?.isActive, false, 'Keep unavailable selections visible to the admin');
    categories = categories.filter(category => category.id !== '10');
    assert.equal((await service.categoriesForPage(admin, 'organic', true))[1]?.name, 'Removed category');
    await service.updateCategories(admin, 'organic', []);
    assert.deepEqual(await service.categoriesForPage(visitor, 'organic'), [], 'An empty saved section must remain empty');

    const db = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [], synchronize: false });
    await db.initialize();
    const runner = db.createQueryRunner();
    try {
        const migration = new AddStorefrontSections1798113600000();
        await migration.up(runner); await migration.up(runner);
        await runner.query(`INSERT INTO marketplace_storefront_section (channelId, pageKey, categoryCards) VALUES ('1', 'organic', '[]')`);
        await assert.rejects(runner.query(`INSERT INTO marketplace_storefront_section (channelId, pageKey, categoryCards) VALUES ('1', 'organic', '[]')`));
        await runner.query(`INSERT INTO marketplace_storefront_section (channelId, pageKey, categoryCards) VALUES ('2', 'organic', '[]')`);
        await migration.down(runner);
        assert.equal(await runner.hasTable('marketplace_storefront_section'), false);
    } finally { await runner.release(); await db.destroy(); }
    console.log('Storefront category checks passed: access, channel isolation, order, category updates, unavailable records, image validation, atomic replacement, and migration.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
