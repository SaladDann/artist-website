import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

function escapeXml(unsafe: string): string {
    return unsafe.replace(/[<>&'"]/g, (char) => {
        switch (char) {
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '&': return '&amp;';
            case '\'': return '&apos;';
            case '"': return '&quot;';
            default: return char;
        }
    });
}

async function createCoverWebp(
    outputPath: string,
    title: string,
    subtitle: string,
    bgHex: string,
    accentHex: string
) {
    const safeTitle = escapeXml(title.toUpperCase());
    const safeSubtitle = escapeXml(subtitle.toUpperCase());

    const svg = `<svg width="800" height="800" viewBox="0 0 800 800" xmlns="http://www.w3.org/2000/svg">
    <rect width="800" height="800" fill="${bgHex}"/>
    <circle cx="400" cy="360" r="180" fill="none" stroke="${accentHex}" stroke-width="3" opacity="0.7"/>
    <circle cx="400" cy="360" r="110" fill="none" stroke="#FFFFFF" stroke-width="1.5" opacity="0.35"/>
    <line x1="140" y1="620" x2="660" y2="620" stroke="${accentHex}" stroke-width="2"/>
    <text x="400" y="675" font-family="sans-serif" font-size="38" font-weight="bold" fill="#FFFFFF" text-anchor="middle" letter-spacing="6">${safeTitle}</text>
    <text x="400" y="715" font-family="monospace" font-size="20" fill="#CCCCCC" text-anchor="middle" letter-spacing="3">${safeSubtitle}</text>
  </svg>`;

    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await sharp(Buffer.from(svg, 'utf-8')).webp({ quality: 90 }).toFile(outputPath);
}

async function main() {
    await createCoverWebp('public/assets/artist/yoman-portrait.webp', 'YOMAN', 'SPOKEN WORD & INDIE', '#181E26', '#3DA372');
    await createCoverWebp('public/assets/covers/andromeda.webp', 'ANDROMEDA', 'CURRENT CYCLE · 2026', '#101720', '#3DA372');
    await createCoverWebp('public/assets/covers/automata.webp', 'AUTOMATA', 'FOUNDATIONAL ERA', '#1C1B22', '#8B6BB7');
    await createCoverWebp('public/assets/covers/abstracto.webp', 'ABSTRACTO', 'CATALOG EDITION', '#172226', '#4A90D9');
    await createCoverWebp('public/assets/covers/7am.webp', '7AM', 'DIGITAL SINGLE', '#221D1B', '#D95F69');
    console.log('✔ Activos gráficos WebP del caso demo Yomán generados correctamente.');
}

main();
