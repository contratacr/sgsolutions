import type {MetadataRoute} from 'next';
import {COLOR_CABECERA} from '@/lib/tema';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SG Solutions',
    short_name: 'SG Solutions',
    start_url: '/',
    display: 'standalone',
    background_color: COLOR_CABECERA,
    theme_color: COLOR_CABECERA,
    icons: [{src: '/icon.png', sizes: '512x512', type: 'image/png'}, {src: '/apple-icon.png', sizes: '180x180', type: 'image/png'}],
  };
}
