import { z } from 'zod';

const permissionsSchema = z
  .object({
    dashboard: z.boolean().optional(),
    studentsView: z.boolean().optional(),
    studentCreate: z.boolean().optional(),
    studentEdit: z.boolean().optional(),
    studentDelete: z.boolean().optional(),
    batchesView: z.boolean().optional(),
    batchCreate: z.boolean().optional(),
    batchEdit: z.boolean().optional(),
    biometricRegister: z.boolean().optional(),
    deviceStatus: z.boolean().optional(),
    exports: z.boolean().optional(),
  })
  .optional();

export const createUserSchema = z.object({
  body: z
    .object({
      fullName: z.string().trim().min(1, 'Full Name is required').max(200).optional(),
      firstName: z.string().trim().min(1).max(100).optional(),
      lastName: z.string().trim().max(100).optional(),
      username: z
        .string()
        .trim()
        .min(3, 'Username must be at least 3 characters')
        .max(100, 'Username must be at most 100 characters')
        .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens'),
      email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
      mobileNumber: z
        .string()
        .regex(/^[0-9]{10}$/, 'Mobile number must be exactly 10 digits')
        .optional()
        .or(z.literal('')),
      password: z.string().min(6, 'Password must be at least 6 characters'),
      confirmPassword: z.string().min(1, 'Confirm password is required'),
      role: z.enum(['USER']).default('USER'),
      status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
      validUntil: z.string().optional().nullable(),
      permissions: permissionsSchema,
    })
    .refine((data) => Boolean(data.fullName?.trim() || data.firstName?.trim()), {
      message: 'Full Name is required',
      path: ['fullName'],
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }),
});

export const updateUserSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(1, 'Full Name is required').max(200).optional(),
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(100)
      .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens')
      .optional(),
    email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
    mobileNumber: z
      .string()
      .regex(/^[0-9]{10}$/, 'Mobile number must be exactly 10 digits')
      .optional()
      .or(z.literal('')),
    password: z.string().min(6, 'Password must be at least 6 characters').optional().or(z.literal('')),
    role: z.enum(['USER']).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    validUntil: z.string().optional().nullable(),
    permissions: permissionsSchema,
  }),
});

export const updateStatusSchema = z.object({
  body: z.object({
    status: z.enum(['ACTIVE', 'INACTIVE']),
  }),
});

export const updatePermissionsSchema = z.object({
  body: z.object({
    permissions: z.object({
      dashboard: z.boolean(),
      studentsView: z.boolean(),
      studentCreate: z.boolean(),
      studentEdit: z.boolean(),
      studentDelete: z.boolean().optional().default(false),
      batchesView: z.boolean(),
      batchCreate: z.boolean(),
      batchEdit: z.boolean(),
      biometricRegister: z.boolean(),
      deviceStatus: z.boolean(),
      exports: z.boolean(),
    }),
  }),
});
