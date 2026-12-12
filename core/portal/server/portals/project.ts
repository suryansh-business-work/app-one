import { listJobs, type JobDetail } from '../jobs.ts';
import { HttpError } from '../validate.ts';
import { getPortal } from './registry.ts';
import type { PortalDef } from './types.ts';

/** A project (create run) without reading its log. Change runs are not projects and have no portals. */
export function requireProject(id: string): JobDetail {
  const project = listJobs().find((job) => job.id === id);
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

export function requirePortal(id: string): PortalDef {
  const portal = getPortal(id);
  if (!portal) throw new HttpError(404, `Unknown portal "${id}"`);
  return portal;
}
