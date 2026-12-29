// Text from a repo or a file name is data. Strip anything that can drive a terminal
// before it is printed: control characters, escape sequences and bidirectional marks.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

export function safeText(value, max = 120) {
  const s = String(value ?? "").replace(ANSI, "").replace(CONTROL, "?");
  return s.length > max ? `${s.slice(0, max - 1)}~` : s;
}
