"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateBiometricAuthStatusSchema = exports.updateBiometricAuthSchema = exports.assignBiometricAuthSchema = void 0;
const zod_1 = require("zod");
exports.assignBiometricAuthSchema = zod_1.z.object({
    body: zod_1.z
        .object({
        userId: zod_1.z.string().uuid('Valid User ID is required'),
        batchIds: zod_1.z.array(zod_1.z.string().uuid('Invalid Batch ID')).min(1, 'Select at least one batch').optional(),
        batchId: zod_1.z.string().uuid('Invalid Batch ID').optional(),
        maxCandidates: zod_1.z
            .number({ invalid_type_error: 'Maximum candidates must be a number' })
            .int('Maximum candidates must be a whole number')
            .min(0, 'Maximum candidates cannot be negative'),
        status: zod_1.z.enum(['ACTIVE', 'INACTIVE', 'REVOKED']).default('ACTIVE'),
    })
        .refine((data) => Boolean((data.batchIds && data.batchIds.length > 0) || data.batchId), {
        message: 'Please select at least one batch',
        path: ['batchIds'],
    }),
});
exports.updateBiometricAuthSchema = zod_1.z.object({
    body: zod_1.z.object({
        maxCandidates: zod_1.z
            .number({ invalid_type_error: 'Maximum candidates must be a number' })
            .int('Maximum candidates must be a whole number')
            .min(0, 'Maximum candidates cannot be negative')
            .optional(),
        status: zod_1.z.enum(['ACTIVE', 'INACTIVE', 'REVOKED']).optional(),
    }),
});
exports.updateBiometricAuthStatusSchema = zod_1.z.object({
    body: zod_1.z.object({
        status: zod_1.z.enum(['ACTIVE', 'INACTIVE', 'REVOKED']),
    }),
});
