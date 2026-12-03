import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ADMIN_FILES = [
    'src/middleware.ts',
    'src/pages/admin/index.astro',
    'src/pages/api/admin/save-config.ts',
    'src/pages/api/admin/upload.ts',
    'src/pages/api/admin/delete-release.ts',
    'src/pages/api/admin/list-media.ts',
    'src/pages/api/admin/sync-drive.ts'
];

const TEMP_DIR = path.resolve('.tmp-admin-backup');

function moveAdminFilesOut() {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
    for (const relPath of ADMIN_FILES) {
        const fullPath = path.resolve(relPath);
        if (fs.existsSync(fullPath)) {
            const destPath = path.join(TEMP_DIR, relPath);
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            fs.renameSync(fullPath, destPath);
        }
    }
}

function restoreAdminFiles() {
    for (const relPath of ADMIN_FILES) {
        const backupPath = path.join(TEMP_DIR, relPath);
        if (fs.existsSync(backupPath)) {
            const destPath = path.resolve(relPath);
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            fs.renameSync(backupPath, destPath);
        }
    }
    if (fs.existsSync(TEMP_DIR)) {
        fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    }
}

function buildStaticForPages() {
    console.log('Preparando build estático público (excluyendo middleware y rutas Local Studio)...');
    moveAdminFilesOut();

    try {
        execSync('npm run validate:content && npx astro build', { stdio: 'inherit' });
        console.log('✔ Build estático público completado en dist/.');
    } catch (error) {
        console.error('Error en build estático:', error);
        process.exitCode = 1;
    } finally {
        restoreAdminFiles();
    }
}

buildStaticForPages();
