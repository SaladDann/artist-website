import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { defineMiddleware } from 'astro:middleware';

function loadEnvToken(): string {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
        const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf-8'));
        if (parsed.STUDIO_ADMIN_TOKEN?.trim()) {
            return parsed.STUDIO_ADMIN_TOKEN.trim();
        }
    }
    return (process.env.STUDIO_ADMIN_TOKEN || import.meta.env.STUDIO_ADMIN_TOKEN || '').trim();
}

function isStudioActive(): boolean {
    if (process.env.STUDIO_MODE === 'true' || import.meta.env.STUDIO_MODE === 'true') {
        return true;
    }
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
        const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf-8'));
        return parsed.STUDIO_MODE === 'true';
    }
    return false;
}

function isLoopbackAddress(clientAddress: string | undefined, hostname: string): boolean {
    const allowedHosts = new Set(['127.0.0.1', 'localhost', '::1']);
    if (!allowedHosts.has(hostname)) return false;

    if (!clientAddress) return true;
    return (
        clientAddress === '127.0.0.1' ||
        clientAddress === '::1' ||
        clientAddress === '::ffff:127.0.0.1'
    );
}

function safeCompareSecret(provided: string, expected: string): boolean {
    const a = Buffer.from(provided, 'utf-8');
    const b = Buffer.from(expected, 'utf-8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

function verifyBasicAuth(authHeader: string | null, expectedToken: string): boolean {
    if (!authHeader || !authHeader.startsWith('Basic ')) return false;
    try {
        const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf-8');
        const sepIndex = decoded.indexOf(':');
        if (sepIndex === -1) return false;
        const password = decoded.slice(sepIndex + 1);
        return safeCompareSecret(password, expectedToken);
    } catch {
        return false;
    }
}

export const onRequest = defineMiddleware(async (context, next) => {
    const { pathname, hostname } = context.url;
    const isProtectedAdminRoute =
        pathname === '/admin' ||
        pathname.startsWith('/admin/') ||
        pathname.startsWith('/api/admin/');

    if (!isProtectedAdminRoute) {
        return next();
    }

    // 1. Bloqueo total si STUDIO_MODE no está activo
    if (!isStudioActive()) {
        return new Response('404 Not Found', { status: 404 });
    }

    // 2. Solo permitir conexiones desde la propia máquina (loopback)
    let clientIp: string | undefined;
    try {
        clientIp = context.clientAddress;
    } catch {
        clientIp = undefined;
    }

    if (!isLoopbackAddress(clientIp, hostname)) {
        return new Response('403 Forbidden: Solo acceso local permitido.', {
            status: 403,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
    }

    // 3. Exigir contraseña STUDIO_ADMIN_TOKEN definida en .env
    const expectedToken = loadEnvToken();
    if (expectedToken.length > 0) {
        const authHeader = context.request.headers.get('authorization');
        if (!verifyBasicAuth(authHeader, expectedToken)) {
            return new Response('Autenticación requerida para Local Studio.', {
                status: 401,
                headers: {
                    'WWW-Authenticate': 'Basic realm="Artist Local Studio", charset="UTF-8"',
                    'Content-Type': 'text/plain; charset=utf-8'
                }
            });
        }
    }

    const response = await next();
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return response;
});
