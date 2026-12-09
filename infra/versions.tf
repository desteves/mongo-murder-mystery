terraform {
  required_version = ">= 1.7"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
    # Only for the Atlas Managed MCP configuration (modules/atlas-mcp). Pin to the first release that has
    # mongodbatlas_project_mcp_config once confirmed (`terraform init -upgrade` shows the resolved version).
    mongodbatlas = {
      source  = "mongodb/mongodbatlas"
      version = ">= 2.0"
    }
  }

  # State holds the Atlas MCP client secret, so it lives in a private, versioned, uniformly-access-controlled GCS bucket
  # (created by hand, see infra/README.md "Remote state"). Google-managed encryption at rest is on by default.
  backend "gcs" {
    bucket = "diana-438818-mmm-tfstate"
    prefix = "mongo-murder-mystery"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# Credentials come from the environment, never from files in the repo:
#   export MONGODB_ATLAS_CLIENT_ID=...  MONGODB_ATLAS_CLIENT_SECRET=...   (an Atlas service account with Project Owner)
provider "mongodbatlas" {}
