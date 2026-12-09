"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const index_js_1 = require("./config/index.js");
const prisma_js_1 = require("./config/prisma.js");
const index_js_2 = __importDefault(require("./routes/index.js"));
const app = (0, express_1.default)();
// ==========================================
// 1. SECURITY MIDDLEWARE
// ==========================================
app.use((0, helmet_1.default)({
    crossOriginResourcePolicy: {
        policy: 'cross-origin',
    },
}));
// ==========================================
// 2. CORS CONFIGURATION
// ==========================================
const configuredOrigins = [
    index_js_1.config.clientUrl,
    process.env.CLIENT_URL,
    process.env.FRONTEND_URL,
]
    .filter((value) => Boolean(value))
    .flatMap((value) => value.split(',').map((url) => url.trim().replace(/\/$/, '')));
const allowedOrigins = [
    // Local development
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    // Production custom domains
    'https://www.privartan.com',
    'https://privartan.com',
    // Previous Vercel deployments
    'https://bio-finger-mxua.vercel.app',
    'https://bio-finger-i8l9.vercel.app',
    'https://bio-finger-nfn8.vercel.app',
    'https://bio-finger-75k1.vercel.app',
    'https://bio-finger-jife.vercel.app',
    'https://bio-finger-ias6.vercel.app',
    'https://bio-finger-ilug.vercel.app',
    'https://bio-finger-eh7h.vercel.app',
    'https://bio-finger-z91y.vercel.app',
    'https://bio-finger-tsd3.vercel.app',
    'https://bio-finger-jrv7-6dfov351w-anupk5743s-projects.vercel.app',
    // Environment configured origins
    ...configuredOrigins,
];
// Remove duplicate origins
const uniqueAllowedOrigins = [...new Set(allowedOrigins)];
const isOriginAllowed = (origin) => {
    const normalizedOrigin = origin.replace(/\/$/, '');
    if (uniqueAllowedOrigins.includes(normalizedOrigin)) {
        return true;
    }
    // Allow Bio Finger Vercel deployments
    if (/^https:\/\/bio-finger.*\.vercel\.app$/.test(normalizedOrigin)) {
        return true;
    }
    // Allow Cloudflare Quick Tunnels
    if (/^https:\/\/.*\.trycloudflare\.com$/.test(normalizedOrigin)) {
        return true;
    }
    return false;
};
const corsOptions = {
    origin: (origin, callback) => {
        // Requests without Origin header (Postman / curl)
        if (!origin) {
            return callback(null, true);
        }
        if (isOriginAllowed(origin)) {
            return callback(null, true);
        }
        console.error('[CORS BLOCKED]:', origin);
        return callback(null, false);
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
// Apply CORS before routes and other request handlers
app.use((0, cors_1.default)(corsOptions));
// ==========================================
// 3. BODY PARSING MIDDLEWARE
// ==========================================
app.use((0, cookie_parser_1.default)());
app.use(express_1.default.json({ limit: '50mb' }));
app.use(express_1.default.urlencoded({
    extended: true,
    limit: '50mb',
}));
// ==========================================
// 4. REQUEST LOGGING
// ==========================================
if (index_js_1.config.nodeEnv !== 'test') {
    app.use((0, morgan_1.default)('dev'));
}
// ==========================================
// 5. HEALTH CHECK API
// ==========================================
const healthHandler = async (_req, res) => {
    let dbStatus = 'DISCONNECTED';
    let dbError = null;
    try {
        await prisma_js_1.prisma.$queryRaw `SELECT 1`;
        dbStatus = 'CONNECTED';
    }
    catch (err) {
        dbStatus = 'CONNECTION_FAILED';
        dbError = err?.message || 'Database unreachable';
    }
    const statusCode = dbStatus === 'CONNECTED' ? 200 : 503;
    res.status(statusCode).json({
        status: dbStatus === 'CONNECTED'
            ? 'success'
            : 'degraded',
        message: dbStatus === 'CONNECTED'
            ? 'Bio Finger API Service is healthy and operational.'
            : 'API Service running, but MySQL database is unreachable.',
        timestamp: new Date().toISOString(),
        environment: index_js_1.config.nodeEnv,
        database: {
            provider: 'MySQL (Prisma ORM)',
            status: dbStatus,
            ...(dbError ? { error: dbError } : {}),
        },
        version: '1.0.0',
    });
};
// Health endpoints
app.get('/api/health', healthHandler);
app.get('/api/v1/health', healthHandler);
app.get(`${index_js_1.config.apiPrefix}/health`, healthHandler);
app.get('/health', healthHandler);
app.get('/', healthHandler);
// ==========================================
// 6. API ROUTES
// ==========================================
// Support both /api and /api/v1
app.use('/api', index_js_2.default);
app.use('/api/v1', index_js_2.default);
if (index_js_1.config.apiPrefix &&
    index_js_1.config.apiPrefix !== '/api' &&
    index_js_1.config.apiPrefix !== '/api/v1') {
    app.use(index_js_1.config.apiPrefix, index_js_2.default);
}
// Root API routes (backward compatibility)
app.use('/', index_js_2.default);
// ==========================================
// 7. 404 HANDLER
// ==========================================
app.use((req, res) => {
    res.status(404).json({
        status: 'error',
        message: `Endpoint ${req.method} ${req.originalUrl} not found`,
    });
});
// ==========================================
// 8. GLOBAL ERROR HANDLER
// ==========================================
app.use((err, _req, res, _next) => {
    const statusCode = err.statusCode || 500;
    const message = err.message || 'Internal Server Error';
    console.error('[Error]', err);
    res.status(statusCode).json({
        status: 'error',
        message,
        ...(index_js_1.config.nodeEnv === 'development'
            ? { stack: err.stack }
            : {}),
    });
});
// ==========================================
// 9. EXPORT APPLICATION
// ==========================================
exports.default = app;
