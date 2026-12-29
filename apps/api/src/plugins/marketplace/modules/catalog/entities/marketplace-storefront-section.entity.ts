import { DeepPartial, VendureEntity } from '@vendure/core';
import { Column, Entity, Index } from 'typeorm';

export interface StorefrontCategorySelection {
    categoryId: string;
    imageAssetId?: string | null;
}

@Entity()
@Index('IDX_storefront_section_channel_page', ['channelId', 'pageKey'], { unique: true })
export class MarketplaceStorefrontSection extends VendureEntity {
    constructor(input?: DeepPartial<MarketplaceStorefrontSection>) { super(input); }

    @Column() channelId: string;
    @Column() pageKey: string;
    @Column({ type: 'simple-json' }) categoryCards: StorefrontCategorySelection[];
    @Column({ type: 'varchar', nullable: true }) updatedByUserId?: string;
}
