import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, TokenPayload } from '../utils/jwt.js';
import { errorResponse } from '../utils/response.js';
import { prisma } from '../config/prisma.js';
import { parseUserPermissions, UserPermissions } from '../constants/permissions.js';

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload & {
    username: string;
    firstName?: string;
    lastName?: string;
    status?: string;
    permissions: UserPermissions;
  };
}

interface CachedAuthUser {
  userId: string;
  username: string;
  email: string;
  role: string;
  firstName: string;
  lastName: string;
  status: string;
  isDeleted: boolean;
  permissions: UserPermissions;
  expiresAt: number;
}

const AUTH_CACHE_TTL_MS = 15_000;
const authUserCache = new Map<string, CachedAuthUser>();

export function invalidateUserAuthCache(userId?: string) {
  if (userId) {
    authUserCache.delete(userId);
  } else {
    authUserCache.clear();
  }
}

export async function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return errorResponse(res, 'Access denied. No authorization token provided.', 401);
  }

  try {
    const decoded = verifyAccessToken(token);
    const now = Date.now();
    const cached = authUserCache.get(decoded.userId);

    if (cached && cached.expiresAt > now) {
      if (cached.isDeleted) {
        return errorResponse(res, 'User account not found or has been deactivated.', 401);
      }
      if (cached.status !== 'ACTIVE') {
        return errorResponse(res, 'Your account is currently inactive. Contact your administrator.', 403);
      }

      req.user = {
        userId: cached.userId,
        username: cached.username,
        email: cached.email,
        role: cached.role,
        firstName: cached.firstName,
        lastName: cached.lastName,
        status: cached.status,
        permissions: cached.permissions,
      };
      return next();
    }

    // Verify user still exists, is not deleted, and is active
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { role: true },
    });

    if (!user || user.isDeleted) {
      authUserCache.delete(decoded.userId);
      return errorResponse(res, 'User account not found or has been deactivated.', 401);
    }

    if (user.status !== 'ACTIVE') {
      authUserCache.delete(decoded.userId);
      return errorResponse(res, 'Your account is currently inactive. Contact your administrator.', 403);
    }

    const permissions = parseUserPermissions(user.permissions, user.role.name);

    authUserCache.set(user.id, {
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role.name,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      isDeleted: user.isDeleted,
      permissions,
      expiresAt: now + AUTH_CACHE_TTL_MS,
    });

    req.user = {
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role.name,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      permissions,
    };

    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return errorResponse(res, 'Token expired. Please refresh your session.', 401);
    }
    return errorResponse(res, 'Invalid authorization token.', 403);
  }
}
