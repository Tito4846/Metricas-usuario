import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.app',
  appName: 'gestor-metricas',
  webDir: 'dist/gestor-metricas/browser',
  // Sin registro: anotaría lo que se guarda en el cofre, con la clave fiscal adentro.
  loggingBehavior: 'none',
};

export default config;
