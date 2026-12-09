
import { Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../config/prisma.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createAuditLog } from '../utils/audit.js';
import { encryptBiometric, decryptBiometric } from '../utils/crypto.js';
import {
  assertCanEnrollBiometrics,
  BiometricAuthError,
} from '../services/biometricAuth.service.js';

const ALLOWED_FINGERS = [
  'FINGER_1',
  'FINGER_2',
  'FINGER_3',
] as const;

type FingerIndex = typeof ALLOWED_FINGERS[number];

interface FingerprintInput {
  fingerIndex: FingerIndex;
  biometricData: string;
  qualityScore: number;
  deviceModel: string;
  scannedAt?: string;
  previewImage?: string;
}

function extractPreviewImage(encryptedData: string | null | undefined): string | null {
  if (!encryptedData) return null;
  try {
    const decrypted = decryptBiometric(encryptedData);
    if (decrypted.startsWith('{')) {
      const parsed = JSON.parse(decrypted);
      return parsed.previewImage || null;
    }
  } catch {
    // Legacy template or decryption error
  }
  return null;
}

function validateFingerprints(
  fingerprints: unknown
): string | null {
  if (!Array.isArray(fingerprints)) {
    return 'Fingerprints must be an array.';
  }

  const receivedFingers = new Set<string>();

  for (const fp of fingerprints) {
    if (!fp || typeof fp !== 'object') {
      return 'Invalid fingerprint data.';
    }

    const item = fp as Partial<FingerprintInput>;

    if (
      !ALLOWED_FINGERS.includes(item.fingerIndex as FingerIndex)
    ) {
      return 'Invalid fingerprint index.';
    }

    if (receivedFingers.has(item.fingerIndex!)) {
      return 'Duplicate finger index in request.';
    }

    receivedFingers.add(item.fingerIndex!);

    if (
      typeof item.biometricData !== 'string' ||
      !item.biometricData.trim()
    ) {
      return 'Valid biometric template is required.';
    }

    if (
      typeof item.qualityScore !== 'number' ||
      !Number.isFinite(item.qualityScore) ||
      item.qualityScore < 0 ||
      item.qualityScore > 100
    ) {
      return 'Fingerprint quality must be between 0 and 100.';
    }

    if (
      typeof item.deviceModel !== 'string' ||
      !item.deviceModel.trim()
    ) {
      return 'Fingerprint device model is required.';
    }
  }

  return null;
}

function getSafeStudent(student: any) {
  return {
    id: student.id,
    firstName: student.firstName,
    lastName: student.lastName,
    mobileNumber: student.mobileNumber,
    email: student.email,
    status: student.status,
    batchId: student.batchId,
    batch: student.batch,
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
  };
}

interface PreparedFingerprint {
  fingerIndex: FingerIndex;
  templateHash: string;
  encryptedData: string;
  qualityScore: number;
  deviceModel: string;
  isEnrolled: boolean;
}

function prepareFingerprints(
  fingerprints: FingerprintInput[] | undefined
): PreparedFingerprint[] {
  if (!fingerprints?.length) return [];

  return fingerprints.map((fp) => {
    const templateHash = crypto
      .createHash('sha256')
      .update(fp.biometricData)
      .digest('hex');

    const payloadToEncrypt = JSON.stringify({
      template: fp.biometricData,
      previewImage: fp.previewImage || null,
    });

    const encryptedData = encryptBiometric(payloadToEncrypt);

    return {
      fingerIndex: fp.fingerIndex,
      templateHash,
      encryptedData,
      qualityScore: fp.qualityScore,
      deviceModel: fp.deviceModel,
      isEnrolled: true,
    };
  });
}

async function saveFingerprints(
  tx: any,
  studentId: string,
  prepared: PreparedFingerprint[]
) {
  await Promise.all(
    prepared.map((fp) =>
      tx.fingerprint.upsert({
        where: {
          studentId_fingerIndex: {
            studentId,
            fingerIndex: fp.fingerIndex,
          },
        },
        update: {
          templateHash: fp.templateHash,
          encryptedData: fp.encryptedData,
          qualityScore: fp.qualityScore,
          deviceModel: fp.deviceModel,
          isEnrolled: true,
        },
        create: {
          studentId,
          ...fp,
        },
      })
    )
  );
}

