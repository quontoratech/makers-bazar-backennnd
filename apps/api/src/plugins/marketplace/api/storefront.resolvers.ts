import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, Permission, RequestContext, Transaction, PaymentMethodService } from '@vendure/core';
import { MarketplaceDigitalHomepageService } from '../modules/catalog/services/marketplace-digital-homepage.service';
import { DigitalHomepageSettings } from '../modules/catalog/entities/marketplace-digital-homepage.entity';
import { MarketplaceStorefrontService } from '../modules/catalog/services/marketplace-storefront.service';
import { StorefrontCategorySelection } from '../modules/catalog/entities/marketplace-storefront-section.entity';

import { MarketplaceStorefrontProviderService } from '../modules/catalog/services/marketplace-storefront-provider.service';
import { MarketplaceDiscoveryLocation } from '../modules/vendor/vendor-location';

@Resolver()
export class ShopStorefrontResolver {
    @Query()
    @Allow(Permission.Public)
    marketplaceDigitalHomepage(@Ctx() ctx: RequestContext) { return this.digital.settings(ctx); }

    constructor(private storefront: MarketplaceStorefrontService, private providers: MarketplaceStorefrontProviderService, private digital: MarketplaceDigitalHomepageService, private paymentMethods: PaymentMethodService) {}

    @Query()
    @Allow(Permission.Public)
    async marketplaceCheckoutPaymentOptions(@Ctx() ctx: RequestContext) {
        const methods = await this.paymentMethods.findAll(ctx, { take: 100 });
        return methods.items.filter(method => method.enabled && method.code === 'marketplace-connected-payment'
            && method.handler.code === 'marketplace-connected-payment-handler').map(method => ({
                code: method.code, name: 'Company-confirmed payment',
                description: 'Place your order without an online charge. Payment is marked received after the marketplace confirms receipt.',
            }));
    }

    @Query()
    @Allow(Permission.Public)
    marketplaceStorefrontProviders(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string; location?: MarketplaceDiscoveryLocation }) {
        return this.providers.providersForPage(ctx, args.pageKey, false, args.location);
    }

    @Query()
    @Allow(Permission.Public)
    marketplaceStorefrontCategories(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string }) {
        return this.storefront.categoriesForPage(ctx, args.pageKey);
    }
}

@Resolver()
export class AdminStorefrontResolver {
    @Query()
    @Allow(Permission.SuperAdmin)
    marketplaceDigitalHomepage(@Ctx() ctx: RequestContext) { return this.digital.settings(ctx, true); }

    @Query()
    @Allow(Permission.SuperAdmin)
    marketplaceDigitalHomepageProductOptions(@Ctx() ctx: RequestContext) { return this.digital.options(ctx); }

    @Mutation()
    @Transaction()
    @Allow(Permission.SuperAdmin)
    updateMarketplaceDigitalHomepage(@Ctx() ctx: RequestContext, @Args() args: { input: DigitalHomepageSettings }) {
        return this.digital.update(ctx, args.input);
    }

    @Query()
    @Allow(Permission.SuperAdmin)
    marketplaceStorefrontProviders(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string }) {
        return this.providers.providersForPage(ctx, args.pageKey, true);
    }
    @Query()
    @Allow(Permission.SuperAdmin)
    marketplaceStorefrontProviderOptions(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string }) {
        return this.providers.options(ctx, args.pageKey);
    }
    @Mutation()
    @Transaction()
    @Allow(Permission.SuperAdmin)
    updateMarketplaceStorefrontProviders(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string; vendorIds: string[] }) {
        return this.providers.updateProviders(ctx, args.pageKey, args.vendorIds);
    }

    constructor(private storefront: MarketplaceStorefrontService, private providers: MarketplaceStorefrontProviderService, private digital: MarketplaceDigitalHomepageService) {}

    @Query()
    @Allow(Permission.SuperAdmin)
    marketplaceStorefrontCategories(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string }) {
        return this.storefront.categoriesForPage(ctx, args.pageKey, true);
    }

    @Mutation()
    @Transaction()
    @Allow(Permission.SuperAdmin)
    updateMarketplaceStorefrontCategories(@Ctx() ctx: RequestContext, @Args() args: { pageKey: string; categories: StorefrontCategorySelection[] }) {
        return this.storefront.updateCategories(ctx, args.pageKey, args.categories);
    }
}
