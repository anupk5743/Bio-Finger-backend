import { Router } from 'express';
import {
  getDeviceStatus,
  captureDeviceFingerprint,
  getStudentFingerprints,
  enrollFingerprint,
  deleteFingerprint,
} from '../controllers/fingerprint.controller.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRole, requirePermission } from '../middleware/rbac.js';
import { validateRequest } from '../middleware/validate.js';
import { enrollFingerprintSchema } from '../validators/fingerprint.validators.js';

const router = Router();

router.use(authenticateToken);

router.get('/device/status', requirePermission('deviceStatus'), getDeviceStatus);
router.post('/device/capture', requirePermission('biometricRegister'), captureDeviceFingerprint);
router.get('/student/:studentId', requirePermission('studentsView'), getStudentFingerprints);
router.post('/enrollment', requireRole('ADMIN', 'USER'), requirePermission('biometricRegister'), validateRequest(enrollFingerprintSchema), enrollFingerprint);
router.delete('/:id', requireRole('ADMIN'), deleteFingerprint);

export default router;
