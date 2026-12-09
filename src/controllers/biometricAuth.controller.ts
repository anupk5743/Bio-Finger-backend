import { Response } from 'express';
import { prisma } from '../config/prisma.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createAuditLog } from '../utils/audit.js';
import {
  buildUserBiometricSummary,
  getRegisteredCandidatesCount,
} from '../services/biometricAuth.service.js';

export async function listBiometricAuthorizations(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const userId = (req.query.userId as string) || '';
    const status = (req.query.status as string) || '';

    const where: any = {};
    if (userId) where.userId = userId;
    if (status) where.status = status;

    const records = await prisma.biometricAuthorization.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            status: true,
            isDeleted: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const enriched = await Promise.all(
      records
        .filter((r) => !r.user.isDeleted)
        .map(async (r) => {
          const registeredCandidates = await getRegisteredCandidatesCount(
            prisma,
            r.userId
          );
          return {
            id: r.id,
            userId: r.userId,
            maxCandidates: r.maxCandidates,
            registeredCandidates,
            remainingCandidates: Math.max(0, r.maxCandidates - registeredCandidates),
            status: r.status,
            approvedById: r.approvedById,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            user: {
              id: r.user.id,
              username: r.user.username,
              fullName: `${r.user.firstName} ${r.user.lastName}`.trim(),
              status: r.user.status,
            },
          };
        })
    );

    return successResponse(
      res,
      enriched,
      'Biometric authorizations retrieved successfully'
    );
  } catch (error: any) {
    console.error('[BiometricAuth Controller] list error:', error);
    return errorResponse(res, 'Failed to fetch biometric authorizations', 500);
  }
}

export async function assignBiometricAuthorizations(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const { userId, maxCandidates, status } = req.body;

    const targetUser = await prisma.user.findFirst({
      where: { id: userId, isDeleted: false },
      include: { role: true },
    });

    if (!targetUser) {
      return errorResponse(res, 'Target user not found', 404);
    }

    if (targetUser.role.name !== 'USER') {
      return errorResponse(res, 'Biometric authorization limits apply only to Normal Users.', 400);
    }

    const saved = await prisma.biometricAuthorization.upsert({
      where: { userId },
      update: {
        maxCandidates,
        status: status || 'ACTIVE',
        batchId: null,
        approvedById: req.user?.userId || null,
      },
      create: {
        userId,
        batchId: null,
        maxCandidates,
        status: status || 'ACTIVE',
        approvedById: req.user?.userId || null,
      },
    });

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'BIOMETRIC_AUTH_APPROVE',
      entity: 'BiometricAuthorization',
      entityId: userId,
      details: {
        username: targetUser.username,
        maxCandidates,
        status: status || 'ACTIVE',
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      saved,
      `Biometric authorization saved for '${targetUser.username}'`,
      201
    );
  } catch (error: any) {
    console.error('[BiometricAuth Controller] assign error:', error);
    return errorResponse(res, 'Failed to save biometric authorization', 500);
  }
}

export async function updateBiometricAuthorization(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const { id } = req.params;
    const { maxCandidates, status } = req.body;

    const existing = await prisma.biometricAuthorization.findUnique({
      where: { id },
      include: { user: { select: { username: true } } },
    });

    if (!existing) {
      return errorResponse(res, 'Biometric authorization record not found', 404);
    }

    const updated = await prisma.biometricAuthorization.update({
      where: { id },
      data: {
        ...(maxCandidates !== undefined ? { maxCandidates } : {}),
        ...(status !== undefined ? { status } : {}),
        batchId: null,
        approvedById: req.user?.userId || existing.approvedById,
      },
    });

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'BIOMETRIC_AUTH_UPDATE',
      entity: 'BiometricAuthorization',
      entityId: id,
      details: {
        username: existing.user.username,
        previousLimit: existing.maxCandidates,
        newLimit: updated.maxCandidates,
        status: updated.status,
      },
      ipAddress: req.ip,
    });

    return successResponse(res, updated, 'Biometric authorization updated successfully');
  } catch (error: any) {
    console.error('[BiometricAuth Controller] update error:', error);
    return errorResponse(res, 'Failed to update biometric authorization', 500);
  }
}

export async function updateBiometricAuthorizationStatus(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const existing = await prisma.biometricAuthorization.findUnique({
      where: { id },
      include: { user: { select: { username: true } } },
    });

    if (!existing) {
      return errorResponse(res, 'Biometric authorization record not found', 404);
    }

    const updated = await prisma.biometricAuthorization.update({
      where: { id },
      data: {
        status,
        approvedById: req.user?.userId || existing.approvedById,
      },
    });

    await createAuditLog({
      actorId: req.user?.userId,
      action: status === 'REVOKED' ? 'BIOMETRIC_AUTH_REVOKE' : 'BIOMETRIC_AUTH_STATUS_CHANGE',
      entity: 'BiometricAuthorization',
      entityId: id,
      details: {
        username: existing.user.username,
        previousStatus: existing.status,
        newStatus: status,
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      updated,
      `Biometric authorization ${status.toLowerCase()} successfully`
    );
  } catch (error: any) {
    console.error('[BiometricAuth Controller] status error:', error);
    return errorResponse(res, 'Failed to update biometric authorization status', 500);
  }
}

export async function getMyBiometricSummary(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    if (!req.user?.userId) {
      return errorResponse(res, 'Unauthorized', 401);
    }

    const summary = await buildUserBiometricSummary(req.user.userId);
    return successResponse(
      res,
      summary,
      'User biometric summary retrieved successfully'
    );
  } catch (error: any) {
    console.error('[BiometricAuth Controller] summary error:', error);
    return errorResponse(res, 'Failed to load biometric quota summary', 500);
  }
}
