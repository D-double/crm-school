import { Injectable } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { UPLOADS_BUCKET } from '@crm/shared';

/**
 * Neon Object Storage (S3-совместимое, бакет ветвится вместе с базой).
 * Ключи, endpoint и регион берутся из стандартных переменных AWS_*,
 * которые кладёт в .env команда `neon deploy` / `neon env pull`.
 */
@Injectable()
export class StorageService {
  private readonly s3 = new S3Client({
    forcePathStyle: true, // обязательно для Neon: адресация по пути
    // Явно берём endpoint из окружения: не все версии SDK читают AWS_ENDPOINT_URL_S3 сами
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    region: process.env.AWS_REGION,
  });
  readonly bucket = UPLOADS_BUCKET;

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  /** Временная ссылка на скачивание приватного файла (без раскрытия ключей). */
  async signedUrl(key: string, filename: string, expiresIn = 300): Promise<string> {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      }),
      { expiresIn },
    );
  }

  async getBytes(key: string): Promise<Uint8Array> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return (await res.Body?.transformToByteArray()) ?? new Uint8Array();
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async isReachable(): Promise<boolean> {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch {
      return false;
    }
  }
}
