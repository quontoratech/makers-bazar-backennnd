import { Injectable } from '@nestjs/common';
import { Asset, Permission, RequestContext, TransactionalConnection } from '@vendure/core';
import { In } from 'typeorm';

import { MarketplaceCategoryService } from './marketplace-category.service';
import { MarketplaceStorefrontSection, StorefrontCategorySelection } from '../entities/marketplace-storefront-section.entity';

interface CategoryNode {
    id: string; code: string; name: string; description: string; imageAssetId?: string; icon?: string;
    breadcrumb: string[]; children?: CategoryNode[];
}

@Injectable()
export class MarketplaceStorefrontService {
    constructor(private connection: TransactionalConnection, private categories: MarketplaceCategoryService) {}

    private pageKey(value: string) {
        if (!['organic', 'services', 'events'].includes(value)) throw new Error('Choose a supported storefront page');
        return value;
    }

    private flatten(nodes: CategoryNode[]): CategoryNode[] {
        return nodes.flatMap(node => [node, ...this.flatten(node.children ?? [])]);
    }

    async categoriesForPage(ctx: RequestContext, pageKey: string, admin = false) {
        this.pageKey(pageKey);
        if (admin && !ctx.userHasPermissions([Permission.SuperAdmin])) throw new Error('Super-admin access required');
        const setting = await this.connection.getRepository(ctx, MarketplaceStorefrontSection).findOne({
            where: { channelId: String(ctx.channelId), pageKey },
        });
        if (!setting?.categoryCards.length) return [];
        const active = this.flatten(await this.categories.categoryTree(ctx, false) as unknown as CategoryNode[]);
        const all = admin ? this.flatten(await this.categories.categoryTree(ctx, true) as unknown as CategoryNode[]) : active;
        const byId = new Map(all.map(category => [String(category.id), category]));
        const activeIds = new Set(active.map(category => String(category.id)));
        const imageIds = [...new Set(setting.categoryCards.flatMap(card => {
            const id = card.imageAssetId || byId.get(card.categoryId)?.imageAssetId;
            return id ? [String(id)] : [];
        }))];
        const assets = imageIds.length ? await this.connection.getRepository(ctx, Asset).find({
            where: { id: In(imageIds), channels: { id: ctx.channelId } },
        }) : [];
        const assetById = new Map(assets.filter(asset => asset.mimeType.startsWith('image/')).map(asset => [String(asset.id), asset]));
        return setting.categoryCards.flatMap((card, sortOrder) => {
            const category = byId.get(card.categoryId);
            if (!category && !admin) return [];
            const image = assetById.get(String(card.imageAssetId || category?.imageAssetId || ''));
            return [{
                categoryId: card.categoryId,
                code: category?.code ?? '',
                name: category?.name ?? 'Removed category',
                description: category?.description ?? '',
                icon: category?.icon ?? null,
                breadcrumb: category?.breadcrumb ?? [],
                imageAssetId: card.imageAssetId || null,
                imageUrl: image?.preview ?? null,
                isActive: activeIds.has(card.categoryId),
                sortOrder,
            }];
        });
    }

    async updateCategories(ctx: RequestContext, pageKey: string, selections: StorefrontCategorySelection[]) {
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) throw new Error('Super-admin access required');
        this.pageKey(pageKey);
        if (!Array.isArray(selections) || selections.length > 24) throw new Error('Choose up to 24 categories');
        const normalized = selections.map(card => ({ categoryId: String(card.categoryId).trim(), imageAssetId: card.imageAssetId ? String(card.imageAssetId).trim() : null }));
        if (new Set(normalized.map(card => card.categoryId)).size !== normalized.length) throw new Error('Each category can appear only once');
        // Validate all input before replacing the saved section, preserving the previous selection on error.
        for (const card of normalized) {
            await this.categories.resolveCategory(ctx, card.categoryId, undefined, true);
            if (card.imageAssetId) {
                const image = await this.connection.getRepository(ctx, Asset).findOne({
                    where: { id: card.imageAssetId, channels: { id: ctx.channelId } },
                });
                if (!image || !image.mimeType.startsWith('image/')) throw new Error('Choose an existing image from this marketplace');
            }
        }
        await this.connection.getRepository(ctx, MarketplaceStorefrontSection).upsert({
            channelId: String(ctx.channelId), pageKey, categoryCards: normalized,
            updatedByUserId: ctx.activeUserId ? String(ctx.activeUserId) : undefined,
        }, ['channelId', 'pageKey']);
        return this.categoriesForPage(ctx, pageKey, true);
    }
}
