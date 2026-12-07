# Google Cloud deployment for the hosted tech-radar.
#
#   Artifact Registry  ← image (built from service/deploy/gcp/Dockerfile)
#   Cloud Run service  → python -m service.api        (public URL, app-level auth)
#   Cloud Run job      → python -m service.discover   (Cloud Scheduler, daily)
#   Cloud SQL Postgres ← both, over the Cloud SQL connector socket
#   Secret Manager     → DATABASE_URL
#
#   terraform init && terraform apply -var project_id=... -var image=... \
#     -var oidc_client_id=... -var superadmins=you@example.com
#
# Not yet validated against a live project — run `terraform plan` first.

terraform {
  required_version = ">= 1.5"
  required_providers {
    google = { source = "hashicorp/google", version = ">= 5.30" }
    random = { source = "hashicorp/random", version = ">= 3.5" }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  services = ["run.googleapis.com", "sqladmin.googleapis.com", "secretmanager.googleapis.com",
  "artifactregistry.googleapis.com", "cloudscheduler.googleapis.com"]
}

resource "google_project_service" "apis" {
  for_each           = toset(local.services)
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "repo" {
  repository_id = "tech-radar"
  format        = "DOCKER"
  location      = var.region
  depends_on    = [google_project_service.apis]
}

# --- database ------------------------------------------------------------------
resource "google_sql_database_instance" "db" {
  name                = "tech-radar"
  database_version    = "POSTGRES_16"
  region              = var.region
  deletion_protection = true
  settings {
    tier = var.db_tier
    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }
    ip_configuration { ipv4_enabled = true } # reached only via the Cloud SQL connector (IAM-authorised)
  }
  depends_on = [google_project_service.apis]
}

resource "google_sql_database" "radar" {
  name     = "radar"
  instance = google_sql_database_instance.db.name
}

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "google_sql_user" "app" {
  name     = "radar"
  instance = google_sql_database_instance.db.name
  password = random_password.db.result
}

resource "google_secret_manager_secret" "database_url" {
  secret_id = "tech-radar-database-url"
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "database_url" {
  secret      = google_secret_manager_secret.database_url.id
  secret_data = "postgresql+psycopg://radar:${random_password.db.result}@/radar?host=/cloudsql/${google_sql_database_instance.db.connection_name}"
}

# --- identity for the workloads --------------------------------------------------
resource "google_service_account" "app" {
  account_id   = "tech-radar"
  display_name = "tech-radar service + discovery job"
}

resource "google_project_iam_member" "sql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.app.email}"
}

resource "google_secret_manager_secret_iam_member" "app_reads_db_url" {
  secret_id = google_secret_manager_secret.database_url.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.app.email}"
}

locals {
  common_env = {
    IDENTITY_PROVIDER = "oidc"
    OIDC_AUDIENCE     = var.oidc_client_id
    SUPERADMINS       = var.superadmins
    DEFAULT_WORKSPACE = "default"
  }
}

# --- web service ------------------------------------------------------------------
resource "google_cloud_run_v2_service" "app" {
  name     = "tech-radar"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    service_account = google_service_account.app.email
    scaling {
      min_instance_count = 0
      max_instance_count = 3
    }
    volumes {
      name = "cloudsql"
      cloud_sql_instance { instances = [google_sql_database_instance.db.connection_name] }
    }
    containers {
      image = var.image
      dynamic "env" {
        for_each = local.common_env
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.database_url.secret_id
            version = "latest"
          }
        }
      }
      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }
    }
  }
  depends_on = [google_secret_manager_secret_iam_member.app_reads_db_url, google_project_iam_member.sql_client]
}

# Authentication + RBAC happen in the app (OIDC + per-workspace roles), so the
# Cloud Run endpoint itself is public. Swap this for IAP if you want a
# Google-account wall in front of everything.
resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.app.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# --- scheduled discovery -----------------------------------------------------------
resource "google_cloud_run_v2_job" "discover" {
  name     = "tech-radar-discover"
  location = var.region
  template {
    template {
      service_account = google_service_account.app.email
      max_retries     = 1
      timeout         = "1800s"
      volumes {
        name = "cloudsql"
        cloud_sql_instance { instances = [google_sql_database_instance.db.connection_name] }
      }
      containers {
        image   = var.image
        command = ["python", "-m", "service.discover"]
        args    = ["--workspace", "default"]
        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.database_url.secret_id
              version = "latest"
            }
          }
        }
        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }
  depends_on = [google_secret_manager_secret_iam_member.app_reads_db_url, google_project_iam_member.sql_client]
}

resource "google_service_account" "scheduler" {
  account_id   = "tech-radar-scheduler"
  display_name = "Runs the tech-radar discovery job"
}

resource "google_cloud_run_v2_job_iam_member" "scheduler_runs_job" {
  name     = google_cloud_run_v2_job.discover.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.scheduler.email}"
}

resource "google_cloud_scheduler_job" "discover" {
  name      = "tech-radar-discover"
  region    = var.region
  schedule  = var.discovery_schedule
  time_zone = "Etc/UTC"
  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/projects/${var.project_id}/locations/${var.region}/jobs/${google_cloud_run_v2_job.discover.name}:run"
    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }
  depends_on = [google_cloud_run_v2_job_iam_member.scheduler_runs_job]
}

output "url" {
  value = google_cloud_run_v2_service.app.uri
}
output "connection_name" {
  value = google_sql_database_instance.db.connection_name
}
output "db_password" {
  value     = random_password.db.result
  sensitive = true
}
output "image_repo" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}"
}
