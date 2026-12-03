import type {
    ArtistConfig,
    LayoutConfig,
    ReleaseItem
} from '../../security/schemas';

export interface CloudCatalogSyncResult {
    syncedReleases: number;
    syncedArtist: boolean;
    syncedLayout: boolean;
    importedTitles: string[];
}

export interface CatalogRepositoryPort {
    readonly providerName: string;

    getArtist(): Promise<ArtistConfig>;
    saveArtist(config: ArtistConfig): Promise<void>;

    getLayout(): Promise<LayoutConfig>;
    saveLayout(config: LayoutConfig): Promise<void>;

    listReleases(): Promise<ReleaseItem[]>;
    getReleaseBySlug(slug: string): Promise<ReleaseItem | undefined>;
    saveRelease(release: ReleaseItem): Promise<void>;
    deleteRelease(slug: string): Promise<void>;
    syncFromCloud?(): Promise<CloudCatalogSyncResult>;
    pushToCloud?(): Promise<void>;
}
