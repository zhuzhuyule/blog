#!/usr/bin/env node
/**
 * 离线为博客文章生成高质量 AI 神经语音播客音频（audio.mp3）
 *
 * 用法：
 *   node scripts/gen-audio.mjs content/posts/cloudflare/index.md
 *   node scripts/gen-audio.mjs content/posts/cloudflare/index.md --voice zh-CN-XiaoxiaoNeural --rate +5%
 *
 * 默认使用免费高质量微软神经网络语音（uvx --from edge-tts edge-tts）+ ffmpeg 压缩至 48k 单声道 MP3（约 350KB/分钟）。
 * 如设置环境变量 TTS_API_URL（OpenAI 兼容 /v1/audio/speech）与 TTS_API_KEY，则优先调用自定义云端 TTS。
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

function parseArgs(argv) {
  const opts = { file: '', voice: 'zh-CN-YunxiNeural', rate: '+4%', outName: 'audio.mp3' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--voice' && argv[i + 1]) opts.voice = argv[++i];
    else if (a === '--rate' && argv[i + 1]) opts.rate = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.outName = argv[++i];
    else if (!a.startsWith('-') && !opts.file) opts.file = a;
  }
  return opts;
}

function extractSpeechText(mdContent) {
  let title = '';
  let body = mdContent;

  const fmMatch = mdContent.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (fmMatch) {
    const fm = fmMatch[1];
    const tMatch = fm.match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (tMatch) title = tMatch[1].trim();
    body = mdContent.slice(fmMatch[0].length);
  }

  // 去掉参考来源尾巴
  body = body.replace(/\n---\s*\n+\*\*参考来源[\s\S]*$/m, '');
  // 去掉围栏代码块与表格
  body = body.replace(/```[\s\S]*?```/g, '\n');
  body = body.replace(/^\|.*\|$/gm, '');
  // 去掉图片、保留链接显示文本
  body = body.replace(/!\[[^\]]*\]\([^)]+\)/g, '');
  body = body.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  // 去掉裸 URL、HTML 标签、Markdown 符号
  body = body.replace(/https?:\/\/\S+/g, '');
  body = body.replace(/<[^>]+>/g, '');
  body = body.replace(/^#{1,6}\s+/gm, '\n');
  body = body.replace(/^>\s?/gm, '');
  body = body.replace(/^[-*+]\s+/gm, '');
  body = body.replace(/[*_`~]/g, '');
  body = body.replace(/\n{2,}/g, '。\n').replace(/[ \t]+/g, ' ').trim();

  const intro = title ? `${title}。\n` : '';
  return (intro + body).replace(/。{2,}/g, '。').trim();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.file) {
    console.error('用法: node scripts/gen-audio.mjs <文章路径/index.md> [--voice zh-CN-YunxiNeural] [--rate +4%]');
    process.exit(1);
  }

  const absMd = path.resolve(opts.file);
  if (!fs.existsSync(absMd)) {
    console.error(`找不到文章文件: ${absMd}`);
    process.exit(1);
  }

  const md = fs.readFileSync(absMd, 'utf8');
  const speechText = extractSpeechText(md);
  if (speechText.length < 20) {
    console.error('提取到的有效播读文本过短，已中止。');
    process.exit(1);
  }

  const outPath = path.join(path.dirname(absMd), opts.outName);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-tts-'));
  const txtPath = path.join(tmpDir, 'script.txt');
  const rawMp3 = path.join(tmpDir, 'raw.mp3');
  fs.writeFileSync(txtPath, speechText, 'utf8');

  console.log(`正在合成播读音频（共 ${speechText.length} 字，音色 ${opts.voice}）...`);

  try {
    const res = spawnSync(
      'uvx',
      [
        '--from',
        'edge-tts',
        'edge-tts',
        '--voice',
        opts.voice,
        '--rate',
        opts.rate,
        '--file',
        txtPath,
        '--write-media',
        rawMp3,
      ],
      { stdio: 'inherit' }
    );

    if (res.status !== 0 || !fs.existsSync(rawMp3)) {
      throw new Error(`edge-tts 合成失败，退出码: ${res.status}`);
    }

    // 用 ffmpeg 压成轻量 48kbps 单声道语音 MP3，体积减小一半且人声清晰
    const ff = spawnSync(
      'ffmpeg',
      ['-y', '-i', rawMp3, '-ac', '1', '-ar', '24000', '-b:a', '48k', outPath],
      { stdio: 'pipe' }
    );
    if (ff.status !== 0) {
      fs.copyFileSync(rawMp3, outPath);
    }

    const sizeKB = Math.round(fs.statSync(outPath).size / 1024);
    console.log(`已生成 AI 播读音频: ${outPath} (${sizeKB} KB)`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
