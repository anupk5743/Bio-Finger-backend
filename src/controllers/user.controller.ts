import { Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { prisma } from '../config/prisma.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { AuthenticatedRequest, invalidateUserAuthCache } from '../middleware/auth.js';
import { createAuditLog } from '../utils/audit.js';
import {
  parseUserPermissions,
  serializeUserPermissions,
} from '../constants/permissions.js';

function splitFullName(
  fullName?: string,
  firstName?: string,
  lastName?: string
): { firstName: string; lastName: string } {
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

function generatePlaceholderEmail(username: string): string {
  const safeUser = username.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'user';
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${safeUser}.${suffix}@user.biofinger.local`;
}

async function generateUniquePlaceholderMobile(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = `0${Math.floor(100000000 + Math.random() * 900000000)}`;
    const exists = await prisma.user.findUnique({ where: { mobileNumber: candidate } });
    if (!exists) return candidate;
  }
  return `0${Date.now().toString().slice(-9)}`;
}

function formatSafeUser(u: any) {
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
    permissions: parseUserPermissions(u.permissions, roleName),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    role: u.role,
    _count: u._count,
  };
}

export async function getUsers(req: AuthenticatedRequest, res: Response) {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 10));
    const search = (req.query.search as string) || '';
    const status = (req.query.status as string) || '';
    const allowedSort = ['createdAt', 'updatedAt', 'username', 'firstName', 'status'];
    const requestedSort = (req.query.sortBy as string) || 'createdAt';
    const sortBy = allowedSort.includes(requestedSort) ? requestedSort : 'createdAt';
    const sortOrder = (req.query.sortOrder as string) === 'asc' ? 'asc' : 'desc';

    // Always hide the single ADMIN account from User Management list (Normal Users only)
    const where: any = {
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
      prisma.user.count({ where }),
      prisma.user.findMany({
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

    return successResponse(
      res,
      users.map(formatSafeUser),
      'Users retrieved successfully',
      200,
      {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      }
    );
  } catch (error: any) {
    console.error('[User Controller] getUsers error:', error);
    return errorResponse(res, 'Failed to fetch users', 500);
  }
}

export async function getUserById(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const user = await prisma.user.findFirst({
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
      return errorResponse(res, 'User not found', 404);
    }

    return successResponse(res, formatSafeUser(user), 'User retrieved successfully');
  } catch (error: any) {
    console.error('[User Controller] getUserById error:', error);
    return errorResponse(res, 'Failed to fetch user details', 500);
  }
}

export async function createUser(req: AuthenticatedRequest, res: Response) {
  try {
    const {
      fullName,
      firstName: rawFirst,
      lastName: rawLast,
      username,
      email,
      mobileNumber,
      password,
      role,
      status,
      validUntil,
      permissions,
    } = req.body;

    // Enforce single Admin account: User Management creates Normal Users (USER) only
    if (role && role !== 'USER') {
      return errorResponse(res, 'Only Normal User accounts can be created. System allows only one Admin.', 403);
    }

    const cleanUsername = String(username || '').trim();
    const existingUsername = await prisma.user.findUnique({ where: { username: cleanUsername } });
    if (existingUsername) {
      return errorResponse(res, 'Username is already taken', 409);
    }

    const cleanEmail = email && email.trim() ? email.trim() : generatePlaceholderEmail(cleanUsername);
    const existingEmail = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existingEmail) {
      return errorResponse(res, 'Email address is already registered', 409);
    }

    const cleanMobile =
      mobileNumber && mobileNumber.trim()
        ? mobileNumber.trim()
        : await generateUniquePlaceholderMobile();
    const existingMobile = await prisma.user.findUnique({ where: { mobileNumber: cleanMobile } });
    if (existingMobile) {
      return errorResponse(res, 'Mobile number is already registered', 409);
    }

    const userRoleRecord = await prisma.role.findUnique({ where: { name: 'USER' } });
    if (!userRoleRecord) {
      return errorResponse(res, 'Normal User role not configured in database', 500);
    }

    const { firstName, lastName } = splitFullName(fullName, rawFirst, rawLast);
    if (!firstName) {
      return errorResponse(res, 'Full Name is required', 400);
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);
    const serializedPermissions = serializeUserPermissions(permissions);

    const newUser = await prisma.user.create({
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

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'USER_CREATE',
      entity: 'User',
      entityId: newUser.id,
      details: { username: newUser.username, role: newUser.role.name, status: newUser.status },
      ipAddress: req.ip,
    });

    return successResponse(res, formatSafeUser(newUser), 'Normal User created successfully', 201);
  } catch (error: any) {
    console.error('[User Controller] createUser error:', error);
    return errorResponse(res, 'Failed to create user', 500);
  }
}

export async function updateUser(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const {
      fullName,
      firstName: rawFirst,
      lastName: rawLast,
      username,
      email,
      mobileNumber,
      password,
      role,
      status,
      validUntil,
      permissions,
    } = req.body;

    if (role && role !== 'USER') {
      return errorResponse(res, 'Cannot elevate user to Admin. System allows only one Admin.', 403);
    }

    const existingUser = await prisma.user.findFirst({
      where: { id, isDeleted: false },
      include: { role: true },
    });

    if (!existingUser) {
      return errorResponse(res, 'User not found', 404);
    }

    if (existingUser.role.name === 'ADMIN') {
      return errorResponse(res, 'The single Admin account cannot be modified through User Management.', 403);
    }

    if (username && username.trim() !== existingUser.username) {
      const usernameExists = await prisma.user.findUnique({ where: { username: username.trim() } });
      if (usernameExists) {
        return errorResponse(res, 'Username is already in use by another user', 409);
      }
    }

    if (email && email.trim() && email.trim() !== existingUser.email) {
      const emailExists = await prisma.user.findUnique({ where: { email: email.trim() } });
      if (emailExists) {
        return errorResponse(res, 'Email address is already in use by another user', 409);
      }
    }

    if (mobileNumber && mobileNumber.trim() && mobileNumber.trim() !== existingUser.mobileNumber) {
      const mobileExists = await prisma.user.findUnique({ where: { mobileNumber: mobileNumber.trim() } });
      if (mobileExists) {
        return errorResponse(res, 'Mobile number is already in use by another user', 409);
      }
    }

    const data: any = {};
    if (username && username.trim()) data.username = username.trim();
    if (fullName || rawFirst) {
      const names = splitFullName(fullName, rawFirst, rawLast);
      if (names.firstName) data.firstName = names.firstName;
      data.lastName = names.lastName;
    }
    if (email && email.trim()) data.email = email.trim();
    if (mobileNumber && mobileNumber.trim()) data.mobileNumber = mobileNumber.trim();
    if (status) data.status = status;
    if (validUntil !== undefined) {
      data.validUntil = validUntil ? new Date(validUntil) : null;
    }
    if (permissions !== undefined) {
      data.permissions = serializeUserPermissions(permissions);
    }
    if (password && password.trim()) {
      const salt = await bcrypt.genSalt(12);
      data.passwordHash = await bcrypt.hash(password.trim(), salt);
    }

    const updatedUser = await prisma.user.update({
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
    invalidateUserAuthCache(id);

    await createAuditLog({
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

    return successResponse(res, formatSafeUser(updatedUser), 'User updated successfully');
  } catch (error: any) {
    console.error('[User Controller] updateUser error:', error);
    return errorResponse(res, 'Failed to update user', 500);
  }
}

export async function updateUserStatus(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const user = await prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!user || user.isDeleted) {
      return errorResponse(res, 'User not found', 404);
    }

    if (user.role.name === 'ADMIN' || req.user?.userId === id) {
      return errorResponse(res, 'Cannot deactivate or modify the Admin account status.', 403);
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { status },
      select: { id: true, username: true, status: true },
    });
    invalidateUserAuthCache(id);

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'USER_STATUS_CHANGE',
      entity: 'User',
      entityId: id,
      details: { username: updated.username, newStatus: status },
      ipAddress: req.ip,
    });

    return successResponse(res, updated, `User ${status === 'ACTIVE' ? 'activated' : 'deactivated'} successfully`);
  } catch (error: any) {
    console.error('[User Controller] updateUserStatus error:', error);
    return errorResponse(res, 'Failed to update user status', 500);
  }
}

export async function updateUserPermissions(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const { permissions } = req.body;

    const user = await prisma.user.findFirst({
      where: { id, isDeleted: false },
      include: { role: true },
    });

    if (!user) {
      return errorResponse(res, 'User not found', 404);
    }

    if (user.role.name === 'ADMIN') {
      return errorResponse(res, 'Admin permissions cannot be restricted.', 403);
    }

    const serialized = serializeUserPermissions(permissions);
    const updated = await prisma.user.update({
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
    invalidateUserAuthCache(id);

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'USER_PERMISSION_UPDATE',
      entity: 'User',
      entityId: id,
      details: { username: updated.username, permissions },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      {
        ...updated,
        permissions: parseUserPermissions(updated.permissions, 'USER'),
      },
      'User permissions updated successfully'
    );
  } catch (error: any) {
    console.error('[User Controller] updateUserPermissions error:', error);
    return errorResponse(res, 'Failed to update user permissions', 500);
  }
}

export async function deleteUser(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;

    if (req.user?.userId === id) {
      return errorResponse(res, 'The Admin account is protected from deletion.', 403);
    }

    const targetUser = await prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });

    if (!targetUser || targetUser.isDeleted) {
      return errorResponse(res, 'User not found or already deleted', 404);
    }

    if (targetUser.role.name === 'ADMIN') {
      return errorResponse(res, 'The Admin account is protected from deletion.', 403);
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id },
        data: { isDeleted: true, status: 'INACTIVE' },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: id },
        data: { isRevoked: true },
      }),
    ]);
    invalidateUserAuthCache(id);

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'USER_DELETE',
      entity: 'User',
      entityId: id,
      details: { username: targetUser.username, name: `${targetUser.firstName} ${targetUser.lastName}` },
      ipAddress: req.ip,
    });

    return successResponse(res, { id }, `User ${targetUser.firstName} ${targetUser.lastName} deleted successfully`);
  } catch (error: any) {
    console.error('[User Controller] deleteUser error:', error);
    return errorResponse(res, 'Failed to delete user', 500);
  }
}

export async function getRoles(_req: AuthenticatedRequest, res: Response) {
  try {
    // Only Normal User role is selectable when creating/managing users
    const roles = await prisma.role.findMany({
      where: { name: 'USER' },
      orderBy: { name: 'asc' },
    });
    return successResponse(res, roles, 'Roles fetched successfully');
  } catch (error: any) {
    console.error('[User Controller] getRoles error:', error);
    return errorResponse(res, 'Failed to fetch roles', 500);
  }
}
