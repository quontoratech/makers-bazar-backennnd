import { RequestContext, TransactionalConnection } from '@vendure/core';
import { MarketplaceEventTicketType } from './entities/marketplace-event-ticket-type.entity';
import { MarketplaceEventTicketTypeInput } from './dto/marketplace-product.inputs';

/** Run in the same transaction as the event edit. Keep existing tier IDs and live reservations. */
export async function syncEventTickets(connection: TransactionalConnection, ctx: RequestContext, productId: string, inputs?: MarketplaceEventTicketTypeInput[]) {
    if (inputs === undefined) return;
    const repo = connection.getRepository(ctx, MarketplaceEventTicketType);
    const existing = await repo.find({ where: { productId } });
    const byId = new Map(existing.map(ticket => [String(ticket.id), ticket]));
    const ids = inputs.flatMap(input => input.id ? [String(input.id)] : []);
    if (new Set(ids).size !== ids.length) throw new Error('Each ticket tier can appear only once');
    for (const input of inputs) {
        const start = input.saleStartsAt ? Date.parse(input.saleStartsAt) : undefined;
        const end = input.saleEndsAt ? Date.parse(input.saleEndsAt) : undefined;
        if ((start !== undefined && !Number.isFinite(start)) || (end !== undefined && !Number.isFinite(end)) || (start !== undefined && end !== undefined && end <= start)) throw new Error('Enter valid ticket sale dates');
        if (input.id && !byId.has(String(input.id))) throw new Error('Choose a ticket tier from this event');
        if (!input.name?.trim() || !Number.isSafeInteger(input.price) || input.price < 0 || !Number.isSafeInteger(input.quantity) || input.quantity < 1) throw new Error('Enter valid ticket names, prices and quantities');
        if (input.id && input.quantity < byId.get(String(input.id))!.soldCount) throw new Error('Ticket capacity cannot be lower than existing reservations');
    }
    const removed = existing.filter(ticket => !ids.includes(String(ticket.id)));
    if (removed.some(ticket => ticket.soldCount > 0)) throw new Error('Pause ticket tiers with reservations instead of deleting them');
    const sold = repo.manager.connection.driver.escape('soldCount');
    for (const ticket of removed) {
        const result = await repo.createQueryBuilder().delete().where('id = :id', { id: ticket.id }).andWhere(`${sold} = 0`).execute();
        if (result.affected !== 1) throw new Error('Ticket reservations changed; reload the event before editing');
    }
    for (const [sortOrder, input] of inputs.entries()) {
        const changes = { name: input.name.trim(), price: input.price, quantity: input.quantity,
            saleStartsAt: input.saleStartsAt ? new Date(input.saleStartsAt) : null,
            saleEndsAt: input.saleEndsAt ? new Date(input.saleEndsAt) : null,
            rules: { overbookingAllowed: false, ...(input.rules ?? {}) }, sortOrder };
        if (input.id) {
            const result = await repo.createQueryBuilder().update().set(changes).where('id = :id', { id: input.id }).andWhere(`${sold} <= :capacity`, { capacity: input.quantity }).execute();
            if (result.affected !== 1) throw new Error('Ticket reservations changed; reload the event before editing');
        } else await repo.save(new MarketplaceEventTicketType({ ...changes, saleStartsAt: changes.saleStartsAt ?? undefined, saleEndsAt: changes.saleEndsAt ?? undefined, productId, soldCount: 0 }));
    }
}
