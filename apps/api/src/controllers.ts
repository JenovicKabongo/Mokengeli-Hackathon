import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from './common/zod.pipe';
import { IllicoService } from './illico/illico.service';
import { RedService } from './red/red.service';
import { GuardianService } from './guardian/guardian.service';
import { DemoService } from './demo/demo.service';
import { MetricsService } from './metrics/metrics.service';
import { GraphService } from './graph/graph.service';
import { RulesService } from './blue/rules.service';
import { AlertsService } from './blue/alerts.service';

const id = z.string().min(1).max(80);
const money = z.number().positive().max(1_000_000);

const AccountSchema = z.object({
  id: id.optional(),
  name: z.string().min(1).max(80),
  phone: z.string().regex(/^\+\d{8,15}$/),
  deviceId: id,
  backdateHours: z.number().min(0).max(24 * 3650).optional(),
  role: z.enum(['CUSTOMER', 'VICTIM', 'MULE', 'LENT']).optional(),
  scenarioRunId: id.optional(),
});
const RebindSchema = z.object({ customerId: id, deviceId: id, backdateHours: z.number().min(0).max(24 * 3650).optional(), markRole: z.enum(['CUSTOMER', 'VICTIM', 'MULE', 'LENT']).optional() });
const TransferSchema = z.object({ fromCustomerId: id, toPhone: z.string().min(4).max(20), amount: money, memo: z.string().max(500).optional(), isFraud: z.boolean().optional(), scenarioRunId: id.optional() });
const CashoutSchema = z.object({ customerId: id, amount: money, isFraud: z.boolean().optional(), scenarioRunId: id.optional() });
const EnabledSchema = z.object({ enabled: z.boolean() });
const RunSchema = z.object({ variant: z.enum(['BASE', 'EVASION']) });
const MarkRoleSchema = z.object({ customerId: id, role: z.enum(['CUSTOMER', 'VICTIM', 'MULE', 'LENT']) });
const AnswerSchema = z.object({ answer: z.string().min(1).max(40) });

@Controller('illico')
export class IllicoController {
  constructor(private readonly illico: IllicoService) {}
  @Post('accounts') create(@Body(new ZodPipe(AccountSchema)) b: z.infer<typeof AccountSchema>) {
    return this.illico.createAccount(b);
  }
  @Post('device/rebind') rebind(@Body(new ZodPipe(RebindSchema)) b: z.infer<typeof RebindSchema>) {
    return this.illico.rebind(b);
  }
  @Post('transfers') transfer(@Body(new ZodPipe(TransferSchema)) b: z.infer<typeof TransferSchema>) {
    return this.illico.transfer(b);
  }
  @Post('agents/:code/cashout') cashout(@Param('code') code: string, @Body(new ZodPipe(CashoutSchema)) b: z.infer<typeof CashoutSchema>) {
    return this.illico.cashout(code, b);
  }
  @Get('customers/:id') customer(@Param('id') cid: string) {
    return this.illico.getCustomer(cid);
  }
}

@Controller('red')
export class RedController {
  constructor(
    private readonly red: RedService,
    private readonly illico: IllicoService,
  ) {}
  @Post('run') run(@Body(new ZodPipe(RunSchema)) b: z.infer<typeof RunSchema>) {
    return this.red.start(b.variant);
  }
  @Post('mark-role') markRole(@Body(new ZodPipe(MarkRoleSchema)) b: z.infer<typeof MarkRoleSchema>) {
    return this.illico.markRole(b.customerId, b.role);
  }
}

@Controller('guardian')
export class GuardianController {
  constructor(private readonly guardian: GuardianService) {}
  @Get('notifications') list(@Query('audience') audience?: string, @Query('targetId') targetId?: string) {
    return this.guardian.list(audience, targetId);
  }
  @Post('notifications/:id/answer') answer(@Param('id') nid: string, @Body(new ZodPipe(AnswerSchema)) b: z.infer<typeof AnswerSchema>) {
    return this.guardian.answer(nid, b.answer);
  }
}

@Controller('demo')
export class DemoController {
  constructor(private readonly demo: DemoService) {}
  @Post('reset') reset() {
    return this.demo.reset();
  }
  @Post('shield') shield(@Body(new ZodPipe(EnabledSchema)) b: { enabled: boolean }) {
    return this.demo.setShield(b.enabled);
  }
  @Post('llm') llm(@Body(new ZodPipe(EnabledSchema)) b: { enabled: boolean }) {
    return this.demo.setLlm(b.enabled);
  }
  @Get('state') state() {
    return this.demo.state();
  }
}

@Controller()
export class ReadController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly graphs: GraphService,
    private readonly rules: RulesService,
    private readonly alerts: AlertsService,
  ) {}
  @Get('metrics') getMetrics() {
    return this.metrics.get();
  }
  @Get('graph') graph() {
    return this.graphs.graph();
  }
  @Get('rules') listRules() {
    return this.rules.list();
  }
  @Get('alerts') listAlerts() {
    return this.alerts.list();
  }
}
