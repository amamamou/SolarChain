function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}

function statusCodeFor(result) {
  if (result.status === 'conflict') return 409;
  if (result.ok === false) return 400;
  return 200;
}

async function readJsonBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function createApiHandler(engine) {
  return async function handleApi(req, res, url) {
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (!pathname.startsWith('/api/')) return false;

    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      sendJson(res, 405, { error: 'Method not allowed.' });
      return true;
    }

    try {
      if (req.method === 'GET') {
        if (pathname === '/api/state') {
          sendJson(res, 200, engine.getState());
          return true;
        }

        if (pathname === '/api/transactions') {
          sendJson(res, 200, engine.getTransactionsPayload());
          return true;
        }

        res.setHeader('Allow', 'GET, POST');
        sendJson(res, 404, { error: 'API endpoint not found.' });
        return true;
      }

      if (pathname === '/api/simulate') {
        const result = engine.runSimulation();
        let autoExecution = null;

        if (result.ok && result.autoExecutionEligible && engine.canAutoExecute()) {
          autoExecution = await engine.executeExchanges();
        }

        sendJson(res, statusCodeFor(result), {
          ...result,
          autoExecution,
          state: engine.getState(),
        });
        return true;
      }

      if (pathname === '/api/execution-mode') {
        const body = await readJsonBody(req);
        const result = engine.setExecutionMode(body.mode ?? body.executionMode);
        sendJson(res, statusCodeFor(result), {
          ...result,
          state: engine.getState(),
        });
        return true;
      }

      if (pathname === '/api/execute-match') {
        const body = await readJsonBody(req);
        const result = await engine.executeMatch(body.matchId ?? body.id);
        sendJson(res, statusCodeFor(result), {
          ...result,
          state: engine.getState(),
        });
        return true;
      }

      if (pathname === '/api/execute') {
        const result = await engine.executeExchanges();
        sendJson(res, statusCodeFor(result), {
          ...result,
          state: engine.getState(),
        });
        return true;
      }

      res.setHeader('Allow', 'GET, POST');
      sendJson(res, 404, { error: 'API endpoint not found.' });
      return true;
    } catch (error) {
      console.error(`[api] ${req.method} ${pathname} failed:`, error);
      sendJson(res, 500, { error: 'The SolarChain server could not complete the request.' });
      return true;
    }
  };
}
