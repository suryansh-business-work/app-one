#!/usr/bin/env bash
# Starts the MongoDB replica set the server tests use, on localhost:27017.
set -euo pipefail
docker run -d --name mongo -p 27017:27017 --tmpfs /data/db mongo:8 --replSet rs0 --bind_ip_all >/dev/null
for _ in $(seq 1 60); do
  docker exec mongo mongosh --quiet --eval "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] }).ok }" 2>/dev/null | grep -q 1 && exit 0
  sleep 1
done
echo "MongoDB did not start" >&2
exit 1
