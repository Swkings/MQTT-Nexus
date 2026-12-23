import type { MessageLog, ReceivedMessage } from './messageLog.js';

const MAX_BATCH_BYTES = 256 * 1024;
const MAX_BATCH_COUNT = 512;
const FLUSH_MS = 30;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// MQTT.js calls handleMessage serially. Hold its completion callback at the high water
// mark so a slow disk cannot produce an unbounded backlog of JS promises or payloads.
export class MessageRecorder {
  private batch: ReceivedMessage[] = [];
  private bytes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private writing?: Promise<void>;
  private failed = false;

  constructor(
    private log: Pick<MessageLog, 'append'>,
    private brokerId: string,
    private onError: (error: unknown) => void,
  ) {}

  receive(topic: string, payload: string | Buffer, qos: number, done: () => void) {
    if (this.failed) return done();
    const message: ReceivedMessage = { timestamp: Date.now(), brokerId: this.brokerId, topic, qos, payload: '' };
    try {
      message.payload = typeof payload === 'string' ? payload : utf8.decode(payload);
    } catch {
      message.encoding = 'base64';
      message.payload = payload.toString('base64');
    }
    this.batch.push(message);
    this.bytes += payload.length + 2 * (topic.length + this.brokerId.length) + 128;
    if (this.bytes >= MAX_BATCH_BYTES || this.batch.length >= MAX_BATCH_COUNT) {
      void this.flush().then(done);
    } else {
      this.schedule();
      done();
    }
  }

  private schedule() {
    if (!this.writing && !this.timer && this.batch.length) {
      this.timer = setTimeout(() => void this.flush(), FLUSH_MS);
    }
  }

  // Enqueue synchronously so a following clear, disconnect or quit is ordered after this write.
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.batch.length) return this.writing ?? Promise.resolve();
    const batch = this.batch;
    this.batch = [];
    this.bytes = 0;
    const write = this.log.append(batch).catch(error => {
      if (this.failed) return;
      this.failed = true;
      this.onError(error);
    }).finally(() => {
      if (this.writing === write) {
        this.writing = undefined;
        this.schedule();
      }
    });
    this.writing = write;
    return write;
  }
}
