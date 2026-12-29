import { Injectable } from '@nestjs/common';
import {
    Administrator,
    AdministratorService,
    AssetService,
    assertFound,
    ChannelService,
    Customer,
    CustomerService,
    EventBus,
    ID,
    isGraphQlErrorResult,
    Permission,
    RequestContext,
    Role,
    RoleService,
    TransactionalConnection,
    UserService,
} from '@vendure/core';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { In } from 'typeorm';

import {
    affiliatePermission,
    financePermission,
    promotionPermission,
    vendorPermission,
} from '../../../permissions';
import { MarketplaceList, MarketplaceListOptions, normalizeListOptions } from '../../../shared/pagination';
import { VendorProvisioningService } from '../../vendor/services/vendor-provisioning.service';
import { VendorService } from '../../vendor/services/vendor.service';
import { VendorOnboardingService } from '../../onboarding/services/vendor-onboarding.service';
import { VendorProfile } from '../../vendor/entities/vendor-profile.entity';
import { assertVendorApplicationEmailAllowed, blockedVendorApplication, normalizeVendorApplicationEmail } from '../vendor-email-block';
import { ReviewRoleApplicationInput, SubmitRoleApplicationInput, SubmitVendorInterestInput } from '../dto/role-application.inputs';
import {
    MarketplaceApplicationRole,
    MarketplaceApplicationStatus,
    RoleApplication,
} from '../entities/role-application.entity';
import {
    RoleApplicationApprovedEvent,
    RoleApplicationStatusEvent,
} from '../events/role-application.event';

const activeApplicationStatuses: MarketplaceApplicationStatus[] = [
    'PENDING',
    'UNDER_REVIEW',
    'CHANGES_REQUESTED',
    'APPROVED',
    'ACCOUNT_CREATED',
];

@Injectable()
export class RoleApplicationService {
    constructor(
        private connection: TransactionalConnection,
        private assetService: AssetService,
        private vendorService: VendorService,
        private vendorProvisioningService: VendorProvisioningService,
        private administratorService: AdministratorService,
        private customerService: CustomerService,
        private roleService: RoleService,
        private channelService: ChannelService,
        private userService: UserService,
        private eventBus: EventBus,
        private onboarding: VendorOnboardingService,
    ) {}

    async submit(ctx: RequestContext, input: SubmitRoleApplicationInput): Promise<RoleApplication> {
        if (!['VENDOR', 'INFLUENCER'].includes(input.role as string)) throw new Error('Choose a valid application role');
        if (input.role === 'VENDOR') throw new Error('Use the verified vendor onboarding wizard to apply');
        const repository = this.connection.getRepository(ctx, RoleApplication);
        const emailAddress = input.emailAddress.trim().toLowerCase();
        const existing = await repository.findOne({
            where: {
                role: input.role,
                emailAddress,
                status: In(activeApplicationStatuses),
            },
        });
        if (existing) {
            throw new Error(`An active ${input.role.toLowerCase()} application already exists for this email`);
        }

        const now = new Date();
        const application = await repository.save(
            new RoleApplication({
                ...input,
                emailAddress,
                reference: await this.createReference(ctx),
                profileData: input.profileData as any,
                status: 'PENDING',
                mustChangePassword: false,
                history: [{ status: 'PENDING', at: now.toISOString() }],
            }),
        );
        await this.eventBus.publish(
            new RoleApplicationStatusEvent(
                ctx,
                application.emailAddress,
                application.firstName,
                application.displayName,
                application.reference,
                application.role,
                application.status,
            ),
        );
        return application;
    }

