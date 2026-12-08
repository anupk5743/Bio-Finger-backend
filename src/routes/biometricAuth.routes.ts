import { Router } from 'express';
import {
  listBiometricAuthorizations,
  assignBiometricAuthorizations,
  updateBiometricAuthorization,
  updateBiometricAuthorizationStatus,
  getMyBiometricSummary,
} from '../controllers/biometricAuth.controller.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';
import {
  assignBiometricAuthSchema,
  updateBiometricAuthSchema,
  updateBiometricAuthStatusSchema,
} from '../validators/biometricAuth.validators.js';

const router = Router();

router.use(authenticateToken);

// Accessible by authenticated Normal User (and Admin) to view their own approved limits & usage
router.get('/my-summary', getMyBiometricSummary);

// Admin-only Biometric Authorization management routes
router.get('/', requireRole('ADMIN'), listBiometricAuthorizations);
router.post('/', requireRole('ADMIN'), validateRequest(assignBiometricAuthSchema), assignBiometricAuthorizations);
router.put('/:id', requireRole('ADMIN'), validateRequest(updateBiometricAuthSchema), updateBiometricAuthorization);
router.patch('/:id/status', requireRole('ADMIN'), validateRequest(updateBiometricAuthStatusSchema), updateBiometricAuthorizationStatus);

export default router;
