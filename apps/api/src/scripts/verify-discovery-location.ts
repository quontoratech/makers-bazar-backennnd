import assert from 'node:assert/strict';
import { vendorServesLocation, type MarketplaceVendorServiceArea } from '../plugins/marketplace/modules/vendor/vendor-location';

const karachi = { countryCode: 'PK', province: 'Sindh', city: 'Karachi' };
const lahore = { countryCode: 'PK', province: 'Punjab', city: 'Lahore' };
const multan = { ...lahore, city: 'Multan' };
const area = (scope: MarketplaceVendorServiceArea['scope'], extra: Partial<MarketplaceVendorServiceArea> = {}): MarketplaceVendorServiceArea => ({ id: 'test', scope, countryCode: 'PK', areas: [], ...extra });
const cityVendor = { serviceAreas: [area('CITY', { province: 'Sindh', city: 'Karachi' })] };
assert.equal(vendorServesLocation(cityVendor, karachi), true);
assert.equal(vendorServesLocation(cityVendor, lahore), false);
assert.equal(vendorServesLocation(cityVendor, { ...karachi, area: 'Clifton' }), true);
assert.equal(vendorServesLocation({ serviceAreas: [area('PROVINCE', { province: 'Punjab' })] }, multan), true);
assert.equal(vendorServesLocation({ serviceAreas: [area('PROVINCE', { province: 'Punjab' })] }, karachi), false);
const restricted = { serviceAreas: [area('AREA', { province: 'Sindh', city: 'Karachi', areas: ['DHA Phase 1'] })] };
assert.equal(vendorServesLocation(restricted, { ...karachi, area: ' dha phase 1 ' }), true);
assert.equal(vendorServesLocation(restricted, { ...karachi, area: 'DHA Phase 10' }), false);
assert.equal(vendorServesLocation(restricted, { ...karachi, area: 'DHA' }), false);
assert.equal(vendorServesLocation(restricted, { ...karachi, area: 'Clifton' }), false);
assert.equal(vendorServesLocation(restricted, karachi), true, 'city browsing may include vendors serving part of the city');
assert.equal(vendorServesLocation({ serviceAreas: [area('AREA', { province: 'Sindh', city: 'Karachi', areas: ['Gulshan-e-Iqbal'] })] }, { ...karachi, area: 'Gulshan e Iqbal' }), true);
for (const location of [karachi, lahore, multan]) {
    assert.equal(vendorServesLocation({ serviceAreas: [area('COUNTRY')] }, location), true);
    assert.equal(vendorServesLocation({ operatingLocations: ['Pakistan'] }, location), true);
}
assert.equal(vendorServesLocation({ serviceAreas: [area('COUNTRY')] }, { countryCode: 'IN' }), false);
assert.equal(vendorServesLocation({ operatingLocations: ['Lahore, Punjab'] }, lahore), true);
assert.equal(vendorServesLocation({ operatingLocations: ['Lahore, Punjab'] }, multan), false);
assert.equal(vendorServesLocation({ operatingLocations: ['Karachi'] }, { ...karachi, city: 'Karach' }), false);
assert.equal(vendorServesLocation({}, karachi), false);
assert.equal(vendorServesLocation({}, { countryCode: 'PK' }), true);
assert.equal(vendorServesLocation(cityVendor), true);
assert.equal(vendorServesLocation({ operatingLocations: ['Karachi'] }, { countryCode: 'IN', city: 'Karachi' }), false);
console.log('PASS discovery coverage: city/province/area specificity, legacy city precedence, nationwide availability, missing coverage, and no neighbouring-area substring matches.');
