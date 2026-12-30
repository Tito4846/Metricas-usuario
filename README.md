# Gestor de Métricas

Ingresás con tu CUIT y clave fiscal, y la app lee de ARCA tus métricas de monotributo.

- `npm install`: instala la app y el backend. Hace falta Google Chrome.
- `npm start`: levanta las dos partes, la API (4010) y la web en http://localhost:4200. `ng serve` solo no alcanza: falta la API.
- `npm run demo`: lo mismo en http://localhost:4201 contra un ARCA de mentira, con datos inventados.
- `npm run celular`: deja que la app del celular use esta PC a distancia; muestra la dirección y el código que pide la app. Con `nuevo` al final, cambia el código.
- `npm test` y `npm test --prefix backend`: pruebas.

Si das permiso, tus datos quedan en `backend/data/perfil.json` (la clave, cifrada con tu usuario de Windows). Esa carpeta no se sube a git.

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
