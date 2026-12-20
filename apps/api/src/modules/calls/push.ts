import { sendNotification, setVapidDetails } from 'web-push';
import { env } from '../../config/env.js';
import { prisma } from '../../infrastructure/prisma.js';

export function getPushPublicKey(): string | null {
  return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : null;
}

export async function savePushSubscription(
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
): Promise<void> {
  await prisma.webPushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: {
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    update: {
      userId,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
  });
}

export async function removePushSubscription(userId: string, endpoint: string): Promise<void> {
  await prisma.webPushSubscription.deleteMany({ where: { userId, endpoint } });
}

export async function sendIncomingCallPush(
  userId: string,
  payload: { sessionId: string; callerName: string; callerAvatarUrl: string | null },
): Promise<void> {
  const publicKey = getPushPublicKey();
  if (!publicKey || !env.VAPID_PRIVATE_KEY) return;

  setVapidDetails(env.VAPID_SUBJECT, publicKey, env.VAPID_PRIVATE_KEY);
  const subscriptions = await prisma.webPushSubscription.findMany({
    where: { userId },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  const message = JSON.stringify({
    type: 'incoming-call',
    sessionId: payload.sessionId,
    callerName: payload.callerName,
    callerAvatarUrl: payload.callerAvatarUrl,
  });

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, message, { TTL: 60, urgency: 'high' });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await prisma.webPushSubscription.deleteMany({ where: { id: subscription.id } });
        return;
      }
      console.error('[calls] push delivery failed; status:', statusCode ?? 'unknown');
    }
  }));
}
