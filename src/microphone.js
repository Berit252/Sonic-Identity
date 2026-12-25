import { MAX_AUDIO_SECONDS } from './audio-analysis.js';

// A single capture can be cancelled while permission is pending, while recording,
// or while the encoder is finalising. Never connect the input to the speakers.
export class Microphone {
  getStream() {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Microphone unavailable');
    return navigator.mediaDevices.getUserMedia({
      audio: { noiseSuppression: false, autoGainControl: false, echoCancellation: false }
    });
  }

  async capture(onStart) {
    if (!window.MediaRecorder) {
      throw Error('Microphone unavailable');
    }
    const stream = await this.getStream();
    this.stream = stream;
    try {
      if (this.cancelled) return null;
      const recorder = (this.recorder = new MediaRecorder(stream));
      const chunks = [];
      const result = new Promise((resolve, reject) => {
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onerror = (e) => reject(e.error ?? Error('Recording failed'));
        recorder.onstop = () =>
          resolve(this.cancelled ? null : new Blob(chunks, { type: recorder.mimeType }));
      });
      recorder.start();
      this.timer = setTimeout(() => this.stop(), MAX_AUDIO_SECONDS * 1000);
      onStart();
      return await result;
    } finally {
      clearTimeout(this.timer);
      this.release();
    }
  }

  release() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  stop(cancel = false) {
    this.cancelled ||= cancel;
    clearTimeout(this.timer);
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.release();
  }
}
