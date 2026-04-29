const fs = require('fs/promises');
const path = require('path');

const MAX_FILES = 6;
const MAX_FILE_BYTES = 24_000;
const MAX_TOTAL_CHARS = 18_000;
const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'out',
  'build',
  '.next',
  '.turbo',
  'coverage',
]);

async function buildWorkspaceSnapshot({ workspaceRoot, prompt, activeFilePath }) {
  if (!workspaceRoot) {
    return null;
  }

  const files = [];
  await walkWorkspace(workspaceRoot, workspaceRoot, files);

  if (files.length === 0) {
    return null;
  }

  const scored = scoreFiles(files, prompt, activeFilePath).slice(0, MAX_FILES);
  const sections = [];
  let totalChars = 0;

  for (const entry of scored) {
    const fileContent = await safeReadFile(entry.absolutePath);
    if (!fileContent) {
      continue;
    }

    const snippet = trimContent(fileContent, MAX_FILE_BYTES);
    const section = [`File: ${entry.relativePath}`, '```', snippet, '```'].join('\n');

    if (totalChars + section.length > MAX_TOTAL_CHARS) {
      break;
    }

    totalChars += section.length;
    sections.push(section);
  }

  if (sections.length === 0) {
    return null;
  }

  return sections.join('\n\n');
}

async function walkWorkspace(rootDir, currentDir, files) {
  const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => []);

  for (const entry of entries) {
    const absolutePath = path.join(currentDir, entry.name);
    const relativePath = path.relative(rootDir, absolutePath);

    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) {
        continue;
      }

      await walkWorkspace(rootDir, absolutePath, files);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    if (isLikelyBinary(entry.name)) {
      continue;
    }

    files.push({ absolutePath, relativePath });
  }
}

function scoreFiles(files, prompt, activeFilePath) {
  const terms = extractTerms(prompt);
  const normalizedActivePath = activeFilePath ? activeFilePath.replace(/\\/g, '/') : '';

  return files
    .map((file) => {
      const haystack = `${file.relativePath} ${path.basename(file.relativePath)}`.toLowerCase();
      let score = 0;

      for (const term of terms) {
        if (haystack.includes(term)) {
          score += 5;
        }
      }

      if (normalizedActivePath && file.relativePath.replace(/\\/g, '/').includes(normalizedActivePath)) {
        score += 12;
      }

      if (/\b(component|page|screen|theme|toggle|dark|light|button|modal|chat|agent|plan)\b/i.test(haystack)) {
        score += 2;
      }

      return { ...file, score };
    })
    .sort((a, b) => b.score - a.score || a.relativePath.localeCompare(b.relativePath));
}

function extractTerms(prompt) {
  if (typeof prompt !== 'string') {
    return [];
  }

  return Array.from(
    new Set(
      prompt
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 3)
        .slice(0, 12),
    ),
  );
}

async function safeReadFile(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return content.trim().length > 0 ? content : null;
  } catch {
    return null;
  }
}

function trimContent(content, maxChars) {
  if (content.length <= maxChars) {
    return content;
  }

  return `${content.slice(0, maxChars)}\n... [truncated]`;
}

function isLikelyBinary(fileName) {
  return /\.(png|jpg|jpeg|gif|webp|ico|pdf|zip|gz|tar|woff2?|ttf|eot|mp4|mp3|mov|avi)$/i.test(fileName);
}

module.exports = {
  buildWorkspaceSnapshot,
};
