declare module 'astro-icon/components' {
    import type { HTMLAttributes } from 'astro/types';

    export const Icon: (props: HTMLAttributes<'svg'> & { name: string }) => any;
}
/// <reference types="astro/client" />
