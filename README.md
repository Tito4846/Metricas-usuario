# Gestor de Métricas

Ingresás con tu CUIT y clave fiscal, y la app lee de ARCA tus métricas de monotributo.

- `npm install`: instala la app y el servidor. Hace falta Google Chrome.
- `npm start`: levanta los dos en la PC, el servidor (4010) y la web en http://localhost:4200. `ng serve` solo no alcanza.
- `npm run demo`: lo mismo en http://localhost:4201 contra un ARCA de mentira, con datos inventados.
- `npm test` y `npm test --prefix backend`: pruebas.

## Cómo circulan los datos

1. La app manda CUIT y clave por HTTPS. El servidor los usa en la memoria para entrar a ARCA y descarta la clave.
2. Devuelve un JWT de 30 minutos. Con él la app consulta cómo va la lectura, recibe las métricas y puede actualizar sin la clave: el servidor conserva en la memoria la sesión de ARCA (cookies), no la clave.
3. Si la persona da permiso, la clave y las métricas quedan en su celular, cifradas con el Keystore (`Cofre.java`). Si no, se pierden al cerrar la app. Se pueden guardar varias cuentas y pasar de una a otra; cada una entra con su propia clave.
4. Al vencer el token se borra todo lo de esa visita. En el disco del servidor solo hay tablas públicas de ARCA e INDEC.

## En la PC, con el celular en el mismo Wi-Fi

1. `npm run apk`: genera `gestor-metricas.apk` con la dirección y el certificado de esta PC adentro.
2. `npm run servidor`: abre el servidor por HTTPS (4443). Tiene que quedar abierto mientras se usa la app.

Si el router le cambia la dirección a la PC, hay que repetir el paso 1 y reinstalar. Reservarle una dirección fija en el router lo evita.

## Servidor en un hosting

`Dockerfile` arma la imagen. Tiene que correr en **una sola instancia** (las visitas viven en su memoria), con 2 GB de RAM y HTTPS adelante.

| Variable | Para qué |
|---|---|
| `JWT_SECRET` | Obligatoria: 32 caracteres al azar o más (`node -e "console.log(crypto.randomBytes(48).toString('base64url'))"`) |
| `PORT` | Puerto; 4010 si no se indica |
| `PROXIES` | Intermediarios adelante; 1 si no se indica. Si está mal, el límite por IP no sirve |
| `MAX_LECTURAS` | Lecturas a la vez; 2 si no se indica |

Control de salud: `GET /api/salud`.

La dirección del servidor va en `src/app/core/servidor.ts`. Después: `ng build`, `npx cap sync android` y `gradlew assembleDebug`.

## GestorMetricas

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.2.3.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
