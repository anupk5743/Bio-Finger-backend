"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updatePermissionsSchema = exports.updateStatusSchema = exports.updateUserSchema = exports.createUserSchema = void 0;
const zod_1 = require("zod");
const permissionsSchema = zod_1.z
    .object({
    dashboard: zod_1.z.boolean().optional(),
    studentsView: zod_1.z.boolean().optional(),
    studentCreate: zod_1.z.boolean().optional(),
    studentEdit: zod_1.z.boolean().optional(),
    studentDelete: zod_1.z.boolean().optional(),
    batchesView: zod_1.z.boolean().optional(),
    batchCreate: zod_1.z.boolean().optional(),
    batchEdit: zod_1.z.boolean().optional(),
    biometricRegister: zod_1.z.boolean().optional(),
    deviceStatus: zod_1.z.boolean().optional(),
    exports: zod_1.z.boolean().optional(),
})
    .optional();
exports.createUserSchema = zod_1.z.object({
    body: zod_1.z
        .object({
        fullName: zod_1.z.string().trim().min(1, 'Full Name is required').max(200).optional(),
        firstName: zod_1.z.string().trim().min(1).max(100).optional(),
        lastName: zod_1.z.string().trim().max(100).optional(),
        username: zod_1.z
            .string()
            .trim()
            .min(3, 'Username must be at least 3 characters')
            .max(100, 'Username must be at most 100 characters')
            .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens'),
        email: zod_1.z.string().trim().email('Invalid email address').optional().or(zod_1.z.literal('')),
        mobileNumber: zod_1.z
            .string()
            .regex(/^[0-9]{10}$/, 'Mobile number must be exactly 10 digits')
            .optional()
            .or(zod_1.z.literal('')),
        password: zod_1.z.string().min(6, 'Password must be at least 6 characters'),
        confirmPassword: zod_1.z.string().min(1, 'Confirm password is required'),
        role: zod_1.z.enum(['USER']).default('USER'),
        status: zod_1.z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
        validUntil: zod_1.z.string().optional().nullable(),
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
exports.updateUserSchema = zod_1.z.object({
    body: zod_1.z.object({
        fullName: zod_1.z.string().trim().min(1, 'Full Name is required').max(200).optional(),
        firstName: zod_1.z.string().trim().min(1).max(100).optional(),
        lastName: zod_1.z.string().trim().max(100).optional(),
        username: zod_1.z
            .string()
            .trim()
            .min(3, 'Username must be at least 3 characters')
            .max(100)
            .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens')
            .optional(),
        email: zod_1.z.string().trim().email('Invalid email address').optional().or(zod_1.z.literal('')),
        mobileNumber: zod_1.z
            .string()
            .regex(/^[0-9]{10}$/, 'Mobile number must be exactly 10 digits')
            .optional()
            .or(zod_1.z.literal('')),
        password: zod_1.z.string().min(6, 'Password must be at least 6 characters').optional().or(zod_1.z.literal('')),
        role: zod_1.z.enum(['USER']).optional(),
        status: zod_1.z.enum(['ACTIVE', 'INACTIVE']).optional(),
        validUntil: zod_1.z.string().optional().nullable(),
        permissions: permissionsSchema,
    }),
});
exports.updateStatusSchema = zod_1.z.object({
    body: zod_1.z.object({
        status: zod_1.z.enum(['ACTIVE', 'INACTIVE']),
    }),
});
exports.updatePermissionsSchema = zod_1.z.object({
    body: zod_1.z.object({
        permissions: zod_1.z.object({
            dashboard: zod_1.z.boolean(),
            studentsView: zod_1.z.boolean(),
            studentCreate: zod_1.z.boolean(),
            studentEdit: zod_1.z.boolean(),
            studentDelete: zod_1.z.boolean().optional().default(false),
            batchesView: zod_1.z.boolean(),
            batchCreate: zod_1.z.boolean(),
            batchEdit: zod_1.z.boolean(),
            biometricRegister: zod_1.z.boolean(),
            deviceStatus: zod_1.z.boolean(),
            exports: zod_1.z.boolean(),
        }),
    }),
});
