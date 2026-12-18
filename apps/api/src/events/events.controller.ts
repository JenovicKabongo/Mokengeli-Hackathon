import { Controller, Get, MessageEvent, Query, Sse } from '@nestjs/common';
import { Observable, interval, map, merge } from 'rxjs';
import { EventsService } from './events.service';
import { PrismaService } from '../prisma/prisma.service';
import { parseJson } from '../common/json';

@Controller()
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly prisma: PrismaService,
  ) {}

  @Sse('stream')
  stream(): Observable<MessageEvent> {
    const events$ = this.events.stream$.pipe(map((e) => ({ data: e }) as MessageEvent));
    // Heartbeat keeps proxies / mobile browsers from closing the connection.
    const ping$ = interval(15000).pipe(map(() => ({ type: 'ping', data: '{}' }) as MessageEvent));
    return merge(events$, ping$);
  }

  @Get('events')
  async list(@Query('limit') limit?: string) {
    const take = Math.min(Number(limit) || 150, 500);
    const rows = await this.prisma.event.findMany({ orderBy: { createdAt: 'desc' }, take });
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      actor: r.actor,
      summary: r.summary,
      payload: parseJson(r.payload, {}),
      scenarioRunId: r.scenarioRunId,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
