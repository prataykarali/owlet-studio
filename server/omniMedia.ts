import { GoogleGenAI } from '@google/genai';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MEDIA_DIR = path.resolve(process.cwd(), 'public/assets/media');
const FRAMES_ROOT = path.resolve(process.cwd(), 'public/frames');
const MANIFEST_CACHE_TTL_MS = 60_000;

export interface FramesManifest {
  homeFrames: string[];
  roadmapsFrames: string[];
  collegeFrames: string[];
  heroVideoUrl: string;
  roadmapsVideoUrl: string;
  collegeVideoUrl: string;
  omniConfigured: boolean;
}

interface ManifestCacheEntry {
  homeFrames: string[];
  roadmapsFrames: string[];
  collegeFrames: string[];
  expiresAt: number;
}

let manifestCache: ManifestCacheEntry | null = null;
let inflightManifestLoad: Promise<ManifestCacheEntry> | null = null;

export function invalidateFramesManifestCache(): void {
  manifestCache = null;
  inflightManifestLoad = null;
}

async function readWebpDirAsync(subdir: string): Promise<string[]> {
  const dir = path.join(FRAMES_ROOT, subdir);
  try {
    const entries = await fs.readdir(dir);
    return entries
      .filter((name) => /^frame_\d+\.webp$/i.test(name))
      .sort()
      .map((name) => `/frames/${subdir}/${name}`);
  } catch {
    return [];
  }
}

export async function getFramesManifest(): Promise<FramesManifest> {
  const now = Date.now();
  let cached = manifestCache;

  if (!cached || now >= cached.expiresAt) {
    if (!inflightManifestLoad) {
      inflightManifestLoad = (async () => {
        const [homeFrames, roadmapsFrames, collegeFrames] = await Promise.all([
          readWebpDirAsync('home'),
          readWebpDirAsync('roadmaps'),
          readWebpDirAsync('college'),
        ]);
        const entry: ManifestCacheEntry = {
          homeFrames,
          roadmapsFrames,
          collegeFrames,
          expiresAt: Date.now() + MANIFEST_CACHE_TTL_MS,
        };
        manifestCache = entry;
        return entry;
      })().finally(() => {
        inflightManifestLoad = null;
      });
    }
    cached = await inflightManifestLoad;
  }

  return {
    homeFrames: cached.homeFrames,
    roadmapsFrames: cached.roadmapsFrames,
    collegeFrames: cached.collegeFrames,
    heroVideoUrl: '/assets/media/hero-pixar.mp4',
    roadmapsVideoUrl: '/assets/media/roadmaps-pixar.mp4',
    collegeVideoUrl: '/assets/media/college-pixar.mp4',
    omniConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

export async function extractVideoBufferToFrames(
  videoBuffer: Buffer,
  targetSlug: string,
  fps = 24,
  maxFrames = 180
): Promise<{ videoUrl: string; frames: string[] }> {
  const safeSlug = targetSlug.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'omni_clip';
  const clipDir = path.join(MEDIA_DIR, 'custom', safeSlug);
  const framesDir = path.join(clipDir, 'frames');
  await fs.mkdir(framesDir, { recursive: true });

  const videoPath = path.join(clipDir, 'clip.mp4');
  await fs.writeFile(videoPath, videoBuffer);

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      videoPath,
      '-vf',
      `fps=${Math.max(8, Math.min(30, fps))},scale=1440:-1:flags=lanczos`,
      '-c:v',
      'libwebp',
      '-lossless',
      '0',
      '-q:v',
      '76',
      '-preset',
      'picture',
      '-frames:v',
      String(Math.max(12, Math.min(240, maxFrames))),
      path.join(framesDir, 'frame_%04d.webp'),
    ],
    { timeout: 60_000 }
  );

  const entries = await fs.readdir(framesDir);
  const frames = entries
    .filter((name) => /^frame_\d+\.webp$/i.test(name))
    .sort()
    .map((name) => `/assets/media/custom/${safeSlug}/frames/${name}`);

  invalidateFramesManifestCache();

  return {
    videoUrl: `/assets/media/custom/${safeSlug}/clip.mp4`,
    frames,
  };
}

export async function generateOmniVideoAndFrames(params: {
  prompt: string;
  aspectRatio?: '16:9' | '9:16';
  durationSeconds?: number;
}): Promise<{
  ok: boolean;
  reason?: string;
  videoUrl: string;
  frames: string[];
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const manifest = await getFramesManifest();
    return {
      ok: false,
      reason: 'GEMINI_API_KEY is not configured in server environment; using bundled Pixar WebP sequence.',
      videoUrl: manifest.heroVideoUrl,
      frames: manifest.homeFrames,
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const durationClamped = Math.max(4, Math.min(10, Math.round(params.durationSeconds ?? 6)));

  const interaction = await ai.interactions.create(
    {
      model: 'gemini-omni-1.2-flash',
      input: params.prompt.slice(0, 1200),
      background: false,
      store: false,
      stream: false,
      response_format: {
        type: 'video',
        aspect_ratio: params.aspectRatio ?? '16:9',
        duration: `${durationClamped}s`,
        resolution: '720p',
      },
    },
    { timeout: 300_000 }
  );

  const videoPart = interaction.output_video;
  if (!videoPart?.data) {
    throw new Error('Omni Flash completed without returning inline video data.');
  }

  const videoBuffer = Buffer.from(videoPart.data, 'base64');
  const slug = `omni_${Date.now()}`;
  const extracted = await extractVideoBufferToFrames(videoBuffer, slug, 24, 180);

  return {
    ok: true,
    videoUrl: extracted.videoUrl,
    frames: extracted.frames,
  };
}
