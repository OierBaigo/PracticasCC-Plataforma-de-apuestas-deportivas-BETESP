# Hito 2. Contenerización y automatización de la integración continua

## 1. Objetivo del hito

El objetivo de este hito es preparar BETESP para su ejecución mediante contenedores Docker y automatizar el proceso de integración continua utilizando GitHub Actions.

Se busca que los cinco microservicios de la aplicación puedan construirse y ejecutarse de forma independiente, manteniendo una configuración homogénea y facilitando su despliegue en distintos entornos.

Además, se incorpora un pipeline de CI que comprueba automáticamente la compilación, ejecución de pruebas y calidad básica de los Dockerfiles antes de publicar las imágenes de los servicios en GitHub Container Registry (GHCR).

## 2. Arquitectura de contenedores

BETESP está compuesto por cinco microservicios desarrollados con Java y Spring Boot:

| Microservicio | Puerto | Responsabilidad |
|---|---:|---|
| UserService | 8081 | Gestión de usuarios y saldo virtual. |
| MatchService | 8082 | Gestión de competiciones, equipos y partidos. |
| OddsService | 8083 | Gestión de cuotas deportivas. |
| BetsService | 8084 | Gestión de las predicciones de los usuarios. |
| SettlementService | 8085 | Liquidación de las predicciones. |

Para la persistencia se utiliza PostgreSQL 17. En el entorno local de Docker Compose se ejecuta una instancia de PostgreSQL que proporciona las bases de datos utilizadas por los microservicios.

Cada servicio dispone de su propio Dockerfile, por lo que las imágenes se construyen y publican de forma independiente.

## 3. Construcción de imágenes Docker

Los cinco microservicios utilizan Dockerfiles con una estructura multistage (construcción en varias etapas).

### 3.1. Etapa de construcción

La primera etapa utiliza una imagen de Maven con Eclipse Temurin 25.

En esta etapa se realizan las siguientes operaciones:

1. Se establece el directorio de trabajo.
2. Se copian los archivos necesarios para Maven Wrapper.
3. Se descargan las dependencias del proyecto.
4. Se copia el código fuente.
5. Se genera el archivo JAR de la aplicación.

La compilación de la imagen no ejecuta las pruebas, ya que estas se realizan previamente en el pipeline de integración continua.

### 3.2. Etapa de ejecución

La segunda etapa utiliza una imagen ligera de Eclipse Temurin 25 JRE, evitando incluir herramientas de compilación en la imagen final.

Entre las medidas aplicadas se encuentran:

- Ejecución de la aplicación con un usuario no privilegiado (`UID 10001`).
- Instalación de `curl` para comprobar el estado de salud de la aplicación.
- Definición de un `HEALTHCHECK` que consulta el endpoint `/actuator/health`.
- Exposición del puerto correspondiente a cada microservicio.
- Ejecución de la aplicación mediante `java -jar`.

Este enfoque reduce el contenido de la imagen final y limita los privilegios del proceso que ejecuta la aplicación.

### 3.3. Comprobación de salud

Los Dockerfiles incorporan una comprobación periódica del estado de la aplicación mediante Spring Boot Actuator.

Por ejemplo, para BetsService:

```dockerfile
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
  CMD curl -fsS http://localhost:8084/actuator/health || exit 1
```

Docker utiliza esta comprobación para determinar si el contenedor se encuentra saludable.

## 4. Ejecución del entorno con Docker Compose

Docker Compose permite levantar conjuntamente los cinco microservicios y PostgreSQL, evitando tener que construir y arrancar cada contenedor manualmente.

La configuración define los siguientes componentes:

- Cinco contenedores correspondientes a los microservicios.
- Un contenedor PostgreSQL 17.
- Un volumen persistente para los datos de PostgreSQL.
- Redes Docker para separar la comunicación entre los distintos componentes.

### 4.1. Redes

Se definen tres redes:

| Red | Finalidad |
|---|---|
| `betesp-edge` | Comunicación de los servicios que necesitan conectividad con el exterior del backend. |
| `betesp-backend` | Comunicación interna entre microservicios. |
| `betesp-db` | Comunicación entre los microservicios y PostgreSQL. |

Las redes `betesp-backend` y `betesp-db` se configuran como redes internas (`internal: true`), limitando su conectividad externa.

### 4.2. Persistencia

PostgreSQL utiliza un volumen Docker denominado `betesp-postgres-data`, que mantiene los datos aunque el contenedor se detenga o se vuelva a crear.

Además, se monta el archivo de inicialización SQL:

```text
./docker/postgres/init.sql
```

Este archivo permite preparar las bases de datos necesarias durante la inicialización de PostgreSQL.

### 4.3. Variables de entorno

Las credenciales y los parámetros sensibles se gestionan mediante variables de entorno, evitando introducir directamente contraseñas y secretos en los archivos de configuración.

