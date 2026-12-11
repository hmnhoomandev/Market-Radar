// The microphone for live dictation: its samples as they come, until closed. Nothing is stored.

/** Opens the microphone; rejects when it is blocked or the browser cannot capture sound. Returns how to close it. */
export async function openMicrophone(onSamples: (samples: Float32Array, rate: number) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const context = new AudioContext();
  const close = () => {
    stream.getTracks().forEach(track => track.stop());
    void context.close().catch(() => {});
  };
  try {
    await context.audioWorklet.addModule('/radar-capture.js');
    await context.resume();
    const capture = new AudioWorkletNode(context, 'radar-capture');
    capture.port.onmessage = event => onSamples(event.data as Float32Array, context.sampleRate);
    context.createMediaStreamSource(stream).connect(capture);
    // The node plays silence; connected, it is sure to run.
    capture.connect(context.destination);
  } catch (error) {
    close();
    throw error;
  }
  return close;
}
