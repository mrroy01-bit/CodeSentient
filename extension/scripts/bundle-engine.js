const fs = require('fs');
const path = require('path');

const extensionRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(extensionRoot, '..');
const engineSourceDir = path.join(repoRoot, 'engine', 'src');
const bundledEngineDir = path.join(extensionRoot, 'out', 'bundled-engine', 'src');

fs.rmSync(bundledEngineDir, { recursive: true, force: true });
copyDirectory(engineSourceDir, bundledEngineDir);

function copyDirectory(sourceDir, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });

  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);

    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath);
      continue;
    }

    fs.copyFileSync(sourcePath, targetPath);
  }
}
