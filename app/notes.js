// Track ownership before MIDI channels are remapped. A note-off must not release
// a pitch another controller still holds on the same destination channel.
export class HeldNotes {
  notes = new Set();
  owners = new Map();

  process(bytes, source, channel = 0) {
    const note = bytes[1], inputChannel = bytes[0] & 15;
    const key = JSON.stringify([source, inputChannel, note]);
    const on = (bytes[0] & 0xf0) === 0x90 && bytes[2] > 0;
    const outputChannel = on ? (channel ? channel - 1 : inputChannel)
      : this.owners.get(key)?.outputChannel ?? (channel ? channel - 1 : inputChannel);
    const alreadySounding = [...this.owners.values()].some((o) => o.note === note && o.outputChannel === outputChannel);
    if (on) this.owners.set(key, { source, inputChannel, outputChannel, note });
    else this.owners.delete(key);
    const remaining = [...this.owners.values()];
    if (remaining.some((o) => o.note === note)) this.notes.add(note); else this.notes.delete(note);
    return {
      bytes: [(bytes[0] & 0xf0) | outputChannel, ...bytes.slice(1)],
      held: this.notes.has(note),
      forward: on ? !alreadySounding : !remaining.some((o) => o.note === note && o.outputChannel === outputChannel),
    };
  }

  release(source) {
    const messages = [];
    for (const o of [...this.owners.values()]) if (source === undefined || o.source === source) {
      const result = this.process([0x80 | o.inputChannel, o.note, 0], o.source);
      if (result.forward) messages.push(result.bytes);
    }
    return messages;
  }
}
