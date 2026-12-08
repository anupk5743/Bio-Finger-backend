"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const biometricAuth_controller_js_1 = require("../controllers/biometricAuth.controller.js");
const auth_js_1 = require("../middleware/auth.js");
const rbac_js_1 = require("../middleware/rbac.js");
const validate_js_1 = require("../middleware/validate.js");
const biometricAuth_validators_js_1 = require("../validators/biometricAuth.validators.js");
const router = (0, express_1.Router)();
router.use(auth_js_1.authenticateToken);
// Accessible by authenticated Normal User (and Admin) to view their own approved limits & usage
router.get('/my-summary', biometricAuth_controller_js_1.getMyBiometricSummary);
// Admin-only Biometric Authorization management routes
router.get('/', (0, rbac_js_1.requireRole)('ADMIN'), biometricAuth_controller_js_1.listBiometricAuthorizations);
router.post('/', (0, rbac_js_1.requireRole)('ADMIN'), (0, validate_js_1.validateRequest)(biometricAuth_validators_js_1.assignBiometricAuthSchema), biometricAuth_controller_js_1.assignBiometricAuthorizations);
router.put('/:id', (0, rbac_js_1.requireRole)('ADMIN'), (0, validate_js_1.validateRequest)(biometricAuth_validators_js_1.updateBiometricAuthSchema), biometricAuth_controller_js_1.updateBiometricAuthorization);
router.patch('/:id/status', (0, rbac_js_1.requireRole)('ADMIN'), (0, validate_js_1.validateRequest)(biometricAuth_validators_js_1.updateBiometricAuthStatusSchema), biometricAuth_controller_js_1.updateBiometricAuthorizationStatus);
exports.default = router;
