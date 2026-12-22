data "azurerm_subscription" "current" {}

data "azurerm_resource_group" "main" {
  name = var.resource_group_name
}

module "network" {
  source = "./modules/network"

  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name
  vnet_address_space  = var.vnet_address_space
}

module "database" {
  source = "./modules/database"

  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name
  subnet_id           = module.network.postgres_subnet_id

  administrator_login    = var.postgres_admin_login
  administrator_password = var.postgres_admin_password

  depends_on = [module.network]
}

module "container_apps" {
  source = "./modules/container_apps"

  location                 = var.location
  resource_group_name      = data.azurerm_resource_group.main.name
  infrastructure_subnet_id = module.network.container_apps_subnet_id
  postgres_fqdn            = module.database.private_ip
  postgres_admin_login     = var.postgres_admin_login
  postgres_admin_password  = var.postgres_admin_password
  jwt_secret               = var.jwt_secret
  football_data_api_key    = var.football_data_api_key

  apps = {
    userservice = {
      image            = "ghcr.io/oierbaigo/betesp-user-service:${var.image_tag}"
      port             = 8081
      external_enabled = false
    }
    matchservice = {
      image            = "ghcr.io/oierbaigo/betesp-match-service:${var.image_tag}"
      port             = 8082
      external_enabled = false
    }
    oddsservice = {
      image            = "ghcr.io/oierbaigo/betesp-odds-service:${var.image_tag}"
      port             = 8083
      external_enabled = false
    }
    betsservice = {
      image            = "ghcr.io/oierbaigo/betesp-bets-service:${var.image_tag}"
      port             = 8084
      external_enabled = false
    }
    settlementservice = {
      image            = "ghcr.io/oierbaigo/betesp-settlement-service:${var.image_tag}"
      port             = 8085
      external_enabled = false
    }
    gatewayservice = {
      image            = "ghcr.io/oierbaigo/betesp-gateway-service:${var.image_tag}"
      port             = 8080
      external_enabled = true
    }
    frontend = {
      image            = "ghcr.io/oierbaigo/betesp-frontend:${var.image_tag}"
      port             = 8080
      external_enabled = true
    }
  }
}
