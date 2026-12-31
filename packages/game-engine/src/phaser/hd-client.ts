import { createHdUpscaler, hdWorkerSource } from '../hd/upscale';

export interface HdImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface Pending {
  resolve: (img: HdImage) => void;
  reject: (e: unknown) => void;
  job: { width: number; height: number; data: Uint8ClampedArray; factor: 2 | 3 | 4 };
}

/**
 * One shared background upscaler per page (a Web Worker built from a Blob, so no bundler setup is needed). Smoothing
 * big maps never blocks animation. Identical requests in flight are shared; finished textures are cached by the
 * Phaser texture manager. Falls back to the main thread if workers are unavailable.
 */
class HdUpscaleService {
  private worker: Worker | null = null;
  private broken = false;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private inFlight = new Map<string, Promise<HdImage>>();
  private local: ReturnType<typeof createHdUpscaler> | null = null;

  upscale(key: string, img: HdImage, factor: 2 | 3 | 4): Promise<HdImage> {
    const id = `${key}@${factor}`;
    const existing = this.inFlight.get(id);
    if (existing) return existing;
    const p = this.dispatch({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data), factor });
    this.inFlight.set(id, p);
    const done = () => this.inFlight.delete(id);
    p.then(done, done);
    return p;
  }

  private dispatch(job: Pending['job']): Promise<HdImage> {
    const w = this.ensureWorker();
    if (!w) return this.runLocal(job);
    return new Promise<HdImage>((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject, job });
      // Keep a copy for the fallback path; transfer the other.
      const transfer = new Uint8ClampedArray(job.data);
      w.postMessage({ id, width: job.width, height: job.height, data: transfer, factor: job.factor }, [transfer.buffer]);
    });
  }

  private runLocal(job: Pending['job']): Promise<HdImage> {
    return new Promise<HdImage>((resolve, reject) => {
      setTimeout(() => {
        try {
          this.local ??= createHdUpscaler();
          resolve(this.local.upscale(job.width, job.height, job.data, job.factor));
        } catch (e) {
          reject(e);
        }
      }, 0);
    });
  }

  private ensureWorker(): Worker | null {
    if (this.worker || this.broken) return this.worker;
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      this.broken = true;
      return null;
    }
    try {
      const url = URL.createObjectURL(new Blob([hdWorkerSource()], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = (e: MessageEvent<{ id: number; width: number; height: number; data: Uint8ClampedArray; error?: string }>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if (e.data.error) p.reject(new Error(e.data.error));
        else p.resolve({ width: e.data.width, height: e.data.height, data: e.data.data });
      };
      w.onerror = () => {
        // The worker could not run (e.g. a strict content policy): finish everything on the main thread instead.
        this.broken = true;
        this.worker = null;
        w.terminate();
        const jobs = [...this.pending.values()];
        this.pending.clear();
        for (const p of jobs) this.runLocal(p.job).then(p.resolve, p.reject);
      };
      this.worker = w;
    } catch {
      this.broken = true;
    }
    return this.worker;
  }
}

export const hdUpscaler = new HdUpscaleService();
