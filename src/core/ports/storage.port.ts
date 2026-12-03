export type MediaCategory = 'artist' | 'cover' | 'audio';

export interface UploadMediaInput {
    buffer: Buffer;
    category: MediaCategory;
    slug: string;
    originalName: string;
    folderName?: string;
    skipIfExists?: boolean;
}

export interface UploadMediaResult {
    publicUrl: string;
    storageKey: string;
    bytes: number;
    mimeType: string;
    alreadyExisted: boolean;
}

export interface RemoteMediaItem {
    storageKey: string;
    name: string;
    category: MediaCategory;
    mimeType: string;
    sizeBytes: number;
    publicUrl: string;
    folderId?: string;
    folderName?: string;
}

export interface RemoteReleaseFolder {
    folderId: string;
    folderName: string;
    cover?: RemoteMediaItem;
    audios: RemoteMediaItem[];
}

export interface MediaStoragePort {
    readonly providerName: string;

    /** Lista carpetas de álbumes/singles y archivos sueltos en la nube */
    listRemoteFolders(): Promise<{
        folders: RemoteReleaseFolder[];
        looseFiles: RemoteMediaItem[];
    }>;

    /** Lista plana de archivos multimedia */
    listRemoteMedia(): Promise<RemoteMediaItem[]>;

    /** Verifica si el archivo ya existe en el almacenamiento */
    existsInStorage(
        storageKeyOrName: string,
        parentFolderId?: string
    ): Promise<{ exists: boolean; publicUrl?: string; storageKey?: string }>;

    /** Sube un archivo validado */
    uploadMedia(input: UploadMediaInput): Promise<UploadMediaResult>;

    /** Descarga el binario desde la nube o disco local */
    downloadMedia(storageKey: string): Promise<Buffer>;
}
