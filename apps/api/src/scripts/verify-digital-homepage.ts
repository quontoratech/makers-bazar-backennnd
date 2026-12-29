import 'reflect-metadata';
import assert from 'node:assert/strict';
import { RequestContext, TransactionalConnection, VendureEntity } from '@vendure/core';
import { DataSource, PrimaryGeneratedColumn } from 'typeorm';
import { MarketplaceDigitalHomepage } from '../plugins/marketplace/modules/catalog/entities/marketplace-digital-homepage.entity';
import { MarketplaceDigitalHomepageService, defaultDigitalHomepageSettings } from '../plugins/marketplace/modules/catalog/services/marketplace-digital-homepage.service';
import { MarketplaceCatalogService } from '../plugins/marketplace/modules/catalog/services/marketplace-catalog.service';
import { AddDigitalHomepage1798272000000 } from '../migrations/1798272000000-add-digital-homepage';

async function main() {
    PrimaryGeneratedColumn()(VendureEntity.prototype, 'id');
    const db = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [MarketplaceDigitalHomepage], synchronize: false });
    await db.initialize();
    try {
        const runner = db.createQueryRunner();
        const migration = new AddDigitalHomepage1798272000000();
        await migration.up(runner);
        const repo = db.getRepository(MarketplaceDigitalHomepage);
        const connection = { getRepository: () => repo } as unknown as TransactionalConnection;
        let available = ['39', '40', '41', '42'];
        const catalog = { listPublicProducts: async () => ({ items: available.map(id => ({ id, productType: 'DIGITAL' })), totalItems: available.length }) } as unknown as MarketplaceCatalogService;
        const service = new MarketplaceDigitalHomepageService(connection, catalog);
        const admin = { channelId: '1', activeUserId: 'admin', userHasPermissions: () => true } as unknown as RequestContext;
        const visitor = { channelId: '1', userHasPermissions: () => false } as unknown as RequestContext;
        const other = { ...admin, channelId: '2' } as unknown as RequestContext;
        assert.equal((await service.settings(visitor)).configured, false);
        await assert.rejects(service.options(visitor), /Super-admin/);
        await assert.rejects(service.settings(visitor, true), /Super-admin/);
        await assert.rejects(service.update(visitor, defaultDigitalHomepageSettings()), /Super-admin/);
        const input = { ...defaultDigitalHomepageSettings(), trendingProductIds: ['42', '39'], recentProductIds: ['40', '41', '39'] };
        await service.update(admin, { ...input, trendingProductIds: [42, 39], recentProductIds: [40, 41, 39] });
        assert.deepEqual((await service.settings(visitor)).trendingProductIds, ['42', '39']);
        assert.deepEqual((await service.settings(visitor)).recentProductIds, ['40', '41', '39']);
        assert.equal((await service.settings(other)).configured, false, 'Settings must be channel-scoped');
        const before = JSON.stringify(await service.settings(visitor));
        for (const invalid of [
            { ...input, trendingProductIds: ['39', '39'] },
            { ...input, trendingProductIds: ['missing'] },
            { ...input, trendingProductIds: ['39', '40', '41', '42', '43'] },
            { ...input, recentProductIds: [' '] },
            { ...input, recentMode: 'FAKE_HISTORY' },
            { ...input, recentEnabled: 'true' },
            { ...input, bannerTitle: '' },
            { ...input, bannerDescription: 'x'.repeat(401) },
        ]) {
            await assert.rejects(service.update(admin, invalid));
            assert.equal(JSON.stringify(await service.settings(visitor)), before, 'Rejected updates must preserve the saved selection');
        }
        available = ['40', '41', '42'];
        await assert.rejects(service.update(admin, input), /published digital/);
        assert.equal(JSON.stringify(await service.settings(visitor)), before);
        await service.update(admin, { ...input, trendingProductIds: [], recentProductIds: [], trendingEnabled: false, recentEnabled: false, bannerEnabled: false, recentMode: 'CURATED' });
        const hidden = await service.settings(visitor);
        assert.equal(hidden.trendingEnabled || hidden.recentEnabled || hidden.bannerEnabled, false);
        assert.deepEqual(hidden.recentProductIds, []);
        await migration.up(runner);
        assert.equal((await repo.count()), 1, 'Migration must be idempotent without losing settings');
        const otherSettings = { ...defaultDigitalHomepageSettings(), trendingProductIds: ['42'], recentProductIds: ['41'] };
        await service.update(other, otherSettings);
        assert.equal((await repo.count()), 2);
        assert.deepEqual((await service.settings(other)).trendingProductIds, ['42']);
        assert.equal((await service.settings(visitor)).trendingEnabled, false);
        await migration.down(runner);
        assert.equal(await runner.hasTable('marketplace_digital_homepage'), false);
        await runner.release();
        console.log('Digital homepage verified: permissions, channel isolation, product ordering, unavailable/duplicate rejection, atomic saves, hide/show controls and reversible migration.');
    } finally { await db.destroy(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
