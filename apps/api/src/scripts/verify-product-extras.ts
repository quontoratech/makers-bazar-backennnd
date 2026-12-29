import 'reflect-metadata';
import assert from 'node:assert/strict';
import { normalizeProductPersonalization, normalizeProductSizeGuide, validateProductPersonalization } from '../plugins/marketplace/modules/catalog/product-extras';
import { MarketplaceCartReservationService } from '../plugins/marketplace/modules/inventory/services/marketplace-cart-reservation.service';
import { CloudinaryAssetStorageStrategy } from '../config/cloudinary-asset-storage.strategy';
import { v2 as cloudinary } from 'cloudinary';
import { PassThrough } from 'node:stream';

async function main() {
    const settings = normalizeProductPersonalization({ enabled: true, required: true, label: 'Name to engrave', maxLength: 50 });
    assert.equal(validateProductPersonalization(settings, '  Ayesha  '), 'Ayesha');
    assert.throws(() => validateProductPersonalization(settings, ''), /provide/);
    assert.throws(() => validateProductPersonalization(settings, 'x'.repeat(51)), /50/);
    assert.throws(() => validateProductPersonalization(undefined, 'unexpected'), /no longer accepts/);
    assert.equal(normalizeProductPersonalization(null), undefined);
    assert.throws(() => normalizeProductPersonalization({ enabled: true, required: true, maxLength: 999 }), /500/);
    const guide = { enabled: true, title: 'Size guide', unit: 'cm', columns: ['Size', 'Chest'], rows: [['S', '90'], ['M', '96']] };
    assert.equal(normalizeProductSizeGuide(guide)?.rows[1]?.[1], '96');
    assert.throws(() => normalizeProductSizeGuide({ ...guide, rows: [['S']] }), /match/);
    assert.throws(() => normalizeProductSizeGuide({ ...guide, rows: [] }), /table or upload/);
    assert.throws(() => normalizeProductSizeGuide({ ...guide, imageUrl: 'javascript:alert(1)' }), /HTTP/);
    assert.ok(normalizeProductSizeGuide({ ...guide, rows: [], imageUrl: 'https://example.invalid/guide.png' }));

    let consumed: unknown; let added: any; let allocations = 0;
    const variant = { id: 'variant-1', name: 'Red / Small', sku: 'RED-S', enabled: true, product: { enabled: true, name: 'Handmade Gift', customFields: { vendorProfileId: 'vendor-a', marketplaceMetadata: JSON.stringify({ personalization: settings }) } } };
    const connection = { getRepository: () => ({ findOne: async () => ({ shopName: 'Real Maker', slug: 'real-maker' }) }), getEntityOrThrow: async () => ({ id: 'order-1', code: 'ORDER-1', state: 'AddingItems', lines: [] }) };
    const service = new MarketplaceCartReservationService(connection as any, { findOne: async () => variant } as any, {} as any, {} as any, {} as any, { addItemsToOrder: async (_ctx: any, _id: any, inputs: any) => { added = inputs; return { order: { id: 'order-1' }, errorResults: [] }; } } as any, { createAllocationsForOrder: async () => { allocations++; } } as any);
    service.consume = async (_ctx, _token, items) => { consumed = items; return { success: true, message: '' }; };
    const result = await service.prepareCheckout({} as any, 'test-token', [{ variantId: 'variant-1', quantity: 1, personalization: 'Ayesha' }, { variantId: 'variant-1', quantity: 2, personalization: 'Sara' }], 'order-1');
    assert.deepEqual(consumed, [{ variantId: 'variant-1', quantity: 3 }]);
    assert.deepEqual(added, [{ productVariantId: 'variant-1', quantity: 3 }]);
    assert.match(result.personalizationNotes[0]!.note, /Ayesha/); assert.match(result.personalizationNotes[0]!.note, /Qty 2.*Sara/);
    assert.equal(result.personalizationNotes[0]!.vendorName, 'Real Maker');
    assert.equal(allocations, 1);
    await assert.rejects(service.prepareCheckout({} as any, 'test-token', [{ variantId: 'variant-1', quantity: 1 }], 'order-1'), /provide/);
    assert.equal(allocations, 1, 'invalid required personalization must not allocate stock');
    await assert.rejects(service.prepareCheckout({} as any, 'test-token', [{ variantId: 'variant-1', quantity: 60, personalization: 'A' }, { variantId: 'variant-1', quantity: 60, personalization: 'B' }], 'order-1'), /99/);

    const strategy = new CloudinaryAssetStorageStrategy({ cloudName: 'test', apiKey: 'test', apiSecret: 'test', folder: 'qa', localUploadPath: '/private/tmp/makers-product-storage-test', localAssetUrlPrefix: 'http://localhost/assets' });
    const original = cloudinary.uploader.upload_stream; const resources: string[] = [];
    (cloudinary.uploader as any).upload_stream = (options: any, callback: any) => { resources.push(options.resource_type); const stream = new PassThrough(); stream.on('finish', () => callback(undefined, { secure_url: `https://example.invalid/${options.resource_type}/asset` })); stream.resume(); return stream; };
    try { await strategy.writeFileFromBuffer('test.mp4', Buffer.from('test')); await strategy.writeFileFromBuffer('preview.webp', Buffer.from('test')); assert.deepEqual(resources, ['video', 'image']); } finally { cloudinary.uploader.upload_stream = original; }
    console.log('PASS: size chart validation, required/optional personalization, limits, canonical maker notes, distinct personalized quantities sharing one reservation, no allocation on invalid input, and Cloudinary video/image storage.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
