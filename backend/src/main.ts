import { mkdir } from 'node:fs/promises';
import { crearApp } from './api';
import { DATA_DIR, HOST, PUERTO } from './config';

await mkdir(DATA_DIR, { recursive: true });
crearApp().listen(PUERTO, HOST, (error?: Error) => {
  if (error) throw error;
  console.log(`Servidor del Gestor de Métricas en http://${HOST}:${PUERTO}`);
});
