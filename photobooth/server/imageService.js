const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const UPLOADS_DIR = path.join(__dirname, '../uploads');
const FRAMES_DIR = path.join(__dirname, '../frames');

async function compositePhotos(photoFiles, layout, frame, guestName) {
  const config = typeof layout.config === 'string' ? JSON.parse(layout.config) : layout.config;
  const { canvas, photos, textArea } = config;

  const canvasW = canvas.width;
  const canvasH = canvas.height;

  // White background
  let base = await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    }
  }).png().toBuffer();

  const composites = [];

  // Add photos
  for (let i = 0; i < Math.min(photoFiles.length, photos.length); i++) {
    const slot = photos[i];
    const photoPath = photoFiles[i];

    if (!fs.existsSync(photoPath)) continue;

    try {
      const resized = await sharp(photoPath)
        .resize(Math.round(slot.w), Math.round(slot.h), { fit: 'cover', position: 'center' })
        .toBuffer();

      composites.push({
        input: resized,
        left: Math.round(slot.x),
        top: Math.round(slot.y)
      });
    } catch (e) {
      console.error('Error processing photo:', e.message);
    }
  }

  if (composites.length > 0) {
    base = await sharp(base).composite(composites).png().toBuffer();
  }

  // Add text overlay if guest name present
  if (guestName && textArea) {
    const svgText = `
      <svg width="${canvasW}" height="${canvasH}">
        <text
          x="${textArea.x + textArea.w / 2}"
          y="${textArea.y + textArea.fontSize}"
          text-anchor="${textArea.align === 'center' ? 'middle' : 'start'}"
          font-family="Georgia, serif"
          font-size="${textArea.fontSize}"
          fill="#C9A96E"
          letter-spacing="4"
        >${guestName}</text>
      </svg>
    `;

    base = await sharp(base)
      .composite([{ input: Buffer.from(svgText), top: 0, left: 0 }])
      .png()
      .toBuffer();
  }

  // Overlay frame
  if (frame && frame.filename) {
    const framePath = path.join(FRAMES_DIR, frame.filename);
    if (fs.existsSync(framePath)) {
      try {
        const frameResized = await sharp(framePath)
          .resize(canvasW, canvasH, { fit: 'fill' })
          .toBuffer();

        base = await sharp(base)
          .composite([{ input: frameResized, top: 0, left: 0 }])
          .png()
          .toBuffer();
      } catch (e) {
        console.error('Error applying frame:', e.message);
      }
    }
  }

  // Save final image
  const sessionId = path.basename(photoFiles[0] || 'session').split('_')[0];
  const outputPath = path.join(UPLOADS_DIR, `final_${sessionId}_${Date.now()}.png`);

  await sharp(base)
    .png({ compressionLevel: 6, quality: 100 })
    .toFile(outputPath);

  return outputPath;
}

async function applyFilter(imageBuffer, filter) {
  let pipeline = sharp(imageBuffer);

  switch (filter) {
    case 'grayscale':
      pipeline = pipeline.grayscale();
      break;
    case 'sepia':
      pipeline = pipeline.grayscale().tint({ r: 112, g: 66, b: 20 });
      break;
    case 'warm':
      pipeline = pipeline.modulate({ brightness: 1.05, saturation: 1.2 }).tint({ r: 255, g: 230, b: 180 });
      break;
    case 'cool':
      pipeline = pipeline.tint({ r: 180, g: 200, b: 255 });
      break;
    case 'vivid':
      pipeline = pipeline.modulate({ saturation: 1.8, brightness: 1.1 });
      break;
    case 'fade':
      pipeline = pipeline.modulate({ brightness: 1.1, saturation: 0.7 });
      break;
    case 'noir':
      pipeline = pipeline.grayscale().modulate({ brightness: 0.9 }).sharpen();
      break;
    default:
      break;
  }

  return pipeline.png().toBuffer();
}

async function createThumbnail(imagePath, size = 300) {
  const ext = path.extname(imagePath);
  const thumbPath = imagePath.replace(ext, `_thumb${ext}`);

  await sharp(imagePath)
    .resize(size, size, { fit: 'cover', position: 'center' })
    .png()
    .toFile(thumbPath);

  return thumbPath;
}

module.exports = { compositePhotos, applyFilter, createThumbnail };
