"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BiometricAuthError = void 0;
exports.getRegisteredCandidatesCount = getRegisteredCandidatesCount;
exports.assertCanEnrollBiometrics = assertCanEnrollBiometrics;
exports.buildUserBiometricSummary = buildUserBiometricSummary;
const prisma_js_1 = require("../config/prisma.js");
class BiometricAuthError extends Error {
    statusCode;
    constructor(message, statusCode = 403) {
        super(message);
        this.statusCode = statusCode;
        this.name = 'BiometricAuthError';
    }
}
exports.BiometricAuthError = BiometricAuthError;
async function getRegisteredCandidatesCount(tx, userId, batchId) {
    return tx.student.count({
        where: {
            createdById: userId,
            batchId,
            isDeleted: false,
            fingerprints: {
                some: {
                    isEnrolled: true,
                },
            },
        },
    });
}
async function assertCanEnrollBiometrics(tx, params) {
    const { userId, userRole, batchId, existingStudentId, hasBiometricPermission } = params;
    if (userRole === 'ADMIN') {
        return;
    }
    if (!hasBiometricPermission) {
        throw new BiometricAuthError('Biometric registration permission is disabled for your account. Please contact Admin.', 403);
    }
    // Row-level lock in MySQL InnoDB to prevent concurrent registrations from exceeding limit
    const rows = await tx.$queryRaw `
      SELECT id, maxCandidates, status
      FROM biometricauthorizations
      WHERE userId = ${userId} AND batchId = ${batchId}
      FOR UPDATE
    `;
    const auth = rows[0];
    if (!auth) {
        throw new BiometricAuthError('Biometric registration is not authorized for this batch. Please contact Admin for approval.', 403);
    }
    if (auth.status !== 'ACTIVE') {
        throw new BiometricAuthError(`Biometric authorization for this batch is ${auth.status.toLowerCase()}. Please contact Admin.`, 403);
    }
    // Updating an existing student who already has >= 1 enrolled fingerprint in this batch does NOT consume another slot
    if (existingStudentId) {
        const existingEnrolledCount = await tx.fingerprint.count({
            where: {
                studentId: existingStudentId,
                isEnrolled: true,
            },
        });
        const existingStudent = await tx.student.findUnique({
            where: { id: existingStudentId },
            select: { batchId: true, createdById: true },
        });
        if (existingEnrolledCount > 0 &&
            existingStudent &&
            existingStudent.batchId === batchId &&
            existingStudent.createdById === userId) {
            return;
        }
    }
    const registeredCount = await getRegisteredCandidatesCount(tx, userId, batchId);
    if (registeredCount >= auth.maxCandidates) {
        throw new BiometricAuthError(`Biometric candidate limit reached (${registeredCount}/${auth.maxCandidates}) for this batch. Contact Admin to increase your limit.`, 403);
    }
}
async function buildUserBiometricSummary(userId) {
    const authorizations = await prisma_js_1.prisma.biometricAuthorization.findMany({
        where: { userId },
        include: {
            batch: {
                select: { id: true, name: true, status: true, isDeleted: true, createdById: true },
            },
        },
        orderBy: { createdAt: 'desc' },
    });
    const activeItems = authorizations.filter((a) => !a.batch.isDeleted && (a.batch.createdById === null || a.batch.createdById === userId));
    const batches = await Promise.all(activeItems.map(async (auth) => {
        const registeredCandidates = await getRegisteredCandidatesCount(prisma_js_1.prisma, userId, auth.batchId);
        const remainingCandidates = Math.max(0, auth.maxCandidates - registeredCandidates);
        return {
            id: auth.id,
            batchId: auth.batchId,
            batchName: auth.batch.name,
            batchStatus: auth.batch.status,
            maxCandidates: auth.maxCandidates,
            registeredCandidates,
            remainingCandidates,
            status: auth.status,
            updatedAt: auth.updatedAt,
        };
    }));
    const activeAuthorizations = batches.filter((b) => b.status === 'ACTIVE');
    const totalApproved = activeAuthorizations.reduce((sum, b) => sum + b.maxCandidates, 0);
    const totalRegistered = activeAuthorizations.reduce((sum, b) => sum + b.registeredCandidates, 0);
    const totalRemaining = activeAuthorizations.reduce((sum, b) => sum + b.remainingCandidates, 0);
    const overallStatus = activeAuthorizations.length > 0
        ? 'ACTIVE'
        : batches.some((b) => b.status === 'INACTIVE')
            ? 'INACTIVE'
            : batches.some((b) => b.status === 'REVOKED')
                ? 'REVOKED'
                : 'NONE';
    return {
        totalApproved,
        totalRegistered,
        totalRemaining,
        overallStatus,
        batches,
    };
}
