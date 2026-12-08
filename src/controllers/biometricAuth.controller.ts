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
    const batchId = (req.query.batchId as string) || '';
    const status = (req.query.status as string) || '';

    const where: any = {};
    if (userId) where.userId = userId;
    if (batchId) where.batchId = batchId;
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
        batch: {
          select: {
            id: true,
            name: true,
            status: true,
            isDeleted: true,
            createdById: true,
            createdBy: {
              select: {
                id: true,
                username: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const enriched = await Promise.all(
      records
        .filter((r) => !r.user.isDeleted && !r.batch.isDeleted)
        .map(async (r) => {
          const registeredCandidates = await getRegisteredCandidatesCount(
            prisma,
            r.userId,
            r.batchId
          );
          return {
            id: r.id,
            userId: r.userId,
            batchId: r.batchId,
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
            batch: {
              id: r.batch.id,
              name: r.batch.name,
              status: r.batch.status,
              createdById: r.batch.createdById,
              createdByUsername: r.batch.createdBy?.username || null,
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
    const { userId, batchIds, batchId, maxCandidates, status } = req.body;
    const targetBatchIds: string[] = Array.from(
      new Set([...(batchIds || []), ...(batchId ? [batchId] : [])])
    );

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

    const batches = await prisma.batch.findMany({
      where: { id: { in: targetBatchIds }, isDeleted: false },
      select: { id: true, name: true, createdById: true },
    });

    if (batches.length !== targetBatchIds.length) {
      return errorResponse(res, 'One or more selected batches do not exist or have been deleted.', 400);
    }

    const foreignBatch = batches.find(
      (b) => b.createdById !== null && b.createdById !== userId
    );
    if (foreignBatch) {
      return errorResponse(
        res,
        `Batch '${foreignBatch.name}' belongs to another user and cannot be assigned to '${targetUser.username}'.`,
        400
      );
    }

    const saved = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const bId of targetBatchIds) {
        const record = await tx.biometricAuthorization.upsert({
          where: {
            userId_batchId: { userId, batchId: bId },
          },
          update: {
            maxCandidates,
            status: status || 'ACTIVE',
            approvedById: req.user?.userId || null,
          },
          create: {
            userId,
            batchId: bId,
            maxCandidates,
            status: status || 'ACTIVE',
            approvedById: req.user?.userId || null,
          },
        });
        results.push(record);
      }
      return results;
    });

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'BIOMETRIC_AUTH_APPROVE',
      entity: 'BiometricAuthorization',
      entityId: userId,
      details: {
        username: targetUser.username,
        batchIds: targetBatchIds,
        maxCandidates,
        status: status || 'ACTIVE',
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      saved,
      `Biometric authorization saved for ${saved.length} batch(es)`,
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
      include: { user: { select: { username: true } }, batch: { select: { name: true } } },
    });

    if (!existing) {
      return errorResponse(res, 'Biometric authorization record not found', 404);
    }

    const updated = await prisma.biometricAuthorization.update({
      where: { id },
      data: {
        ...(maxCandidates !== undefined ? { maxCandidates } : {}),
        ...(status !== undefined ? { status } : {}),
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
        batchName: existing.batch.name,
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
      include: { user: { select: { username: true } }, batch: { select: { name: true } } },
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
        batchName: existing.batch.name,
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
    if (!req.user) {
      return errorResponse(res, 'Unauthorized', 401);
    }

    const summary = await buildUserBiometricSummary(req.user.userId);
    return successResponse(
      res,
      summary,
      'Biometric authorization summary retrieved successfully'
    );
  } catch (error: any) {
    console.error('[BiometricAuth Controller] my-summary error:', error);
    return errorResponse(res, 'Failed to fetch biometric summary', 500);
  }
}