El repositorio incluye un archivo `.env.example` como plantilla. El archivo `.env` real se mantiene fuera del control de versiones mediante `.gitignore`.

Las variables utilizadas incluyen:

| Variable | Descripción |
|---|---|
| `POSTGRES_USER` | Usuario de PostgreSQL. |
| `POSTGRES_PASSWORD` | Contraseña de PostgreSQL. |
| `JWT_SECRET` | Secreto utilizado para la autenticación mediante JWT. |
| `FOOTBALL_DATA_API_KEY` | Clave de acceso a football-data.org. |

### 4.4. Arranque del entorno

Desde el directorio raíz del repositorio:

1. Crear el archivo `.env` a partir de `.env.example`.
2. Completar los valores de las variables de entorno.
3. Ejecutar:

```bash
docker compose up --build -d
```

Para consultar los logs:

```bash
docker compose logs -f
```

Para detener el entorno:

```bash
docker compose down
```

Para detenerlo y eliminar también el volumen persistente:

```bash
docker compose down -v
```

## 5. Integración continua con GitHub Actions

Se ha implementado un workflow denominado `BETESP CI`, ubicado en:

```text
.github/workflows/ci.yml
```

El pipeline automatiza la compilación, las pruebas, el análisis de calidad y la publicación de imágenes Docker.

### 5.1. Disparadores

El workflow se ejecuta en los siguientes casos:

- Cuando se realiza un `push` a la rama `main`.
- Cuando se crea un Pull Request dirigido a `main`.
- Cuando se publica una etiqueta que cumple el patrón `v*.*.*`.

### 5.2. Compilación y pruebas

El job `build-and-test` utiliza una matriz de GitHub Actions para ejecutar el proceso sobre los cinco microservicios.

Para cada servicio:

1. Se obtiene el código del repositorio.
2. Se configura Java 25 mediante Eclipse Temurin.
3. Se habilita la caché de dependencias Maven.
4. Se configura Maven Wrapper.
5. Se ejecuta:

```bash
./mvnw -B clean verify
```

Si la compilación o las pruebas fallan, el pipeline no continúa con la publicación de las imágenes.

### 5.3. Análisis de calidad

El job `lint` realiza comprobaciones adicionales sobre los cinco servicios.

Se utilizan dos herramientas:

- **Checkstyle:** comprueba el cumplimiento de las reglas de estilo y calidad del código Java mediante Maven.
- **Hadolint:** analiza los Dockerfiles para detectar errores y malas prácticas en su construcción.

La validación de Checkstyle se ejecuta mediante:

```bash
./mvnw -B validate
```

### 5.4. Publicación de imágenes en GHCR

El job `publish` depende de que hayan finalizado correctamente los jobs `build-and-test` y `lint`.

No se ejecuta en Pull Requests, evitando publicar imágenes a partir de cambios que todavía no se han integrado en la rama principal.

Se utiliza GitHub Container Registry (GHCR) para almacenar las imágenes Docker.

Las imágenes publicadas son:

| Microservicio | Imagen |
|---|---|
| UserService | `ghcr.io/oierbaigo/betesp-user-service` |
| MatchService | `ghcr.io/oierbaigo/betesp-match-service` |
| OddsService | `ghcr.io/oierbaigo/betesp-odds-service` |
| BetsService | `ghcr.io/oierbaigo/betesp-bets-service` |
| SettlementService | `ghcr.io/oierbaigo/betesp-settlement-service` |

### 5.5. Etiquetado de imágenes

Las imágenes se publican utilizando diferentes etiquetas:

| Etiqueta | Finalidad |
|---|---|
| `sha-<commit>` | Identifica el commit concreto del que procede la imagen. |
| `<version>` | Identifica una versión semántica cuando se publica una etiqueta compatible. |
| `latest` | Identifica la última imagen publicada desde la rama principal. |

La etiqueta basada en el SHA del commit permite identificar de forma inequívoca qué versión del código se está ejecutando.

También se habilita la caché de Docker Buildx mediante GitHub Actions para optimizar las construcciones posteriores.

## 6. Flujo de integración continua

El proceso completo puede resumirse de la siguiente manera:

1. Un desarrollador realiza un cambio y lo sube al repositorio.
2. GitHub Actions inicia el workflow `BETESP CI`.
3. Se ejecutan la compilación y las pruebas de los cinco microservicios.
4. Se realizan las comprobaciones de Checkstyle y Hadolint.
5. Si todas las comprobaciones son satisfactorias y el evento no es un Pull Request, se construyen las imágenes Docker.
6. Las imágenes se publican en GHCR con sus correspondientes etiquetas.

De esta forma, se automatiza la validación del código y se dispone de imágenes Docker listas para su utilización en los siguientes hitos del proyecto.
