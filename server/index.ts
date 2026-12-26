import 'express-async-errors';
import 'dotenv/config';
import { describeStation } from './station/config';

// Prevent EPIPE / WebSocket errors from crashing the process
process.on('uncaughtException', (err: any) => {
  if (err?.code === 'EPIPE' || err?.message?.includes('EPIPE') || err?.type === 'error') {
    console.error('[server] Non-fatal uncaught exception:', err.message ?? err);
    return;
  }
  console.error('[server] Fatal uncaught exception — exiting:', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason: any) => {
  console.error('[server] Unhandled promise rejection:', reason?.message ?? reason);
});
import express, { type Request, Response, NextFunction } from "express";
// @ts-ignore - No type definitions available
import cors from 'cors';
import helmet from 'helmet';
import pino from 'pino';
import multer from 'multer';
import path from 'path';
import fs from 'fs/promises';
import cookieParser from 'cookie-parser';
import { uploadViaSftp, rescanLibrary, ensurePlaylist, addMediaToPlaylist, createSchedule, getNowPlaying } from './azuracastHelpers';
// @ts-ignore - No type definitions available
import fetch from 'node-fetch';
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { schedulerAlive, startScheduler } from "./cron/scheduler";
import { createReadiness } from "./readiness";
import { pool } from "./db";
import { streamProxyHandler } from "./streamProxy";
import { validateAdminCredentials } from "./adminAuth";
import { publicFilesDir, uploadsDir, usesExternalFiles, storageProblem } from "./filePaths";
import { requireRole } from "./roleAuth";

const logger = pino();

const app = express();

// Behind a reverse proxy, req.ip is the proxy unless told how many hops to trust. Sign-in limits depend on it.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

// Security and CORS middleware
app.use(helmet({
  contentSecurityPolicy: false, // Disable for dev - enable in production
}));
app.use(cors());

// Long articles with inline images exceed the default 100kb limit
app.use('/api/editorial', express.json({ limit: '10mb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      // Account responses carry one-time setup links and email addresses; keep them out of logs
      if (capturedJsonResponse && !path.startsWith("/api/staff")) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
      logger.info({ method: req.method, path, statusCode: res.statusCode, duration }, 'API Request');
    }
  });

  next();
});

// Global error handler
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  logger.error({ err, req: { method: req.method, url: req.url } }, 'Server Error');
  
  if (res.headersSent) {
    return next(err);
  }
  
  res.status(500).json({ 
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong'
  });
});

// Serve editorial uploaded media
app.use('/uploads', express.static(uploadsDir));

// Serve audio files statically from attached_assets directory (before routes)
app.use('/attached_assets', express.static('attached_assets', {
  setHeaders: (res, path) => {
    if (path.endsWith('.mp3')) {
      res.setHeader('Content-Type', 'audio/mpeg');
    }
  }
}));

// Serve files from public directory (episodes, artwork, etc.)
app.use(express.static('public', {
  setHeaders: (res, path) => {
    if (path.endsWith('.mp3')) {
      res.setHeader('Content-Type', 'audio/mpeg');
    } else if (path.endsWith('.jpg') || path.endsWith('.jpeg')) {
      res.setHeader('Content-Type', 'image/jpeg');
    } else if (path.endsWith('.png')) {
      res.setHeader('Content-Type', 'image/png');
    }
  }
}));

// Artwork and avatars kept on the persistent volume.
if (usesExternalFiles) app.use(express.static(publicFilesDir));

// Set up multer for file uploads
const upload = multer({ 
  dest: '/tmp/uploads/',
  limits: { fileSize: 1024 * 1024 * 300 } // 300MB
});

// Health check endpoint
app.get('/health', (_req, res) => res.json({ ok: true }));

// Readiness: 503 while the database, its structure, storage or the scheduler is not working
const readiness = createReadiness({ query: sql => pool.query(sql), schedulerAlive });
app.get('/ready', async (_req, res) => {
  const result = await readiness();
  res.status(result.ok ? 200 : 503).set('Cache-Control', 'no-store').json(result);
});

