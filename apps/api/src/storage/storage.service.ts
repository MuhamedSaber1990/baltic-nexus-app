import { Controller, Get, Global, Injectable, Module, NotFoundException, Param, Res } from '@nestjs/common';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import { apiOrigin, config } from '../config.js';

const LOCAL_DIR = path.resolve(process.cwd(), 'storage', 'files');
const LINK_TTL_SECONDS = 120;

/**
 * Private file storage. File contents never go into PostgreSQL.
 * Downloads use short-lived links issued only after the caller has authorized the request.
 */
@Injectable()
export class StorageService {
  private s3?: S3Client;
  private client() {
    const c = config();
    this.s3 ??= new S3Client({ endpoint: c.S3_ENDPOINT || undefined, region: c.S3_REGION, forcePathStyle: true,
      credentials: { accessKeyId: c.S3_ACCESS_KEY, secretAccessKey: c.S3_SECRET_KEY } });
    return this.s3;
  }

  async put(prefix: string, body: Buffer, mimeType: string): Promise<string> {
    const key = `${prefix}/${randomUUID()}`;
    if (config().STORAGE_DRIVER === 's3') {
      await this.client().send(new PutObjectCommand({ Bucket: config().S3_BUCKET, Key: key, Body: body, ContentType: mimeType }));
    } else {
      const file = path.join(LOCAL_DIR, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body);
    }
    return key;
  }

  /** Call only after authorization. Returns a link valid for two minutes. */
  async downloadUrl(key: string, filename: string, mimeType: string): Promise<string> {
    if (config().STORAGE_DRIVER === 's3') {
      return getSignedUrl(this.client(), new GetObjectCommand({ Bucket: config().S3_BUCKET, Key: key,
        ResponseContentDisposition: `attachment; filename="${filename.replace(/"/g, '')}"`, ResponseContentType: mimeType }), { expiresIn: LINK_TTL_SECONDS });
    }
    const exp = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS;
    const payload = Buffer.from(JSON.stringify({ key, filename, mimeType, exp })).toString('base64url');
    return `${apiOrigin()}/api/files/${payload}.${sign(payload)}`;
  }

  async readLocal(key: string) { return readFile(path.join(LOCAL_DIR, key)); }
}

function sign(payload: string) { return createHmac('sha256', config().SESSION_SECRET).update(payload).digest('base64url'); }

/** Serves local-driver files through signed, expiring links. */
@Controller('files')
export class LocalFilesController {
  constructor(private readonly storage: StorageService) {}
  @Get(':signed')
  async get(@Param('signed') signed: string, @Res() res: Response) {
    const [payload, sig] = signed.split('.');
    if (!payload || !sig) throw new NotFoundException();
    const expected = Buffer.from(sign(payload)); const got = Buffer.from(sig);
    if (expected.length !== got.length || !timingSafeEqual(expected, got)) throw new NotFoundException();
    const { key, filename, mimeType, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { key: string; filename: string; mimeType: string; exp: number };
    if (exp < Date.now() / 1000 || key.includes('..')) throw new NotFoundException('Link expired');
    res.setHeader('content-type', mimeType);
    res.setHeader('content-disposition', `attachment; filename="${filename.replace(/"/g, '')}"`);
    res.send(await this.storage.readLocal(key));
  }
}

@Global()
@Module({ controllers: [LocalFilesController], providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
