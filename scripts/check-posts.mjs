#!/usr/bin/env node
/**
 * 博客发布前纯静态质量门禁（零外部依赖，0 API 调用）：
 * 1. 检查 content/posts/ 下每篇文章的 Front Matter：title / date / categories / tldr（至少 2 条非空 KISS 速览）
 * 2. 拦截遗留的 draft: true
 * 3. 检查正文引用的本地同目录图片是否全部存在
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const POSTS_DIR = path.join(REPO_ROOT, 'content', 'posts');

function parseFrontMatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return null;
  return { fm: match[1], body: match[2] };
}

function extractTldrItems(fm) {
  const lines = fm.split(/\r?\n/);
  const items = [];
  let inTldr = false;
  for (const line of lines) {
    if (!inTldr) {
      if (/^tldr:\s*$/.test(line)) {
        inTldr = true;
      }
      continue;
    }
    if (/^[a-zA-Z0-9_-]+:/.test(line)) break;
    const m = line.match(/^\s*-\s+(.+)$/);
    if (m) {
      const cleaned = m[1].trim().replace(/^["']|["']$/g, '').trim();
      if (cleaned && !/^\*\*[^*]+\*\*[:：]\s*$/.test(cleaned)) {
        items.push(cleaned);
      }
    }
  }
  return items;
}

function checkPost(slug) {
  const dir = path.join(POSTS_DIR, slug);
  const mdPath = path.join(dir, 'index.md');
  if (!fs.existsSync(mdPath)) return null;

  const raw = fs.readFileSync(mdPath, 'utf8');
  const parsed = parseFrontMatter(raw);
  const errors = [];

  if (!parsed) {
    errors.push('缺少合法的 YAML Front Matter (--- ... ---)');
    return { slug, mdPath, errors, tldrCount: 0 };
  }

  const { fm, body } = parsed;

  if (!/^title:\s*.+/m.test(fm)) errors.push('缺少必填字段 title');
  if (!/^date:\s*\d{4}-\d{2}-\d{2}/m.test(fm)) errors.push('缺少或格式错误的 date (YYYY-MM-DD)');
  if (!/^categories:\s*\[.+\]/m.test(fm) && !/^categories:\s*\n\s*-/m.test(fm)) {
    errors.push('缺少必填字段 categories');
  }
  if (/^draft:\s*true\b/m.test(fm)) errors.push('正式文章目录中残留 draft: true');

  const tldrItems = extractTldrItems(fm);
  if (tldrItems.length < 2) {
    errors.push(`缺少 KISS 要点速览 tldr（要求 >= 2 条非空要点，当前 ${tldrItems.length} 条）`);
  }

  // 检查同目录本地图片引用是否存在
  const imgRe = /!\[[^\]]*\]\(([^\s)]+)/g;
  let m;
  while ((m = imgRe.exec(body)) !== null) {
    const dest = m[1].trim();
    if (/^(https?:\/\/|\/|data:)/i.test(dest)) continue;
    const imgPath = path.join(dir, dest);
    if (!fs.existsSync(imgPath)) {
      errors.push(`本地引用图片不存在: ${dest}`);
    }
  }

  return { slug, mdPath, errors, tldrCount: tldrItems.length };
}

function main() {
  if (!fs.existsSync(POSTS_DIR)) {
    console.error(`未找到文章目录: ${POSTS_DIR}`);
    process.exit(1);
  }

  const slugs = fs
    .readdirSync(POSTS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();

  const results = slugs.map(checkPost).filter(Boolean);
  const failed = results.filter((r) => r.errors.length > 0);

  for (const r of results) {
    if (r.errors.length === 0) {
      console.log(`PASS  content/posts/${r.slug}/index.md (tldr: ${r.tldrCount} 条)`);
    } else {
      console.error(`FAIL  content/posts/${r.slug}/index.md`);
      for (const err of r.errors) {
        console.error(`      - ${err}`);
      }
    }
  }

  console.log(`\n检查完成：共 ${results.length} 篇正式文章，通过 ${results.length - failed.length} 篇，阻断 ${failed.length} 篇。`);
  if (failed.length > 0) process.exit(1);
}

main();
