import { Router } from 'express';
import {
  getBatches,
  getBatchById,
  createBatch,
  updateBatch,
  updateBatchStatus,
  deleteBatch,
} from '../controllers/batch.controller.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole, requirePermission } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createBatchSchema,
  updateBatchSchema,
  updateBatchStatusSchema,
} from '../validators/batch.validators.js';

const router = Router();

router.use(authenticateToken);

router.get('/', requirePermission('batchesView'), getBatches);
router.get('/:id', requirePermission('batchesView'), getBatchById);
router.post('/', requireRole('ADMIN', 'USER'), requirePermission('batchCreate'), validateRequest(createBatchSchema), createBatch);
router.put('/:id', requireRole('ADMIN', 'USER'), requirePermission('batchEdit'), validateRequest(updateBatchSchema), updateBatch);
router.patch('/:id/status', requireRole('ADMIN', 'USER'), requirePermission('batchEdit'), validateRequest(updateBatchStatusSchema), updateBatchStatus);
router.delete('/:id', requireRole('ADMIN'), deleteBatch);

export default router;
