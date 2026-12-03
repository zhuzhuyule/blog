// POST /api/tts  { "text": "...", "voice": "..." }
// 博客文章在线神经 TTS 兜底接口：
// 通过 Cloudflare Pages 环境变量配置上游 OpenAI-compatible TTS（TTS_API_URL / TTS_API_KEY / TTS_MODEL / TTS_VOICE）
// 前端零密钥泄露；未配置时返回明确 503 JSON，绝不回退机械浏览器语音。

const MAX_TEXT_CHARS = 500;

function jsonResp(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  // 同源保护：防止被第三方站点盗刷额度
  const origin = request.headers.get('Origin') || '';
  const reqUrl = new URL(request.url);
  if (origin && origin !== reqUrl.origin && !origin.startsWith('http://127.0.0.1') && !origin.startsWith('http://localhost')) {
    return jsonResp({ error: 'forbidden_origin', message: '不允许跨站调用 TTS 接口' }, 403);
  }

  const upstreamUrl = (env.TTS_API_URL || '').trim();
  if (!upstreamUrl) {
    return jsonResp(
      {
        error: 'tts_not_configured',
        message: '在线神经 TTS 暂未配置，可先收听已预生成 AI 音频的文章',
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResp({ error: 'invalid_json', message: '请求体格式无效' }, 400);
  }

  const text = String((body && body.text) || '').replace(/\s+/g, ' ').trim();
  if (!text) {
    return jsonResp({ error: 'empty_text', message: '播读文本为空' }, 400);
  }
  if (text.length > MAX_TEXT_CHARS) {
    return jsonResp({ error: 'text_too_long', message: '单段文本超出长度限制' }, 400);
  }

  const payload = {
    model: (env.TTS_MODEL || 'tts-1').trim(),
    voice: ((body && body.voice) || env.TTS_VOICE || 'zh-CN-YunxiNeural').trim(),
    input: text,
    response_format: 'mp3',
  };

  const headers = {
    'Content-Type': 'application/json',
  };
  if (env.TTS_API_KEY) {
    headers['Authorization'] = 'Bearer ' + String(env.TTS_API_KEY).trim();
  }

  try {
    const upstreamResp = await fetch(upstreamUrl, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload),
    });

    if (!upstreamResp.ok) {
      return jsonResp(
        { error: 'upstream_failed', message: '在线 TTS 合成失败（HTTP ' + upstreamResp.status + '）' },
        502
      );
    }

    const audioBuf = await upstreamResp.arrayBuffer();
    const contentType = upstreamResp.headers.get('Content-Type') || 'audio/mpeg';

    return new Response(audioBuf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch (_) {
    return jsonResp({ error: 'upstream_error', message: '连接在线 TTS 服务超时' }, 504);
  }
}
