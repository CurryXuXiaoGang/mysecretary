import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { readFile, unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

const execFileAsync = promisify(execFile);

export const IMAGE_PREFIX = '__IMAGE_JPEG__';

@Injectable()
export class CameraService {
  private readonly logger = new Logger(CameraService.name);
  private isCapturing = false;

  async capture(): Promise<string> {
    if (this.isCapturing) return `${IMAGE_PREFIX}BUSY`;
    this.isCapturing = true;
    const path = join(tmpdir(), `cap_${Date.now()}.jpg`);
    try {
      await execFileAsync('rpicam-jpeg', [
        '-o', path,
        '--width', '640',
        '--height', '480',
        '-t', '500',
        '--nopreview',
      ]);
      const buf = await readFile(path);
      return `${IMAGE_PREFIX}${buf.toString('base64')}`;
    } catch (e: any) {
      this.logger.error(`Camera capture failed: ${e.message}`);
      throw new Error(`拍照失败：${e.message}`);
    } finally {
      try { await unlink(path); } catch {}
      this.isCapturing = false;
    }
  }
}
