export interface FileUploadPayload {
  fileName: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
}

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export function readUploadedFile(file: File): Promise<FileUploadPayload> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error(`"${file.name}" exceeds the 20 MB upload limit.`));
      return;
    }

    const lower = file.name.toLowerCase();
    const isText =
      file.type.startsWith('text/') ||
      lower.endsWith('.txt') ||
      lower.endsWith('.md') ||
      lower.endsWith('.csv');

    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));

    if (isText) {
      reader.onload = () =>
        resolve({
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          textContent: String(reader.result || ''),
        });
      reader.readAsText(file);
      return;
    }

    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

      let inferredMime = file.type;
      if (!inferredMime) {
        if (lower.endsWith('.pdf')) inferredMime = 'application/pdf';
        else if (lower.endsWith('.pptx'))
          inferredMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
        else if (lower.endsWith('.mp4')) inferredMime = 'video/mp4';
        else if (lower.endsWith('.webm')) inferredMime = 'video/webm';
        else if (lower.endsWith('.mov')) inferredMime = 'video/quicktime';
        else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) inferredMime = 'image/jpeg';
        else inferredMime = 'image/png';
      }

      resolve({
        fileName: file.name,
        mimeType: inferredMime,
        base64Data,
      });
    };
    reader.readAsDataURL(file);
  });
}
