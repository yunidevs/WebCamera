import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { verificationProvider } from '../../infrastructure/verification.js';
import { HttpError } from '../../middleware/error.js';
import { strictLimiter } from '../../middleware/rateLimit.js';

export const verificationRouter: Router = Router();

// Submit age/identity verification (provider abstraction; manual approval in MVP)
verificationRouter.post('/submit', requireAuth, strictLimiter, async (req: Request, res: Response) => {
  const { kind } = z.object({ kind: z.enum(['AGE', 'IDENTITY', 'CREATOR']) }).parse(req.body);

  const existing = await prisma.userVerification.findUnique({ where: { userId: req.userId } });
  if (existing?.status === 'VERIFIED') {
    throw new HttpError(409, 'ALREADY_VERIFIED', 'Already verified');
  }

  const result = await verificationProvider.submit({ userId: req.userId!, kind });

  await prisma.$transaction(async (tx) => {
    await tx.verificationSubmission.create({
      data: {
        userId: req.userId!,
        provider: verificationProvider.name,
        referenceId: result.providerRef,
        status: result.status,
      },
    });
    await tx.userVerification.upsert({
      where: { userId: req.userId! },
      create: { userId: req.userId!, status: 'PENDING', providerRef: result.providerRef },
      update: { status: 'PENDING', providerRef: result.providerRef },
    });
  });

  res.status(202).json({ status: 'PENDING', message: 'Verification submitted for review' });
});

verificationRouter.get('/status', requireAuth, async (req: Request, res: Response) => {
  const verification = await prisma.userVerification.findUnique({ where: { userId: req.userId } });
  res.json({
    verification: verification ?? { status: 'UNVERIFIED', ageVerified: false, identityVerified: false },
  });
});

// Admin: review verification submissions
verificationRouter.get('/admin/submissions', requireAuth, requireRole('ADMIN', 'MODERATOR'), async (req: Request, res: Response) => {
  const submissions = await prisma.verificationSubmission.findMany({
    where: { status: { in: ['SUBMITTED', 'PENDING'] } },
    include: { user: { select: { id: true, profile: { select: { username: true, displayName: true } } } } },
    orderBy: { submittedAt: 'asc' },
    take: 100,
  });
  res.json({ items: submissions });
});

verificationRouter.post('/admin/:submissionId/review', requireAuth, requireRole('ADMIN'), async (req: Request, res: Response) => {
  const { submissionId } = z.object({ submissionId: z.string().uuid() }).parse(req.params);
  const { approve } = z.object({ approve: z.boolean() }).parse(req.body);

  const submission = await prisma.verificationSubmission.findUnique({ where: { id: submissionId } });
  if (!submission) throw new HttpError(404, 'NOT_FOUND', 'Submission not found');

  await prisma.$transaction(async (tx) => {
    await tx.verificationSubmission.update({
      where: { id: submissionId },
      data: {
        status: approve ? 'VERIFIED' : 'REJECTED',
        reviewedAt: new Date(),
        reviewedById: req.userId,
      },
    });
    await tx.userVerification.upsert({
      where: { userId: submission.userId },
      create: { userId: submission.userId, status: approve ? 'VERIFIED' : 'REJECTED', ageVerified: approve, identityVerified: approve, verifiedAt: approve ? new Date() : null },
      update: { status: approve ? 'VERIFIED' : 'REJECTED', ageVerified: approve, identityVerified: approve, verifiedAt: approve ? new Date() : null },
    });
    await tx.auditLog.create({
      data: {
        actorId: req.userId,
        action: approve ? 'VERIFICATION_APPROVED' : 'VERIFICATION_REJECTED',
        entityType: 'User',
        entityId: submission.userId,
      },
    });
  });

  res.json({ ok: true });
});
