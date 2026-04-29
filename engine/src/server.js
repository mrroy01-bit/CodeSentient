const http = require('http');
const { handleAgentAction, handleAsk } = require('./routes/ai.route');

const PORT = Number(process.env.CODESENTIENT_ENGINE_PORT || 3000);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && req.url === '/ask') {
    try {
      const body = await readJsonBody(req);
      await handleAsk({ body }, createResponseAdapter(res));
    } catch (err) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Unexpected engine error.';
      sendJson(res, status, { error: message });
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/agent/action') {
    try {
      const body = await readJsonBody(req);
      await handleAgentAction({ body }, createResponseAdapter(res));
    } catch (err) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Unexpected engine error.';
      sendJson(res, status, { error: message });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found.' });
});

server.listen(PORT, () => {
  console.log(`CodeSentient engine listening on http://localhost:${PORT}`);
});

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function createResponseAdapter(res) {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      sendJson(res, this.statusCode, payload);
      return this;
    },
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.destroy();
        return;
      }

      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }

      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw.trim().length > 0 ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });

    req.on('error', reject);
  });
}
