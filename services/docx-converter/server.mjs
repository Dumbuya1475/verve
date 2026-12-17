import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import Busboy from 'busboy';

const execFile = promisify(execFileCallback);
const MAX_DOCX_BYTES = 25 * 1024 * 1024;
const MAX_COVER_PDF_BYTES = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_DOCX_BYTES + MAX_COVER_PDF_BYTES;
const MAX_CONVERSION_MS = 90_000;
const MAX_PDF_BYTES = 80 * 1024 * 1024;
const TICKET_CLOCK_SKEW_SECONDS = 15;
const usedTickets = new Map();
const subjectConversions = new Map();

export function isAllowedOrigin(origin, allowedOrigins) {
  return typeof origin === 'string' && allowedOrigins.includes(origin);
}

export function verifyTicket(ticket, secret, now = Math.floor(Date.now() / 1000)) {
  if (typeof ticket !== 'string' || ticket.length > 4096) {
    throw new Error('Invalid conversion ticket.');
  }
  const [encodedPayload, receivedSignature, extra] = ticket.split('.');
  if (!encodedPayload || !receivedSignature || extra !== undefined) {
    throw new Error('Invalid conversion ticket.');
  }

  const expectedSignature = createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  const expected = Buffer.from(expectedSignature);
  const received = Buffer.from(receivedSignature);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw new Error('Invalid conversion ticket.');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid conversion ticket.');
  }
  if (
    payload?.version !== 1 ||
    typeof payload.subject !== 'string' ||
    !/^[a-f0-9]{64}$/.test(payload.subject) ||
    typeof payload.id !== 'string' ||
    !/^[a-f0-9-]{36}$/i.test(payload.id) ||
    !Number.isSafeInteger(payload.expiresAt) ||
    payload.expiresAt < now - TICKET_CLOCK_SKEW_SECONDS ||
    payload.expiresAt > now + 180
  ) {
    throw new Error('Invalid or expired conversion ticket.');
  }
  return payload;
}

function pruneTicketState(now) {
  for (const [id, expiresAt] of usedTickets) {
    if (expiresAt < now) usedTickets.delete(id);
  }
  for (const [subject, timestamps] of subjectConversions) {
    const recent = timestamps.filter((timestamp) => now - timestamp < 60_000);
    if (recent.length === 0) subjectConversions.delete(subject);
    else subjectConversions.set(subject, recent);
  }
}

function jsonResponse(response, status, message) {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify({ error: message }));
}

function readMultipart(request, directory) {
  return new Promise((resolve, reject) => {
    let parser;
    try {
      parser = Busboy({
        headers: request.headers,
        limits: { files: 2, fields: 0, parts: 2, fileSize: MAX_DOCX_BYTES },
      });
    } catch {
      reject(new Error('Send a DOCX assignment and a cover PDF.'));
      return;
    }

    const files = new Map();
    const writes = [];
    let totalBytes = 0;
    let failure = null;
    const fail = (error) => {
      failure ??= error;
    };

    parser.on('file', (field, stream, info) => {
      const expected = field === 'document' ? 'assignment.docx' : 'cover.pdf';
      const maxSize = field === 'document' ? MAX_DOCX_BYTES : MAX_COVER_PDF_BYTES;
      if (
        (field !== 'document' && field !== 'cover') ||
        files.has(field) ||
        info.filename.toLowerCase().split('.').pop() !==
          (field === 'document' ? 'docx' : 'pdf')
      ) {
        stream.resume();
        fail(new Error('Send exactly one .docx assignment and one cover PDF.'));
        return;
      }

      const path = join(directory, expected);
      let size = 0;
      stream.on('data', (chunk) => {
        size += chunk.length;
        totalBytes += chunk.length;
        if (size > maxSize || totalBytes > MAX_REQUEST_BYTES) {
          fail(new Error('The assignment or cover file exceeds the upload limit.'));
        }
      });
      stream.on('limit', () => fail(new Error('The assignment file is too large.')));
      files.set(field, { path, size: 0 });

      const write = pipeline(stream, createWriteStream(path, { flags: 'wx', mode: 0o600 }))
        .then(() => {
          if (stream.truncated) {
            throw new Error('The assignment file is too large.');
          }
          files.set(field, { path, size });
        });
      writes.push(write);
      write.catch(fail);
    });
    parser.on('field', () => fail(new Error('Unexpected form field.')));
    parser.on('filesLimit', () => fail(new Error('Send only the assignment and cover files.')));
    parser.on('fieldsLimit', () => fail(new Error('Unexpected form field.')));
    parser.on('partsLimit', () => fail(new Error('Send only the assignment and cover files.')));
    parser.on('error', () => fail(new Error('Could not read the uploaded files.')));
    parser.on('close', async () => {
      try {
        const results = await Promise.allSettled(writes);
        const rejectedWrite = results.find(
          (result) => result.status === 'rejected',
        );
        if (rejectedWrite?.status === 'rejected') fail(rejectedWrite.reason);
        if (failure) {
          reject(failure);
          return;
        }
        if (!files.has('document') || !files.has('cover') || files.size !== 2) {
          throw new Error('Send exactly one .docx assignment and one cover PDF.');
        }
        resolve(files);
      } catch (error) {
        reject(error);
      }
    });
    request.pipe(parser);
  });
}

