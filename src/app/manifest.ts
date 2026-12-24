import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MoneyFlow',
    short_name: 'MoneyFlow',
    description: 'Tus cuentas, efectivo, deudas y gastos en un solo lugar.',
    lang: 'es-DO',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#0d1520',
    theme_color: '#0d1520',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
