import { Response } from 'express';
import { prisma } from '../config/prisma.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';

export async function getDashboardSummary(req: AuthenticatedRequest, res: Response) {
  try {
    const isAdmin = req.user?.role === 'ADMIN';
    const userId = req.user?.userId;
    const studentScope = isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId };

    const [batchGroups, batchCreatedByUsersCount, studentGroups, totalUsers, totalEnrolledFingers] =
      await Promise.all([
        prisma.batch.groupBy({
          by: ['status'],
          where: isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId },
          _count: { _all: true },
        }),
        isAdmin
          ? prisma.batch.count({ where: { isDeleted: false, createdById: { not: null } } })
          : Promise.resolve(null),
        prisma.student.groupBy({
          by: ['status'],
          where: studentScope,
          _count: { _all: true },
        }),
        isAdmin ? prisma.user.count({ where: { isDeleted: false } }) : Promise.resolve(1),
        prisma.fingerprint.count({
          where: {
            isEnrolled: true,
            student: studentScope,
          },
        }),
      ]);

    const totalBatches = batchGroups.reduce((sum, g) => sum + g._count._all, 0);
    const inactiveBatches =
      batchGroups.find((g) => g.status === 'INACTIVE')?._count._all || 0;
    const batchesCreatedByUsers = isAdmin
      ? (batchCreatedByUsersCount ?? 0)
      : totalBatches;

    const activeStudents =
      studentGroups.find((g) => g.status === 'ACTIVE')?._count._all || 0;
    const inactiveStudents =
      studentGroups.find((g) => g.status === 'INACTIVE')?._count._all || 0;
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

    return successResponse(res, summary, 'Dashboard summary retrieved successfully');
  } catch (error: any) {
    console.error('[Dashboard Controller] getDashboardSummary error:', error);
    return errorResponse(res, 'Failed to fetch dashboard metrics', 500);
  }
}

export async function getStudentStatistics(req: AuthenticatedRequest, res: Response) {
  try {
    const isAdmin = req.user?.role === 'ADMIN';
    const studentScope = isAdmin
      ? { isDeleted: false }
      : { isDeleted: false, createdById: req.user?.userId };

    // Status distribution
    const [activeCount, inactiveCount] = await Promise.all([
      prisma.student.count({ where: { ...studentScope, status: 'ACTIVE' } }),
      prisma.student.count({ where: { ...studentScope, status: 'INACTIVE' } }),
    ]);

    const statusDistribution = [
      { name: 'Active Students', value: activeCount, color: '#10b981' },
      { name: 'Inactive Students', value: inactiveCount, color: '#ef4444' },
    ];

    // Fingerprint completion rate
    const totalStudents = activeCount + inactiveCount;
    const studentsWith3Fingers = await prisma.student.count({
      where: {
        ...studentScope,
        fingerprints: { some: { isEnrolled: true } },
      },
    });

    return successResponse(
      res,
      {
        totalStudents,
        statusDistribution,
        fingerprintCoverage: {
          enrolledStudents: studentsWith3Fingers,
          pendingStudents: Math.max(0, totalStudents - studentsWith3Fingers),
        },
      },
      'Student statistics retrieved'
    );
  } catch (error: any) {
    console.error('[Dashboard Controller] getStudentStatistics error:', error);
    return errorResponse(res, 'Failed to fetch student statistics', 500);
  }
}

export async function getBatchStatistics(req: AuthenticatedRequest, res: Response) {
  try {
    const isAdmin = req.user?.role === 'ADMIN';
    const userId = req.user?.userId;

    const batches = await prisma.batch.findMany({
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

    return successResponse(res, data, 'Batch statistics retrieved');
  } catch (error: any) {
    console.error('[Dashboard Controller] getBatchStatistics error:', error);
    return errorResponse(res, 'Failed to fetch batch statistics', 500);
  }
}

export async function getRecentActivities(req: AuthenticatedRequest, res: Response) {
  try {
    const isAdmin = req.user?.role === 'ADMIN';
    const userId = req.user?.userId;
    const batchScope = isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId };
    const studentScope = isAdmin ? { isDeleted: false } : { isDeleted: false, createdById: userId };

    const [recentStudents, recentBatches, recentLogs] = await Promise.all([
      prisma.student.findMany({
        where: studentScope,
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: { batch: { select: { name: true } } },
      }),
      prisma.batch.findMany({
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
      prisma.auditLog.findMany({
        where: isAdmin ? undefined : { actorId: userId },
        take: 8,
        orderBy: { timestamp: 'desc' },
        include: { actor: { select: { firstName: true, lastName: true, email: true } } },
      }),
    ]);

    return successResponse(
      res,
      {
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
      },
      'Recent activities retrieved'
    );
  } catch (error: any) {
    console.error('[Dashboard Controller] getRecentActivities error:', error);
    return errorResponse(res, 'Failed to fetch recent activities', 500);
  }
}
