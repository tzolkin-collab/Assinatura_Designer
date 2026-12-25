import prisma from '../infra/prisma.js';

export interface UserIntegrationTokensRow {
  canvaAccessToken?: string | null;
  canvaTokenExpiry?: Date | null;
  googleAccessToken?: string | null;
  asanaToken?: string | null;
}

export interface UserIntegrationsStatus {
  canva: { connected: boolean; expiresAt: string | null };
  google: { connected: boolean };
  asana: { connected: boolean };
}

export function deriveUserIntegrationsStatus(user: UserIntegrationTokensRow | null | undefined): UserIntegrationsStatus {
  const canvaConnected = !!(user?.canvaAccessToken && user.canvaAccessToken.length > 0);
  return {
    canva: {
      connected: canvaConnected,
      expiresAt: canvaConnected && user?.canvaTokenExpiry ? user.canvaTokenExpiry.toISOString() : null,
    },
    google: { connected: !!user?.googleAccessToken },
    asana: { connected: !!user?.asanaToken },
  };
}

export async function getUserIntegrationsStatus(userId: string): Promise<UserIntegrationsStatus> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      canvaAccessToken: true,
      canvaTokenExpiry: true,
      googleAccessToken: true,
      asanaToken: true,
    },
  });
  return deriveUserIntegrationsStatus(user);
}
