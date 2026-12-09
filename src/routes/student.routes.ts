import { Router } from 'express';
import {
  getStudents,
  getStudentById,
  createStudent,
  updateStudent,
  updateStudentStatus,
  deleteStudent,
} from '../controllers/student.controller.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole, requirePermission } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createStudentSchema,
  updateStudentSchema,
  updateStudentStatusSchema,
} from '../validators/student.validators.js';

const router = Router();

router.use(authenticateToken);

router.get('/', requirePermission('studentsView'), getStudents);
router.get('/:id', requirePermission('studentsView'), getStudentById);
router.post('/', requireRole('ADMIN', 'USER'), requirePermission('studentCreate'), validateRequest(createStudentSchema), createStudent);
router.put('/:id', requireRole('ADMIN', 'USER'), requirePermission('studentEdit'), validateRequest(updateStudentSchema), updateStudent);
router.patch('/:id/status', requireRole('ADMIN', 'USER'), requirePermission('studentEdit'), validateRequest(updateStudentStatusSchema), updateStudentStatus);
router.delete('/:id', requireRole('ADMIN', 'USER'), requirePermission('studentDelete'), deleteStudent);

export default router;
