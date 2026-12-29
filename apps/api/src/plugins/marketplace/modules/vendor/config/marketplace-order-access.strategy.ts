import { Order, OrderByCodeAccessStrategy, RequestContext } from '@vendure/core';

/** Account orders require their owner; guest receipts require the original anonymous session. */
export class MarketplaceOrderAccessStrategy implements OrderByCodeAccessStrategy {
    canAccessOrder(ctx: RequestContext, order: Order): boolean {
        if (ctx.activeUserId) return String(order.customer?.user?.id ?? '') === String(ctx.activeUserId);
        const sessionId = ctx.session?.id;
        const owner = (order.customFields as Record<string, unknown> | undefined)?.marketplaceGuestSessionId;
        return !!sessionId && typeof owner === 'string' && owner === String(sessionId);
    }
}

export function guestCheckoutSupportsProduct(type: unknown): boolean {
    return ['PHYSICAL', 'PERISHABLE'].includes(String(type ?? '').trim().toUpperCase());
}
