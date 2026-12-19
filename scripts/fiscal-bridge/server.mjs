/**
 * Puente Fiscal Local para AUREO ERP (TFHKA / Bixolon / Emulador Fiscal VE)
 *
 * Cola secuencial FIFO sobre puerto COM para evitar colisiones y errores de
 * "puerto ocupado" o "tiempo de espera agotado" al imprimir factura fiscal
 * seguida de documento no fiscal (Delivery/Pickup) o desde múltiples cajas LAN.
 *
 * Uso:
 *   node scripts/fiscal-bridge/server.mjs
 *
 * Variables de entorno opcionales:
 *   BRIDGE_PORT=8085
 *   DEFAULT_COM_PORT=COM4
 *   DEFAULT_BAUD_RATE=9600
 *   WRITE_TIMEOUT_MS=10000
 */

import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.BRIDGE_PORT || 8085);
const DEFAULT_COM = process.env.DEFAULT_COM_PORT || 'COM4';
const DEFAULT_BAUD = Number(process.env.DEFAULT_BAUD_RATE || 9600);
const WRITE_TIMEOUT = Number(process.env.WRITE_TIMEOUT_MS || 10000);

/** Cola secuencial de trabajos por puerto COM */
const queues = new Map();

function enqueue(portKey, jobFn) {
  const prev = queues.get(portKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(jobFn);
  queues.set(portKey, next);
  return next;
}

async function writeSerialWindows(port, baudRate, base64Payload) {
  const safePort = String(port || DEFAULT_COM).replace(/[^a-zA-Z0-9_.-]/g, '');
  const baud = Number(baudRate || DEFAULT_BAUD);
  const psScript = `
    $sp = New-Object System.IO.Ports.SerialPort '${safePort}', ${baud}, 'None', 8, 'One';
    $sp.WriteTimeout = ${WRITE_TIMEOUT};
    $sp.Open();
    try {
      $bytes = [Convert]::FromBase64String('${base64Payload}');
      $sp.Write($bytes, 0, $bytes.Length);
    } finally {
      $sp.Close();
    }
  `;
  await execFileAsync('powershell', ['-NoProfile', '-Command', psScript], {
    timeout: WRITE_TIMEOUT + 5000,
  });
  return `${safePort} (${baud} bps)`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && url === '/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'aureo-fiscal-bridge',
      defaultPort: DEFAULT_COM,
      defaultBaudRate: DEFAULT_BAUD,
      activeQueues: queues.size,
    });
  }

  if (req.method === 'POST' && url === '/print-invoice') {
    try {
      const body = await readJsonBody(req);
      const port = body.port || DEFAULT_COM;
      const baudRate = body.baudRate || DEFAULT_BAUD;
      const rawBase64 = body.rawBase64;
      if (!rawBase64) {
        return sendJson(res, 400, { ok: false, error: 'rawBase64 requerido' });
      }
      const target = await enqueue(port.toUpperCase(), async () => {
        const result = await writeSerialWindows(port, baudRate, rawBase64);
        // Breve pausa de cortesía entre trabajos en el mismo puerto
        await new Promise((r) => setTimeout(r, 600));
        return result;
      });
      return sendJson(res, 200, {
        ok: true,
        target,
        documentType: body.documentType || 'FISCAL_INVOICE',
      });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err?.stderr || err?.message || 'Error escribiendo en impresora fiscal'),
      });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Ruta no encontrada' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[AUREO Fiscal Bridge] Escuchando en http://0.0.0.0:${PORT} (puerto COM por defecto: ${DEFAULT_COM} @ ${DEFAULT_BAUD} bps)`);
});
