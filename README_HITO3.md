# Hito 3. Despliegue de infraestructura cloud con Terraform y Azure

## 1. Objetivo del hito

El objetivo de este hito es desplegar la infraestructura necesaria para ejecutar BETESP en un proveedor cloud, utilizando Terraform como herramienta de infraestructura como código (Infrastructure as Code, IaC).

Se utiliza Microsoft Azure como proveedor cloud. La infraestructura se define mediante archivos Terraform, permitiendo crear, modificar y eliminar los recursos de forma reproducible y controlada.

La arquitectura desplegada utiliza Azure Container Apps para ejecutar los cinco microservicios de BETESP y una máquina virtual Linux para alojar PostgreSQL 17. Ambos componentes se integran mediante una red virtual propia de Azure.

## 2. Arquitectura desplegada

La infraestructura se despliega en la región **Belgium Central** de Azure.

Los principales componentes son:

| Componente | Recurso de Azure | Función |
|---|---|---|
| UserService | Azure Container Apps | Gestión de usuarios y saldo virtual. |
| MatchService | Azure Container Apps | Gestión de partidos y competiciones. |
| OddsService | Azure Container Apps | Gestión de cuotas. |
| BetsService | Azure Container Apps | Gestión de predicciones. |
| SettlementService | Azure Container Apps | Liquidación de predicciones. |
| PostgreSQL | Azure Virtual Machine | Persistencia de los microservicios. |
| Red virtual | Azure Virtual Network | Comunicación privada entre los recursos. |
| Entorno de ejecución | Container Apps Environment | Entorno común para los microservicios. |

### 2.1. Azure Container Apps

Los cinco microservicios se despliegan como aplicaciones independientes en Azure Container Apps.

Se utiliza un entorno común denominado `cae-betesp-dev`, que permite agrupar los servicios y compartir la infraestructura de red.

Cada aplicación utiliza su correspondiente imagen Docker publicada en GitHub Container Registry:

| Aplicación | Imagen |
|---|---|
| `ca-userservice` | `ghcr.io/oierbaigo/betesp-user-service` |
| `ca-matchservice` | `ghcr.io/oierbaigo/betesp-match-service` |
| `ca-oddsservice` | `ghcr.io/oierbaigo/betesp-odds-service` |
| `ca-betsservice` | `ghcr.io/oierbaigo/betesp-bets-service` |
| `ca-settlementservice` | `ghcr.io/oierbaigo/betesp-settlement-service` |

Las aplicaciones utilizan los siguientes puertos internos:

| Servicio | Puerto |
|---|---:|
| UserService | 8081 |
| MatchService | 8082 |
| OddsService | 8083 |
| BetsService | 8084 |
| SettlementService | 8085 |

El ingreso de las aplicaciones se configura como interno (`external_enabled = false`), evitando que los microservicios dispongan de endpoints de entrada públicos individuales.

Las aplicaciones utilizan el modo de revisiones `Single`, de forma que la revisión más reciente sustituye a la anterior como revisión activa.

La configuración de escalado permite ajustar el número mínimo y máximo de réplicas de cada aplicación. Para las pruebas funcionales se utiliza una réplica mínima, mientras que la configuración habitual puede reducirla a cero.

### 2.2. Base de datos PostgreSQL

La persistencia se implementa mediante una máquina virtual Linux de Azure que ejecuta PostgreSQL 17.

Se utiliza una máquina virtual de tamaño `Standard_B2ats_v2` con Ubuntu Server 22.04 LTS.

La instalación y configuración inicial de PostgreSQL se automatiza mediante un archivo `cloud-init`, evitando tener que realizar manualmente la configuración del servidor después de crear la máquina virtual.

Entre las operaciones automatizadas se encuentran:

- Instalación de PostgreSQL 17 mediante el repositorio oficial PGDG.
- Configuración de PostgreSQL para aceptar conexiones desde la red de los microservicios.
- Configuración de autenticación mediante contraseñas SCRAM.
- Creación del usuario de aplicación.
- Creación de las bases de datos utilizadas por los microservicios.

