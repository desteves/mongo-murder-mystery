# Atlas Managed MCP server (https://mcp.mongodb.com): the configuration that lets the backend call it, and where its
# credentials land. Replaces the self-hosted `mmm-mcp` Cloud Run service (see docs/RUNBOOK.md, "Atlas Managed MCP").
#
# Atlas creates an ingress service account (client_id) for the configuration. The backend exchanges client_id + secret for a
# one-hour OAuth token (client credentials) and sends it to the managed server. The secret is returned by Atlas only once, so
# it is written to Secret Manager from here; that means it also sits in Terraform state: use a restricted, encrypted
# state backend (see versions.tf) before applying.

variable "project_id" { type = string } # GCP project (Secret Manager)
variable "atlas_project_id" { type = string }
variable "backend_sa_email" { type = string }
variable "mcp_config_name" {
  type    = string
  default = "mmm-agent"
}
variable "roles" {
  type        = set(string)
  description = "Atlas project roles for the configuration. Keep it read-only: a read-only role hides every write tool."
}
variable "secret_expires_after_hours" {
  type        = number
  default     = 2160 # 90 days; rotate by adding a second secret resource, switching the Secret Manager version, then removing the first
  description = "Lifetime of the client secret. It cannot be changed after creation."
}
variable "ip_access_list" {
  type = list(object({
    cidr_block = optional(string)
    ip_address = optional(string)
  }))
  default     = []
  description = "Source addresses Atlas accepts for this configuration. Empty = any address (OAuth and the read-only role are then the controls)."
}

resource "mongodbatlas_project_mcp_config" "this" {
  project_id      = var.atlas_project_id
  mcp_config_name = var.mcp_config_name
  roles           = var.roles

  ip_access_list = [for entry in var.ip_access_list : { for k, v in entry : k => v if v != null }]
}

resource "mongodbatlas_project_mcp_config_secret" "current" {
  project_id                 = var.atlas_project_id
  mcp_config_id              = mongodbatlas_project_mcp_config.this.mcp_config_id
  secret_expires_after_hours = var.secret_expires_after_hours
}

# ------------------------------------------------------------------ Secret Manager
resource "google_secret_manager_secret" "client_id" {
  project   = var.project_id
  secret_id = "mmm-be-atlas-mcp-client-id"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "client_secret" {
  project   = var.project_id
  secret_id = "mmm-be-atlas-mcp-client-secret"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "client_id" {
  secret      = google_secret_manager_secret.client_id.id
  secret_data = mongodbatlas_project_mcp_config.this.client_id
}

resource "google_secret_manager_secret_version" "client_secret" {
  secret      = google_secret_manager_secret.client_secret.id
  secret_data = mongodbatlas_project_mcp_config_secret.current.secret
}

resource "google_secret_manager_secret_iam_member" "backend" {
  for_each = {
    client_id     = google_secret_manager_secret.client_id.secret_id
    client_secret = google_secret_manager_secret.client_secret.secret_id
  }
  project   = var.project_id
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${var.backend_sa_email}"
}

output "mcp_config_id" { value = mongodbatlas_project_mcp_config.this.mcp_config_id }
output "client_id" { value = mongodbatlas_project_mcp_config.this.client_id }
output "egress_client_id" {
  value       = mongodbatlas_project_mcp_config.this.egress_client_id
  description = "The identity Atlas audit-log entries for MCP tool calls reference."
}
output "secret_names" {
  value = {
    ATLAS_MCP_CLIENT_ID     = google_secret_manager_secret.client_id.secret_id
    ATLAS_MCP_CLIENT_SECRET = google_secret_manager_secret.client_secret.secret_id
  }
}
