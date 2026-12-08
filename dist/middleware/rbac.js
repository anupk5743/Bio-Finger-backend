"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireRole = requireRole;
exports.requirePermission = requirePermission;
const response_js_1 = require("../utils/response.js");
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return (0, response_js_1.errorResponse)(res, 'Authentication required.', 401);
        }
        if (!allowedRoles.includes(req.user.role)) {
            return (0, response_js_1.errorResponse)(res, `Access denied. Role '${req.user.role}' is not authorized to access this resource.`, 403);
        }
        next();
    };
}
function requirePermission(...requiredPermissions) {
    return (req, res, next) => {
        if (!req.user) {
            return (0, response_js_1.errorResponse)(res, 'Authentication required.', 401);
        }
        if (req.user.role === 'ADMIN') {
            return next();
        }
        const hasAll = requiredPermissions.every((perm) => req.user?.permissions?.[perm] === true);
        if (!hasAll) {
            return (0, response_js_1.errorResponse)(res, 'Access denied. You do not have permission to perform this action.', 403);
        }
        next();
    };
}
