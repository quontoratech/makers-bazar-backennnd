import { Injectable } from '@nestjs/common';
import { Permission, RequestContext, TransactionalConnection } from '@vendure/core';
import { DigitalHomepageSettings, MarketplaceDigitalHomepage } from '../entities/marketplace-digital-homepage.entity';
import { MarketplaceCatalogService } from './marketplace-catalog.service';

export function defaultDigitalHomepageSettings(): DigitalHomepageSettings {
    return {
        trendingProductIds: [], recentProductIds: [], trendingEnabled: true, recentEnabled: true, bannerEnabled: true,
        recentMode: 'RECENTLY_VIEWED', bannerTitle: 'Made by independent creators',
        bannerDescription: 'Support Pakistan’s creative community. Discover original, practical and beautifully designed digital products.',
        bannerButtonLabel: 'Explore Our Creators',
    };
}

export function validateDigitalHomepageSettings(input: unknown): DigitalHomepageSettings {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Choose digital homepage settings');
    const value = input as Record<string, unknown>;
    const ids = (field: string, limit: number) => {
        const list = value[field];
        if (!Array.isArray(list) || list.length > limit) throw new Error(`Choose up to ${limit} products for ${field}`);
        const normalized = list.map(id => typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : id);
        if (normalized.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id))) throw new Error('Choose valid product IDs');
        if (new Set(normalized).size !== normalized.length) throw new Error('Each product can appear only once per section');
        return normalized as string[];
    };
    const enabled = (field: string) => {
        if (typeof value[field] !== 'boolean') throw new Error(`Choose whether ${field} is enabled`);
        return value[field] as boolean;
    };
    const text = (field: string, limit: number) => {
        if (typeof value[field] !== 'string' || !value[field].trim() || value[field].trim().length > limit) throw new Error(`${field} must contain 1 to ${limit} characters`);
        return value[field].trim();
    };
    if (!['RECENTLY_VIEWED', 'CURATED'].includes(String(value.recentMode))) throw new Error('Choose a supported recently viewed mode');
    return {
        trendingProductIds: ids('trendingProductIds', 4), recentProductIds: ids('recentProductIds', 12),
        trendingEnabled: enabled('trendingEnabled'), recentEnabled: enabled('recentEnabled'), bannerEnabled: enabled('bannerEnabled'),
        recentMode: value.recentMode as DigitalHomepageSettings['recentMode'], bannerTitle: text('bannerTitle', 120),
        bannerDescription: text('bannerDescription', 400), bannerButtonLabel: text('bannerButtonLabel', 64),
    };
}

@Injectable()
export class MarketplaceDigitalHomepageService {
    constructor(private connection: TransactionalConnection, private catalog: MarketplaceCatalogService) {}

    private admin(ctx: RequestContext) {
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) throw new Error('Super-admin access required');
    }

    async settings(ctx: RequestContext, admin = false) {
        if (admin) this.admin(ctx);
        const saved = await this.connection.getRepository(ctx, MarketplaceDigitalHomepage).findOne({ where: { channelId: String(ctx.channelId) } });
        return { ...defaultDigitalHomepageSettings(), ...saved?.settings, configured: !!saved };
    }

    async options(ctx: RequestContext) {
        this.admin(ctx);
        return this.catalog.listPublicProducts(ctx, undefined, undefined, undefined, { productType: 'DIGITAL' }, 'NEWEST');
    }

    async update(ctx: RequestContext, input: unknown) {
        this.admin(ctx);
        const settings = validateDigitalHomepageSettings(input);
        const products = await this.options(ctx);
        const available = new Set(products.items.map(product => String(product.id)));
        if ([...settings.trendingProductIds, ...settings.recentProductIds].some(id => !available.has(id))) {
            throw new Error('Choose published digital products from active approved vendors');
        }
        // Validate every selection before the atomic replacement, preserving saved settings on errors.
        await this.connection.getRepository(ctx, MarketplaceDigitalHomepage).upsert({
            channelId: String(ctx.channelId), settings, updatedByUserId: ctx.activeUserId ? String(ctx.activeUserId) : undefined,
        }, ['channelId']);
        return this.settings(ctx, true);
    }
}
