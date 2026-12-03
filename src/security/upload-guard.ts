import path from 'node:path';
import sharp from 'sharp';
import { sanitizeSlug } from './url-sanitizer';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_AUDIO_BYTES = 120 * 1024 * 1024; // 120 MB (soporta WAV sin comprimir)

export interface ValidatedAudioResult {
    buffer: Buffer;
    detectedMime: string;
    extension: 'wav' | 'mp3' | 'flac' | 'ogg';
}

export async function validateImageBuffer(buffer: Buffer): Promise<void> {
    if (!buffer || buffer.byteLength === 0) {
        throw new Error('El archivo de imagen está vacío.');
    }
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
        throw new Error('La imagen supera el límite máximo permitido de 15 MB.');
    }

    const metadata = await sharp(buffer).metadata();
    const allowedFormats = new Set(['jpeg', 'png', 'webp']);

    if (!metadata.format || !allowedFormats.has(metadata.format)) {
        throw new Error(`Formato de imagen no permitido: ${metadata.format || 'desconocido'}.`);
    }
}

export async function validateAudioBuffer(buffer: Buffer): Promise<ValidatedAudioResult> {
    if (!buffer || buffer.byteLength === 0) {
        throw new Error('El archivo de audio está vacío.');
    }
    if (buffer.byteLength > MAX_AUDIO_BYTES) {
        throw new Error('El archivo de audio supera el límite máximo de 120 MB.');
    }

    const headerHex = buffer.subarray(0, 12).toString('hex');
    const asciiStart = buffer.subarray(0, 4).toString('ascii');

    // WAV: RIFF....WAVE
    if (asciiStart === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') {
        return { buffer, detectedMime: 'audio/wav', extension: 'wav' };
    }

    // FLAC: fLaC
    if (asciiStart === 'fLaC') {
        return { buffer, detectedMime: 'audio/flac', extension: 'flac' };
    }

    // OGG: OggS
    if (asciiStart === 'OggS') {
        return { buffer, detectedMime: 'audio/ogg', extension: 'ogg' };
    }

    // MP3: ID3 tag o frame sync (FF FB / FF F3 / FF F2)
    if (
        buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
        headerHex.startsWith('fffb') ||
        headerHex.startsWith('fff3') ||
        headerHex.startsWith('fff2')
    ) {
        return { buffer, detectedMime: 'audio/mpeg', extension: 'mp3' };
    }

    throw new Error('Cabecera binaria de audio inválida. Usa WAV, MP3, FLAC u OGG.');
}

export function resolveSafeTargetPath(
    baseDir: string,
    rawName: string,
    extension: string
): string {
    const resolvedBase = path.resolve(baseDir);
    const safeBaseName = sanitizeSlug(rawName);
    const cleanExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const target = path.resolve(resolvedBase, `${safeBaseName}.${cleanExt}`);

    if (!target.startsWith(resolvedBase + path.sep)) {
        throw new Error('Intento de Path Traversal bloqueado.');
    }

    return target;
}
