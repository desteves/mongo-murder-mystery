terraform {
  required_providers {
    # Without this, Terraform looks for hashicorp/mongodbatlas, which does not exist.
    mongodbatlas = {
      source  = "mongodb/mongodbatlas"
      version = ">= 2.0"
    }
  }
}
