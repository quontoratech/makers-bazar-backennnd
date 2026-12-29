import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Customer } from '@vendure/core';
import { MarketplaceReview } from '../plugins/marketplace/modules/review/entities/marketplace-review.entity';
import { MarketplaceReviewMedia } from '../plugins/marketplace/modules/review/entities/marketplace-review-media.entity';
import { MarketplaceReviewService } from '../plugins/marketplace/modules/review/services/marketplace-review.service';
import { eligibleReviewRewards } from '../plugins/marketplace/modules/review/services/review-reward-policy';

async function main() {
    // Isolated records: this check must never publish test reviews to a running marketplace.
    const records: any[] = [];
    let verified = true;
    const reviews = {
        create: (input: any) => ({ ...input }),
        save: async (input: any) => {
            const saved = { ...input, id: input.id || String(records.length + 1) };
            const index = records.findIndex(item => item.id === saved.id);
            if (index < 0) records.push(saved); else records[index] = saved;
            return saved;
        },
        findOne: async ({ where }: any) => records.find(item => item.id === where.id && item.customerUserId === where.customerUserId),
        createQueryBuilder: () => {
            const filters: Record<string, any> = {};
            const chain: any = {
                where: (_query: string, params: any) => { Object.assign(filters, params); return chain; },
                andWhere: (_query: string, params: any) => { Object.assign(filters, params); return chain; },
                getOne: async () => records.find(item => Object.entries(filters).every(([key, value]) => item[key] === value)),
            };
            return chain;
        },
    };
    const connection = { getRepository: (_ctx: any, entity: any) => {
        if (entity === Customer) return { findOne: async ({ where }: any) => String(where.user.id) === '10' ? { id: '100', firstName: 'Review', lastName: 'Tester', user: { verified } } : null };
        if (entity === MarketplaceReview) return reviews;
        if (entity === MarketplaceReviewMedia) return { find: async () => [], save: async () => [] };
        throw new Error('Unexpected repository');
    } };
    const service = new MarketplaceReviewService(connection as any, {} as any, {} as any, { reconcile: async () => undefined } as any);
    const input = { orderId: 'WEBSITE', targetType: 'WEBSITE' as const, rating: 5, title: 'Easy to navigate', body: 'A useful website experience.' };
    await assert.rejects(service.submit({} as any, input));
    await assert.rejects(service.submit({ activeUserId: '20' } as any, input), /verified customer account/);
    verified = false;
    await assert.rejects(service.submit({ activeUserId: '10' } as any, input), /verified customer account/);
    verified = true;
    await assert.rejects(service.submit({ activeUserId: '10' } as any, { ...input, rating: 6 }), /rating from 1 to 5/);
    await assert.rejects(service.submit({ activeUserId: '10' } as any, { ...input, productId: '2' }), /cannot reference a product/);
    await assert.rejects(service.submit({ activeUserId: '10' } as any, { ...input, mediaIds: ['1'] }), /Photos and videos/);
    const created = await service.submit({ activeUserId: '10' } as any, input);
    assert.equal(created.targetType, 'WEBSITE');
    assert.equal(created.verified, false, 'A website review must not claim a verified purchase');
    assert.equal(created.productId, undefined);
    const updated = await service.submit({ activeUserId: '10' } as any, { ...input, rating: 4, body: 'Updated website experience.' });
    assert.equal(updated.id, created.id);
    assert.equal(records.length, 1, 'Resubmission must update the customer website review');
    assert.equal(updated.rating, 4);
    await assert.rejects(service.submit({ activeUserId: '10' } as any, { ...input, id: 'foreign-review' }));
    assert.equal(eligibleReviewRewards('WEBSITE', [], { productReviewPoints: 1, imageBonusPoints: 2, videoBonusPoints: 3, vendorReviewPoints: 4 }).size, 0);
    console.log('PASS: website review authentication, verification, ownership, one-per-customer updates, purchase label and reward exclusion');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
