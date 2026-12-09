"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_USER_PERMISSIONS = exports.ADMIN_PERMISSIONS = exports.PERMISSION_KEYS = void 0;
exports.parseUserPermissions = parseUserPermissions;
exports.serializeUserPermissions = serializeUserPermissions;
exports.PERMISSION_KEYS = [
    'dashboard',
    'studentsView',
    'studentCreate',
    'studentEdit',
    'studentDelete',
    'batchesView',
    'batchCreate',
    'batchEdit',
    'biometricRegister',
    'deviceStatus',
    'exports',
];
exports.ADMIN_PERMISSIONS = {
    dashboard: true,
    studentsView: true,
    studentCreate: true,
    studentEdit: true,
    studentDelete: true,
    batchesView: true,
    batchCreate: true,
    batchEdit: true,
    biometricRegister: true,
    deviceStatus: true,
    exports: true,
};
exports.DEFAULT_USER_PERMISSIONS = {
    dashboard: true,
    studentsView: true,
    studentCreate: true,
    studentEdit: true,
    studentDelete: false,
    batchesView: true,
    batchCreate: true,
    batchEdit: false,
    biometricRegister: true,
    deviceStatus: true,
    exports: true,
};
function parseUserPermissions(rawPermissions, roleName) {
    if (roleName === 'ADMIN') {
        return { ...exports.ADMIN_PERMISSIONS };
    }
    if (!rawPermissions) {
        return { ...exports.DEFAULT_USER_PERMISSIONS };
    }
    try {
        const parsed = JSON.parse(rawPermissions);
        const normalized = { ...exports.DEFAULT_USER_PERMISSIONS };
        for (const key of exports.PERMISSION_KEYS) {
            if (typeof parsed[key] === 'boolean') {
                normalized[key] = parsed[key];
            }
        }
        return normalized;
    }
    catch {
        return { ...exports.DEFAULT_USER_PERMISSIONS };
    }
}
function serializeUserPermissions(input) {
    const normalized = { ...exports.DEFAULT_USER_PERMISSIONS };
    if (input && typeof input === 'object') {
        for (const key of exports.PERMISSION_KEYS) {
            if (typeof input[key] === 'boolean') {
                normalized[key] = input[key];
            }
        }
    }
    return JSON.stringify(normalized);
}
