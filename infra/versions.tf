terraform {
  required_version = ">= 1.7"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }

  # Remote state in a private, versioned, uniformly-access-controlled GCS bucket (created by hand, see infra/README.md
  # "Remote state"). Google-managed encryption at rest is on by default.
  backend "gcs" {
    bucket = "diana-438818-mmm-tfstate"
    prefix = "mongo-murder-mystery"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}
