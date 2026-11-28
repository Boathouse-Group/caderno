import { PUBLIC_APP_NAME } from '$app/env/public';
import type { RequestHandler } from './$types';

/**
 * The web app manifest, with the name from configuration and the icons the icon routes serve
 * (the Passagem ones, or those of APP_ICON_DIR).
 */
export const GET: RequestHandler = () =>
	Response.json(
		{
			name: PUBLIC_APP_NAME,
			short_name: PUBLIC_APP_NAME,
			start_url: '/notes',
			display: 'standalone',
			background_color: '#FFFFFF',
			theme_color: '#FFFFFF',
			icons: [
				{ src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
				{ src: '/icon-192.png', type: 'image/png', sizes: '192x192' },
				{ src: '/icon-512.png', type: 'image/png', sizes: '512x512' }
			]
		},
		{
			headers: {
				'content-type': 'application/manifest+json',
				'cache-control': 'public, max-age=3600'
			}
		}
	);
