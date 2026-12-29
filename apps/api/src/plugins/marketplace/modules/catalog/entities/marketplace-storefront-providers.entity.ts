import { DeepPartial, VendureEntity } from '@vendure/core';
import { Column, Entity, Index } from 'typeorm';

@Entity()
@Index('IDX_storefront_providers_channel_page', ['channelId', 'pageKey'], { unique: true })
export class MarketplaceStorefrontProviders extends VendureEntity {
    constructor(input?: DeepPartial<MarketplaceStorefrontProviders>) { super(input); }
    @Column() channelId: string;
    @Column() pageKey: string;
    @Column({ type: 'simple-json' }) vendorIds: string[];
    @Column({ type: 'varchar', nullable: true }) updatedByUserId?: string;
}
