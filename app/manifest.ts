import { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GapLink — Your Agentic CRM',
    short_name: 'GapLink',
    description: 'Enterprise operations dashboard for GapLink CRM, training ops, and communication analytics.',
    start_url: '/enquiries',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0a0d14',
    theme_color: '#0a0d14',
    icons: [
      {
        src: '/icons/icon-192x192.png?v=2',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-192x192.png?v=2',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512x512.png?v=2',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512x512.png?v=2',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
