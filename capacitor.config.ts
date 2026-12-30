import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.app',
  appName: 'gestor-metricas',
  webDir: 'dist/gestor-metricas/browser',
  // Sin registro: anotaría cada pedido, con la clave fiscal adentro.
  loggingBehavior: 'none',
  // Los pedidos salen por Android y no por la página: es lo que permite hablar con la PC.
  plugins: { CapacitorHttp: { enabled: true } },
};

export default config;
