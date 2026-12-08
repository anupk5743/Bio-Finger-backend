import { Router } from 'express';
import {
  getUsers,
  getUserById,
  createUser,
  updateUser,
  updateUserStatus,
  updateUserPermissions,
  deleteUser,
  getRoles,
} from '../controllers/user.controller.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createUserSchema,
  updateUserSchema,
  updateStatusSchema,
  updatePermissionsSchema,
} from '../validators/user.validators.js';

const router = Router();

router.use(authenticateToken);
router.use(requireRole('ADMIN'));

router.get('/roles', getRoles);
router.get('/', getUsers);
router.get('/:id', getUserById);
router.post('/', validateRequest(createUserSchema), createUser);
router.put('/:id', validateRequest(updateUserSchema), updateUser);
router.patch('/:id/status', validateRequest(updateStatusSchema), updateUserStatus);
router.patch('/:id/permissions', validateRequest(updatePermissionsSchema), updateUserPermissions);
router.delete('/:id', deleteUser);

export default router;
