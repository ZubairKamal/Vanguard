import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CloudApiWhatsAppProvider,
  SandboxWhatsAppProvider,
  WHATSAPP_PROVIDER,
  type WhatsAppProvider,
} from './whatsapp.provider';
import { WhatsAppService } from './whatsapp.service';
import { WhatsAppController } from './whatsapp.controller';

@Module({
  controllers: [WhatsAppController],
  providers: [
    WhatsAppService,
    {
      provide: WHATSAPP_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): WhatsAppProvider => {
        const token = config.get<string>('WHATSAPP_ACCESS_TOKEN');
        const phoneId = config.get<string>('WHATSAPP_PHONE_NUMBER_ID');
        if (config.get<string>('WHATSAPP_PROVIDER') === 'cloud' && token && phoneId) {
          return new CloudApiWhatsAppProvider(
            token,
            phoneId,
            config.get<string>('WHATSAPP_API_VERSION') ?? 'v21.0',
          );
        }
        return new SandboxWhatsAppProvider();
      },
    },
  ],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
