import { Injectable, Logger } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { Actor, EventType, StreamEvent } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ClockService } from '../common/clock.service';

const LOG_TAG: Record<Actor, string> = {
  RED: '[RED]',
  BLUE: '[BLUE]',
  GUARDIAN: '[GUARDIAN]',
  SYSTEM: '[SYSTEM]',
  HUMAN: '[HUMAN]',
};

@Injectable()
export class EventsService {
  private readonly logger = new Logger('EVENTS');
  readonly stream$ = new Subject<StreamEvent>();
  quiet = process.env.NODE_ENV === 'test';

  async emit(
    type: EventType,
    actor: Actor,
    summary: string,
    payload: Record<string, unknown> = {},
    scenarioRunId?: string | null,
  ): Promise<StreamEvent> {
    const row = await this.prisma.event.create({
      data: {
        type,
        actor,
        summary,
        payload: JSON.stringify(payload),
        scenarioRunId: scenarioRunId ?? null,
        createdAt: this.clock.now(),
      },
    });
    const ev: StreamEvent = {
      id: row.id,
      type,
      actor,
      summary,
      payload,
      scenarioRunId: row.scenarioRunId,
      createdAt: row.createdAt.toISOString(),
    };
    if (!this.quiet) this.logger.log(`${LOG_TAG[actor]} ${type} — ${summary}`);
    this.stream$.next(ev);
    return ev;
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}
}