async function validateFileSignatures(files) {
  const document = await readFile(files.get('document').path);
  const cover = await readFile(files.get('cover').path);
  if (
    document.length < 4 ||
    document[0] !== 0x50 ||
    document[1] !== 0x4b ||
    document[2] !== 0x03 ||
    document[3] !== 0x04
  ) {
    throw new Error('The assignment is not a valid .docx file.');
  }
  if (cover.length < 5 || cover.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('The cover file is not a valid PDF.');
  }
}

async function convertAndMerge(directory) {
  const profile = join(directory, 'office-profile');
  const documentPath = join(directory, 'assignment.docx');
  const coverPath = join(directory, 'cover.pdf');
  const assignmentPdf = join(directory, 'assignment.pdf');
  const outputPath = join(directory, 'combined.pdf');
  const childEnvironment = {
    HOME: directory,
    TMPDIR: directory,
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    LANG: 'C.UTF-8',
  };

  await execFile(
    'soffice',
    [
      '--headless',
      '--nologo',
      '--nodefault',
      '--nolockcheck',
      '--norestore',
      `-env:UserInstallation=file://${profile}`,
      '--convert-to',
      'pdf:writer_pdf_Export',
      '--outdir',
      directory,
      documentPath,
    ],
    {
      timeout: MAX_CONVERSION_MS,
      killSignal: 'SIGKILL',
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      cwd: directory,
      env: childEnvironment,
    },
  );
  const converted = await stat(assignmentPdf);
  if (converted.size < 8 || converted.size > MAX_PDF_BYTES) {
    throw new Error('The converted PDF is missing or exceeds the output limit.');
  }

  await execFile(
    'pdfunite',
    [coverPath, assignmentPdf, outputPath],
    {
      timeout: 30_000,
      killSignal: 'SIGKILL',
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      cwd: directory,
      env: childEnvironment,
    },
  );
  const output = await stat(outputPath);
  if (output.size < 8 || output.size > MAX_PDF_BYTES) {
    throw new Error('The combined PDF is invalid or exceeds the output limit.');
  }
  const outputFile = await open(outputPath, 'r');
  const header = Buffer.alloc(5);
  try {
    await outputFile.read(header, 0, header.length, 0);
  } finally {
    await outputFile.close();
  }
  if (header.toString('ascii') !== '%PDF-') {
    throw new Error('The conversion did not produce a valid PDF.');
  }
  return outputPath;
}

