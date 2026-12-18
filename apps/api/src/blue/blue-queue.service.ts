import { Injectable } from '@nestjs/common';
import { BackgroundService } from '../common/background.service';

export interface BlueHandler {
  handleAlert(alertId: string): Promise<void>;
  handleIncident(runId: string): Promise<void>;
}

/** Decouples producers (cashout flow, agent risk, Red) from the Blue agent (avoids DI cycles). */
@Injectable()
export class BlueQueueService {
  private handler?: BlueHandler;
  constructor(private readonly bg: BackgroundService) {}

  register(h: BlueHandler) {
    this.handler = h;
  }

  enqueueAlert(alertId: string) {
    this.bg.run(`blue:${alertId}`, async () => this.handler?.handleAlert(alertId));
  }

  enqueueIncident(runId: string) {
    this.bg.run(`blue:incident:${runId}`, async () => this.handler?.handleIncident(runId));
  }
}
