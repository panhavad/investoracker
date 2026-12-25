import Tesseract from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import languageUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import { createProgress } from '../../shared/progress.js';
import { localDate } from './format.js';
import { combine, fillGaps, layout, readTrade, tiltOf } from './photo-text.js';

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_PIXELS = 12_000_000;

// Downloads a file into the browser cache while reporting progress; the reader's worker then takes it from there.
async function download(url, report) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The photo reader could not be downloaded. Check your connection and try again.');
  const size = Number(response.headers.get('Content-Length')) || 0;
  const stream = response.body.getReader();
  let received = 0;
  for (let next = await stream.read(); !next.done; next = await stream.read()) {
    received += next.value.length;
    if (size) report(Math.min(1, received / size));
  }
  report(1);
}
const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width: Math.round(width), height: Math.round(height) });

// Dark text on white at a readable size is what the reader understands best, whatever theme the photo was taken in.
async function prepare(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This file is not a photo the browser can open. Use a JPG, PNG or WebP image.');
  }
  const scale = Math.min(Math.max(1600 / bitmap.width, 0.6), 3, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
  const canvas = canvasOf(bitmap.width * scale, bitmap.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    histogram[data[i]] += 1;
  }
  const level = (share) => {
    let left = (data.length / 4) * share;
    return histogram.findIndex((count) => (left -= count) < 0);
  };
  const dark = level(0.5) < 110;
  const low = level(0.01);
  const range = Math.max(40, level(0.99) - low);
  for (let i = 0; i < data.length; i += 4) {
    const value = Math.min(255, Math.max(0, ((data[i] - low) / range) * 255));
    data[i] = data[i + 1] = data[i + 2] = dark ? 255 - value : value;
  }
  context.putImageData(image, 0, 0);

  const small = Math.min(1, 900 / bitmap.width, 1600 / bitmap.height);
  const preview = canvasOf(bitmap.width * small, bitmap.height * small);
  preview.getContext('2d').drawImage(bitmap, 0, 0, preview.width, preview.height);
  bitmap.close();
  return { canvas, preview: preview.toDataURL('image/jpeg', 0.85) };
}

function redraw(source, scale, tilt = 0) {
  const canvas = canvasOf(source.width * scale, source.height * scale);
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(-Math.atan(tilt));
  context.drawImage(source, -canvas.width / 2, -canvas.height / 2, canvas.width, canvas.height);
  return canvas;
}

const SMALLER = 0.55;

// Reads a trade from a photo. Everything happens in this browser: the photo is never sent anywhere.
export async function readPhoto(file, onProgress) {
  if (file.size > MAX_BYTES) throw new Error('This photo is larger than 30 MB. Use a smaller one.');
  const [prepared, engine, language, started, first, second] = createProgress(
    [
      { label: 'Preparing the photo' },
      { label: 'Loading the photo reader', weight: 3 },
      { label: 'Loading the photo reader', weight: 2 },
      { label: 'Starting the photo reader' },
      { label: 'Reading the text in the photo', weight: 5 },
      { label: 'Reading it a second time to compare', weight: 3 },
    ],
    onProgress,
  );
  const { canvas: original, preview } = await prepare(file);
  prepared(1);
  await Promise.all([download(coreUrl, engine), download(languageUrl, language)]);

  let reading = first;
  let failed;
  const failure = new Promise((_, reject) => {
    failed = reject;
  });
  failure.catch(() => {});
  const absolute = (url) => new URL(url, location.href).href;
  const starting = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    workerPath: absolute(workerUrl), corePath: absolute(coreUrl), workerBlobURL: false, cacheMethod: 'none',
    langPath: absolute(languageUrl).replace(/\/[^/]*$/, ''),
    logger: (event) => event.status === 'recognizing text' && reading(event.progress),
    errorHandler: (error) => failed(new Error(`The photo could not be read. ${typeof error === 'string' ? '' : error?.message || ''}`.trim())),
  });
  const worker = await Promise.race([starting, failure]);
  try {
    started(1);
    const wordsIn = async (canvas, mode, scale = 1) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await Promise.race([worker.recognize(canvas, {}, { text: false, blocks: true }), failure]);
      return (data.blocks || [])
        .flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => line.words)))
        .filter((word) => word.confidence > 15 && word.text.trim())
        .map(({ text, bbox }) => ({ text: text.trim(), x0: bbox.x0 / scale, x1: bbox.x1 / scale, y0: bbox.y0 / scale, y1: bbox.y1 / scale }));
    };

    // Two readings in different ways and sizes: one looks for text anywhere, the other reads line by line. They miss
    // different things, so each fills the gaps of the other, and their values are compared.
    let photo = original;
    reading = (fraction) => first(fraction * 0.6);
    let scattered = await wordsIn(photo, Tesseract.PSM.SPARSE_TEXT);
    const tilt = tiltOf(scattered);
    if (Math.abs(tilt) > 0.004) {
      photo = redraw(original, 1, tilt);
      reading = (fraction) => first(0.6 + fraction * 0.4);
      scattered = await wordsIn(photo, Tesseract.PSM.SPARSE_TEXT);
    }
    first(1);
    reading = second;
    const inLines = await wordsIn(redraw(photo, SMALLER), Tesseract.PSM.SINGLE_BLOCK, SMALLER);
    second(1);
    const texts = [fillGaps(scattered, inLines), fillGaps(inLines, scattered)].map((words) => layout(words));
    const [one, two] = texts.map((content) => readTrade(content, { today: localDate() }));
    return { read: combine(one, two), preview, texts };
  } finally {
    worker.terminate();
  }
}