import { Module } from '@nestjs/common';
import { APP_CONFIG, loadConfig } from './config';
import { PrismaService } from './prisma/prisma.service';
import { ClockService } from './common/clock.service';
import { BackgroundService } from './common/background.service';
import { EventsService } from './events/events.service';
import { EventsController } from './events/events.controller';
import { DemoStateService } from './demo/demo-state.service';
import { DemoService } from './demo/demo.service';
import { RiskService } from './risk/risk.service';
import { AgentRiskService } from './risk/agent-risk.service';
import { TxOpsService } from './illico/tx-ops.service';
import { IllicoService } from './illico/illico.service';
import { GuardianService } from './guardian/guardian.service';
import { ActionsService } from './actions/actions.service';
import { ActionsController } from './actions/actions.controller';
import { BlueQueueService } from './blue/blue-queue.service';
import { BlueService } from './blue/blue.service';
import { ToolRunnerService } from './blue/tool-runner.service';
import { RulesService } from './blue/rules.service';
import { AlertsService } from './blue/alerts.service';
import { RedService } from './red/red.service';
import { MetricsService } from './metrics/metrics.service';
import { GraphService } from './graph/graph.service';
import { LlmService } from './llm/llm.service';
import { LLM_CLIENT } from './llm/llm.types';
import { AnthropicLlmClient } from './llm/anthropic.client';
import { DemoController, GuardianController, IllicoController, ReadController, RedController } from './controllers';

@Module({
  controllers: [EventsController, IllicoController, RedController, GuardianController, DemoController, ActionsController, ReadController],
  providers: [
    { provide: APP_CONFIG, useFactory: loadConfig },
    { provide: LLM_CLIENT, useFactory: (c: ReturnType<typeof loadConfig>) => new AnthropicLlmClient(c), inject: [APP_CONFIG] },
    PrismaService,
    ClockService,
    BackgroundService,
    EventsService,
    DemoStateService,
    DemoService,
    RiskService,
    AgentRiskService,
    TxOpsService,
    IllicoService,
    GuardianService,
    ActionsService,
    BlueQueueService,
    BlueService,
    ToolRunnerService,
    RulesService,
    AlertsService,
    RedService,
    MetricsService,
    GraphService,
    LlmService,
  ],
})
export class AppModule {}
