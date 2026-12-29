import 'reflect-metadata';
import assert from 'node:assert/strict';
import { MarketplaceCatalogService } from '../plugins/marketplace/modules/catalog/services/marketplace-catalog.service';
import { MarketplaceReviewService } from '../plugins/marketplace/modules/review/services/marketplace-review.service';
import { MarketplaceReview } from '../plugins/marketplace/modules/review/entities/marketplace-review.entity';
import { MarketplaceReviewMedia } from '../plugins/marketplace/modules/review/entities/marketplace-review-media.entity';

async function main() {
    const nativeProducts = Array.from({ length: 251 }, (_, index) => ({
        id: String(index + 1), enabled: index !== 249,
        customFields: { vendorProfileId: index === 250 ? '3' : index < 110 ? '1' : '2' },
    }));
    const pages: number[] = [];
    const mapped: string[] = [];
    const vendors = [{ id: '1', slug: 'other', status: 'APPROVED', paused: false }, { id: '2', slug: 'complete-shop', status: 'APPROVED', paused: false }, { id: '3', slug: 'paused', status: 'APPROVED', paused: true }];
    const dependencies = Array(15).fill(undefined);
    dependencies[0] = { getRepository: () => ({ findByIds: async () => vendors }) };
    dependencies[1] = { findAll: async (_ctx: unknown, options: any) => {
        assert.equal(options.take, 100); assert.equal(options.sort.id, 'ASC');
        pages.push(options.skip);
        return { items: nativeProducts.slice(options.skip, options.skip + options.take), totalItems: nativeProducts.length };
    } };
    dependencies[10] = { releaseExpiredRestrictions: async () => undefined };
    dependencies[13] = { activePlacementMap: async () => new Map() };
    const catalog = Reflect.construct(MarketplaceCatalogService, dependencies) as MarketplaceCatalogService;
    (catalog as any).mapProduct = async (_ctx: unknown, product: any, vendor: any) => {
        mapped.push(product.id);
        return { ...product, createdAt: new Date(Number(product.id) * 1000), updatedAt: new Date(), name: `Product ${product.id}`, slug: `product-${product.id}`, description: '', productType: 'PHYSICAL', categoryCode: 'home', categoryName: 'Home', vendorProfileId: vendor.id, vendorSlug: vendor.slug, vendorName: vendor.slug, metadata: { tags: [], attributes: {} }, variants: [{ price: 100, stockOnHand: product.id === '249' ? 0 : 10, stockAllocated: 0, saleableStock: 10 }], totalStock: 10, minPrice: 100 };
    };
    const result = await catalog.listPublicProducts({} as any, undefined, undefined, undefined, { vendorId: '2', vendorSlug: 'complete-shop' }, 'NEWEST');
    assert.deepEqual(pages, [0, 100, 200]);
    assert.equal(result.totalItems, 138, 'All published available products must appear, including more than 100 products in a single shop');
    assert(result.items.every(item => item.vendorProfileId === '2'));
    assert(result.items.some(item => item.id === '111') && result.items.some(item => item.id === '248'));
    assert(!result.items.some(item => ['249', '250', '251'].includes(item.id)), 'Keep stock, publishing and vendor visibility rules');
    assert.equal(mapped.length, 139, 'Do not map unrelated or unavailable vendors into a shop query');
    assert.equal(new Set(result.items.map(item => item.id)).size, result.items.length);

    const records = Array.from({ length: 12 }, (_, index) => ({ id: String(index + 1), vendorProfileId: index === 11 ? 'other' : '2', status: index === 10 ? 'HIDDEN' : 'PUBLISHED', updatedAt: new Date('2026-12-27T00:00:00Z'), rating: index % 5 + 1, verified: index !== 0, customerName: 'Customer', targetType: 'VENDOR', body: `Feedback ${index + 1}`, vendorResponse: index === 9 ? 'Seller reply' : undefined }));
    let tieBreaker = '';
    const repository = { createQueryBuilder: () => {
        const filters: Record<string, string> = {}; let skip = 0; let take = 0;
        const query: any = { where: (_sql: string, params: any) => { Object.assign(filters, params); return query; }, andWhere: (_sql: string, params: any) => { Object.assign(filters, params); return query; }, orderBy: () => query, addOrderBy: (column: string) => { tieBreaker = column; return query; }, skip: (value: number) => { skip = value; return query; }, take: (value: number) => { take = value; return query; }, getMany: async () => records.filter(record => Object.entries(filters).every(([key, value]) => (record as any)[key] === value)), getManyAndCount: async () => {
            const rows = records.filter(record => Object.entries(filters).every(([key, value]) => (record as any)[key] === value)).sort((a, b) => Number(b.id) - Number(a.id));
            return [rows.slice(skip, skip + take), rows.length];
        } };
        return query;
    } };
    const connection = { getRepository: (_ctx: unknown, entity: unknown) => entity === MarketplaceReview ? repository : entity === MarketplaceReviewMedia ? { find: async () => [] } : { findOne: async () => null } };
    const reviews = new MarketplaceReviewService(connection as any, {} as any, {} as any, {} as any);
    const first = await reviews.findPublic({} as any, { take: 8 }, { vendorProfileId: '2' });
    const second = await reviews.findPublic({} as any, { take: 8, skip: 8 }, { vendorProfileId: '2' });
    assert.equal(first.totalItems, 10); assert.equal(first.items.length, 8); assert.equal(second.items.length, 2);
    assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 10);
    assert.equal(tieBreaker, 'review.id');
    assert(first.items.every(item => item.status === 'PUBLISHED' && item.vendorProfileId === '2'));
    assert.equal(first.items[0]!.vendorResponse, 'Seller reply');
    assert.equal(second.items[1]!.verified, false, 'Preserve the real verification state');
    const summary = await reviews.summaryForVendor({} as any, '2');
    assert.equal(summary.count, 10); assert.equal(summary.average, 3);
    assert.deepEqual(Object.values(summary.ratingBreakdown), [2, 2, 2, 2, 2]);
    console.log('PASS complete vendor catalogs beyond 100 products, scoped vendor visibility, stock/publishing rules, published review pagination, rating summary and seller replies.');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
