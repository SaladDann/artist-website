import { z } from 'zod';
import { sanitizeEmbedUrl, sanitizeExternalUrl, sanitizeSlug } from './url-sanitizer';

const SafeExternalUrlSchema = z.string().min(1).transform((val, ctx) => {
    try {
        return sanitizeExternalUrl(val);
    } catch (err) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
        return z.NEVER;
    }
});

const SafeEmbedUrlSchema = z.string().min(1).transform((val, ctx) => {
    try {
        return sanitizeEmbedUrl(val);
    } catch (err) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
        return z.NEVER;
    }
});

const SafeSlugSchema = z.string().min(1).transform((val, ctx) => {
    try {
        return sanitizeSlug(val);
    } catch (err) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
        return z.NEVER;
    }
});

/**
 * Acepta rutas locales verificadas (/assets/..., /audio/...),
 * referencias internas limpias de Drive (gdrive://audio/<id>)
 * O URLs HTTPS válidas.
 */
const MediaAssetUriSchema = z
    .string()
    .min(1)
    .refine((val) => !val.includes('..'), 'Path traversal detectado en ruta de activo')
    .refine((val) => {
        const trimmed = val.trim();
        if (/^gdrive:\/\/audio\/[a-zA-Z0-9_-]+$/.test(trimmed)) {
            return true;
        }
        if (trimmed.startsWith('/')) {
            return /^\/(assets|audio)\/[a-zA-Z0-9._/-]+$/.test(trimmed);
        }
        try {
            const parsed = new URL(trimmed);
            return parsed.protocol === 'https:';
        } catch {
            return false;
        }
    }, 'El recurso multimedia debe ser una ruta local (/assets o /audio), gdrive://audio/<id> o una URL HTTPS válida');

const HexColorSchema = z
    .string()
    .regex(/^#([0-9A-Fa-f]{6})$/, 'Color hexadecimal inválido (formato esperado: #RRGGBB)');

export const ArtistSchema = z.object({
    artistName: z.string().min(1).max(80),
    tagline: z.string().min(1).max(140),
    shortBio: z.string().min(1).max(320),
    fullBiography: z.array(z.string().min(1).max(1500)).min(1),
    visualIdentity: z.object({
        accentColorLight: HexColorSchema,
        accentColorDark: HexColorSchema,
        heroPhoto: MediaAssetUriSchema,
        heroPhotoAlt: z.string().min(5).max(160),
        logoSvg: MediaAssetUriSchema,
        footerWaveSvg: MediaAssetUriSchema
    }),
    socials: z.array(
        z.object({
            platform: z.enum(['spotify', 'email', 'instagram', 'youtube', 'discord', 'bandcamp', 'web']),
            url: SafeExternalUrlSchema,
            label: z.string().min(1).max(50)
        })
    )
});

export const LayoutSchema = z.object({
    themeDefault: z.enum(['system', 'light', 'dark']),
    heroLayout: z.enum(['split', 'centered']),
    gridColumns: z.union([z.literal(2), z.literal(3), z.literal(4)]),
    showFeaturedRelease: z.boolean(),
    featuredReleaseSlug: SafeSlugSchema.optional(),
    showWaveform: z.boolean(),
    showFooterWave: z.boolean()
});

export const TrackSchema = z.object({
    number: z.string().regex(/^\d{2}$/, 'Número de pista debe tener 2 dígitos (ej. 01)'),
    title: z.string().min(1).max(120),
    duration: z.string().regex(/^\d{2}:\d{2}$/, 'Duración debe tener formato MM:SS'),
    previewAudio: MediaAssetUriSchema.optional()
});

export const ReleaseSchema = z.object({
    id: SafeSlugSchema,
    slug: SafeSlugSchema,
    title: z.string().min(1).max(120),
    category: z.enum(['ALBUM', 'SINGLE', 'EP', 'SESSIONS']),
    status: z.enum(['RELEASED', 'UPCOMING']),
    releaseDate: z.string().min(4).max(30),
    era: z.string().min(1).max(60),
    cover: MediaAssetUriSchema,
    description: z.string().max(1000).optional(),
    bonusNote: z.string().max(500).optional(),
    player: z
        .object({
            type: z.enum(['native', 'embed', 'hybrid']),
            embedUrl: SafeEmbedUrlSchema.optional(),
            localPreviewAudio: MediaAssetUriSchema.optional()
        })
        .optional(),
    tracks: z.array(TrackSchema).min(1),
    externalLinks: z.array(
        z.object({
            label: z.string().min(1).max(60),
            url: SafeExternalUrlSchema
        })
    )
});

export type ArtistConfig = z.infer<typeof ArtistSchema>;
export type LayoutConfig = z.infer<typeof LayoutSchema>;
export type ReleaseItem = z.infer<typeof ReleaseSchema>;
