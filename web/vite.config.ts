import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { exec } from 'node:child_process'

function nodeApiPlugin() {
  const rootDir = path.resolve(process.cwd(), '..');
  const cacheDir = path.resolve(rootDir, 'cache');
  const logFile = path.resolve(cacheDir, 'terminal_log.txt');

  // Buffered logging: lines are flushed at most once per second in a single
  // async write instead of blocking module requests on appendFileSync.
  let logBuffer: string[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const flushLog = () => {
    flushTimer = null;
    if (logBuffer.length === 0) return;
    const chunk = logBuffer.join('');
    logBuffer = [];
    fs.mkdir(cacheDir, { recursive: true }, () => {
      fs.appendFile(logFile, chunk, 'utf8', () => {});
    });
  };

  const logToDisk = (msg: string) => {
    const time = new Date().toISOString().substring(11, 19);
    const line = `[${time}] ${msg}\n`;
    process.stdout.write(line);
    logBuffer.push(line);
    if (!flushTimer) flushTimer = setTimeout(flushLog, 1000);
  };

  const attachMiddlewares = (server: any) => {
    logToDisk(`SERVER STARTUP - cwd: ${process.cwd()}`);

    // 1. Cache-folder fallback for data files (streamed).
    server.middlewares.use((req: any, res: any, next: any) => {
      const url = (req.url || '').split('?')[0];
      const filename = decodeURIComponent(url.split('/').pop() || '');

      const isDataFile = filename.endsWith('.json') || filename.endsWith('.md');
      if (!isDataFile) return next();

      const targetPath = path.resolve(cacheDir, filename);
      if (path.dirname(targetPath) !== cacheDir) return next();

      fs.stat(targetPath, (err, stat) => {
        if (err || !stat.isFile()) return next();
        logToDisk(`HIT: ${filename} from cache (${stat.size} bytes)`);
        res.setHeader('Content-Type', filename.endsWith('.json') ? 'application/json' : 'text/markdown; charset=utf-8');
        res.setHeader('Content-Length', stat.size);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        fs.createReadStream(targetPath).pipe(res);
      });
    });

    // 2. Raw file read: GET /api/fs/raw?path=...
    server.middlewares.use('/api/fs/raw', (req: any, res: any) => {
      try {
        const query = req.url?.includes('?') ? req.url.split('?')[1] : '';
        const rawParam = new URLSearchParams(query).get('path');
        if (!rawParam) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          return res.end('{"error":"missing path"}');
        }
        const targetPath = path.isAbsolute(rawParam) ? rawParam : path.resolve(rootDir, rawParam);

        fs.stat(targetPath, (err, stat) => {
          if (err || !stat.isFile()) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            return res.end('null');
          }
          logToDisk(`RAW: ${rawParam} (${stat.size} bytes)`);
          res.setHeader('Content-Type', targetPath.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8');
          res.setHeader('Content-Length', stat.size);
          res.setHeader('Cache-Control', 'no-store');
          fs.createReadStream(targetPath).pipe(res);
        });
      } catch (e: any) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: e.message }));
      }
    });

    // 3. API middleware (async I/O + Buffer concatenation to preserve multi-byte UTF-8 across TCP chunks)
    server.middlewares.use('/api', (req: any, res: any, next: any) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      req.on('end', async () => {
        try {
          const bodyStr = chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : '';
          const data = bodyStr ? JSON.parse(bodyStr) : {};
          res.setHeader('Content-Type', 'application/json');

          const url = (req.url || '').split('?')[0];
          logToDisk(`API ${req.method} ${url}`);

          const resolvePath = (p: string) => (path.isAbsolute(p) ? p : path.resolve(rootDir, p));

          if (url.includes('/fs/read')) {
            const targetPath = resolvePath(data.path);
            try {
              const content = await fsp.readFile(targetPath, 'utf-8');
              return res.end(JSON.stringify({ content }));
            } catch {
              return res.end(JSON.stringify({ error: 'File not found', content: null }));
            }
          }

          if (url.includes('/fs/write')) {
            const targetPath = resolvePath(data.path);
            await fsp.mkdir(path.dirname(targetPath), { recursive: true });
            // Atomic write via temp file prevents truncating user-data.json on interruption
            const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
            await fsp.writeFile(tmpPath, data.content, 'utf-8');
            await fsp.rename(tmpPath, targetPath);
            return res.end(JSON.stringify({ success: true }));
          }

          if (url.includes('/fs/exists')) {
            const targetPath = resolvePath(data.path);
            return res.end(JSON.stringify({ exists: fs.existsSync(targetPath) }));
          }

          if (url.includes('/fs/delete')) {
            const targetPath = resolvePath(data.path);
            try {
              await fsp.unlink(targetPath);
            } catch {}
            return res.end(JSON.stringify({ success: true }));
          }

          if (url.includes('/fs/copy')) {
            const srcPath = resolvePath(data.src);
            const dstPath = resolvePath(data.dst);
            try {
              await fsp.access(srcPath);
              await fsp.mkdir(path.dirname(dstPath), { recursive: true });
              await fsp.copyFile(srcPath, dstPath);
            } catch {}
            return res.end(JSON.stringify({ success: true }));
          }

          if (url.includes('/fs/readdir')) {
            const targetPath = resolvePath(data.path);
            try {
              const files = await fsp.readdir(targetPath);
              return res.end(JSON.stringify({ files }));
            } catch {
              return res.end(JSON.stringify({ files: [] }));
            }
          }

          if (url.includes('/upload')) {
            try {
              const filename = path.basename(data.filename || 'uploaded-file');
              const uploadDir = path.resolve(cacheDir, 'uploads');
              await fsp.mkdir(uploadDir, { recursive: true });

              const targetPath = path.join(uploadDir, filename);
              const base64Data = String(data.content || '').split(';base64,').pop() || '';
              await fsp.writeFile(targetPath, Buffer.from(base64Data, 'base64'));

              return res.end(JSON.stringify({ success: true, path: `cache/uploads/${filename}` }));
            } catch (e: any) {
              console.error(`[API] Upload error: ${e.message}`);
              return res.end(JSON.stringify({ success: false, error: e.message }));
            }
          }

          if (url.includes('/dialog')) {
            try {
              await fsp.mkdir(cacheDir, { recursive: true });
              const tempPs1 = path.resolve(cacheDir, 'temp-dialog.ps1');
              const psCmd =
                'Add-Type -AssemblyName PresentationFramework; $d = New-Object Microsoft.Win32.OpenFileDialog; $d.Multiselect = $true; if($d.ShowDialog()) { $d.FileNames -join "|" }';
              await fsp.writeFile(tempPs1, psCmd, 'utf-8');

              exec(`powershell -STA -NoProfile -ExecutionPolicy Bypass -File "${tempPs1}"`, (error, stdout, stderr) => {
                if (error || stderr) {
                  console.error(`[API] PowerShell Error: ${error?.message || stderr}`);
                }
                fsp.unlink(tempPs1).catch(() => {});
                const paths = (stdout || '').trim().split('|').filter(Boolean);
                res.end(JSON.stringify({ paths }));
              });
              return;
            } catch (e: any) {
              console.error(`[API] Dialog catch: ${e.message}`);
              return res.end(JSON.stringify({ paths: [] }));
            }
          }

          if (url.includes('/exec')) {
            const binPath = path.resolve(rootDir, 'node_modules', '.bin');
            const envPath = `${binPath}${path.delimiter}${process.env.PATH || ''}`;

            exec(
              data.cmd,
              { cwd: rootDir, env: { ...process.env, PATH: envPath }, maxBuffer: 32 * 1024 * 1024 },
              (error: any, stdout: any, stderr: any) => {
                res.end(
                  JSON.stringify({
                    error: error ? error.message : null,
                    stdout,
                    stderr,
                  }),
                );
              },
            );
            return;
          }

          next();
        } catch (err: any) {
          console.error(`[API] Parse error: ${err.message}`);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: err.message }));
        }
      });
    });
  };

  return {
    name: 'node-api',
    configureServer: attachMiddlewares,
    configurePreviewServer: attachMiddlewares,
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), nodeApiPlugin()],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('recharts') || id.includes('d3-')) return 'charts';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'react';
          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'recharts', 'lucide-react'],
  },
})
