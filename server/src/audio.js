'use strict';

const fs = require('fs');

/** Streams PCM16 mono into a WAV file and finalises the RIFF header on close. */
class WavFile {
  constructor(filePath, sampleRate = 16000, channels = 1, bitsPerSample = 16) {
    this.path = filePath;
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.bitsPerSample = bitsPerSample;
    this.dataBytes = 0;
    this.closed = false;
    this.fd = fs.openSync(filePath, 'w');
    fs.writeSync(this.fd, this.buildHeader(0));
  }

  buildHeader(dataBytes) {
    const blockAlign = (this.channels * this.bitsPerSample) / 8;
    const byteRate = this.sampleRate * blockAlign;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataBytes, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(this.channels, 22);
    header.writeUInt32LE(this.sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(this.bitsPerSample, 34);
    header.write('data', 36);
    header.writeUInt32LE(dataBytes, 40);
    return header;
  }

  write(chunk) {
    if (this.closed || !chunk || chunk.length === 0) {
      return;
    }
    fs.writeSync(this.fd, chunk);
    this.dataBytes += chunk.length;
  }

  close() {
    if (this.closed) {
      return { path: this.path, bytes: this.dataBytes };
    }
    this.closed = true;
    try {
      fs.writeSync(this.fd, this.buildHeader(this.dataBytes), 0, 44, 0);
    } finally {
      fs.closeSync(this.fd);
    }
    return { path: this.path, bytes: this.dataBytes };
  }
}

module.exports = { WavFile };
