// Cliente TCP da API nativa do PIXERA (JSON-RPC 2.0, mensagens terminadas por «0xPX»).
// Uma ligação por pedido: liga, envia as chamadas em sequência, espera cada resposta pelo id e fecha.
const net = require('node:net');

const DELIM = '0xPX';

/**
 * Executa as chamadas por ordem. Devolve um resultado por chamada ({ result } ou { error }).
 * `timeoutMs` por resposta; erros de ligação devolvem { ok: false, error }.
 */
function call(host, port, calls, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const out = [];
    let buf = '', id = 1, i = 0, timer = null, done = false;
    const sock = net.createConnection({ host, port });
    const finish = (res) => { if (done) return; done = true; clearTimeout(timer); sock.destroy(); resolve(res); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => finish({ ok: false, error: `Sem resposta do PIXERA (${calls[i]?.method ?? 'ligação'}).`, results: out }), timeoutMs); };
    const next = () => {
      if (i >= calls.length) return finish({ ok: true, results: out });
      const c = calls[i];
      sock.write(JSON.stringify({ jsonrpc: '2.0', id, method: c.method, ...(c.params ? { params: c.params } : {}) }) + DELIM);
      arm();
    };
    sock.setEncoding('utf8');
    sock.on('connect', next);
    sock.on('data', (chunk) => {
      buf += chunk;
      const parts = buf.split(DELIM);
      buf = parts.pop();
      for (const p of parts) {
        if (!p.trim()) continue;
        let msg;
        try { msg = JSON.parse(p); } catch { continue; }
        if (msg.id !== id) continue; // notificações ou respostas atrasadas
        out.push(msg.error ? { error: msg.error.message ?? String(msg.error.code ?? 'erro') } : { result: msg.result });
        id++; i++;
        next();
      }
    });
    sock.on('error', (e) => finish({ ok: false, error: `Não foi possível ligar ao PIXERA em ${host}:${port} (${e.code ?? e.message}).`, results: out }));
    sock.on('close', () => finish({ ok: i >= calls.length, error: i >= calls.length ? undefined : 'O PIXERA fechou a ligação.', results: out }));
    timer = setTimeout(() => finish({ ok: false, error: `Sem ligação ao PIXERA em ${host}:${port}.`, results: out }), timeoutMs);
  });
}

module.exports = { call };
