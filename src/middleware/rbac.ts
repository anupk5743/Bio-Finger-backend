import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth.js';
import { errorResponse } from '../utils/response.js';
import { UserPermissions } from '../constants/permissions.js';

export function requireRole(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return errorResponse(res, 'Authentication required.', 401);
    }

    if (!allowedRoles.includes(req.user.role)) {
      return errorResponse(
        res,
        `Access denied. Role '${req.user.role}' is not authorized to access this resource.`,
        403
      );
    }

    next();
  };
}

export function requirePermission(...requiredPermissions: (keyof UserPermissions)[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return errorResponse(res, 'Authentication required.', 401);
    }

    if (req.user.role === 'ADMIN') {
      return next();
    }

    const hasAll = requiredPermissions.every((perm) => req.user?.permissions?.[perm] === true);
    if (!hasAll) {
      return errorResponse(
        res,
        'Access denied. You do not have permission to perform this action.',
        403
      );
    }

    next();
  };
}
