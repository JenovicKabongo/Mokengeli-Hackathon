import { Injectable } from '@nestjs/common';
import type { DemoStateDto } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { DemoStateService } from './demo-state.service';
import { TxOpsService } from '../illico/tx-ops.service';
import { seedDatabase } from './seed-data';

@Injectable()
export class DemoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly state$: DemoStateService,
    private readonly txOps: TxOpsService,
  ) {}

  async reset() {
    const t0 = Date.now();
    this.state$.resetDefaults(); // bumps the epoch: in-flight Red/Blue work stops
    this.txOps.clearAllTimers();
    await seedDatabase(this.prisma);
    const ms = Date.now() - t0;
    await this.events.emit('DEMO_RESET', 'HUMAN', `Démo réinitialisée (${ms} ms)`, { ms });
    return { ok: true, ms, state: this.state() };
  }

  async setShield(enabled: boolean) {
    this.state$.shield = enabled;
    await this.events.emit('SHIELD_CHANGED', 'HUMAN', enabled ? 'Bouclier MOKENGELI activé' : 'Bouclier MOKENGELI désactivé', { enabled });
    return this.state();
  }

  async setLlm(enabled: boolean) {
    this.state$.setLlm(enabled);
    const on = this.state$.llmEnabled;
    await this.events.emit('LLM_CHANGED', 'HUMAN', on ? 'IA générative activée' : enabled ? 'IA indisponible (pas de clé) : mode déterministe' : 'IA générative coupée : mode déterministe', {
      enabled: on,
    });
    return this.state();
  }

  state(): DemoStateDto {
    const r = this.state$.running;
    return {
      shield: this.state$.shield,
      llmEnabled: this.state$.llmEnabled,
      llmAvailable: this.state$.config.llmAvailable,
      publicWebUrl: this.state$.config.publicWebUrl,
      runningScenario: r ? { runId: r.runId, variant: r.variant } : null,
    };
  }
}
