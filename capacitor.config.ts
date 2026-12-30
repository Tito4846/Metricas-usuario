import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.app',
  appName: 'gestor-metricas',
  webDir: 'dist/gestor-metricas/browser',
  // Sin registro: anotaría lo que se guarda en el cofre, con la clave fiscal adentro.
  loggingBehavior: 'none',
  // La banda de color llega hasta arriba de todo, con la hora en blanco encima.
  plugins: { SystemBars: { style: 'DARK', initialViewportFitValueHint: 'cover' } },
};

export default config;
