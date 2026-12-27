import { Router } from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { requireAuth } from '../../middleware/auth.js';
import { HttpError } from '../../middleware/error.js';

export const chatRouter: Router = Router();

// ---------- chat image uploads ----------
const uploadsDir = fileURLToPath(new URL('../../../uploads/chat', import.meta.url));
fs.mkdirSync(uploadsDir, { recursive: true });

const CHAT_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (CHAT_MIME[file.mimetype]) cb(null, true);
    else cb(new HttpError(400, 'INVALID_FILE_TYPE', 'Only JPG, PNG or WebP images are allowed'));
  },
});

chatRouter.post('/image', requireAuth, chatUpload.single('image'), async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) throw new HttpError(400, 'NO_FILE', 'No image uploaded');
  const name = `${req.userId}-${randomUUID()}${CHAT_MIME[file.mimetype]!}`;
  await fs.promises.writeFile(path.join(uploadsDir, name), file.buffer);
  res.json({ imageUrl: `/uploads/chat/${name}` });
});
