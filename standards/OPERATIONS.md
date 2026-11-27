# Operations

## Infrastructure

Keep server infrastructure changes reproducible through Terraform and follow existing migration/runbook conventions.

## Resource monitoring

Before coding or executing workloads, start monitoring available CPU temperature, CPU utilization, RAM and storage metrics. Safely pause work at critical thresholds and automatically resume from the last safe point once stable. Report unavailable sensors.

## Rollback Awareness

For production-impacting changes, understand the recovery and rollback path before implementation.

