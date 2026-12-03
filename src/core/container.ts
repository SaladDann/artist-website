import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import type { MediaStoragePort } from './ports/storage.port';
import type { CatalogRepositoryPort } from './ports/catalog.port';
import { LocalStorageAdapter, LocalCatalogAdapter } from './adapters/local.adapter';
import { S3CompatibleStorageAdapter } from './adapters/s3-compatible.adapter';
import { GoogleDriveStorageAdapter } from './adapters/google-drive.adapter';
import { GoogleDriveCatalogAdapter } from './adapters/google-drive-catalog.adapter';

let storageInstance: MediaStoragePort | null = null;
let catalogInstance: CatalogRepositoryPort | null = null;

function loadProjectEnv(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) {
    return {};
  }
  const raw = fs.readFileSync(envPath, 'utf-8');
  return dotenv.parse(raw);
}

function readEnv(key: string, parsedEnv: Record<string, string>): string | undefined {
  return parsedEnv[key] || process.env[key];
}

export function getMediaStorage(): MediaStoragePort {
  if (storageInstance) return storageInstance;

  const parsedEnv = loadProjectEnv();
  const provider = (readEnv('STORAGE_PROVIDER', parsedEnv) || 'local').toLowerCase().trim();
  console.log(`[Container] Inicializando MediaStoragePort -> provider="${provider}"`);

  if (provider === 'gdrive') {
    storageInstance = new GoogleDriveStorageAdapter({
      clientEmail: readEnv('GDRIVE_CLIENT_EMAIL', parsedEnv),
      privateKey: readEnv('GDRIVE_PRIVATE_KEY', parsedEnv),
      folderId: readEnv('GDRIVE_FOLDER_ID', parsedEnv),
      apiKey: readEnv('GDRIVE_API_KEY', parsedEnv)
    });
  } else if (provider === 's3') {
    storageInstance = new S3CompatibleStorageAdapter();
  } else {
    storageInstance = new LocalStorageAdapter();
  }

  return storageInstance;
}

export function getCatalogRepository(): CatalogRepositoryPort {
  if (catalogInstance) return catalogInstance;

  const parsedEnv = loadProjectEnv();
  const provider = (readEnv('STORAGE_PROVIDER', parsedEnv) || 'local').toLowerCase().trim();
  const localCatalog = new LocalCatalogAdapter();

  if (provider === 'gdrive') {
    const mediaStorage = getMediaStorage();
    catalogInstance = new GoogleDriveCatalogAdapter(localCatalog, mediaStorage, {
      clientEmail: readEnv('GDRIVE_CLIENT_EMAIL', parsedEnv),
      privateKey: readEnv('GDRIVE_PRIVATE_KEY', parsedEnv),
      folderId: readEnv('GDRIVE_FOLDER_ID', parsedEnv),
      apiKey: readEnv('GDRIVE_API_KEY', parsedEnv)
    });
  } else {
    catalogInstance = localCatalog;
  }

  return catalogInstance;
}
