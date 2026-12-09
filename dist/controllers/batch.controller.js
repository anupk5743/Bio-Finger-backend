"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBatches = getBatches;
exports.getBatchById = getBatchById;
exports.createBatch = createBatch;
exports.updateBatch = updateBatch;
exports.updateBatchStatus = updateBatchStatus;
exports.deleteBatch = deleteBatch;
const prisma_js_1 = require("../config/prisma.js");
const response_js_1 = require("../utils/response.js");
const audit_js_1 = require("../utils/audit.js");
async function getBatches(req, res) {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || '';
        const status = req.query.status || '';
        const sortBy = req.query.sortBy || 'createdAt';
        const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';
        const isAdmin = req.user?.role === 'ADMIN';
        const createdByIdFilter = req.query.createdById || '';
        const where = { isDeleted: false };
        if (!isAdmin) {
            where.createdById = req.user?.userId;
        }
        else if (createdByIdFilter) {
            where.createdById = createdByIdFilter;
        }
        if (search) {
            where.name = { contains: search };
        }
        if (status) {
            where.status = status;
        }
        const [total, batches] = await Promise.all([
            prisma_js_1.prisma.batch.count({ where }),
            prisma_js_1.prisma.batch.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { [sortBy]: sortOrder },
                include: {
                    createdBy: {
                        select: {
                            id: true,
                            username: true,
                            firstName: true,
                            lastName: true,
                            email: true,
                        },
                    },
                },
            }),
        ]);
        const batchIds = batches.map((b) => b.id);
        const studentCounts = batchIds.length
            ? await prisma_js_1.prisma.student.groupBy({
                by: ['batchId', 'status'],
                where: {
                    batchId: { in: batchIds },
                    isDeleted: false,
                    ...(!isAdmin ? { createdById: req.user?.userId } : {}),
                },
                _count: { _all: true },
            })
            : [];
        const countMap = new Map();
        for (const row of studentCounts) {
            const entry = countMap.get(row.batchId) || { active: 0, inactive: 0 };
            if (row.status === 'ACTIVE') {
                entry.active += row._count._all;
            }
            else {
                entry.inactive += row._count._all;
            }
            countMap.set(row.batchId, entry);
        }
        const formattedBatches = batches.map((b) => {
            const counts = countMap.get(b.id) || { active: 0, inactive: 0 };
            const activeStudents = counts.active;
            const inactiveStudents = counts.inactive;
            const totalStudents = activeStudents + inactiveStudents;
            return {
                id: b.id,
                name: b.name,
                status: b.status,
                createdAt: b.createdAt,
                updatedAt: b.updatedAt,
                createdBy: b.createdBy,
                totalStudents,
                activeStudents,
                inactiveStudents,
            };
        });
        return (0, response_js_1.successResponse)(res, formattedBatches, 'Batches retrieved successfully', 200, {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        });
    }
    catch (error) {
        console.error('[Batch Controller] getBatches error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch batches', 500);
    }
}
async function getBatchById(req, res) {
    try {
        const { id } = req.params;
        const isAdmin = req.user?.role === 'ADMIN';
        const batch = await prisma_js_1.prisma.batch.findFirst({
            where: { id, isDeleted: false },
            include: {
                createdBy: {
                    select: {
                        id: true,
                        username: true,
                        firstName: true,
                        lastName: true,
                        email: true,
                    },
                },
                students: {
                    where: {
                        isDeleted: false,
                        ...(!isAdmin ? { createdById: req.user?.userId } : {}),
                    },
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        mobileNumber: true,
                        email: true,
                        status: true,
                        createdAt: true,
                        _count: { select: { fingerprints: true } },
                    },
                },
            },
        });
        if (!batch) {
            return (0, response_js_1.errorResponse)(res, 'Batch not found', 404);
        }
        if (!isAdmin && batch.createdById !== req.user?.userId) {
            return (0, response_js_1.errorResponse)(res, 'Access denied to another user\'s batch.', 403);
        }
        const totalStudents = batch.students.length;
        const activeStudents = batch.students.filter((s) => s.status === 'ACTIVE').length;
        const inactiveStudents = totalStudents - activeStudents;
        return (0, response_js_1.successResponse)(res, {
            id: batch.id,
            name: batch.name,
            status: batch.status,
            createdAt: batch.createdAt,
            updatedAt: batch.updatedAt,
            createdBy: batch.createdBy,
            totalStudents,
            activeStudents,
            inactiveStudents,
            students: batch.students,
        }, 'Batch details retrieved');
    }
    catch (error) {
        console.error('[Batch Controller] getBatchById error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to fetch batch details', 500);
    }
}
async function createBatch(req, res) {
    try {
        const { name, status } = req.body;
        const cleanName = String(name || '').trim();
        const ownerId = req.user?.userId || null;
        const existingBatch = await prisma_js_1.prisma.batch.findFirst({
            where: {
                name: cleanName,
                createdById: ownerId,
            },
        });
        if (existingBatch && !existingBatch.isDeleted) {
            return (0, response_js_1.errorResponse)(res, `Batch with name '${cleanName}' already exists.`, 409);
        }
        const newBatch = existingBatch
            ? await prisma_js_1.prisma.batch.update({
                where: { id: existingBatch.id },
                data: {
                    status: status || 'ACTIVE',
                    isDeleted: false,
                },
                include: {
                    createdBy: { select: { id: true, username: true, firstName: true, lastName: true, email: true } },
                },
            })
            : await prisma_js_1.prisma.batch.create({
                data: {
                    name: cleanName,
                    status: status || 'ACTIVE',
                    createdById: ownerId,
                },
                include: {
                    createdBy: { select: { id: true, username: true, firstName: true, lastName: true, email: true } },
                },
            });
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'BATCH_CREATE',
            entity: 'Batch',
            entityId: newBatch.id,
            details: { name: newBatch.name, status: newBatch.status },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, newBatch, 'Batch created successfully', 201);
    }
    catch (error) {
        console.error('[Batch Controller] createBatch error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to create batch', 500);
    }
}
async function updateBatch(req, res) {
    try {
        const { id } = req.params;
        const { name, status } = req.body;
        const existingBatch = await prisma_js_1.prisma.batch.findFirst({ where: { id, isDeleted: false } });
        if (!existingBatch) {
            return (0, response_js_1.errorResponse)(res, 'Batch not found', 404);
        }
        if (req.user?.role !== 'ADMIN' && existingBatch.createdById !== req.user?.userId) {
            return (0, response_js_1.errorResponse)(res, 'You can only update your own batches.', 403);
        }
        const cleanName = name ? String(name).trim() : undefined;
        if (cleanName && cleanName !== existingBatch.name) {
            const nameConflict = await prisma_js_1.prisma.batch.findFirst({
                where: {
                    name: cleanName,
                    createdById: existingBatch.createdById,
                    id: { not: id },
                },
            });
            if (nameConflict) {
                return (0, response_js_1.errorResponse)(res, `Batch name '${cleanName}' is already taken.`, 409);
            }
        }
        const updated = await prisma_js_1.prisma.batch.update({
            where: { id },
            data: {
                ...(cleanName ? { name: cleanName } : {}),
                ...(status ? { status } : {}),
            },
        });
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'BATCH_UPDATE',
            entity: 'Batch',
            entityId: id,
            details: { name, status },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, updated, 'Batch updated successfully');
    }
    catch (error) {
        console.error('[Batch Controller] updateBatch error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to update batch', 500);
    }
}
async function updateBatchStatus(req, res) {
    try {
        const { id } = req.params;
        const { status } = req.body;
        const existingBatch = await prisma_js_1.prisma.batch.findFirst({ where: { id, isDeleted: false } });
        if (!existingBatch) {
            return (0, response_js_1.errorResponse)(res, 'Batch not found', 404);
        }
        if (req.user?.role !== 'ADMIN' && existingBatch.createdById !== req.user?.userId) {
            return (0, response_js_1.errorResponse)(res, 'You can only update your own batches.', 403);
        }
        const updated = await prisma_js_1.prisma.batch.update({
            where: { id },
            data: { status },
        });
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'BATCH_STATUS_CHANGE',
            entity: 'Batch',
            entityId: id,
            details: { newStatus: status },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, updated, `Batch ${status.toLowerCase()}d successfully`);
    }
    catch (error) {
        console.error('[Batch Controller] updateBatchStatus error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to update batch status', 500);
    }
}
async function deleteBatch(req, res) {
    try {
        if (req.user?.role !== 'ADMIN') {
            return (0, response_js_1.errorResponse)(res, 'Only Admin can delete batches.', 403);
        }
        const { id } = req.params;
        const batch = await prisma_js_1.prisma.batch.findUnique({
            where: { id },
            include: { _count: { select: { students: { where: { isDeleted: false } } } } },
        });
        if (!batch || batch.isDeleted) {
            return (0, response_js_1.errorResponse)(res, 'Batch not found or already deleted', 404);
        }
        // Safeguard: Cannot delete batch with active students
        if (batch._count.students > 0) {
            return (0, response_js_1.errorResponse)(res, `Cannot delete batch '${batch.name}' because it contains ${batch._count.students} active student(s). Reassign students before deleting.`, 400);
        }
        await prisma_js_1.prisma.batch.update({
            where: { id },
            data: { isDeleted: true, status: 'INACTIVE' },
        });
        await (0, audit_js_1.createAuditLog)({
            actorId: req.user?.userId,
            action: 'BATCH_DELETE',
            entity: 'Batch',
            entityId: id,
            details: { name: batch.name },
            ipAddress: req.ip,
        });
        return (0, response_js_1.successResponse)(res, { id }, `Batch '${batch.name}' deleted successfully`);
    }
    catch (error) {
        console.error('[Batch Controller] deleteBatch error:', error);
        return (0, response_js_1.errorResponse)(res, 'Failed to delete batch', 500);
    }
}
