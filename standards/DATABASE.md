# Database

## Database

Store server data in MongoDB. Index frequent queries and enforce uniqueness with unique indexes. Version schemas and migrations. Use atomic writes and transactions for changes that must stay consistent across documents. Define backup retention and recovery targets, and test restores. Review query plans, destructive changes, data integrity and rollback before migration.

## Schema and records

- Enforce document shape with MongoDB JSON Schema validation and matching typed Rust structs (serde and `validator`) in the server.
- Add `createdAt`, `updatedAt`, `createdBy` and `updatedBy` to every business collection. Add `tenantId` in multi-tenant products and include it in compound indexes.
- Use soft delete (`deletedAt`) where business records need recovery or auditing, and hard-delete personal data per retention and deletion rules in [Privacy Compliance](PRIVACY_COMPLIANCE.md).
- Use optimistic concurrency (a `version` field) for records that users edit concurrently.
- Encrypt highly sensitive fields (government IDs, health data, bank details) at the field level, in addition to encryption at rest.

## Migrations

Run migrations through a versioned migration tool in the deployment pipeline, never by hand in production. Make migrations idempotent and resumable. Use expand → migrate → contract for breaking changes, and build indexes without blocking writes.

## Operations

Configure connection pooling and timeouts. Use least-privilege database users per service, and no shared admin credentials. Restrict network access to the database to application hosts. Follow RPO and RTO targets in [Reliability and Incident Response](INCIDENT_RESPONSE.md).

## Replica set

Run MongoDB as a replica set in every environment. Transactions and change streams need one, so local development and CI use a single-node replica set, never a standalone server.

| Environment | Topology |
| --- | --- |
| Development and CI | Single-node replica set (for example, `mongod --replSet rs0` in Docker) |
| Staging | Three-member replica set with the same configuration as production |
| Production | At least three data-bearing members (primary + two secondaries), each in a different availability zone or data center |

- Keep an odd number of voting members, at most seven. Do not use arbiters in production: with an arbiter, `majority` writes stall when a data-bearing member is down.
- Give every member the same hardware, MongoDB version and storage engine settings. Use SSD storage and keep the working set (frequently used data plus indexes) in RAM.
- Add a hidden member for analytics, reporting and backups, so heavy reads never affect the primary or election candidates. Add a delayed hidden member (for example, one hour behind) when the project needs fast recovery from accidental deletes or bad migrations.
- Size the oplog to hold at least 72 hours of writes at peak, so a member can rejoin after maintenance without a full resync.

## Connections, reads and writes

- Connect with a replica set connection string that lists all members, for example `mongodb://db1,db2,db3/app?replicaSet=rs0&retryWrites=true&w=majority`, or an SRV record. Never connect to a single member's address. Keep the string in the secret store per [Environment](ENVIRONMENT.md).
- Use write concern `majority` for all business writes so acknowledged data survives a failover. Enable retryable writes and retryable reads.
- Read from the primary by default. Use `secondaryPreferred` with `maxStalenessSeconds` only for reads that can tolerate stale data, such as reports, search suggestions and public listings. Never read from a secondary right after a write the user expects to see.
- Use read concern `majority` for reads that drive money, permissions or inventory, and causally consistent sessions when a user must read their own writes from a secondary.
- Handle failover in code: the driver retries once, so keep operations idempotent per [API reliability](API_RELIABILITY.md) and surface a retryable error instead of a crash during the few seconds of an election.

## Scaling path

Scale in this order, measuring before each step:

1. **Optimize**: fix slow queries, add or remove indexes, project only needed fields, and cache hot reads.
2. **Scale vertically**: add RAM and faster storage when the working set no longer fits in memory.
3. **Scale reads**: route stale-tolerant reads to secondaries or a hidden analytics member. Do not add secondaries just to scale writes; every write still goes to the primary.
4. **Archive**: move cold data (old logs, events, closed orders) to archive collections or object storage with TTL indexes or scheduled jobs.
5. **Shard**: when write throughput, data size or the working set outgrows the largest practical primary, convert to a sharded cluster in which each shard is itself a three-member replica set.

## Sharding readiness

Design collections so they can be sharded later without rewriting the application:

- Choose a shard key with high cardinality and even write distribution that appears in most queries. In multi-tenant products, start compound keys with `tenantId`, for example `{ tenantId: 1, _id: 1 }`.
- Avoid shard keys that only increase (timestamps, ObjectId alone), which send every insert to one shard. Use a hashed key when there is no natural even key.
- Include the shard key in unique indexes and in the filter of frequent queries and updates, so queries go to one shard instead of all.
- Record the intended shard key for each large collection in an ADR before it grows past a few million documents.

## Replica set operations

- Enable TLS between clients and members, and use keyfile or x.509 authentication between members. Expose members only on the private network.
- Monitor replication lag, oplog window, election count, connection count and disk usage. Alert when replication lag exceeds 10 seconds or the oplog window drops below 24 hours.
- Upgrade and restart with rolling maintenance: secondaries first, then step down the primary. Never take more than one member down at a time.
- Test failover at least quarterly in staging with `rs.stepDown()` and by stopping a member, and confirm the application recovers without errors or lost writes.
- Back up from a hidden or secondary member, not the primary, and include the oplog for point-in-time recovery.

