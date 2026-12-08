import { z } from 'zod';

export const assignBiometricAuthSchema = z.object({
  body: z
    .object({
      userId: z.string().uuid('Valid User ID is required'),
      batchIds: z.array(z.string().uuid('Invalid Batch ID')).min(1, 'Select at least one batch').optional(),
      batchId: z.string().uuid('Invalid Batch ID').optional(),
      maxCandidates: z
        .number({ invalid_type_error: 'Maximum candidates must be a number' })
        .int('Maximum candidates must be a whole number')
        .min(0, 'Maximum candidates cannot be negative'),
      status: z.enum(['ACTIVE', 'INACTIVE', 'REVOKED']).default('ACTIVE'),
    })
    .refine((data) => Boolean((data.batchIds && data.batchIds.length > 0) || data.batchId), {
      message: 'Please select at least one batch',
      path: ['batchIds'],
    }),
});

export const updateBiometricAuthSchema = z.object({
  body: z.object({
    maxCandidates: z
      .number({ invalid_type_error: 'Maximum candidates must be a number' })
      .int('Maximum candidates must be a whole number')
      .min(0, 'Maximum candidates cannot be negative')
      .optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'REVOKED']).optional(),
  }),
});

export const updateBiometricAuthStatusSchema = z.object({
  body: z.object({
    status: z.enum(['ACTIVE', 'INACTIVE', 'REVOKED']),
  }),
});
