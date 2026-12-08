import { Router } from 'express';
import { exportStudents, exportBatches, exportUsers } from '../controllers/export.controller.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole, requirePermission } from '../middleware/rbac.js';

const router = Router();

router.use(authenticateToken);

router.get('/students', requirePermission('exports'), exportStudents);
router.get('/batches', requirePermission('exports'), exportBatches);
router.get('/users', requireRole('ADMIN'), exportUsers);

export default router;
