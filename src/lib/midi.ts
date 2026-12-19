export type MidiPortInfo = {
  id: string;
  name: string;
  manufacturer: string;
};

export const CC_PRESETS: { cc: number; name: string }[] = [
  { cc: 1, name: "Mod" },
  { cc: 7, name: "Vol" },
  { cc: 11, name: "Expr" },
  { cc: 71, name: "Reso" },
  { cc: 74, name: "Cutoff" },
];

export function listOutputs(access: MIDIAccess): MidiPortInfo[] {
  const ports: MidiPortInfo[] = [];
  access.outputs.forEach((port) => {
    if (port.state === "disconnected") return;
    ports.push({
      id: port.id,
      name: port.name || "USB MIDI",
      manufacturer: port.manufacturer || "",
    });
  });
  return ports;
}

export function sendCC(
  output: MIDIOutput,
  channel: number,
  cc: number,
  value: number,
): void {
  output.send([
    0xb0 | ((channel - 1) & 0x0f),
    cc & 0x7f,
    value & 0x7f,
  ]);
}

export function formatCC(channel: number, cc: number, value: number): string {
  const status = 0xb0 | ((channel - 1) & 0x0f);
  const hex = (n: number) =>
    (n & 0xff).toString(16).toUpperCase().padStart(2, "0");
  return `${hex(status)} ${hex(cc)} ${hex(value)}`;
}

export function portLabel(port: MidiPortInfo): string {
  return port.manufacturer ? `${port.name} · ${port.manufacturer}` : port.name;
}
