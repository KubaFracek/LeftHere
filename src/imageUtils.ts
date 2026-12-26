let cachedMime: 'image/webp' | 'image/jpeg' | null = null;

function getBestImageMime(): 'image/webp' | 'image/jpeg' {
  if (cachedMime) return cachedMime;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedMime = c.toDataURL('image/webp').startsWith('data:image/webp')
      ? 'image/webp'
      : 'image/jpeg';
  } catch {
    cachedMime = 'image/jpeg';
  }
  return cachedMime;
}

function drawResized(
  img: HTMLImageElement,
  maxDimension: number,
  mime: string,
  quality: number
): string {
  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ECE9DF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL(mime, quality);
}

/**
 * Compresses photo to lightweight WebP/JPEG (max 960px) plus a tiny ~5KB thumbnail
 * (max 200px) so item lists and map sheets decode and scroll instantaneously on mobile.
 */
export async function compressImageWithThumb(
  file: File
): Promise<{ photoDataUrl: string; thumbDataUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid image file'));
    };
    img.onload = () => {
      try {
        const mime = getBestImageMime();
        const photoDataUrl = drawResized(img, 960, mime, 0.78);
        const thumbDataUrl = drawResized(img, 200, mime, 0.72);
        URL.revokeObjectURL(objectUrl);
        resolve({ photoDataUrl, thumbDataUrl });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.src = objectUrl;
  });
}

export function formatCoords(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}
