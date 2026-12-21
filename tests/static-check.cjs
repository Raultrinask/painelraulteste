const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");

function walkFiles(dir, predicate, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "dist-electron") continue;
      walkFiles(full, predicate, acc);
    } else if (predicate(full, entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

const errors = [];

// 1. Verificar sintaxe Node/CJS em src/electron/**/*.cjs e backend/src/**/*.js
const nodeFiles = [
  path.join(rootDir, "vite.config.mjs"),
  ...walkFiles(path.join(rootDir, "src", "electron"), (_p, n) => n.endsWith(".cjs")),
  ...walkFiles(path.join(rootDir, "backend", "src"), (_p, n) => n.endsWith(".js")),
];

for (const file of nodeFiles) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe", windowsHide: true });
  } catch (err) {
    errors.push(`Erro de sintaxe em ${path.relative(rootDir, file)}: ${err.stderr?.toString() || err.message}`);
  }
}

// 2. Garantir ausência de framer-motion e backdrop-blur no código-fonte React
const frontendFiles = walkFiles(path.join(rootDir, "src"), (_p, n) => /\.(js|jsx)$/.test(n));
for (const file of frontendFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, "utf8");
  if (/from\s+["']framer-motion["']/.test(content)) {
    errors.push(`Importação proibida de framer-motion em ${rel}`);
  }
  if (!rel.endsWith("TabLoading.jsx") && /\bbackdrop-blur/.test(content)) {
    errors.push(`Uso de backdrop-blur encontrado em ${rel}`);
  }
}

// 3. Garantir BOM UTF-8 em todos os scripts PowerShell
const psFiles = walkFiles(path.join(rootDir, "resources", "scripts"), (_p, n) => n.endsWith(".ps1"));
for (const file of psFiles) {
  const buf = fs.readFileSync(file);
  if (!(buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)) {
    errors.push(`BOM UTF-8 ausente em ${path.relative(rootDir, file)}`);
  }
}

if (errors.length > 0) {
  console.error("Static check falhou:\n" + errors.map((e) => ` - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`Static check OK: ${nodeFiles.length} arquivos Node/CJS, ${frontendFiles.length} arquivos React/JS e ${psFiles.length} scripts PowerShell verificados.`);
