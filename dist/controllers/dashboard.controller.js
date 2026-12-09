"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDashboardSummary = getDashboardSummary;
exports.getStudentStatistics = getStudentStatistics;
exports.getBatchStatistics = getBatchStatistics;
exports.getRecentActivities = getRecentActivities;
const prisma_js_1 = require("../config/prisma.js");
const response_js_1 = require("../utils/response.js");
async function getDashboardSummary(req, res) {
    try {
        const isAdmin = req.user?.role === 'ADMIN';
        const userId = req.user?.userId;
        const studentScope = isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId };
        const [batchGroups, batchCreatedByUsersCount, studentGroups, totalUsers, totalEnrolledFingers] = await Promise.all([
            prisma_js_1.prisma.batch.groupBy({
                by: ['status'],
                where: isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId },
                _count: { _all: true },
            }),
            isAdmin
                ? prisma_js_1.prisma.batch.count({ where: { isDeleted: false, createdById: { not: null } } })
                : Promise.resolve(null),
            prisma_js_1.prisma.student.groupBy({
                by: ['status'],
                where: studentScope,
                _count: { _all: true },
            }),
            isAdmin ? prisma_js_1.prisma.user.count({ where: { isDeleted: false } }) : Promise.resolve(1),
            prisma_js_1.prisma.fingerprint.count({
                where: {
                    isEnrolled: true,
                    student: studentScope,
                },
            }),
        ]);
        const totalBatches = batchGroups.reduce((sum, g) => sum + g._count._all, 0);
        const inactiveBatches = batchGroups.find((g) => g.status === 'INACTIVE')?._count._all || 0;
        const batchesCreatedByUsers = isAdmin
            ? (batchCreatedByUsersCount ?? 0)
            : totalBatches;
        const activeStudents = studentGroups.find((g) => g.status === 'ACTIVE')?._count._all || 0;
        const inactiveStudents = studentGroups.find((g) => g.status === 'INACTIVE')?._count._all || 0;
        const totalStudents = activeStudents + inactiveStudents;
        const summary = {
            totalBatches,
            batchesCreatedByUsers,
            remainingBatches: inactiveBatches,
            totalStudents,
            activeStudents,
            inactiveStudents,
            totalUsers,
            totalEnrolledFingers,
        };
        return (0, response_js_1.successResponse)(res, summary, 'Dashboard summary retrieved successfully');
    }
    catch (error) {
        console.error('[Dashboard Controller] getDashboardSummary error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch dashboard metrics', 500);
    }
}
async function getStudentStatistics(req, res) {
    try {
        const isAdmin = req.user?.role === 'ADMIN';
        const studentScope = isAdmin
            ? { isDeleted: false }
            : { isDeleted: false, createdById: req.user?.userId };
        // Status distribution
        const [activeCount, inactiveCount] = await Promise.all([
            prisma_js_1.prisma.student.count({ where: { ...studentScope, status: 'ACTIVE' } }),
            prisma_js_1.prisma.student.count({ where: { ...studentScope, status: 'INACTIVE' } }),
        ]);
        const statusDistribution = [
            { name: 'Active Students', value: activeCount, color: '#10b981' },
            { name: 'Inactive Students', value: inactiveCount, color: '#ef4444' },
        ];
        // Fingerprint completion rate
        const totalStudents = activeCount + inactiveCount;
        const studentsWith3Fingers = await prisma_js_1.prisma.student.count({
            where: {
                ...studentScope,
                fingerprints: { some: { isEnrolled: true } },
            },
        });
        return (0, response_js_1.successResponse)(res, {
            totalStudents,
            statusDistribution,
            fingerprintCoverage: {
                enrolledStudents: studentsWith3Fingers,
                pendingStudents: Math.max(0, totalStudents - studentsWith3Fingers),
            },
        }, 'Student statistics retrieved');
    }
    catch (error) {
        console.error('[Dashboard Controller] getStudentStatistics error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch student statistics', 500);
    }
}
async function getBatchStatistics(req, res) {
    try {
        const isAdmin = req.user?.role === 'ADMIN';
        const userId = req.user?.userId;
        const batches = await prisma_js_1.prisma.batch.findMany({
            where: isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId },
            select: {
                id: true,
                name: true,
                status: true,
                students: {
                    where: isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId },
                    select: { status: true },
                },
            },
            take: 8,
            orderBy: { createdAt: 'desc' },
        });
        const data = batches.map((b) => ({
            batchName: b.name,
            total: b.students.length,
            active: b.students.filter((s) => s.status === 'ACTIVE').length,
            inactive: b.students.filter((s) => s.status === 'INACTIVE').length,
        }));
        return (0, response_js_1.successResponse)(res, data, 'Batch statistics retrieved');
    }
    catch (error) {
        console.error('[Dashboard Controller] getBatchStatistics error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch batch statistics', 500);
    }
}
async function getRecentActivities(req, res) {
    try {
        const isAdmin = req.user?.role === 'ADMIN';
        const userId = req.user?.userId;
        const batchScope = isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId };
        const studentScope = isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId };
        const [recentStudents, recentBatches, recentLogs] = await Promise.all([
            prisma_js_1.prisma.student.findMany({
                where: studentScope,
                take: 5,
                orderBy: { createdAt: 'desc' },
                include: { batch: { select: { name: true } } },
            }),
            prisma_js_1.prisma.batch.findMany({
                where: batchScope,
                take: 5,
                orderBy: { createdAt: 'desc' },
                include: {
                    _count: {
                        select: {
                            students: {
                                where: studentScope,
                            },
                        },
                    },
                },
            }),
            prisma_js_1.prisma.auditLog.findMany({
                where: isAdmin ? undefined : { actorId: userId },
                take: 8,
                orderBy: { timestamp: 'desc' },
                include: { actor: { select: { firstName: true, lastName: true, email: true } } },
            }),
        ]);
        return (0, response_js_1.successResponse)(res, {
            recentStudents: recentStudents.map((s) => ({
                id: s.id,
                name: `${s.firstName} ${s.lastName}`,
                mobileNumber: s.mobileNumber,
                batchName: s.batch.name,
                status: s.status,
                createdAt: s.createdAt,
            })),
            recentBatches: recentBatches.map((b) => ({
                id: b.id,
                name: b.name,
                status: b.status,
                studentCount: b._count.students,
                createdAt: b.createdAt,
            })),
            recentLogs: recentLogs.map((l) => ({
                id: l.id,
                action: l.action,
                entity: l.entity,
                actorName: l.actor ? `${l.actor.firstName} ${l.actor.lastName}` : 'System',
                timestamp: l.timestamp,
                ipAddress: l.ipAddress,
            })),
        }, 'Recent activities retrieved');
    }
    catch (error) {
        console.error('[Dashboard Controller] getRecentActivities error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch recent activities', 500);
    }
}
