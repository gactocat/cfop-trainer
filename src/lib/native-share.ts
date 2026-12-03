import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

// The app's share sheet for a file: written to the app's cache first (the
// Share plugin takes files by their path), then shared, with the post's text when given.
// Loaded only in the
// app (share-image/share.ts). A sheet closed without sharing is not an error.

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function shareNative(file: File, text?: string): Promise<void> {
  const { uri } = await Filesystem.writeFile({ path: file.name, data: await base64(file), directory: Directory.Cache });
  try {
    await Share.share({ text, files: [uri] });
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return;
    throw error;
  }
}
