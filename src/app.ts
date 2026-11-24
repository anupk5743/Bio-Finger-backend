
import express, {
  Application,
  Request,
  Response,
  NextFunction,
} from 'express';

import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { config } from './config/index.js';
import { prisma } from './config/prisma.js';
import apiRoutes from './routes/index.js';

const app: Application = express();

// ==========================================
// 1. SECURITY MIDDLEWARE
// ==========================================

app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin',
    },
  })
);

// ==========================================
// 2. CORS CONFIGURATION
// ==========================================

const configuredOrigins = config.clientUrl
  ? config.clientUrl
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean)
  : [];

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'https://bio-finger-ias6.vercel.app',
  'https://bio-finger-ilug.vercel.app',
  'https://bio-finger-eh7h.vercel.app',
  'https://bio-finger-z91y.vercel.app',
  'https://bio-finger-tsd3.vercel.app',
  'https://bio-finger-jrv7-6dfov351w-anupk5743s-projects.vercel.app',
  // Previously configured frontend domains

  // Additional configured origins from environment
  ...configuredOrigins,
];

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    // Allow requests without Origin header (Postman, curl)
    if (!origin) {
      return callback(null, true);
    }

    // Allow only explicitly configured origins
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    // Reject unauthorized browser origins
    return callback(new Error('CORS origin not allowed'));
  },

  credentials: true,

  methods: [
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
  ],

  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
  ],

  exposedHeaders: [
    'Set-Cookie',
    'Authorization',
  ],

  maxAge: 86400,
};

// Apply CORS middleware
app.use(cors(corsOptions));

// Handle preflight requests
app.options('*', cors(corsOptions));

// ==========================================
// 3. BODY PARSING MIDDLEWARE
// ==========================================

app.use(cookieParser());

app.use(express.json({ limit: '50mb' }));

app.use(
  express.urlencoded({
    extended: true,
    limit: '50mb',
  })
);

// ==========================================
// 4. REQUEST LOGGING
// ==========================================

if (config.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

// ==========================================
// 5. HEALTH CHECK API
// ==========================================

const healthHandler = async (
  _req: Request,
  res: Response
) => {
  let dbStatus = 'DISCONNECTED';
  let dbError: string | null = null;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'CONNECTED';
  } catch (err: any) {
    dbStatus = 'CONNECTION_FAILED';
    dbError = err?.message || 'Database unreachable';
  }

  const statusCode =
    dbStatus === 'CONNECTED' ? 200 : 503;

  res.status(statusCode).json({
    status:
      dbStatus === 'CONNECTED'
        ? 'success'
        : 'degraded',

    message:
      dbStatus === 'CONNECTED'
        ? 'Bio Finger API Service is healthy and operational.'
        : 'API Service running, but Microsoft SQL Server is unreachable.',

    timestamp: new Date().toISOString(),

    environment: config.nodeEnv,

    database: {
      provider: 'Microsoft SQL Server (Prisma ORM)',
      status: dbStatus,
      ...(dbError ? { error: dbError } : {}),
    },

    version: '1.0.0',
  });
};

// Health endpoints
app.get(`${config.apiPrefix}/health`, healthHandler);
app.get('/health', healthHandler);
app.get('/', healthHandler);

// ==========================================
// 6. API ROUTES
// ==========================================

// Versioned API routes
app.use(config.apiPrefix, apiRoutes);

// Root API routes (backward compatibility)
app.use('/', apiRoutes);

// ==========================================
// 7. 404 HANDLER
// ==========================================

app.use((req: Request, res: Response) => {
  res.status(404).json({
    status: 'error',
    message: `Endpoint ${req.method} ${req.originalUrl} not found`,
  });
});

// ==========================================
// 8. GLOBAL ERROR HANDLER
// ==========================================

app.use(
  (
    err: any,
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    const statusCode = err.statusCode || 500;

    const message =
      err.message || 'Internal Server Error';

    console.error('[Error]', err);

    res.status(statusCode).json({
      status: 'error',
      message,

      ...(config.nodeEnv === 'development'
        ? { stack: err.stack }
        : {}),
    });
  }
);

// ==========================================
// 9. EXPORT APPLICATION
// ==========================================

export default app;
