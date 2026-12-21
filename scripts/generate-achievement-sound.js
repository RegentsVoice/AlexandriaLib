const fs = require("node:fs");
const path = require("node:path");

const rate = 44100;
const duration = 1.15;
const samples = Math.ceil(rate * duration);
const buffer = Buffer.alloc(44 + samples * 2);
buffer.write("RIFF", 0);
buffer.writeUInt32LE(36 + samples * 2, 4);
buffer.write("WAVEfmt ", 8);
buffer.writeUInt32LE(16, 16);
buffer.writeUInt16LE(1, 20);
buffer.writeUInt16LE(1, 22);
buffer.writeUInt32LE(rate, 24);
buffer.writeUInt32LE(rate * 2, 28);
buffer.writeUInt16LE(2, 32);
buffer.writeUInt16LE(16, 34);
buffer.write("data", 36);
buffer.writeUInt32LE(samples * 2, 40);

const notes = [[0, 523.25], [0.13, 659.25], [0.26, 783.99], [0.43, 1046.5]];
for (let i = 0; i < samples; i++) {
  const t = i / rate;
  let value = 0;
  for (const [start, frequency] of notes) {
    const age = t - start;
    if (age < 0) continue;
    const envelope = Math.min(1, age / 0.012) * Math.exp(-age * 5) * Math.min(1, (duration - t) / 0.08);
    const phase = 2 * Math.PI * frequency * age;
    value += envelope * (Math.sin(phase) + 0.22 * Math.sin(2 * phase) + 0.08 * Math.sin(3 * phase));
  }
  buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value * 0.22)) * 32767), 44 + i * 2);
}
fs.writeFileSync(path.join(__dirname, "..", "public", "achievement-unlock.wav"), buffer);
