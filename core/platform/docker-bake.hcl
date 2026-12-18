# Builds every organization portal image: docker buildx bake -f core/platform/docker-bake.hcl --push
# TAG is the commit (set by the workflow). Images: suryanshbusiness/dashapp-portal-<id>.
variable "TAG" { default = "latest" }
variable "REPO" { default = "suryanshbusiness/dashapp-portal" }

group "default" { targets = ["portal"] }

target "portal" {
  name     = "portal-${id}"
  matrix   = { id = ["admin", "analytics", "logs", "ai", "crm", "marketing", "website", "communications", "finance", "legal", "support", "tech", "developers", "employee", "hr", "integrations", "client", "ecomm", "uploads", "workflows", "agents", "intel", "localization", "mcp", "tests"] }
  context  = "."
  args     = { PORTAL = id }
  tags     = ["${REPO}-${id}:${TAG}"]
}
