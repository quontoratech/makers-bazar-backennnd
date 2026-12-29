export type MarketplaceVendorServiceAreaScope = 'COUNTRY' | 'PROVINCE' | 'CITY' | 'AREA';

export interface MarketplaceVendorServiceArea {
    id: string;
    scope: MarketplaceVendorServiceAreaScope;
    countryCode: string;
    province?: string;
    city?: string;
    areas: string[];
}

export interface MarketplaceDiscoveryLocation {
    countryCode?: string;
    province?: string;
    city?: string;
    area?: string;
}

interface VendorLocationSource {
    serviceAreas?: MarketplaceVendorServiceArea[];
    operatingLocations?: string[];
}

function normalize(value: unknown) {
    return typeof value === 'string'
        ? value.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')
        : '';
}

export function vendorServesLocation(vendor: VendorLocationSource, location?: MarketplaceDiscoveryLocation) {
    const countryCode = normalize(location?.countryCode);
    const province = normalize(location?.province);
    const city = normalize(location?.city);
    const localArea = normalize(location?.area);
    if (!countryCode && !province && !city && !localArea) return true;

    const serviceAreas = vendor.serviceAreas ?? [];
    if (serviceAreas.length) {
        return serviceAreas.some(serviceArea => {
            if (countryCode && normalize(serviceArea.countryCode) !== countryCode) return false;
            if (!province && !city && !localArea) return true;
            if (serviceArea.scope === 'COUNTRY') return true;
            if (province && normalize(serviceArea.province) !== province) return false;
            if (!city && !localArea) return true;
            if (serviceArea.scope === 'PROVINCE') return true;
            if (city && normalize(serviceArea.city) !== city) return false;
            if (!localArea || serviceArea.scope === 'CITY') return true;
            return serviceArea.areas.some(area => {
                const normalizedArea = normalize(area);
                return Boolean(normalizedArea) && (` ${localArea} `).includes(` ${normalizedArea} `);
            });
        });
    }

    // Legacy coverage is Pakistan-based. Unknown coverage must not imply local delivery.
    if (countryCode && countryCode !== 'pk') return false;
    const legacyLocations = (vendor.operatingLocations ?? []).map(normalize).filter(Boolean);
    if (!province && !city && !localArea) return true;
    if (!legacyLocations.length) return false;
    if (legacyLocations.some(entry => ['pk', 'pakistan', 'all pakistan', 'nationwide'].includes(entry))) return true;
    // A city selection takes precedence over its province: Lahore, Punjab is not Multan.
    const selected = city || province || localArea;
    return legacyLocations.some(legacy => (` ${legacy} `).includes(` ${selected} `));
}

export function vendorPrimaryLocation(vendor: VendorLocationSource) {
    const serviceArea = vendor.serviceAreas?.[0];
    if (serviceArea) {
        if (serviceArea.scope === 'COUNTRY') return serviceArea.countryCode === 'PK' ? 'Pakistan' : serviceArea.countryCode;
        if (serviceArea.scope === 'PROVINCE') return serviceArea.province ?? 'Pakistan';
        if (serviceArea.scope === 'AREA' && serviceArea.areas[0]) return `${serviceArea.areas[0]}, ${serviceArea.city}`;
        return serviceArea.city ?? serviceArea.province ?? 'Pakistan';
    }
    return vendor.operatingLocations?.[0] ?? 'Pakistan';
}
