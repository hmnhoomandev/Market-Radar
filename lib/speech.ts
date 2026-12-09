const types = new Set(['flac','mp3','mp4','mpeg','mpga','m4a','ogg','wav','webm']);
export const speechAvailable = (extension: string) => types.has(extension) && Boolean(process.env.RADAR_OPENAI_API_KEY);

export async function transcribeApprovedFile(file: File, request = fetch) {
  const extension = file.name.toLowerCase().split('.').at(-1) ?? '';
  if (!speechAvailable(extension) || file.size > 25_000_000) throw new Error('Choose an approved audio or MP4/WebM file under 25 MB.');
  const body = new FormData();
  body.set('file',file);
  body.set('model',process.env.RADAR_OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe');
  const response = await request('https://api.openai.com/v1/audio/transcriptions',{
    method:'POST', body, redirect:'error', signal:AbortSignal.timeout(90_000),
    headers:{Authorization:'Bearer ' + process.env.RADAR_OPENAI_API_KEY},
  });
  if (!response.ok) throw new Error('The source transcription request failed. The original file is retained.');
  const result = await response.json() as { text?: unknown };
  if (typeof result.text !== 'string' || !result.text.trim()) throw new Error('The source contained no readable speech.');
  return result.text.trim().slice(0,256_000);
}
