import { Injectable } from '@nestjs/common';
import { Permission, RequestContext, TransactionalConnection } from '@vendure/core';
import { In } from 'typeorm';
import { MarketplaceStorefrontProviders } from '../entities/marketplace-storefront-providers.entity';
import { MarketplaceCategoryService } from './marketplace-category.service';
import { VendorProfile } from '../../vendor/entities/vendor-profile.entity';
import { VendorService } from '../../vendor/services/vendor.service';
import { MarketplaceDiscoveryLocation } from '../../vendor/vendor-location';

interface ServiceCategory { code: string; name: string; icon?: string; children?: ServiceCategory[]; }

@Injectable()
export class MarketplaceStorefrontProviderService {
    constructor(private connection: TransactionalConnection, private vendors: VendorService, private categories: MarketplaceCategoryService) {}

    private pageKey(value: string) {
        if (value !== 'services') throw new Error('Choose a supported provider page');
        return value;
    }
    private admin(ctx: RequestContext) {
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) throw new Error('Super-admin access required');
    }
    private async serviceCategories(ctx: RequestContext) {
        const flatten = (nodes: ServiceCategory[]): ServiceCategory[] => nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);
        return flatten(await this.categories.categoryTree(ctx, false) as unknown as ServiceCategory[])
            .filter(category => category.code === 'services' || category.code.startsWith('services/'));
    }
    private category(vendor: VendorProfile, categories: ServiceCategory[]) {
        const assigned = new Set((vendor.categories ?? []).map(value => value.trim().toLowerCase()));
        return categories.find(category => category.code !== 'services' && (assigned.has(category.code.toLowerCase()) || assigned.has(category.name.toLowerCase())))
            ?? categories.find(category => assigned.has(category.code.toLowerCase()) || assigned.has(category.name.toLowerCase()));
    }
    private available(vendor: VendorProfile, categories: ServiceCategory[]) {
        return vendor.status === 'APPROVED' && !!vendor.channelId && !vendor.paused && vendor.enforcementStatus === 'ACTIVE' && !vendor.removedAt && !!this.category(vendor, categories);
    }
    private card(vendorId: string, vendor: VendorProfile | null | undefined, categories: ServiceCategory[], sortOrder: number) {
        const category = vendor ? this.category(vendor, categories) : undefined;
        const ratings = vendor as (VendorProfile & { ratingAverage?: number; ratingCount?: number }) | undefined;
        return {
            vendorId, slug: vendor?.slug ?? '', shopName: vendor?.shopName ?? 'Removed provider',
            subtitle: vendor?.description?.split(/\r?\n/)[0]?.trim() || category?.name || 'Creative services',
            icon: category?.icon ?? 'Wrench', imageUrl: vendor?.bannerUrl ?? null, logoUrl: vendor?.logoUrl ?? null,
            ratingAverage: ratings?.ratingAverage ?? 0, ratingCount: ratings?.ratingCount ?? 0,
            isActive: !!vendor && this.available(vendor, categories), sortOrder,
        };
    }
    async options(ctx: RequestContext, pageKey: string) {
        this.admin(ctx); this.pageKey(pageKey);
        const categories = await this.serviceCategories(ctx);
        const vendors = await this.connection.getRepository(ctx, VendorProfile).find({ order: { shopName: 'ASC' } });
        return vendors.filter(vendor => this.available(vendor, categories)).map((vendor, index) => this.card(String(vendor.id), vendor, categories, index));
    }
    async providersForPage(ctx: RequestContext, pageKey: string, admin = false, location?: MarketplaceDiscoveryLocation) {
        this.pageKey(pageKey); if (admin) this.admin(ctx);
        const setting = await this.connection.getRepository(ctx, MarketplaceStorefrontProviders).findOne({ where: { channelId: String(ctx.channelId), pageKey } });
        if (!setting?.vendorIds.length) return [];
        const categories = await this.serviceCategories(ctx);
        const cards = await Promise.all(setting.vendorIds.map(async (id, index) => {
            const vendor = admin ? await this.vendors.findOne(ctx, id) : await this.vendors.findPublicById(ctx, id, location);
            const card = this.card(id, vendor, categories, index);
            return admin || card.isActive ? card : null;
        }));
        return cards.filter((card): card is NonNullable<typeof card> => card !== null);
    }
    async updateProviders(ctx: RequestContext, pageKey: string, vendorIds: string[]) {
        this.admin(ctx); this.pageKey(pageKey);
        if (!Array.isArray(vendorIds) || vendorIds.length > 24) throw new Error('Choose up to 24 service providers');
        const ids = vendorIds.map(id => String(id).trim());
        if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error('Each provider can appear only once');
        const categories = await this.serviceCategories(ctx);
        const vendors = ids.length ? await this.connection.getRepository(ctx, VendorProfile).find({ where: { id: In(ids) } }) : [];
        if (vendors.length !== ids.length || vendors.some(vendor => !this.available(vendor, categories))) {
            throw new Error('Choose approved, active service providers with vendor accounts');
        }
        await this.connection.getRepository(ctx, MarketplaceStorefrontProviders).upsert({ channelId: String(ctx.channelId), pageKey, vendorIds: ids,
            updatedByUserId: ctx.activeUserId ? String(ctx.activeUserId) : undefined }, ['channelId', 'pageKey']);
        return this.providersForPage(ctx, pageKey, true);
    }
}
