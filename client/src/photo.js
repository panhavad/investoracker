import Tesseract from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import languageUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import { createProgress } from '../../shared/progress.js';
import { localDate } from './format.js';
import { found, readTrade } from './photo-text.js';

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
      { label: 'Checking the text again', weight: 3 },
    ],
    onProgress,
  );
  const { canvas, preview } = await prepare(file);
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
    const attempt = async (mode) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
      const { data: result } = await Promise.race([worker.recognize(canvas), failure]);
      return readTrade(result.text, { today: localDate() });
    };
    // Whole rows first, which keeps labels next to their values; scattered layouts are read a second way.
    let read = await attempt(Tesseract.PSM.SINGLE_BLOCK);
    first(1);
    if (found(read) < 5 || read.unsure) {
      reading = second;
      const again = await attempt(Tesseract.PSM.SPARSE_TEXT);
      if (found(again) > found(read) || (found(again) === found(read) && read.unsure && !again.unsure)) read = again;
    }
    second(1);
    return { read, preview };
  } finally {
    worker.terminate();
  }
}