// Upload mix file to AzuraCast
app.post('/api/mix/upload', requireRole('admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, error: 'No file provided' });
    }

    const localPath = req.file.path;
    const finalFilename = req.body.final_filename || req.file.originalname.replace(/\s+/g, '_');
    
    await uploadViaSftp(localPath, finalFilename);
    await rescanLibrary();
    
    // Clean up temp file
    await fs.unlink(localPath).catch(() => {});
    
    log(`File uploaded to AzuraCast: ${finalFilename}`);
    res.json({ ok: true, filename: finalFilename });
  } catch (err) {
    logger.error({ err }, 'Upload to AzuraCast failed');
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// Publish mix to playlist
app.post('/api/mix/publish', requireRole('admin'), async (req, res) => {
  try {
    const { show_slug, filenames } = req.body;
    
    if (!show_slug || !Array.isArray(filenames) || filenames.length === 0) {
      return res.status(400).json({ ok: false, error: 'show_slug and filenames[] required' });
    }
    
    const playlistName = `show__${show_slug}`;
    const playlist = await ensurePlaylist(playlistName);
    await addMediaToPlaylist(playlist.id, filenames);
    
    log(`Added ${filenames.length} files to playlist: ${playlistName}`);
    res.json({ ok: true, playlist_id: playlist.id });
  } catch (err) {
    logger.error({ err }, 'Failed to publish to playlist');
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// Schedule playlist
app.post('/api/mix/schedule', requireRole('admin'), async (req, res) => {
  try {
    const { playlist_id, show_slug, days, start, end, loopOnce = true } = req.body;
    
    let playlistId = playlist_id;
    if (!playlistId && show_slug) {
      const playlist = await ensurePlaylist(`show__${show_slug}`);
      playlistId = playlist.id;
    }
    
    if (!playlistId || !Array.isArray(days) || !start || !end) {
      return res.status(400).json({ 
        ok: false, 
        error: 'playlist_id/show_slug, days[], start, end required' 
      });
    }
    
    const schedule = await createSchedule(playlistId, days, start, end, loopOnce);
    
    log(`Created schedule for playlist ${playlistId}: ${days.join(',')} ${start}-${end}`);
    res.json({ ok: true, schedule });
  } catch (err) {
    logger.error({ err }, 'Failed to create schedule');
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// Proxy AzuraCast now playing data
app.get('/api/nowplaying', async (_req, res) => {
  try {
    const data = await getNowPlaying();
    res.json(data);
  } catch (err) {
    logger.error({ err }, 'Failed to fetch now playing data');
    res.status(500).json({ ok: false, error: 'Failed to fetch now playing data' });
  }
});

// Legacy endpoint for existing player
app.get('/api/now', async (_req, res) => {
  try {
    const data = await getNowPlaying();
    res.json(data);
  } catch (err) {
    logger.error({ err }, 'Failed to fetch now playing data');
    res.status(500).json({ ok: false, error: 'Failed to fetch now playing data' });
  }
});

// Spotify artwork endpoint
app.get('/api/artwork', async (req, res) => {
  try {
    const { artist, title } = req.query;
    
    if (!artist || !title) {
      return res.status(400).json({ error: 'artist and title parameters required' });
    }

    // Get Spotify access token
    const tokenResponse = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString('base64')}`
      },
      body: 'grant_type=client_credentials'
    });

    if (!tokenResponse.ok) {
      throw new Error('Failed to get Spotify token');
    }

    const { access_token } = await tokenResponse.json();

    // Search for track
    const searchQuery = `artist:${artist} track:${title}`;
    const searchResponse = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(searchQuery)}&type=track&limit=1`, {
      headers: {
        'Authorization': `Bearer ${access_token}`
      }
    });

    if (!searchResponse.ok) {
      throw new Error('Spotify search failed');
    }

    const searchData = await searchResponse.json();
    const track = searchData.tracks?.items?.[0];
    
    if (!track) {
      return res.json({ artwork: null, message: 'No artwork found' });
    }

    const artwork = track.album?.images?.[0]?.url || null;
    
    res.json({ 
      artwork,
      track: track.name,
      artist: track.artists?.[0]?.name,
      album: track.album?.name
    });
    
  } catch (err) {
    logger.error({ err }, 'Failed to fetch artwork');
    res.status(500).json({ error: 'Failed to fetch artwork' });
  }
});

// Optional rescan endpoint
app.post('/api/rescan', requireRole('admin'), async (_req, res) => {
  try {
    await rescanLibrary();
    log('Library rescan triggered manually');
    res.json({ ok: true, message: 'Library rescan triggered' });
  } catch (err) {
    logger.error({ err }, 'Manual rescan failed');
    res.status(500).json({ ok: false, error: 'Rescan failed' });
  }
});

// Stream proxy endpoint (HTTPS-safe) — the only /stream.mp3 handler
app.get('/stream.mp3', streamProxyHandler());

// Initialize admin authentication system
validateAdminCredentials();

(async () => {
  const unsafeStorage = storageProblem();
  if (unsafeStorage) {
    console.error(unsafeStorage);
    process.exit(1);
  }
  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // Serve the app (port 5001 to avoid macOS AirPlay Receiver on 5000)
  // this serves both the API and the client.
  const port = process.env.PORT ? parseInt(process.env.PORT) : 5001;
  server.listen(port, "0.0.0.0", () => {
    log(`serving on port ${port}`);
    console.log(describeStation());
    startScheduler();
    if (process.env.NODE_ENV === 'production' && !(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY)) {
      console.warn('[storage] R2 is not configured: editorial media uploads are disabled in production');
    }
  });
})();
