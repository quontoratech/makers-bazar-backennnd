import { ID } from '@vendure/core';

import {
    MarketplaceApplicationRole,
    MarketplaceApplicationStatus,
} from '../entities/role-application.entity';

export interface SubmitRoleApplicationInput {
    role: MarketplaceApplicationRole;
    displayName: string;
    firstName: string;
    lastName: string;
    emailAddress: string;
    phoneNumber?: string;
    businessType?: string;
    websiteUrl?: string;
    description: string;
    categories?: string[];
    operatingLocations?: string[];
    profileData?: Record<string, unknown>;
}

export interface ReviewRoleApplicationInput {
    id: ID;
    status: Extract<
        MarketplaceApplicationStatus,
        'UNDER_REVIEW' | 'CHANGES_REQUESTED' | 'REJECTED'
    >;
    reviewNote?: string;
}

export interface SubmitVendorInterestInput {
    fullName: string;
    phoneNumber: string;
    whatsappNumber?: string;
    emailAddress: string;
    brandName: string;
    category: string;
    businessAddress: string;
    city: string;
    websiteUrl?: string;
    instagramUrl?: string;
    description: string;
    productNames: string[];
    priceRange: string;
    estimatedProductCount: number;
    businessType: 'HOME_BASED' | 'COMMERCIAL';
    acceptedTerms: boolean;
    confirmedRawPhotos: boolean;
}
