variable "project_id" { type = string }
variable "region" {
  type    = string
  default = "us-central1"
}
variable "image" {
  description = "Full image ref, e.g. us-central1-docker.pkg.dev/PROJECT/tech-radar/service:TAG"
  type        = string
}
variable "oidc_client_id" {
  description = "Google OAuth 2.0 Web client id (APIs & Services → Credentials). Used as OIDC audience."
  type        = string
}
variable "superadmins" {
  description = "Comma-separated e-mails that administer every workspace (bootstrap)."
  type        = string
}
variable "db_tier" {
  type    = string
  default = "db-f1-micro"
}
variable "discovery_schedule" {
  type    = string
  default = "0 6 * * *" # 06:00 UTC, same as the GitHub Action
}
