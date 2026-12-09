import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const imageTypes = new Set(['png','jpg','jpeg','webp']);
const mediaTypes = new Set(['mp3','wav','m4a','ogg','flac','mp4','mov','webm','mkv','avi']);
export const mediaConfigured = (type: string) => mediaTypes.has(type) && Boolean(process.env.WHISPER_PATH && process.env.WHISPER_MODEL_PATH);
const options = { encoding: 'utf8' as const, timeout: 20_000, maxBuffer: 512_000, env: { NODE_ENV: process.env.NODE_ENV, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' } };

export function extractionCapabilities() {
  return [
    process.env.PDFTOTEXT_PATH ? 'PDF text extraction enabled' : 'PDF uploads retained; PDF text extraction unavailable',
    process.env.DOCX_TEXTUTIL_PATH ? 'DOCX text extraction enabled' : 'DOCX uploads retained; DOCX text extraction unavailable',
    process.env.WHISPER_PATH && process.env.WHISPER_MODEL_PATH ? 'Local media transcription enabled' : 'Media can be retained and given a manual transcript',
    process.env.TESSERACT_PATH ? 'Image OCR enabled' : 'Image uploads retained; OCR unavailable',
  ];
}

export async function extractText(file: File, type: string) {
  const binary = type === 'pdf' ? process.env.PDFTOTEXT_PATH : type === 'docx' ? process.env.DOCX_TEXTUTIL_PATH : imageTypes.has(type) ? process.env.TESSERACT_PATH : undefined;
  if (!binary) return { text: '', state: 'asset only' };
  const directory = await mkdtemp(join(tmpdir(), 'radar-extract-'));
  const input = join(directory, 'source.' + type);
  try {
    await writeFile(input, new Uint8Array(await file.arrayBuffer()), { mode: 0o600 });
    const args = type === 'pdf' ? ['-layout','-enc','UTF-8',input,'-']
      : type === 'docx' ? ['-convert','txt','-stdout','-format','docx',input]
        : [input,'stdout','-l',process.env.OCR_LANGUAGES || 'eng'];
    const { stdout } = await execute(binary, args, options);
    const text = stdout.replaceAll('\u0000','').trim();
    return { text, state: text ? 'extracted for review' : 'No readable text' };
  } catch {
    return { text: '', state: 'Extraction failed' };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function transcribeMedia(file: File, type: string) {
  const binary = process.env.WHISPER_PATH;
  const model = process.env.WHISPER_MODEL_PATH;
  if (!mediaConfigured(type) || !binary || !model) throw new Error('The source needs a configured local media transcription engine.');
  const directory = await mkdtemp(join(tmpdir(), 'radar-transcribe-'));
  try {
    await writeFile(join(directory,'source.' + type),new Uint8Array(await file.arrayBuffer()),{ mode: 0o600 });
    await execute(binary,[join(directory,'source.' + type),'--model',model,'--output_dir',directory,'--output_format','txt','--verbose','False'],
      { ...options, timeout: 90_000, env: { ...options.env, PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin' } });
    return (await readFile(join(directory,'source.txt'),'utf8')).trim().slice(0,256_000);
  } catch {
    throw new Error('The source could not be transcribed locally. Review the engine configuration or add a transcript.');
  } finally { await rm(directory,{ recursive: true,force: true }); }
}
