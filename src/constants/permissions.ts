export interface UserPermissions {
  dashboard: boolean;
  studentsView: boolean;
  studentCreate: boolean;
  studentEdit: boolean;
  studentDelete: boolean;
  batchesView: boolean;
  batchCreate: boolean;
  batchEdit: boolean;
  biometricRegister: boolean;
  deviceStatus: boolean;
  exports: boolean;
}

export const PERMISSION_KEYS: (keyof UserPermissions)[] = [
  'dashboard',
  'studentsView',
  'studentCreate',
  'studentEdit',
  'studentDelete',
  'batchesView',
  'batchCreate',
  'batchEdit',
  'biometricRegister',
  'deviceStatus',
  'exports',
];

export const ADMIN_PERMISSIONS: UserPermissions = {
  dashboard: true,
  studentsView: true,
  studentCreate: true,
  studentEdit: true,
  studentDelete: true,
  batchesView: true,
  batchCreate: true,
  batchEdit: true,
  biometricRegister: true,
  deviceStatus: true,
  exports: true,
};

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  dashboard: true,
  studentsView: true,
  studentCreate: true,
  studentEdit: true,
  studentDelete: false,
  batchesView: true,
  batchCreate: true,
  batchEdit: false,
  biometricRegister: true,
  deviceStatus: true,
  exports: true,
};

export function parseUserPermissions(
  rawPermissions: string | null | undefined,
  roleName: string
): UserPermissions {
  if (roleName === 'ADMIN') {
    return { ...ADMIN_PERMISSIONS };
  }

  if (!rawPermissions) {
    return { ...DEFAULT_USER_PERMISSIONS };
  }

  try {
    const parsed = JSON.parse(rawPermissions) as Partial<Record<keyof UserPermissions, unknown>>;
    const normalized: UserPermissions = { ...DEFAULT_USER_PERMISSIONS };
    for (const key of PERMISSION_KEYS) {
      if (typeof parsed[key] === 'boolean') {
        normalized[key] = parsed[key] as boolean;
      }
    }
    return normalized;
  } catch {
    return { ...DEFAULT_USER_PERMISSIONS };
  }
}

export function serializeUserPermissions(input?: Partial<UserPermissions> | null): string {
  const normalized: UserPermissions = { ...DEFAULT_USER_PERMISSIONS };
  if (input && typeof input === 'object') {
    for (const key of PERMISSION_KEYS) {
      if (typeof input[key] === 'boolean') {
        normalized[key] = input[key] as boolean;
      }
    }
  }
  return JSON.stringify(normalized);
}
