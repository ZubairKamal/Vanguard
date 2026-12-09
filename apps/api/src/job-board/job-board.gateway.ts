import { Injectable, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { TokenService } from '../auth/token.service';

const ACCESS_COOKIE = 'vanguard_at';

function cookieValue(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

/**
 * Live job board socket. Clients authenticate with the same httpOnly access
 * cookie used by REST; each socket joins exactly one room, `company:{id}`,
 * so events can never cross companies. Invalid/missing tokens are dropped.
 */
@Injectable()
@WebSocketGateway({
  namespace: 'job-board',
  cors: { origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','), credentials: true },
})
export class JobBoardGateway implements OnGatewayConnection {
  private readonly logger = new Logger(JobBoardGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(private readonly tokens: TokenService) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = cookieValue(client.handshake.headers.cookie, ACCESS_COOKIE);
    if (!token) {
      client.disconnect(true);
      return;
    }
    try {
      const payload = await this.tokens.verifyAccess(token);
      client.data = { userId: payload.sub, companyId: payload.companyId };
      await client.join(`company:${payload.companyId}`);
      this.logger.debug(`socket ${client.id} joined company ${payload.companyId}`);
    } catch {
      client.disconnect(true);
    }
  }

  /** Broadcast to every connected client of one company only. */
  emitToCompany(companyId: number, event: string, payload: unknown): void {
    this.server?.to(`company:${companyId}`).emit(event, payload);
  }
}
