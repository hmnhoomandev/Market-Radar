// Hands the microphone's samples to the AI Radar page (app/radar/_voice/microphone.ts). Runs in an AudioWorklet.
class RadarCapture extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0] && inputs[0][0];
    if (samples) this.port.postMessage(samples.slice(0));
    return true;
  }
}
registerProcessor('radar-capture', RadarCapture);
