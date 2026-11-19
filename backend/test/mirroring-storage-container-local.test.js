/**
 * v2.3.0 owner item 8: in a container, a storage location on the container's own root filesystem
 * (not a mounted volume) is flagged — archives written there are lost when the container is
 * recreated. Reproduced on the v2.3.0 images: /tmp/oaa-archives and /var/tmp/not-mounted were
 * accepted silently while /mnt/mirror-data (bind mount) and /data (named volume) are real volumes.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { containerLocalWarning } from "../src/mirroringStorage.js";

// Shape of /proc/self/mountinfo inside the compose backend container (fields: id parent maj:min root mountpoint opts ... - fstype source superopts).
const MOUNTINFO = [
  "1063 900 0:250 / / rw,relatime - overlay overlay rw,lowerdir=/x,upperdir=/y,workdir=/z",
  "1064 1063 0:251 / /proc rw,nosuid - proc proc rw",
  "1070 1063 253:0 /var/lib/containers/storage/volumes/backend-data/_data /data rw,relatime - btrfs /dev/mapper/luks-x rw",
  "1071 1063 253:0 /var/tmp/oaa-v230-storage-test/host-archives /mnt/mirror-data rw,relatime - btrfs /dev/mapper/luks-x rw",
  "1072 1063 0:252 / /dev/shm rw - tmpfs shm rw"
].join("\n");

describe("containerLocalWarning", () => {
  test("a path on the container's root overlay is flagged, with the fix", () => {
    for (const p of ["/tmp/oaa-archives", "/var/tmp/not-mounted", "/opt/archives"]) {
      const w = containerLocalWarning(p, { inContainer: true, mountinfo: MOUNTINFO });
      assert.match(w, /not on a mounted volume/);
      assert.match(w, /lost when the container is recreated/);
      assert.match(w, /-v \/data\/mirror:/);
    }
  });
  test("mounted volumes and their sub-folders are not flagged", () => {
    for (const p of ["/mnt/mirror-data", "/mnt/mirror-data/archives", "/data", "/data/oc-mirror"]) {
      assert.equal(containerLocalWarning(p, { inContainer: true, mountinfo: MOUNTINFO }), null, p);
    }
  });
  test("outside a container the root filesystem IS the host: never flagged", () => {
    assert.equal(containerLocalWarning("/tmp/oaa-archives", { inContainer: false, mountinfo: MOUNTINFO }), null);
  });
  test("a prefix that only looks like a mount point is not that mount (/mnt/mirror-database)", () => {
    assert.match(containerLocalWarning("/mnt/mirror-database", { inContainer: true, mountinfo: MOUNTINFO }), /not on a mounted volume/);
  });
});
