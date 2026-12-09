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
async function getRegisteredCandidatesCount(tx, userId) {
    return tx.student.count({
        where: {
            createdById: userId,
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
    const { userId, userRole, existingStudentId, hasBiometricPermission } = params;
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
      WHERE userId = ${userId}
      FOR UPDATE
    `;
    const auth = rows[0];
    if (!auth) {
        throw new BiometricAuthError('Biometric registration is not approved for your account. Please contact Admin for approval.', 403);
    }
    if (auth.status !== 'ACTIVE') {
        throw new BiometricAuthError(`Biometric authorization for your account is ${auth.status.toLowerCase()}. Please contact Admin.`, 403);
    }
    // Updating an existing student who already has >= 1 enrolled fingerprint does NOT consume another slot
    if (existingStudentId) {
        const existingEnrolledCount = await tx.fingerprint.count({
            where: {
                studentId: existingStudentId,
                isEnrolled: true,
            },
        });
        const existingStudent = await tx.student.findUnique({
            where: { id: existingStudentId },
            select: { createdById: true },
        });
        if (existingEnrolledCount > 0 &&
            existingStudent &&
            existingStudent.createdById === userId) {
            return;
        }
    }
    const registeredCount = await getRegisteredCandidatesCount(tx, userId);
    if (registeredCount >= auth.maxCandidates) {
        throw new BiometricAuthError(`Biometric candidate limit reached (${registeredCount}/${auth.maxCandidates}). Contact Admin to increase your limit.`, 403);
    }
}
async function buildUserBiometricSummary(userId) {
    const [auth, totalRegistered, userBatches] = await Promise.all([
        prisma_js_1.prisma.biometricAuthorization.findUnique({
            where: { userId },
        }),
        getRegisteredCandidatesCount(prisma_js_1.prisma, userId),
        prisma_js_1.prisma.batch.findMany({
            where: { createdById: userId, isDeleted: false },
            select: {
                id: true,
                name: true,
                status: true,
                updatedAt: true,
                _count: {
                    select: {
                        students: {
                            where: {
                                createdById: userId,
                                isDeleted: false,
                                fingerprints: { some: { isEnrolled: true } },
                            },
                        },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
        }),
    ]);
    const totalApproved = auth && auth.status === 'ACTIVE' ? auth.maxCandidates : 0;
    const totalRemaining = auth && auth.status === 'ACTIVE'
        ? Math.max(0, auth.maxCandidates - totalRegistered)
        : 0;
    const overallStatus = auth ? auth.status : 'NONE';
    return {
        totalApproved,
        totalRegistered,
        totalRemaining,
        overallStatus,
        batches: userBatches.map((b) => ({
            id: b.id,
            batchId: b.id,
            batchName: b.name,
            batchStatus: b.status,
            maxCandidates: auth?.maxCandidates ?? 0,
            registeredCandidates: b._count.students,
            remainingCandidates: totalRemaining,
            status: overallStatus,
            updatedAt: b.updatedAt,
        })),
    };
}
