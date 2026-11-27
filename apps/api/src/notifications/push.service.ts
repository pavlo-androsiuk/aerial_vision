import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import { PrismaService } from '../prisma/prisma.service';

/** Push notifications through Expo Push Service (APNs / FCM behind the scenes). */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly expo = new Expo();
  constructor(private readonly prisma: PrismaService) {}

  async notifyUser(userId: string, title: string, body: string, data: Record<string, unknown> = {}): Promise<void> {
    const devices = await this.prisma.device.findMany({ where: { userId } });
    const messages: ExpoPushMessage[] = devices
      .filter((d) => Expo.isExpoPushToken(d.pushToken))
      .map((d) => ({ to: d.pushToken, title, body, data, sound: 'default' as const }));
    if (!messages.length) return;
    for (const chunk of this.expo.chunkPushNotifications(messages)) {
      try {
        const tickets = await this.expo.sendPushNotificationsAsync(chunk);
        for (const [i, t] of tickets.entries()) {
          if (t.status === 'error' && t.details?.error === 'DeviceNotRegistered') {
            const token = (chunk[i]!.to as string) ?? '';
            await this.prisma.device.deleteMany({ where: { pushToken: token } });
          }
        }
      } catch (e) {
        this.logger.warn(`Push failed: ${(e as Error).message}`);
      }
    }
  }
}

@Global()
@Module({ providers: [PushService], exports: [PushService] })
export class NotificationsModule {}
