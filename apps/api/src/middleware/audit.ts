import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../infrastructure/prisma.js';

export function audit(action: string, entityType?: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      prisma.auditLog
        .create({
          data: {
            actorId: req.userId ?? null,
            action,
            entityType: entityType ?? null,
            entityId: (req.params?.id as string) ?? null,
            metadata: { method: req.method, path: req.path },
            ipAddress: req.ip ?? null,
          },
        })
        .catch((err) => console.warn('[audit] failed:', err));
    });
    next();
  };
}
