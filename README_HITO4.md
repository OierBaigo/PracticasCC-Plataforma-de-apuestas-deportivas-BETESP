# Hito 4. Integración y despliegue continuo (CI/CD) con GitHub Actions y Azure

## 1. Objetivo

El objetivo de este hito es automatizar el proceso de integración, validación y despliegue de los cinco microservicios de BETESP en Azure mediante GitHub Actions.

Se implementa un pipeline CI/CD que permite comprobar la calidad del código, construir y publicar las imágenes Docker y desplegar automáticamente las nuevas versiones de los servicios en Azure Container Apps.

Además, se incorpora un mecanismo de detección de cambios no autorizados en la infraestructura (*drift detection*) y un procedimiento controlado para destruir los recursos desplegados.

## 2. Arquitectura del pipeline

La solución se divide en dos workflows:

- **CI (Continuous Integration):** comprueba el código, ejecuta las pruebas y construye y publica las imágenes Docker.
- **CD (Continuous Deployment):** se ejecuta cuando finaliza correctamente el pipeline CI en la rama `main`. Comprueba el estado de la infraestructura y despliega la nueva versión de la aplicación.

El flujo general es:

1. Se realiza un `push` a la rama `main`.
2. GitHub Actions ejecuta el workflow de CI.
3. Se ejecutan las pruebas y comprobaciones de calidad.
4. Se construyen y publican las imágenes Docker en GitHub Container Registry (GHCR).
5. Si CI termina correctamente, se inicia el workflow de CD.
6. CD comprueba que la infraestructura no presenta modificaciones manuales inesperadas.
7. Si la comprobación es satisfactoria, Terraform actualiza la infraestructura y despliega las nuevas imágenes en Azure Container Apps.

## 3. Despliegue continuo (CD)

El workflow de despliegue se encuentra en:

`.github/workflows/cd.yml`

Se ejecuta automáticamente cuando finaliza correctamente el workflow `BETESP CI`, siempre que este se haya ejecutado por un `push` a la rama `main`.

El workflow utiliza Terraform para gestionar la infraestructura de Azure y actualizar las aplicaciones desplegadas.

### 3.1. Autenticación con Azure mediante OIDC

La autenticación entre GitHub Actions y Azure se realiza mediante OpenID Connect (OIDC).

Para ello se ha configurado una identidad administrada asignada por el usuario (*User Assigned Managed Identity*) en Azure:

- Identidad: `id-github-actions-betesp`.
- Credenciales federadas para GitHub Actions.
- Emisor: `https://token.actions.githubusercontent.com`.
- Audiencia: `api://AzureADTokenExchange`.
- Rama autorizada: `main`.

Este mecanismo permite que GitHub Actions obtenga credenciales temporales para acceder a Azure sin almacenar contraseñas ni credenciales permanentes de una aplicación en GitHub.

La identidad dispone de los permisos necesarios:
- `Contributor` sobre el grupo de recursos `rg-betesp-infra`.
- `Storage Blob Data Contributor` sobre la cuenta de almacenamiento utilizada por el backend remoto de Terraform.

Los identificadores y secretos necesarios para la autenticación y configuración se almacenan en las variables y secretos del repositorio de GitHub.

### 3.2. Inicialización de Terraform

Una vez autenticado en Azure, el workflow inicializa Terraform utilizando el backend remoto configurado en el Hito 3.

El estado se almacena en Azure Blob Storage, lo que permite compartir el estado entre ejecuciones y mantener el bloqueo durante las operaciones para evitar modificaciones simultáneas.

A continuación, se ejecutan las comprobaciones de formato y validación de Terraform.

### 3.3. Detección de cambios no autorizados (Drift Detection)

Antes de desplegar una nueva versión, el pipeline comprueba que la infraestructura existente en Azure coincide con la configuración esperada.

Para ello se compara el estado real de Azure con la configuración Terraform correspondiente al último despliegue registrado.

El workflow recupera el commit y la etiqueta de imagen del despliegue anterior, y utiliza esa versión del código para realizar el análisis de cambios.

Se ejecuta un `terraform plan` con detección detallada de cambios.

Si se detectan modificaciones manuales inesperadas en Azure, el pipeline se detiene y no continúa con el despliegue.

Este mecanismo evita que cambios realizados fuera de Terraform pasen inadvertidos y permite mantener la infraestructura bajo control.

### 3.4. Despliegue de nuevas versiones

Si la auditoría de infraestructura termina correctamente, se ejecuta:

`terraform apply -auto-approve`

Terraform actualiza los recursos necesarios y despliega las nuevas versiones de los cinco microservicios en Azure Container Apps.

Para identificar las imágenes se utiliza la etiqueta inmutable asociada al commit que ha superado el pipeline CI.

También se registra el identificador del commit desplegado y la etiqueta de imagen utilizada. Esta información permite identificar qué versión de la aplicación está ejecutándose en Azure.

## 4. Destrucción controlada de la infraestructura

Se incorpora un procedimiento manual para destruir los recursos de Azure mediante el propio workflow de CD.

La destrucción no se ejecuta automáticamente después de un despliegue. Requiere iniciar manualmente el workflow mediante `workflow_dispatch`.

### 4.1. Generación del plan de destrucción

Después de completar correctamente un despliegue, Terraform genera un plan de destrucción:

`terraform plan -destroy -input=false -out=destroy.tfplan`

A continuación, se genera una representación legible del plan y ambos archivos se guardan como un artefacto de GitHub Actions llamado `betesp-destroy-plan`.

El artefacto tiene una retención de 30 días.

### 4.2. Ejecución de la destrucción

Cuando se desea eliminar la infraestructura, se inicia manualmente el workflow de CD y se proporciona el identificador de la ejecución que contiene el plan de destrucción.

El workflow descarga el artefacto correspondiente y ejecuta el plan previamente generado:

`terraform apply -input=false -auto-approve destroy.tfplan`

De esta forma, se utiliza un plan de destrucción concreto y previamente generado, en lugar de calcular automáticamente una nueva operación destructiva en el momento de ejecutarla.

El grupo de recursos principal y los recursos que contienen el estado remoto de Terraform se mantienen fuera del alcance de la destrucción, ya que el grupo de recursos principal se consulta mediante un data source y el backend se encuentra separado.

## 5. Seguridad

Se han aplicado las siguientes medidas de seguridad:

- Autenticación entre GitHub y Azure mediante OIDC.
- Uso de una identidad administrada con permisos limitados a los recursos necesarios.
- Almacenamiento de credenciales y secretos en GitHub Secrets.
- Uso de etiquetas inmutables para identificar las imágenes desplegadas.
- Almacenamiento remoto del estado de Terraform en Azure Blob Storage.
- Bloqueo del estado durante las operaciones de Terraform.
- Detección de modificaciones manuales de la infraestructura.
- Separación entre la infraestructura principal y los recursos que almacenan el estado remoto.
- Destrucción de recursos mediante un workflow manual y un plan previamente generado.
