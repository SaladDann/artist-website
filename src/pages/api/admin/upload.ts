import type { APIRoute } from 'astro';
import { getMediaStorage } from '../../../core/container';
import { LocalStorageAdapter } from '../../../core/adapters/local.adapter';
import type { MediaCategory } from '../../../core/ports/storage.port';

export const prerender = false;

function isStudioEnabled(): boolean {
    return import.meta.env.STUDIO_MODE === 'true' || process.env.STUDIO_MODE === 'true';
}

export const POST: APIRoute = async ({ request }) => {
    if (!isStudioEnabled()) {
        return new Response(JSON.stringify({ error: 'Acceso denegado: Modo Studio inactivo.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    try {
        const formData = await request.formData();
        const file = formData.get('file');
        const rawCategory = String(formData.get('targetType') || 'cover');
        const slug = String(formData.get('slug') || `upload-${Date.now()}`);
        const folderName = String(formData.get('folderName') || '').trim();
        const uploadToCloud = String(formData.get('uploadToCloud') || 'true') === 'true';

        if (!(file instanceof File)) {
            return new Response(JSON.stringify({ error: 'Archivo inválido.' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' }
            });
        }

        if (rawCategory !== 'artist' && rawCategory !== 'cover' && rawCategory !== 'audio') {
            return new Response(JSON.stringify({ error: 'Categoría inválida.' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' }
            });
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const storage = uploadToCloud ? getMediaStorage() : new LocalStorageAdapter();

        const result = await storage.uploadMedia({
            buffer,
            category: rawCategory as MediaCategory,
            slug,
            originalName: file.name,
            folderName: folderName || undefined,
            skipIfExists: true
        });

        return new Response(
            JSON.stringify({
                ok: true,
                provider: storage.providerName,
                publicUrl: result.publicUrl,
                storageKey: result.storageKey,
                bytes: result.bytes,
                alreadyExisted: result.alreadyExisted
            }),
            {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            }
        );
    } catch (err) {
        console.error('[Upload API Error]:', err);
        return new Response(JSON.stringify({ error: (err as Error).message }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    }
};