// GET ALL STUDENTS
export async function getStudents(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const page = Math.max(
      1,
      parseInt(req.query.page as string) || 1
    );

    const limit = Math.min(
      100,
      Math.max(1, parseInt(req.query.limit as string) || 10)
    );

    const search = (req.query.search as string) || '';
    const batchId = (req.query.batchId as string) || '';
    const status = (req.query.status as string) || '';

    const allowedSortFields = [
      'createdAt',
      'updatedAt',
      'firstName',
      'lastName',
      'mobileNumber',
    ];

    const requestedSort = (req.query.sortBy as string) || 'createdAt';

    const sortBy = allowedSortFields.includes(requestedSort)
      ? requestedSort
      : 'createdAt';

    const sortOrder =
      req.query.sortOrder === 'asc' ? 'asc' : 'desc';

    const isAdmin = req.user?.role === 'ADMIN';
    const createdByIdFilter = (req.query.createdById as string) || '';

    const where: any = {
      isDeleted: false,
    };

    if (!isAdmin) {
      where.createdById = req.user?.userId;
    } else if (createdByIdFilter) {
      where.createdById = createdByIdFilter;
    }

    if (search.trim()) {
      where.OR = [
        { firstName: { contains: search.trim() } },
        { lastName: { contains: search.trim() } },
        { mobileNumber: { contains: search.trim() } },
        { email: { contains: search.trim() } },
      ];
    }

    if (batchId) where.batchId = batchId;
    if (status) where.status = status;

    const [total, students] = await Promise.all([
      prisma.student.count({ where }),

      prisma.student.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: {
          [sortBy]: sortOrder,
        },
        include: {
          batch: {
            select: {
              id: true,
              name: true,
              status: true,
            },
          },
          createdBy: {
            select: {
              id: true,
              username: true,
              firstName: true,
              lastName: true,
            },
          },
          fingerprints: {
            select: {
              id: true,
              fingerIndex: true,
              isEnrolled: true,
              qualityScore: true,
              deviceModel: true,
              encryptedData: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    const formattedStudents = students.map((student) => {
      const finger1 = student.fingerprints.find(
        (fp) => fp.fingerIndex === 'FINGER_1'
      );

      const finger2 = student.fingerprints.find(
        (fp) => fp.fingerIndex === 'FINGER_2'
      );

      const finger3 = student.fingerprints.find(
        (fp) => fp.fingerIndex === 'FINGER_3'
      );

      return {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        name: `${student.firstName} ${student.lastName}`,
        mobileNumber: student.mobileNumber,
        email: student.email,
        status: student.status,
        batchId: student.batchId,
        batchName: student.batch?.name || 'Unassigned',
        createdBy: student.createdBy || null,
        createdAt: student.createdAt,
        updatedAt: student.updatedAt,

        finger1: finger1
          ? {
              isEnrolled: finger1.isEnrolled,
              qualityScore: finger1.qualityScore,
              createdAt: finger1.createdAt,
              previewImage: extractPreviewImage(finger1.encryptedData),
            }
          : null,

        finger2: finger2
          ? {
              isEnrolled: finger2.isEnrolled,
              qualityScore: finger2.qualityScore,
              createdAt: finger2.createdAt,
              previewImage: extractPreviewImage(finger2.encryptedData),
            }
          : null,

        finger3: finger3
          ? {
              isEnrolled: finger3.isEnrolled,
              qualityScore: finger3.qualityScore,
              createdAt: finger3.createdAt,
              previewImage: extractPreviewImage(finger3.encryptedData),
            }
          : null,
      };
    });

    return successResponse(
      res,
      formattedStudents,
      'Students retrieved successfully',
      200,
      {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      }
    );
  } catch (error) {
    console.error('[Student Controller] getStudents:', error);
    return errorResponse(res, 'Failed to fetch students', 500);
  }
}

// GET STUDENT BY ID
export async function getStudentById(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const { id } = req.params;

    const student = await prisma.student.findFirst({
      where: {
        id,
        isDeleted: false,
      },
      include: {
        batch: {
          select: {
            id: true,
            name: true,
            status: true,
          },
        },
        createdBy: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        fingerprints: {
          select: {
            id: true,
            fingerIndex: true,
            isEnrolled: true,
            qualityScore: true,
            deviceModel: true,
            encryptedData: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!student) {
      return errorResponse(res, 'Student not found', 404);
    }

    if (req.user?.role !== 'ADMIN' && student.createdById !== req.user?.userId) {
      return errorResponse(res, 'Access denied to another user\'s student record.', 403);
    }

    const finger1 = student.fingerprints.find((fp) => fp.fingerIndex === 'FINGER_1');
    const finger2 = student.fingerprints.find((fp) => fp.fingerIndex === 'FINGER_2');
    const finger3 = student.fingerprints.find((fp) => fp.fingerIndex === 'FINGER_3');

    const formattedStudent = {
      ...student,
      name: `${student.firstName} ${student.lastName}`,
      batchName: student.batch?.name || 'Unassigned',
      finger1: finger1
        ? {
            isEnrolled: finger1.isEnrolled,
            qualityScore: finger1.qualityScore,
            createdAt: finger1.createdAt,
            previewImage: extractPreviewImage(finger1.encryptedData),
          }
        : null,
      finger2: finger2
        ? {
            isEnrolled: finger2.isEnrolled,
            qualityScore: finger2.qualityScore,
            createdAt: finger2.createdAt,
            previewImage: extractPreviewImage(finger2.encryptedData),
          }
        : null,
      finger3: finger3
        ? {
            isEnrolled: finger3.isEnrolled,
            qualityScore: finger3.qualityScore,
            createdAt: finger3.createdAt,
            previewImage: extractPreviewImage(finger3.encryptedData),
          }
        : null,
    };

    return successResponse(
      res,
      formattedStudent,
      'Student details retrieved'
    );
  } catch (error) {
    console.error('[Student Controller] getStudentById:', error);
    return errorResponse(
      res,
      'Failed to fetch student details',
      500
    );
  }
}

// CREATE STUDENT
export async function createStudent(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const {
      firstName,
      lastName,
      mobileNumber,
      email,
      batchId,
      status,
      fingerprints,
    } = req.body;

    if (
      !firstName?.trim() ||
      !lastName?.trim() ||
      !mobileNumber?.trim() ||
      !batchId
    ) {
      return errorResponse(
        res,
        'First name, last name, mobile number and batch are required.',
        400
      );
    }

    if (fingerprints !== undefined) {
      if (!Array.isArray(fingerprints)) {
        return errorResponse(
          res,
          'Fingerprints must be an array.',
          400
        );
      }

      const validationError = validateFingerprints(fingerprints);

      if (validationError) {
        return errorResponse(res, validationError, 400);
      }
    }

    const ownerId = req.user?.userId || null;
    const cleanMobile = mobileNumber.trim();

    const existingMobile = await prisma.student.findFirst({
      where: {
        mobileNumber: cleanMobile,
        createdById: ownerId,
      },
    });

    if (existingMobile) {
      return errorResponse(
        res,
        `Student with mobile number '${cleanMobile}' already exists.`,
        409
      );
    }

    const batch = await prisma.batch.findUnique({
      where: { id: batchId },
    });

    if (!batch || batch.isDeleted) {
      return errorResponse(
        res,
        'Selected batch does not exist or has been deleted.',
        400
      );
    }

    if (req.user?.role !== 'ADMIN' && batch.createdById !== req.user?.userId) {
      return errorResponse(
        res,
        'You can only register students inside batches you created.',
        403
      );
    }

    const preparedFingerprints = prepareFingerprints(
      fingerprints as FingerprintInput[] | undefined
    );

    const newStudent = await prisma.$transaction(
      async (tx) => {
        if (preparedFingerprints.length && req.user) {
          await assertCanEnrollBiometrics(tx, {
            userId: req.user.userId,
            userRole: req.user.role,
            batchId,
            hasBiometricPermission: req.user.permissions?.biometricRegister === true,
          });
        }

        const student = await tx.student.create({
          data: {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            mobileNumber: mobileNumber.trim(),
            email: email?.trim() || null,
            batchId,
            status: status || 'ACTIVE',
            createdById: req.user?.userId || null,
          },
          include: {
            batch: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        });

        if (preparedFingerprints.length) {
          await tx.fingerprint.createMany({
            data: preparedFingerprints.map((fp) => ({
              studentId: student.id,
              ...fp,
            })),
          });
        }

        return student;
      },
      { maxWait: 10000, timeout: 30000 }
    );

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'STUDENT_CREATE',
      entity: 'Student',
      entityId: newStudent.id,
      details: {
        name: `${newStudent.firstName} ${newStudent.lastName}`,
        batch: batch.name,
        fingerprintsEnrolled: fingerprints?.length || 0,
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      getSafeStudent(newStudent),
      'Student registered successfully',
      201
    );
  } catch (error: any) {
    console.error('[Student Controller] createStudent:', error);

    if (error instanceof BiometricAuthError) {
      return errorResponse(res, error.message, error.statusCode);
    }

    if (error?.code === 'P2002') {
      return errorResponse(
        res,
        'A student with these unique details already exists.',
        409
      );
    }

    return errorResponse(res, 'Failed to register student', 500);
  }
}

// UPDATE STUDENT
export async function updateStudent(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const { id } = req.params;

    const {
      firstName,
      lastName,
      mobileNumber,
      email,
      batchId,
      status,
      fingerprints,
    } = req.body;

    const existingStudent = await prisma.student.findFirst({
      where: {
        id,
        isDeleted: false,
      },
    });

    if (!existingStudent) {
      return errorResponse(res, 'Student not found', 404);
    }

    if (req.user?.role !== 'ADMIN' && existingStudent.createdById !== req.user?.userId) {
      return errorResponse(res, 'You can only update your own student records.', 403);
    }

    if (
      mobileNumber &&
      mobileNumber.trim() !== existingStudent.mobileNumber
    ) {
      const mobileExists = await prisma.student.findFirst({
        where: {
          mobileNumber: mobileNumber.trim(),
          createdById: existingStudent.createdById,
          id: { not: id },
        },
      });

      if (mobileExists) {
        return errorResponse(
          res,
          'Mobile number is already registered.',
          409
        );
      }
    }

    if (batchId) {
      const batchExists = await prisma.batch.findUnique({
        where: { id: batchId },
      });

      if (!batchExists || batchExists.isDeleted) {
        return errorResponse(res, 'Invalid batch specified', 400);
      }

      if (req.user?.role !== 'ADMIN' && batchExists.createdById !== req.user?.userId) {
        return errorResponse(
          res,
          'You can only assign students to batches you created.',
          403
        );
      }
    }

    if (fingerprints !== undefined) {
      if (!Array.isArray(fingerprints)) {
        return errorResponse(
          res,
          'Fingerprints must be an array.',
          400
        );
      }

      const validationError = validateFingerprints(fingerprints);

      if (validationError) {
        return errorResponse(res, validationError, 400);
      }
    }

    const targetBatchId = batchId ?? existingStudent.batchId;
    const preparedFingerprints = prepareFingerprints(
      fingerprints as FingerprintInput[] | undefined
    );

    const updated = await prisma.$transaction(
      async (tx) => {
        if (preparedFingerprints.length && req.user) {
          await assertCanEnrollBiometrics(tx, {
            userId: req.user.userId,
            userRole: req.user.role,
            batchId: targetBatchId,
            existingStudentId: id,
            hasBiometricPermission: req.user.permissions?.biometricRegister === true,
          });
        }

        const student = await tx.student.update({
          where: { id },
          data: {
            ...(firstName !== undefined
              ? { firstName: firstName.trim() }
              : {}),
            ...(lastName !== undefined
              ? { lastName: lastName.trim() }
              : {}),
            ...(mobileNumber !== undefined
              ? { mobileNumber: mobileNumber.trim() }
              : {}),
            ...(email !== undefined
              ? { email: email?.trim() || null }
              : {}),
            ...(batchId !== undefined ? { batchId } : {}),
            ...(status !== undefined ? { status } : {}),
          },
          include: {
            batch: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        });

        if (preparedFingerprints.length) {
          await saveFingerprints(tx, id, preparedFingerprints);
        }

        return student;
      },
      { maxWait: 10000, timeout: 30000 }
    );

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'STUDENT_UPDATE',
      entity: 'Student',
      entityId: id,
      details: {
        firstName,
        lastName,
        batchId,
        status,
        fingerprintsUpdated: fingerprints?.length || 0,
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      getSafeStudent(updated),
      'Student updated successfully'
    );
  } catch (error: any) {
    console.error('[Student Controller] updateStudent:', error);

    if (error instanceof BiometricAuthError) {
      return errorResponse(res, error.message, error.statusCode);
    }

    if (error?.code === 'P2002') {
      return errorResponse(
        res,
        'A student with these unique details already exists.',
        409
      );
    }

    return errorResponse(res, 'Failed to update student', 500);
  }
}

// UPDATE STUDENT STATUS
export async function updateStudentStatus(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['ACTIVE', 'INACTIVE'].includes(status)) {
      return errorResponse(res, 'Invalid student status.', 400);
    }

    const existingStudent = await prisma.student.findFirst({
      where: {
        id,
        isDeleted: false,
      },
    });

    if (!existingStudent) {
      return errorResponse(res, 'Student not found', 404);
    }

    const updated = await prisma.student.update({
      where: { id },
      data: { status },
    });

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'STUDENT_STATUS_CHANGE',
      entity: 'Student',
      entityId: id,
      details: {
        newStatus: status,
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      updated,
      `Student status updated to ${status}`
    );
  } catch (error) {
    console.error('[Student Controller] updateStudentStatus:', error);
    return errorResponse(res, 'Failed to update student status', 500);
  }
}

// SOFT DELETE STUDENT
export async function deleteStudent(
  req: AuthenticatedRequest,
  res: Response
) {
  try {
    const isAdmin = req.user?.role === 'ADMIN';
    const hasDeletePerm = req.user?.permissions?.studentDelete === true;

    if (!isAdmin && !hasDeletePerm) {
      return errorResponse(
        res,
        'You do not have permission to delete student records.',
        403
      );
    }

    const { id } = req.params;

    const student = await prisma.student.findFirst({
      where: {
        id,
        isDeleted: false,
      },
    });

    if (!student) {
      return errorResponse(
        res,
        'Student not found or already deleted',
        404
      );
    }

    if (!isAdmin && student.createdById !== req.user?.userId) {
      return errorResponse(
        res,
        'You can only delete your own student records.',
        403
      );
    }

    await prisma.student.update({
      where: { id },
      data: {
        isDeleted: true,
        status: 'INACTIVE',
      },
    });

    await createAuditLog({
      actorId: req.user?.userId,
      action: 'STUDENT_DELETE',
      entity: 'Student',
      entityId: id,
      details: {
        name: `${student.firstName} ${student.lastName}`,
      },
      ipAddress: req.ip,
    });

    return successResponse(
      res,
      { id },
      `Student '${student.firstName} ${student.lastName}' deleted successfully`
    );
  } catch (error) {
    console.error('[Student Controller] deleteStudent:', error);
    return errorResponse(res, 'Failed to delete student', 500);
  }
}
