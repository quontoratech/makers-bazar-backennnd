export interface ShipmentTrackingInput { trackingCode?: string | null; courierName?: string | null; trackingUrl?: string | null }

export function safeCourierTrackingUrl(value: unknown): string | undefined {
    if (typeof value !== 'string' || !value.trim() || value.length > 2000) return undefined;
    try {
        const url = new URL(value.trim());
        if (url.protocol !== 'https:' || url.username || url.password) return undefined;
        return url.href;
    } catch { return undefined; }
}

export function readShipmentTracking(fields: Record<string, unknown> = {}) {
    return {
        trackingCode: String(fields.marketplaceTrackingCode ?? '').trim() || undefined,
        courierName: String(fields.marketplaceCourierName ?? '').trim() || undefined,
        trackingUrl: safeCourierTrackingUrl(fields.marketplaceTrackingUrl),
    };
}

/** Validate before any inventory, payment or order-status side effects. */
export function normalizeShipmentTracking(input: ShipmentTrackingInput, previous: Record<string, unknown>, requireComplete = false) {
    const old = readShipmentTracking(previous);
    const clean = (value: unknown, label: string, max: number) => {
        if (value != null && typeof value !== 'string') throw new Error(`${label} must be text`);
        const text = String(value ?? '').trim();
        if (text.length > max || /[\x00-\x1f\x7f]/.test(text)) throw new Error(`${label} is invalid or too long`);
        return text || undefined;
    };
    const trackingCode = input.trackingCode == null ? old.trackingCode : clean(input.trackingCode, 'Tracking ID', 160);
    const courierName = input.courierName == null ? old.courierName : clean(input.courierName, 'Courier name', 100);
    const rawUrl = input.trackingUrl == null ? old.trackingUrl : clean(input.trackingUrl, 'Courier tracking URL', 2000);
    const trackingUrl = safeCourierTrackingUrl(rawUrl);
    if (rawUrl && !trackingUrl) throw new Error('Enter a valid HTTPS courier tracking URL without login credentials');
    if ((requireComplete || courierName || trackingUrl) && (!trackingCode || !courierName)) throw new Error('Add both the courier name and tracking ID');
    return { marketplaceTrackingCode: trackingCode ?? null, marketplaceCourierName: courierName ?? null, marketplaceTrackingUrl: trackingUrl ?? null };
}
