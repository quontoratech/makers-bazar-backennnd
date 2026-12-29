import { DeepPartial, VendureEntity } from '@vendure/core';
import { Column, Entity, Index } from 'typeorm';

export interface DigitalHomepageSettings {
    trendingProductIds: string[];
    recentProductIds: string[];
    trendingEnabled: boolean;
    recentEnabled: boolean;
    bannerEnabled: boolean;
    recentMode: 'RECENTLY_VIEWED' | 'CURATED';
    bannerTitle: string;
    bannerDescription: string;
    bannerButtonLabel: string;
}

@Entity()
@Index('IDX_digital_homepage_channel', ['channelId'], { unique: true })
export class MarketplaceDigitalHomepage extends VendureEntity {
    constructor(input?: DeepPartial<MarketplaceDigitalHomepage>) { super(input); }

    @Column() channelId: string;
    @Column({ type: 'simple-json' }) settings: DigitalHomepageSettings;
    @Column({ type: 'varchar', nullable: true }) updatedByUserId?: string;
}
