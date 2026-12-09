variable "project_id" {
  type    = string
  default = "diana-438818"
}

variable "region" {
  type    = string
  default = "us-central1"
}

variable "project_number" {
  type        = string
  default     = "1020079043644"
  description = "Used for the default compute service account (the Cloud Build deployer) and Cloud Run URLs."
}

variable "github_owner" {
  type    = string
  default = "desteves"
}

variable "github_repo" {
  type    = string
  default = "mongo-murder-mystery"
}

variable "domain" {
  type    = string
  default = "mongomurdermystery.com"
}

variable "notification_email" {
  type        = string
  description = "Receives alert emails."
}

variable "agent_model" {
  type        = string
  default     = "nvidia/nemotron-3-ultra-550b-a55b:free"
  description = "OPENAI_MODEL for the OpenRouter provider (ignored when GROVE_API_KEY is set)."
}

variable "grove_model" {
  type        = string
  default     = "gpt-6-luna"
  description = "GROVE_MODEL for the Grove Foundry Gateway (used when enable_grove is true)."
}

variable "enable_grove" {
  type        = bool
  default     = false
  description = "Mount the mmm-be-grove-api-key secret as GROVE_API_KEY on the backend (create its first version first)."
}

variable "mcp_mode" {
  type        = string
  default     = "self-hosted"
  description = "Which MCP server the backend uses: \"self-hosted\" (the mmm-mcp Cloud Run service) or \"atlas\" (Atlas Managed MCP). Switch to atlas only after atlas_project_id is set and applied."
  validation {
    condition     = contains(["self-hosted", "atlas"], var.mcp_mode)
    error_message = "mcp_mode must be \"self-hosted\" or \"atlas\"."
  }
}

variable "atlas_project_id" {
  type        = string
  default     = ""
  description = "Atlas project (24 hex characters) that holds the game cluster. Empty = the Atlas MCP configuration is not managed yet."
}

variable "atlas_cluster_name" {
  type        = string
  default     = "atlas"
  description = "Name of the Atlas cluster that holds mmm_AI; the backend connects to it through the managed MCP server."
}

variable "atlas_mcp_roles" {
  type        = set(string)
  default     = ["GROUP_DATA_ACCESS_READ_ONLY"]
  description = "Atlas project roles for the MCP configuration. Keep it read-only. Confirm the accepted value in the spike (docs show both GROUP_READ_ONLY and GROUP_DATA_ACCESS_READ_ONLY)."
}

variable "atlas_mcp_ip_access_list" {
  type = list(object({
    cidr_block = optional(string)
    ip_address = optional(string)
  }))
  default     = []
  description = "Optional allowed source addresses for the MCP configuration (needs a static egress IP for the backend). Empty = any address."
}