Las bases de datos creadas son:

| Base de datos | Microservicio |
|---|---|
| `betesp_users` | UserService |
| `betesp_matches` | MatchService |
| `betesp_odds` | OddsService |
| `betesp_bets` | BetsService |

El servidor PostgreSQL no dispone de una dirección IP pública. Su dirección privada se utiliza en las cadenas de conexión configuradas en las aplicaciones.

### 2.3. Red virtual y segmentación

La infraestructura utiliza una Azure Virtual Network denominada `vnet-betesp`, con el espacio de direcciones:

```text
10.0.0.0/16
```

Dentro de ella se definen dos subredes:

| Subred | Rango | Función |
|---|---|---|
| `snet-betesp-container-apps` | `10.0.0.0/23` | Infraestructura de Azure Container Apps. |
| `snet-betesp-postgres` | `10.0.2.0/28` | Máquina virtual PostgreSQL. |

La subred de Container Apps incorpora la delegación requerida por Azure Container Apps (Microsoft.App/environments).

La subred de PostgreSQL se mantiene sin delegación.

Para proteger el acceso a la base de datos se utiliza un Network Security Group (NSG), denominado `nsg-betesp-postgres`.

La regla de entrada permite conexiones TCP al puerto 5432 únicamente desde el rango de la subred de Container Apps (`10.0.0.0/23`).

De esta forma, PostgreSQL puede recibir conexiones de los microservicios, pero no se expone directamente a Internet.

## 3. Infraestructura como código con Terraform

La infraestructura se define mediante Terraform utilizando el proveedor `azurerm` de HashiCorp.

Se ha organizado la configuración en módulos para separar las responsabilidades de cada parte de la infraestructura.

La estructura principal es:

```text
terraform/
├── main.tf
├── providers.tf
├── variables.tf
├── outputs.tf
├── terraform.tfvars
├── .terraform.lock.hcl
└── modules/
    ├── network/
    │   ├── main.tf
    │   ├── variables.tf
    │   └── outputs.tf
    ├── database/
    │   ├── main.tf
    │   ├── variables.tf
    │   ├── outputs.tf
    │   └── cloud-init.yaml.tftpl
    └── container_apps/
        ├── main.tf
        ├── variables.tf
        └── outputs.tf
```

### 3.1. Módulo de red

El módulo `network` se encarga de crear:

- La red virtual de BETESP.
- La subred delegada para Azure Container Apps.
- La subred destinada a PostgreSQL.
- El Network Security Group.
- La asociación del NSG con la subred de PostgreSQL.

También proporciona los identificadores de las subredes mediante outputs para que puedan ser utilizados por los demás módulos.

### 3.2. Módulo de base de datos

El módulo `database` crea la máquina virtual Linux que aloja PostgreSQL 17.

Se encarga de:

- Crear la interfaz de red de la máquina virtual.
- Asignar una dirección IP privada.
- Crear la máquina virtual.
- Configurar el disco del sistema operativo.
- Ejecutar la instalación y configuración de PostgreSQL mediante `cloud-init`.

El módulo proporciona como output la dirección IP privada del servidor, que posteriormente se utiliza para configurar las conexiones de los microservicios.

### 3.3. Módulo de Container Apps

El módulo `container_apps` crea el entorno de Azure Container Apps y las cinco aplicaciones.

Se utiliza una variable de tipo mapa (`apps`) para definir los servicios, sus imágenes y sus puertos.

Esto permite utilizar un único recurso Terraform con `for_each` para crear las cinco aplicaciones, evitando duplicar bloques de configuración.

Las aplicaciones reciben mediante variables de entorno la configuración necesaria para conectarse a PostgreSQL y utilizar los mecanismos de autenticación JWT.

Las contraseñas y secretos se gestionan como variables sensibles de Terraform y se almacenan como secretos de las aplicaciones.

### 3.4. Configuración de proveedores y variables