    async submitVendorInterest(
        ctx: RequestContext,
        input: SubmitVendorInterestInput,
        productImages: Array<Promise<{ filename: string; mimetype: string; createReadStream: () => NodeJS.ReadableStream }>>,
    ): Promise<RoleApplication> {
        const required = (value: unknown, label: string, max: number) => {
            if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
                throw new Error(`${label} is required and must be under ${max} characters`);
            }
            return value.trim();
        };
        const optional = (value: unknown, label: string, max: number) => {
            if (value == null || value === '') return undefined;
            if (typeof value !== 'string' || value.trim().length > max) throw new Error(`Invalid ${label}`);
            return value.trim() || undefined;
        };
        const fullName = required(input.fullName, 'Business owner full name', 160);
        const parts = fullName.split(/\s+/);
        const firstName = parts.shift()!;
        const lastName = parts.join(' ');
        const emailAddress = required(input.emailAddress, 'Email address', 255).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) throw new Error('Enter a valid email address');
        const phoneNumber = required(input.phoneNumber, 'Contact number', 40);
        const whatsappNumber = optional(input.whatsappNumber, 'WhatsApp number', 40);
        const brandName = required(input.brandName, 'Brand name', 160);
        const category = required(input.category, 'Business category', 80);
        if (!['Artisan', 'Food', 'Organic', 'Digital', 'Services', 'Events', 'Workshops', 'Collab'].includes(category)) {
            throw new Error('Choose a valid business category');
        }
        const businessAddress = required(input.businessAddress, 'Business address', 500);
        const city = required(input.city, 'City of operations', 120);
        const description = required(input.description, 'Business description', 4000);
        const websiteUrl = optional(input.websiteUrl, 'business website', 500);
        const instagramUrl = optional(input.instagramUrl, 'Instagram page link', 500);
        for (const [label, value] of [['Business website', websiteUrl], ['Instagram page', instagramUrl]]) {
            if (value && !/^https?:\/\//i.test(value)) throw new Error(`${label} must start with https://`);
        }
        const productNames = Array.isArray(input.productNames) ? input.productNames.map(name => required(name, 'Product name', 120)) : [];
        if (!productNames.length || productNames.length > 20) throw new Error('List 1 to 20 product names');
        const priceRange = required(input.priceRange, 'Product price range', 120);
        const estimatedProductCount = Number(input.estimatedProductCount);
        if (!Number.isInteger(estimatedProductCount) || estimatedProductCount < 1 || estimatedProductCount > 100000) {
            throw new Error('Enter a valid estimated number of products');
        }
        if (!['HOME_BASED', 'COMMERCIAL'].includes(input.businessType)) throw new Error('Choose Homebased or Commercial');
        if (input.acceptedTerms !== true) throw new Error('Accept the marketplace terms and conditions');
        if (input.confirmedRawPhotos !== true) throw new Error('Confirm the uploaded photos show your real products and are not AI generated');
        if (!Array.isArray(productImages) || !productImages.length || productImages.length > 5) {
            throw new Error('Upload 1 to 5 actual product photos');
        }

        const repository = this.connection.getRepository(ctx, RoleApplication);
        await assertVendorApplicationEmailAllowed(repository, emailAddress);
        const existing = await repository.findOne({ where: { role: 'VENDOR', emailAddress }, order: { createdAt: 'DESC' } });
        if (existing && existing.status !== 'REJECTED') {
            throw new Error('A vendor application already exists for this email address. Track it using your application ID.');
        }
        const files = await Promise.all(productImages);
        if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype))) {
            throw new Error('Product photos must be JPG, PNG, or WebP files');
        }
        for (const file of files) {
            let bytes = 0;
            const stream = file.createReadStream() as Readable;
            for await (const chunk of stream) {
                bytes += Buffer.byteLength(chunk);
                if (bytes > 5 * 1024 * 1024) {
                    stream.destroy();
                    throw new Error('Each product photo must be under 5 MB');
                }
            }
        }
        const images: Array<{ id: string; name: string; preview: string }> = [];
        for (const file of files) {
            const asset = await this.assetService.create(ctx, { file: Promise.resolve(file), tags: ['vendor-interest-product-photo'] } as any);
            if (isGraphQlErrorResult(asset)) throw new Error(asset.message);
            images.push({ id: String(asset.id), name: asset.name, preview: asset.preview });
        }
        const vendor = existing?.vendorProfileId
            ? await this.connection.getRepository(ctx, VendorProfile).findOneBy({ id: existing.vendorProfileId })
            : null;
        const vendorInput = {
            shopName: brandName, ownerFirstName: firstName, ownerLastName: lastName,
            ownerEmailAddress: emailAddress, phoneNumber, businessType: input.businessType,
            description, categories: [category], operatingLocations: [city],
        };
        const savedVendor = vendor
            ? await this.connection.getRepository(ctx, VendorProfile).save(Object.assign(vendor, vendorInput, { status: 'PENDING', verified: false, reviewNote: '' }))
            : await this.vendorService.register(ctx, { ...vendorInput, slug: `${brandName}-${randomBytes(5).toString('hex')}` });
        const profileData = {
            applicationKind: 'SHORT_VENDOR', fullName, whatsappNumber, businessAddress, city,
            instagramUrl, productNames, priceRange, estimatedProductCount,
            businessType: input.businessType, productImages: images, acceptedTerms: true, confirmedRawPhotos: true,
        };
        const application = existing ?? new RoleApplication({
            reference: await this.createReference(ctx), role: 'VENDOR', history: [],
        });
        Object.assign(application, {
            displayName: brandName, firstName, lastName, emailAddress, phoneNumber,
            businessType: input.businessType, websiteUrl, description,
            categories: [category], operatingLocations: [city], profileData,
            vendorProfileId: String(savedVendor.id), status: 'PENDING',
            reviewNote: null, reviewedAt: null, reviewedByUserId: null,
            mustChangePassword: false,
        });
        this.appendHistory(application, 'PENDING', existing ? 'Revised application submitted' : 'Application submitted');
        const saved = await repository.save(application);
        await this.eventBus.publish(new RoleApplicationStatusEvent(
            ctx, saved.emailAddress, saved.firstName, saved.displayName, saved.reference, 'VENDOR', 'PENDING',
        ));
        return saved;
    }

    async track(ctx: RequestContext, referenceInput: string, emailAddressInput: string) {
        const application = await this.connection.getRepository(ctx, RoleApplication).findOne({
            where: {
                reference: referenceInput.trim().toUpperCase(),
                emailAddress: emailAddressInput.trim().toLowerCase(),
            },
        });
        if (application) application.profileData = undefined;
        return application;
    }

    async findAll(
        ctx: RequestContext,
        options?: MarketplaceListOptions,
        status?: MarketplaceApplicationStatus,
        role?: MarketplaceApplicationRole,
    ): Promise<MarketplaceList<RoleApplication>> {
        const { skip, take } = normalizeListOptions(options);
        const [items, totalItems] = await this.connection.getRepository(ctx, RoleApplication).findAndCount({
            where: {
                ...(status ? { status } : {}),
                ...(role ? { role } : {}),
            },
            skip,
            take,
            order: { createdAt: 'DESC' },
        });
        return { items, totalItems };
    }

    async review(ctx: RequestContext, input: ReviewRoleApplicationInput) {
        const application = await assertFound(this.findOne(ctx, input.id));
        if (application.role === 'VENDOR' && !ctx.userHasPermissions([Permission.SuperAdmin])) {
            throw new Error('Only a super administrator can review a vendor application');
        }
        if (application.role === 'VENDOR') {
            await assertVendorApplicationEmailAllowed(this.connection.getRepository(ctx, RoleApplication), application.emailAddress);
        }
        if (!['UNDER_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'].includes(input.status)) {
            throw new Error('Choose a valid application review decision');
        }
        if (!['PENDING', 'UNDER_REVIEW', 'CHANGES_REQUESTED'].includes(application.status)) {
            throw new Error('This application cannot be reviewed in its current state');
        }
        if (application.status === 'CHANGES_REQUESTED' && input.status === 'UNDER_REVIEW') {
            throw new Error('Wait for the applicant to resubmit the requested changes');
        }
        const note = input.reviewNote?.trim();
        if (['CHANGES_REQUESTED', 'REJECTED'].includes(input.status) && !note) {
            throw new Error('Add a reason so the applicant knows what to correct');
        }
        const previousStatus = application.status;
        application.status = input.status;
        application.reviewNote = note;
        application.reviewedAt = new Date();
        application.reviewedByUserId = ctx.activeUserId ? String(ctx.activeUserId) : undefined;
        this.appendHistory(application, input.status, note);
        const reviewed = await this.connection.getRepository(ctx, RoleApplication)
            .createQueryBuilder()
            .update(RoleApplication)
            .set({
                status: application.status,
                reviewNote: application.reviewNote,
                reviewedAt: application.reviewedAt,
                reviewedByUserId: application.reviewedByUserId,
                history: application.history,
            })
            .where('id = :id AND status = :previousStatus', { id: application.id, previousStatus })
            .execute();
        if (reviewed.affected !== 1) throw new Error('This application changed. Reload before reviewing.');
        if (application.role === 'VENDOR' && application.vendorProfileId) {
            const vendorRepo = this.connection.getRepository(ctx, VendorProfile);
            const vendor = await vendorRepo.findOneBy({ id: application.vendorProfileId });
            if (!vendor) throw new Error('The vendor profile linked to this application is missing');
            vendor.status = input.status === 'UNDER_REVIEW' ? 'PENDING' : input.status;
            vendor.reviewNote = note;
            vendor.verified = false;
            await vendorRepo.save(vendor, { reload: false });
        }
        await this.eventBus.publish(
            new RoleApplicationStatusEvent(
                ctx,
                application.emailAddress,
                application.firstName,
                application.displayName,
                application.reference,
                application.role,
                application.status,
                application.reviewNote,
            ),
        );
        return assertFound(this.findOne(ctx, application.id));
    }

    async blockVendor(ctx: RequestContext, id: ID, reasonInput: string) {
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) {
            throw new Error('Only a super administrator can block a vendor application');
        }
        const reason = reasonInput?.trim();
        if (!reason) throw new Error('Add a reason for blocking this vendor application');
        const application = await assertFound(this.findOne(ctx, id));
        if (application.role !== 'VENDOR') throw new Error('Only vendor applications can be blocked');
        if (!['PENDING', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'].includes(application.status)) {
            throw new Error('This vendor application cannot be blocked in its current state');
        }
        const repository = this.connection.getRepository(ctx, RoleApplication);
        await assertVendorApplicationEmailAllowed(repository, application.emailAddress);
        application.emailAddress = normalizeVendorApplicationEmail(application.emailAddress);
        application.status = 'BLOCKED';
        application.blockedAt = new Date();
        application.blockedReason = reason;
        application.blockedByUserId = ctx.activeUserId ? String(ctx.activeUserId) : undefined;
        application.reviewNote = reason;
        application.reviewedAt = application.blockedAt;
        application.reviewedByUserId = application.blockedByUserId;
        this.appendHistory(application, 'BLOCKED', reason);
        const blocked = await repository.createQueryBuilder()
            .update(RoleApplication)
            .set({
                emailAddress: application.emailAddress,
                status: 'BLOCKED',
                blockedAt: application.blockedAt,
                blockedReason: application.blockedReason,
                blockedByUserId: application.blockedByUserId,
                reviewNote: application.reviewNote,
                reviewedAt: application.reviewedAt,
                reviewedByUserId: application.reviewedByUserId,
                history: application.history,
            })
            .where('id = :id AND status IN (:...statuses)', {
                id: application.id,
                statuses: ['PENDING', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'],
            })
            .execute();
        if (blocked.affected !== 1) throw new Error('This application changed. Reload before blocking.');
        if (application.vendorProfileId) {
            await this.connection.getRepository(ctx, VendorProfile).update(application.vendorProfileId, {
                status: 'REJECTED', verified: false, reviewNote: reason,
            });
        }
        await this.eventBus.publish(new RoleApplicationStatusEvent(
            ctx, application.emailAddress, application.firstName, application.displayName,
            application.reference, application.role, 'BLOCKED', reason,
        ));
        return assertFound(this.findOne(ctx, application.id));
    }

    async unblockVendor(ctx: RequestContext, id: ID) {
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) {
            throw new Error('Only a super administrator can unblock a vendor application');
        }
        const application = await assertFound(this.findOne(ctx, id));
        if (application.role !== 'VENDOR' || application.status !== 'BLOCKED') {
            throw new Error('This vendor application is not blocked');
        }
        const repository = this.connection.getRepository(ctx, RoleApplication);
        const blocked = await blockedVendorApplication(repository, application.emailAddress);
        if (blocked && String(blocked.id) !== String(application.id)) {
            throw new Error('A different application is blocking this email address');
        }
        application.status = 'REJECTED';
        application.blockedAt = null;
        application.blockedReason = null;
        application.blockedByUserId = null;
        application.reviewNote = 'The block has been removed. You may correct and resubmit this application.';
        application.history = [
            ...(application.history ?? []),
            { status: 'UNBLOCKED', at: new Date().toISOString(), note: 'Application block removed by super administrator' },
        ];
        const unblocked = await repository.createQueryBuilder()
            .update(RoleApplication)
            .set({
                status: 'REJECTED',
                blockedAt: null,
                blockedReason: null,
                blockedByUserId: null,
                reviewNote: application.reviewNote,
                history: application.history,
            })
            .where('id = :id AND status = :status', { id: application.id, status: 'BLOCKED' })
            .execute();
        if (unblocked.affected !== 1) throw new Error('This application changed. Reload before unblocking.');
        if (application.vendorProfileId) {
            await this.connection.getRepository(ctx, VendorProfile).update(application.vendorProfileId, {
                status: 'REJECTED', verified: false, reviewNote: application.reviewNote,
            });
        }
        return assertFound(this.findOne(ctx, application.id));
    }

    async approveAndProvision(ctx: RequestContext, id: ID) {
        if (!ctx.userHasPermissions([Permission.SuperAdmin])) {
            throw new Error('Only a super administrator can create an approved role account');
        }
        const application = await assertFound(this.findOne(ctx, id));
        if (!['PENDING', 'UNDER_REVIEW', 'APPROVED'].includes(application.status)) {
            throw new Error('This application cannot be approved in its current state');
        }
        if (application.role === 'VENDOR') {
            await assertVendorApplicationEmailAllowed(this.connection.getRepository(ctx, RoleApplication), application.emailAddress);
        }
        if (application.provisionedUserId) {
            throw new Error('An account has already been created for this application');
        }
        let existingUserId = await this.onboarding.ownerForApplication(ctx, application);
        if (application.role === 'VENDOR' && application.profileData?.applicationKind === 'SHORT_VENDOR') {
            const existingAdministrator = await this.connection.getRepository(ctx, Administrator).findOneBy({
                emailAddress: application.emailAddress,
            });
            if (existingAdministrator) throw new Error('This email already belongs to a marketplace administrator');
            const customer = await this.connection.getRepository(ctx, Customer).findOne({
                where: { emailAddress: application.emailAddress }, relations: ['user'],
            });
            if (customer && !customer.user?.verified) {
                throw new Error('The applicant must verify their existing customer account before approval');
            }
            existingUserId = customer?.user ? String(customer.user.id) : undefined;
        }
        if (application.role === 'VENDOR') {
            const claimed = await this.connection.getRepository(ctx, RoleApplication)
                .createQueryBuilder()
                .update(RoleApplication)
                .set({ status: 'APPROVED' })
                .where('id = :id AND status = :status', { id: application.id, status: application.status })
                .execute();
            if (claimed.affected !== 1) throw new Error('This application changed. Reload before approval.');
            application.status = 'APPROVED';
        }

        const temporaryPassword = this.createTemporaryPassword();
        let provisionedUserId: string;
        if (application.role === 'VENDOR') {
            if (!application.vendorProfileId) {
                throw new Error('The vendor profile linked to this application is missing');
            }
            await this.vendorService.review(ctx, {
                id: application.vendorProfileId,
                status: 'APPROVED',
                reviewNote: application.reviewNote ?? 'Approved during role application review',
            }, true);
            const vendor = await this.vendorProvisioningService.provision(ctx, {
                vendorProfileId: application.vendorProfileId,
                temporaryPassword,
            }, existingUserId, true);
            if (!vendor.ownerUserId) {
                throw new Error('The vendor owner account was not created correctly');
            }
            provisionedUserId = vendor.ownerUserId;
            await this.onboarding.approve(ctx, application, vendor);
        } else {
            const role = await this.getOrCreateInfluencerRole(ctx);
            const administrator = await this.administratorService.create(ctx, {
                firstName: application.firstName,
                lastName: application.lastName,
                emailAddress: application.emailAddress,
                password: temporaryPassword,
                roleIds: [role.id],
            });
            provisionedUserId = String(administrator.user.id);
        }

        application.status = 'ACCOUNT_CREATED';
        application.reviewedAt = new Date();
        application.reviewedByUserId = ctx.activeUserId ? String(ctx.activeUserId) : undefined;
        application.provisionedUserId = provisionedUserId;
        application.mustChangePassword = !existingUserId;
        this.appendHistory(application, 'APPROVED', 'Application approved');
        this.appendHistory(application, 'ACCOUNT_CREATED', 'Account created and credentials sent');
        await this.connection.getRepository(ctx, RoleApplication).save(application, { reload: false });
        if (existingUserId) await this.eventBus.publish(new RoleApplicationStatusEvent(ctx, application.emailAddress, application.firstName, application.displayName, application.reference, application.role, 'ACCOUNT_CREATED', 'Your vendor workspace is ready. Sign in with your existing password.'));
        else await this.eventBus.publish(
            new RoleApplicationApprovedEvent(
                ctx,
                application.emailAddress,
                application.firstName,
                application.displayName,
                application.reference,
                application.role,
                temporaryPassword,
            ),
        );
        return assertFound(this.findOne(ctx, application.id));
    }

    async getIdentity(ctx: RequestContext) {
        if (!ctx.activeUserId) return null;
        const application = await this.connection.getRepository(ctx, RoleApplication).findOne({
            where: { provisionedUserId: String(ctx.activeUserId) },
            order: { updatedAt: 'DESC' },
        });
        if (application) {
            return {
                role: application.role.toLowerCase(),
                displayName: application.displayName,
                identifier: application.emailAddress,
                mustChangePassword: application.mustChangePassword,
                dashboardPath: `/dashboard/${application.role.toLowerCase()}`,
            };
        }
        // Directly provisioned vendors have an owner account but no role application.
        // Identify them only within their own vendor channel and with vendor access.
        if (ctx.userHasPermissions([vendorPermission.Read])) {
            const vendor = await this.connection.getRepository(ctx, VendorProfile).findOne({
                where: { ownerUserId: String(ctx.activeUserId), channelId: String(ctx.channelId), status: 'APPROVED' },
            });
            if (vendor) return {
                role: 'vendor', displayName: vendor.shopName, identifier: vendor.ownerEmailAddress,
                mustChangePassword: false, dashboardPath: '/dashboard/vendor',
            };
        }
        const identifier = ctx.session?.user?.identifier ?? '';
        if (ctx.apiType === 'shop') {
            const customer = await this.customerService.findOneByUserId(ctx, ctx.activeUserId);
            const displayName = customer
                ? `${customer.firstName ?? ''} ${customer.lastName ?? ''}`.trim()
                : identifier;
            return {
                role: 'customer',
                displayName,
                identifier,
                mustChangePassword: false,
                dashboardPath: '/dashboard/customer',
            };
        }
        const isSuperAdmin = ctx.userHasPermissions([Permission.SuperAdmin]);
        return {
            role: isSuperAdmin ? 'super-admin' : 'admin',
            displayName: isSuperAdmin ? 'Super administrator' : 'Operations administrator',
            identifier,
            mustChangePassword: false,
            dashboardPath: isSuperAdmin ? '/dashboard/super-admin' : '/dashboard/admin',
        };
    }

    async changeTemporaryPassword(
        ctx: RequestContext,
        currentPassword: string,
        newPassword: string,
    ) {
        if (!ctx.activeUserId) throw new Error('You must be signed in');
        const application = await this.connection.getRepository(ctx, RoleApplication).findOne({
            where: { provisionedUserId: String(ctx.activeUserId) },
        });
        if (!application) throw new Error('No marketplace role account is linked to this session');
        const result = await this.userService.updatePassword(
            ctx,
            ctx.activeUserId,
            currentPassword,
            newPassword,
        );
        if (result !== true) {
            throw new Error(isGraphQlErrorResult(result) ? result.message : 'Password could not be changed');
        }
        application.mustChangePassword = false;
        await this.connection.getRepository(ctx, RoleApplication).save(application, { reload: false });
        return { success: true, message: 'Password changed successfully' };
    }

    findOne(ctx: RequestContext, id: ID) {
        return this.connection.getRepository(ctx, RoleApplication).findOne({ where: { id } });
    }

    private async getOrCreateInfluencerRole(ctx: RequestContext) {
        const code = 'marketplace-influencer';
        const existing = await this.connection.getRepository(ctx, Role).findOne({ where: { code } });
        if (existing) return existing;
        const channel = await this.channelService.getDefaultChannel(ctx);
        return this.roleService.create(ctx, {
            code,
            description: 'Approved influencer marketplace account',
            channelIds: [channel.id],
            permissions: [affiliatePermission.Read, promotionPermission.Read, financePermission.Read],
        });
    }

    private async createReference(ctx: RequestContext): Promise<string> {
        const repository = this.connection.getRepository(ctx, RoleApplication);
        for (let attempt = 0; attempt < 5; attempt += 1) {
            const reference = `APP-${randomBytes(4).toString('hex').toUpperCase()}`;
            if (!(await repository.findOne({ where: { reference } }))) return reference;
        }
        throw new Error('Unable to create a unique application reference');
    }

    private createTemporaryPassword() {
        return `Ms!${randomBytes(8).toString('base64url')}9a`;
    }

    private appendHistory(
        application: RoleApplication,
        status: MarketplaceApplicationStatus,
        note?: string,
    ) {
        application.history = [
            ...(application.history ?? []),
            { status, at: new Date().toISOString(), ...(note ? { note } : {}) },
        ];
    }
}
