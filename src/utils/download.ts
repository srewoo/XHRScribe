/** Save text to the user's downloads folder. */
export function downloadText(content: string, filename: string, mime = 'text/plain'): void {
  save(new Blob([content], { type: mime }), filename);
}

export function downloadBytes(content: Uint8Array<ArrayBuffer>, filename: string, mime: string): void {
  save(new Blob([content], { type: mime }), filename);
}

function save(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