El archivo `providers.tf` define el proveedor AzureRM y la configuración del backend remoto de Terraform.

El archivo `variables.tf` centraliza los parámetros configurables, entre ellos:

- Región de despliegue.
- Nombre del grupo de recursos.
- Espacio de direcciones de la red virtual.
- Usuario y contraseña de PostgreSQL.
- Secreto JWT.
- Clave de acceso a football-data.org.
- Etiqueta de las imágenes Docker.
- Identificador del commit desplegado.

Los valores sensibles se proporcionan mediante variables de entorno o el archivo local `terraform.tfvars`, que no se incorpora al repositorio.

## 4. Estado remoto de Terraform

Para evitar mantener el estado de Terraform únicamente en el equipo local, se configura un backend remoto en Azure Storage.

Se utiliza:

- Grupo de recursos: `rg-betesp-tfstate`.
- Storage Account: `stbetespstate37826`.
- Contenedor Blob: `tfstate`.
- Archivo de estado: `terraform.tfstate`.

La configuración del backend es:

```hcl
backend "azurerm" {
  resource_group_name  = "rg-betesp-tfstate"
  storage_account_name = "stbetespstate37826"
  container_name       = "tfstate"
  key                  = "terraform.tfstate"

  use_azuread_auth = true
  use_cli          = true
}
```

La autenticación se realiza mediante Microsoft Entra ID y Azure CLI.

El backend remoto proporciona:

- Almacenamiento centralizado del estado.
- Cifrado de los datos almacenados.
- Bloqueo del estado durante las operaciones que lo modifican, mediante leases de Azure Blob Storage.
- Posibilidad de trabajar con el mismo estado desde distintos entornos autorizados.

El grupo de recursos que contiene el backend se mantiene separado del grupo de recursos donde se despliega la infraestructura de BETESP. De esta forma, destruir la infraestructura principal no elimina el estado remoto de Terraform.

## 5. Despliegue de la infraestructura

Para trabajar con Terraform es necesario disponer de:

- Terraform instalado.
- Azure CLI instalado.
- Una cuenta con acceso a la suscripción de Azure.
- Permisos suficientes para crear y administrar los recursos.
- Las variables sensibles necesarias para configurar la aplicación.

### 5.1. Autenticación en Azure

Se inicia sesión mediante Azure CLI:

```powershell
az login
```

Se selecciona la suscripción correspondiente:

```powershell
az account set --subscription "Azure for Students"
```

### 5.2. Inicialización de Terraform

Desde el directorio `terraform`:

```powershell
terraform init
```

Este comando inicializa Terraform, descarga el proveedor AzureRM y configura el backend remoto.

### 5.3. Validación de la configuración

Se comprueba que los archivos Terraform sean sintácticamente correctos:

```powershell
terraform fmt -recursive
terraform validate
```

### 5.4. Planificación

Antes de aplicar los cambios se genera un plan:

```powershell
terraform plan
```

Terraform compara la configuración declarada con el estado existente y los recursos de Azure, mostrando las operaciones que realizaría.

### 5.5. Aplicación

Una vez revisado el plan, se despliega la infraestructura:

```powershell
terraform apply
```

Terraform solicita confirmación antes de realizar los cambios.

### 5.6. Consulta del estado

Para consultar los recursos administrados:

```powershell
terraform state list
```

Para consultar los outputs:

```powershell
terraform output
```

## 6. Seguridad de la infraestructura

Durante el diseño se han aplicado distintas medidas de seguridad:

- Los microservicios no tienen ingreso externo habilitado individualmente.
- PostgreSQL no dispone de IP pública.
- El acceso al puerto 5432 está restringido mediante un NSG.
- Las credenciales y secretos se gestionan mediante variables sensibles.
- Los contenedores se ejecutan con usuarios no privilegiados, tal como se definió en el Hito 2.
- El estado de Terraform se almacena en un backend remoto protegido mediante autenticación de Microsoft Entra ID.
- El grupo de recursos del backend se mantiene separado de la infraestructura principal.