async function handleConvert(request, response, allowedOrigins, secret) {
  const origin = request.headers.origin ?? null;
  if (!isAllowedOrigin(origin, allowedOrigins)) {
    jsonResponse(response, 403, 'This Verve origin is not allowed to use the converter.');
    request.resume();
    return;
  }

  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Vary', 'Origin');
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  response.setHeader('Access-Control-Max-Age', '300');

  const authorization = request.headers.authorization ?? '';
  const ticket = authorization.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
  if (!ticket) {
    jsonResponse(response, 401, 'A valid conversion ticket is required.');
    request.resume();
    return;
  }

  let payload;
  try {
    payload = verifyTicket(ticket, secret);
  } catch {
    jsonResponse(response, 401, 'The conversion ticket is invalid or expired.');
    request.resume();
    return;
  }

  const contentType = request.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) {
    jsonResponse(response, 415, 'Send the assignment and cover as multipart files.');
    request.resume();
    return;
  }
  const contentLength = Number(request.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES + 64 * 1024) {
    jsonResponse(response, 413, 'The uploaded files exceed the size limit.');
    request.resume();
    return;
  }

  const now = Date.now();
  pruneTicketState(now);
  if (usedTickets.has(payload.id)) {
    jsonResponse(response, 409, 'This conversion ticket has already been used.');
    request.resume();
    return;
  }
  const recent = subjectConversions.get(payload.subject) ?? [];
  if (recent.length >= 3) {
    jsonResponse(response, 429, 'Too many conversion requests. Wait a minute and try again.');
    request.resume();
    return;
  }
  usedTickets.set(payload.id, payload.expiresAt * 1000);
  subjectConversions.set(payload.subject, [...recent, now]);

  let directory;
  try {
    directory = await mkdtemp(join(tmpdir(), 'verve-convert-'));
    const files = await readMultipart(request, directory);
    await validateFileSignatures(files);
    const outputPath = await convertAndMerge(directory);
    response.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': String((await stat(outputPath)).size),
      'Content-Disposition': 'attachment; filename="combined-assignment.pdf"',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(createReadStream(outputPath), response);
  } catch (error) {
    if (error instanceof Error && /too large|size limit|upload limit/i.test(error.message)) {
      jsonResponse(response, 413, error.message);
    } else if (
      error instanceof Error &&
      /valid \\.docx|valid PDF|exactly one|Unexpected form|Could not read the uploaded files|Send a DOCX/i.test(
        error.message,
      )
    ) {
      jsonResponse(response, 400, error.message);
    } else {
      console.error('DOCX conversion failed', {
        error: error instanceof Error ? error.name : 'UnknownError',
      });
      jsonResponse(response, 422, 'Verve could not convert this Word document. Try saving it as .docx and retry.');
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function createConverterServer({
  secret,
  allowedOrigins,
  port = Number(process.env.PORT ?? 8080),
} = {}) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('DOCX_CONVERTER_SHARED_SECRET must be at least 32 characters.');
  }
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
    throw new Error('VERVE_ALLOWED_ORIGINS must list at least one exact origin.');
  }

  const server = createServer((request, response) => {
    if (request.url === '/healthz' && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      response.end('ok');
      return;
    }

    const origin = request.headers.origin ?? null;
    if (request.url === '/convert' && request.method === 'OPTIONS') {
      if (!isAllowedOrigin(origin, allowedOrigins)) {
        jsonResponse(response, 403, 'This Verve origin is not allowed to use the converter.');
        return;
      }
      response.writeHead(204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '300',
        Vary: 'Origin',
      });
      response.end();
      return;
    }

    if (request.url !== '/convert' || request.method !== 'POST') {
      jsonResponse(response, 404, 'Not found.');
      request.resume();
      return;
    }
    void handleConvert(request, response, allowedOrigins, secret);
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 180_000;
  server.keepAliveTimeout = 5_000;
  return server.listen(port, '0.0.0.0');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const server = createConverterServer({
    secret: process.env.DOCX_CONVERTER_SHARED_SECRET,
    allowedOrigins: (process.env.VERVE_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  });
  server.on('listening', () => {
    console.log(`Verve DOCX converter listening on ${server.address().port}`);
  });
}
