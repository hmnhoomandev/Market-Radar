import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

let s3: S3Client | undefined;
function client() {
  s3 ??= new S3Client({ region: process.env.AWS_REGION, maxAttempts: 2 });
  return s3;
}

export async function storeOriginal(id: string, file: File, retry: boolean) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const bucket = process.env.PRIVATE_ASSET_BUCKET;
  if (bucket) {
    await client().send(new PutObjectCommand({
      Bucket: bucket,
      Key: 'market-radar/' + id,
      Body: bytes,
      ContentType: 'application/octet-stream',
      ServerSideEncryption: 'AES256',
    }), { abortSignal: AbortSignal.timeout(30_000) });
    return 's3:' + id;
  }
  const directory = resolve(process.env.PRIVATE_ASSET_DIR || '.market-radar/assets');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(resolve(directory,id), bytes, { flag: retry ? 'w' : 'wx', mode: 0o600 });
  return id;
}

export async function readOriginal(key: string, id: string) {
  if (key === id) return new Uint8Array(await readFile(resolve(process.env.PRIVATE_ASSET_DIR || '.market-radar/assets', id)));
  const bucket = process.env.PRIVATE_ASSET_BUCKET;
  if (key !== 's3:' + id || !bucket) return null;
  const object = await client().send(new GetObjectCommand({ Bucket: bucket, Key: 'market-radar/' + id }), { abortSignal: AbortSignal.timeout(30_000) });
  return object.Body ? new Uint8Array(await object.Body.transformToByteArray()) : null;
}
