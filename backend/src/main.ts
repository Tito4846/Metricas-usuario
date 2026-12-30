import { mkdir } from 'node:fs/promises';
import { app } from './api';
import { DATA_DIR, PUERTO } from './config';
import { cargar } from './datos/perfil';

await mkdir(DATA_DIR, { recursive: true });
await cargar();
// Solo esta PC: por acá pasa la clave fiscal.
app.listen(PUERTO, '127.0.0.1', (error?: Error) => {
  if (error) throw error;
  console.log(`API del Gestor de Métricas en http://localhost:${PUERTO}`);
});
