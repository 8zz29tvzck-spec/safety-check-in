// Text that people typed, without control characters.
export const words = (v, max) =>
  String(v || '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
export const oneLine = (v, max) => words(String(v || '').replace(/\n/g, ' '), max);
