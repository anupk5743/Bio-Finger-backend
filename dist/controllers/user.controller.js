"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getUsers = getUsers;
exports.getUserById = getUserById;
exports.createUser = createUser;
exports.updateUser = updateUser;
exports.updateUserStatus = updateUserStatus;
exports.updateUserPermissions = updateUserPermissions;
exports.deleteUser = deleteUser;
exports.getRoles = getRoles;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const prisma_js_1 = require("../config/prisma.js");
const response_js_1 = require("../utils/response.js");
const auth_js_1 = require("../middleware/auth.js");
const audit_js_1 = require("../utils/audit.js");
const permissions_js_1 = require("../constants/permissions.js");
function splitFullName(fullName, firstName, lastName) {
    if (fullName && fullName.trim()) {
        const parts = fullName.trim().split(/\s+/);
        const first = parts[0] || '';
        const rest = parts.slice(1).join(' ');
        return { firstName: first, lastName: rest };
    }
    return {
        firstName: (firstName || '').trim(),
        lastName: (lastName || '').trim(),
    };
}
function generatePlaceholderEmail(username) {
    const safeUser = username.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'user';
    const suffix = crypto_1.default.randomBytes(3).toString('hex');
    return `${safeUser}.${suffix}@user.biofinger.local`;
}
async function generateUniquePlaceholderMobile() {
    for (let i = 0; i < 10; i++) {
        const candidate = `0${Math.floor(100000000 + Math.random() * 900000000)}`;
        const exists = await prisma_js_1.prisma.user.findUnique({ where: { mobileNumber: candidate } });
        if (!exists)
            return candidate;
    }
    return `0${Date.now().toString().slice(-9)}`;
}
function formatSafeUser(u) {
    const roleName = u.role?.name || 'USER';
    return {
        id: u.id,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        email: u.email,
        mobileNumber: u.mobileNumber,
        status: u.status,
        validUntil: u.validUntil,
        permissions: (0, permissions_js_1.parseUserPermissions)(u.permissions, roleName),
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
        role: u.role,
        _count: u._count,
    };
}
async function getUsers(req, res) {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 10));
        const search = req.query.search || '';
        const status = req.query.status || '';
        const allowedSort = ['createdAt', 'updatedAt', 'username', 'firstName', 'status'];
        const requestedSort = req.query.sortBy || 'createdAt';
        const sortBy = allowedSort.includes(requestedSort) ? requestedSort : 'createdAt';
        const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';
        // Always hide the single ADMIN account from User Management list (Normal Users only)
        const where = {
            isDeleted: false,
            role: { name: 'USER' },
        };
        if (search.trim()) {
            const q = search.trim();
            where.OR = [
                { username: { contains: q } },
                { firstName: { contains: q } },
                { lastName: { contains: q } },
                { email: { contains: q } },
                { mobileNumber: { contains: q } },
            ];
        }
        if (status) {
            where.status = status;
        }
        const [total, users] = await Promise.all([
            prisma_js_1.prisma.user.count({ where }),
            prisma_js_1.prisma.user.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { [sortBy]: sortOrder },
                select: {
                    id: true,
                    username: true,
                    firstName: true,
                    lastName: true,
                    email: true,
                    mobileNumber: true,
                    status: true,
                    permissions: true,
                    validUntil: true,
                    createdAt: true,
                    updatedAt: true,
                    role: { select: { id: true, name: true, description: true } },
                    _count: {
                        select: {
                            createdBatches: { where: { isDeleted: false } },
                            createdStudents: { where: { isDeleted: false } },
                            biometricAuthorizations: true,
                        },
                    },
                },
            }),
        ]);
        return (0, response_js_1.successResponse)(res, users.map(formatSafeUser), 'Users retrieved successfully', 200, {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (error) {
        console.error('[User Controller] getUsers error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch users', 500);
    }
}
async function getUserById(req, res) {
    try {
        const { id } = req.params;
        const user = await prisma_js_1.prisma.user.findFirst({
            where: {
                id,
                isDeleted: false,
                role: { name: 'USER' },
            },
            select: {
                id: true,
                username: true,
                firstName: true,
                lastName: true,
                email: true,
                mobileNumber: true,
                status: true,
                permissions: true,
                validUntil: true,
                createdAt: true,
                updatedAt: true,
                role: { select: { id: true, name: true, description: true } },
                _count: {
                    select: {
                        createdBatches: { where: { isDeleted: false } },
                        createdStudents: { where: { isDeleted: false } },
                        biometricAuthorizations: true,
                    },
                },
            },
        });
        if (!user) {
            return (0, response_js_1.errorResponse)(res, 'User not found', 404);
        }
        return (0, response_js_1.successResponse)(res, formatSafeUser(user), 'User retrieved successfully');
    }
    catch (error) {
        console.error('[User Controller] getUserById error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch user details', 500);
    }
}
async function createUser(req, res) {
    try {
        const { fullName, firstName: rawFirst, lastName: rawLast, username, email, mobileNumber, password, role, status, validUntil, permissions, } = req.body;
        // Enforce single Admin account: User Management creates Normal Users (USER) only
        if (role && role !== 'USER') {
            return (0, response_js_1.errorResponse)(res, 'Only Normal User accounts can be created. System allows only one Admin.', 403);
        }
        const cleanUsername = String(username || '').trim();
        const existingUsername = await prisma_js_1.prisma.user.findUnique({ where: { username: cleanUsername } });
        if (existingUsername) {
            return (0, response_js_1.errorResponse)(res, 'Username is already taken', 409);
        }
        const cleanEmail = email && email.trim() ? email.trim() : generatePlaceholderEmail(cleanUsername);
        const existingEmail = await prisma_js_1.prisma.user.findUnique({ where: { email: cleanEmail } });
        if (existingEmail) {
            return (0, response_js_1.errorResponse)(res, 'Email address is already registered', 409);
        }
        const cleanMobile = mobileNumber && mobileNumber.trim()
            ? mobileNumber.trim()
            : await generateUniquePlaceholderMobile();
        const existingMobile = await prisma_js_1.prisma.user.findUnique({ where: { mobileNumber: cleanMobile } });
        if (existingMobile) {
            return (0, response_js_1.errorResponse)(res, 'Mobile number is already registered', 409);
        }
        const userRoleRecord = await prisma_js_1.prisma.role.findUnique({ where: { name: 'USER' } });
        if (!userRoleRecord) {
            return (0, response_js_1.errorResponse)(res, 'Normal User role not configured in database', 500);
        }
        const { firstName, lastName } = splitFullName(fullName, rawFirst, rawLast);
        if (!firstName) {
            return (0, response_js_1.errorResponse)(res, 'Full Name is required', 400);
        }
        const salt = await bcryptjs_1.default.genSalt(12);
        const passwordHash = await bcryptjs_1.default.hash(password, salt);
        const serializedPermissions = (0, permissions_js_1.serializeUserPermissions)(permissions);
        const newUser = await prisma_js_1.prisma.user.create({
            data: {
                username: cleanUsername,
                firstName,
                lastName,
                email: cleanEmail,
                mobileNumber: cleanMobile,
                passwordHash,
                roleId: userRoleRecord.id,
                status: status || 'ACTIVE',
                permissions: serializedPermissions,
                validUntil: validUntil ? new Date(validUntil) : null,
            },
            select: {
                id: true,
                username: true,
                firstName: true,
                lastName: true,
                email: true,
                mobileNumber: true,
                status: true,
                permissions: true,
                validUntil: true,
                createdAt: true,
                updatedAt: true,
                role: { select: { id: true, name: true } },
            },
        });
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'USER_CREATE',
            entity: 'User',
            entityId: newUser.id,
            details: { username: newUser.username, role: newUser.role.name, status: newUser.status },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, formatSafeUser(newUser), 'Normal User created successfully', 201);
    }
    catch (error) {
        console.error('[User Controller] createUser error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to create user', 500);
    }
}
async function updateUser(req, res) {
    try {
        const { id } = req.params;
        const { fullName, firstName: rawFirst, lastName: rawLast, username, email, mobileNumber, password, role, status, validUntil, permissions, } = req.body;
        if (role && role !== 'USER') {
            return (0, response_js_1.errorResponse)(res, 'Cannot elevate user to Admin. System allows only one Admin.', 403);
        }
        const existingUser = await prisma_js_1.prisma.user.findFirst({
            where: { id, isDeleted: false },
            include: { role: true },
        });
        if (!existingUser) {
            return (0, response_js_1.errorResponse)(res, 'User not found', 404);
        }
        if (existingUser.role.name === 'ADMIN') {
            return (0, response_js_1.errorResponse)(res, 'The single Admin account cannot be modified through User Management.', 403);
        }
        if (username && username.trim() !== existingUser.username) {
            const usernameExists = await prisma_js_1.prisma.user.findUnique({ where: { username: username.trim() } });
            if (usernameExists) {
                return (0, response_js_1.errorResponse)(res, 'Username is already in use by another user', 409);
            }
        }
        if (email && email.trim() && email.trim() !== existingUser.email) {
            const emailExists = await prisma_js_1.prisma.user.findUnique({ where: { email: email.trim() } });
            if (emailExists) {
                return (0, response_js_1.errorResponse)(res, 'Email address is already in use by another user', 409);
            }
        }
        if (mobileNumber && mobileNumber.trim() && mobileNumber.trim() !== existingUser.mobileNumber) {
            const mobileExists = await prisma_js_1.prisma.user.findUnique({ where: { mobileNumber: mobileNumber.trim() } });
            if (mobileExists) {
                return (0, response_js_1.errorResponse)(res, 'Mobile number is already in use by another user', 409);
            }
        }
        const data = {};
        if (username && username.trim())
            data.username = username.trim();
        if (fullName || rawFirst) {
            const names = splitFullName(fullName, rawFirst, rawLast);
            if (names.firstName)
                data.firstName = names.firstName;
            data.lastName = names.lastName;
        }
        if (email && email.trim())
            data.email = email.trim();
        if (mobileNumber && mobileNumber.trim())
            data.mobileNumber = mobileNumber.trim();
        if (status)
            data.status = status;
        if (validUntil !== undefined) {
            data.validUntil = validUntil ? new Date(validUntil) : null;
        }
        if (permissions !== undefined) {
            data.permissions = (0, permissions_js_1.serializeUserPermissions)(permissions);
        }
        if (password && password.trim()) {
            const salt = await bcryptjs_1.default.genSalt(12);
            data.passwordHash = await bcryptjs_1.default.hash(password.trim(), salt);
        }
        const updatedUser = await prisma_js_1.prisma.user.update({
            where: { id },
            data,
            select: {
                id: true,
                username: true,
                firstName: true,
                lastName: true,
                email: true,
                mobileNumber: true,
                status: true,
                permissions: true,
                validUntil: true,
                createdAt: true,
                updatedAt: true,
                role: { select: { id: true, name: true } },
            },
        });
        (0, auth_js_1.invalidateUserAuthCache)(id);
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'USER_UPDATE',
            entity: 'User',
            entityId: id,
            details: {
                username: updatedUser.username,
                status: updatedUser.status,
                passwordUpdated: Boolean(password && password.trim()),
                permissionsUpdated: permissions !== undefined,
            },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, formatSafeUser(updatedUser), 'User updated successfully');
    }
    catch (error) {
        console.error('[User Controller] updateUser error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to update user', 500);
    }
}
async function updateUserStatus(req, res) {
    try {
        const { id } = req.params;
        const { status } = req.body;
        const user = await prisma_js_1.prisma.user.findUnique({
            where: { id },
            include: { role: true },
        });
        if (!user || user.isDeleted) {
            return (0, response_js_1.errorResponse)(res, 'User not found', 404);
        }
        if (user.role.name === 'ADMIN' || req.user?.userId === id) {
            return (0, response_js_1.errorResponse)(res, 'Cannot deactivate or modify the Admin account status.', 403);
        }
        const updated = await prisma_js_1.prisma.user.update({
            where: { id },
            data: { status },
            select: { id: true, username: true, status: true },
        });
        (0, auth_js_1.invalidateUserAuthCache)(id);
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'USER_STATUS_CHANGE',
            entity: 'User',
            entityId: id,
            details: { username: updated.username, newStatus: status },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, updated, `User ${status === 'ACTIVE' ? 'activated' : 'deactivated'} successfully`);
    }
    catch (error) {
        console.error('[User Controller] updateUserStatus error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to update user status', 500);
    }
}
async function updateUserPermissions(req, res) {
    try {
        const { id } = req.params;
        const { permissions } = req.body;
        const user = await prisma_js_1.prisma.user.findFirst({
            where: { id, isDeleted: false },
            include: { role: true },
        });
        if (!user) {
            return (0, response_js_1.errorResponse)(res, 'User not found', 404);
        }
        if (user.role.name === 'ADMIN') {
            return (0, response_js_1.errorResponse)(res, 'Admin permissions cannot be restricted.', 403);
        }
        const serialized = (0, permissions_js_1.serializeUserPermissions)(permissions);
        const updated = await prisma_js_1.prisma.user.update({
            where: { id },
            data: { permissions: serialized },
            select: {
                id: true,
                username: true,
                firstName: true,
                lastName: true,
                permissions: true,
                role: { select: { id: true, name: true } },
            },
        });
        (0, auth_js_1.invalidateUserAuthCache)(id);
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'USER_PERMISSION_UPDATE',
            entity: 'User',
            entityId: id,
            details: { username: updated.username, permissions },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, {
            ...updated,
            permissions: (0, permissions_js_1.parseUserPermissions)(updated.permissions, 'USER'),
        }, 'User permissions updated successfully');
    }
    catch (error) {
        console.error('[User Controller] updateUserPermissions error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to update user permissions', 500);
    }
}
async function deleteUser(req, res) {
    try {
        const { id } = req.params;
        if (req.user?.userId === id) {
            return (0, response_js_1.errorResponse)(res, 'The Admin account is protected from deletion.', 403);
        }
        const targetUser = await prisma_js_1.prisma.user.findUnique({
            where: { id },
            include: { role: true },
        });
        if (!targetUser || targetUser.isDeleted) {
            return (0, response_js_1.errorResponse)(res, 'User not found or already deleted', 404);
        }
        if (targetUser.role.name === 'ADMIN') {
            return (0, response_js_1.errorResponse)(res, 'The Admin account is protected from deletion.', 403);
        }
        await prisma_js_1.prisma.$transaction([
            prisma_js_1.prisma.user.update({
                where: { id },
                data: { isDeleted: true, status: 'INACTIVE' },
            }),
            prisma_js_1.prisma.refreshToken.updateMany({
                where: { userId: id },
                data: { isRevoked: true },
            }),
        ]);
        (0, auth_js_1.invalidateUserAuthCache)(id);
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'USER_DELETE',
            entity: 'User',
            entityId: id,
            details: { username: targetUser.username, name: `${targetUser.firstName} ${targetUser.lastName}` },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, { id }, `User ${targetUser.firstName} ${targetUser.lastName} deleted successfully`);
    }
    catch (error) {
        console.error('[User Controller] deleteUser error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to delete user', 500);
    }
}
async function getRoles(_req, res) {
    try {
        // Only Normal User role is selectable when creating/managing users
        const roles = await prisma_js_1.prisma.role.findMany({
            where: { name: 'USER' },
            orderBy: { name: 'asc' },
        });
        return (0, response_js_1.successResponse)(res, roles, 'Roles fetched successfully');
    }
    catch (error) {
        console.error('[User Controller] getRoles error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch roles', 500);
    }
}
