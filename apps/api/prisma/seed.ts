import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { CREDIT_PACKAGES } from '@promeethub/shared';

const prisma = new PrismaClient();

async function main() {
  // Credit packages (demo pricing — spec §6.1)
  for (const pkg of CREDIT_PACKAGES) {
    await prisma.creditPackage.upsert({
      where: { id: pkg.id },
      create: { id: pkg.id, credits: pkg.credits, priceUsdCents: pkg.priceUsdCents, label: pkg.label },
      update: { credits: pkg.credits, priceUsdCents: pkg.priceUsdCents, label: pkg.label },
    });
  }

  // Admin user
  const adminEmail = 'admin@promeethub.dev';
  const adminPass = await bcrypt.hash('admin1234', 12);
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    create: {
      email: adminEmail,
      passwordHash: adminPass,
      role: 'ADMIN',
      emailVerifiedAt: new Date(),
      profile: { create: { username: 'admin', displayName: 'ProMeetHub Admin' } },
      preferences: { create: {} },
      verification: { create: { status: 'VERIFIED', ageVerified: true, identityVerified: true, verifiedAt: new Date() } },
      wallet: { create: { balance: 0, pending: 0 } },
    },
    update: { role: 'ADMIN' },
    include: { profile: true },
  });
  console.log(`Admin ready: ${adminEmail} / admin1234`);

  // Demo users for testing social + private flows
  const demoUsers = [
    { email: 'alice@promeethub.dev', username: 'alice', name: 'Alice', role: 'USER' as const, verified: false },
    { email: 'bob@promeethub.dev', username: 'bob', name: 'Bob', role: 'USER' as const, verified: true },
    { email: 'carol@promeethub.dev', username: 'carol', name: 'Carol', role: 'CREATOR' as const, verified: true },
  ];

  for (const u of demoUsers) {
    const passwordHash = await bcrypt.hash('demo1234', 12);
    const existing = await prisma.user.findUnique({ where: { email: u.email } });
    if (existing) continue;
    const user = await prisma.user.create({
      data: {
        email: u.email,
        passwordHash,
        role: u.role,
        emailVerifiedAt: new Date(),
        profile: { create: { username: u.username, displayName: u.name, country: 'US', languages: ['en'] } },
        preferences: { create: { socialEnabled: true, privateEnabled: true } },
        verification: {
          create: {
            status: u.verified ? 'VERIFIED' : 'UNVERIFIED',
            ageVerified: u.verified,
            identityVerified: u.verified,
            verifiedAt: u.verified ? new Date() : null,
          },
        },
        wallet: { create: { balance: u.verified ? 500 : 0, pending: 0 } },
      },
    });
    if (u.role === 'CREATOR') {
      await prisma.creatorProfile.create({
        data: {
          userId: user.id,
          displayName: `${u.name} (Creator)`,
          bio: 'Demo creator profile',
          rateTier: 'STANDARD',
          isAvailable: true,
          status: 'VERIFIED',
          approvedAt: new Date(),
        },
      });
    }
    console.log(`Demo user: ${u.email} / demo1234`);
  }

  console.log('Seed complete.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
