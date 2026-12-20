const fs = require("fs");
const os = require("os");
const path = require("path");
const { invalidateCache: invalidateSmartScanCache } = require("./smartScan.cjs");

async function measureDirBytesSafe(dirPath) {
  let total = 0;
  try {
    const rootStat = await fs.promises.lstat(dirPath);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return 0;
  } catch (_) {
    return 0;
  }

  const queue = [dirPath];
  while (queue.length > 0) {
    const current = queue.shift();
    let entries = [];
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      try {
        const st = await fs.promises.lstat(full);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          queue.push(full);
        } else if (st.isFile()) {
          total += st.size;
        }
      } catch (_) {}
    }
  }
  return total;
}

async function safeCleanTempDir(targetDir = os.tmpdir()) {
  const resolvedRoot = path.resolve(targetDir);
  try {
    const rootStat = await fs.promises.lstat(resolvedRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { beforeMb: 0, afterMb: 0, freedMb: 0, deletedFiles: 0 };
    }
  } catch (_) {
    return { beforeMb: 0, afterMb: 0, freedMb: 0, deletedFiles: 0 };
  }

  const beforeBytes = await measureDirBytesSafe(resolvedRoot);
  let deletedFiles = 0;

  async function cleanRecursive(dir, isRoot) {
    let entries = [];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      try {
        const st = await fs.promises.lstat(full);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          await cleanRecursive(full, false);
          try {
            const remaining = await fs.promises.readdir(full);
            if (remaining.length === 0) {
              await fs.promises.rmdir(full);
            }
          } catch (_) {}
        } else if (st.isFile()) {
          await fs.promises.unlink(full);
          deletedFiles += 1;
        }
      } catch (_) {}
    }
    if (!isRoot) {
      try {
        const remaining = await fs.promises.readdir(dir);
        if (remaining.length === 0) {
          await fs.promises.rmdir(dir);
        }
      } catch (_) {}
    }
  }

  await cleanRecursive(resolvedRoot, true);

  const afterBytes = await measureDirBytesSafe(resolvedRoot);
  const beforeMb = Math.round(beforeBytes / (1024 * 1024));
  const afterMb = Math.round(afterBytes / (1024 * 1024));
  const freedMb = Math.max(0, beforeMb - afterMb);

  return { beforeMb, afterMb, freedMb, deletedFiles };
}

module.exports.safeCleanTempDir = safeCleanTempDir;

module.exports.smart_clean = async () => {
  const tempDir = process.env.TEMP || process.env.TMP || os.tmpdir();
  const res = await safeCleanTempDir(tempDir);

  try {
    invalidateSmartScanCache();
  } catch (_) {}

  return { beforeMb: res.beforeMb, afterMb: res.afterMb, freedMb: res.freedMb };
};
