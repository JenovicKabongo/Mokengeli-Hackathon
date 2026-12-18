import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Notification } from '@prisma/client';
import type { NotificationChoice, NotificationDto } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { ClockService } from '../common/clock.service';
import { RiskService } from '../risk/risk.service';
import { AgentRiskService } from '../risk/agent-risk.service';
import { TxOpsService } from '../illico/tx-ops.service';
import { LlmService } from '../llm/llm.service';
import { textOf } from '../llm/llm.types';
import { fmtUsd, parseJson } from '../common/json';
import { accountAgeHours, inflow24h, latestRebind } from '../risk/engine';
import { SUSPICIOUS, WINDOW } from '../risk/risk.config';
import * as T from './templates';

type Audience = 'FIELD_AGENT' | 'VICTIM' | 'ACCOUNT_HOLDER';
type Channel = 'AGENT_TERMINAL' | 'APP_PUSH' | 'SMS' | 'CALL_CENTER';

@Injectable()
export class GuardianService {
  private readonly logger = new Logger('GUARDIAN');

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly clock: ClockService,
    private readonly risk: RiskService,
    private readonly agentRisk: AgentRiskService,
    private readonly txOps: TxOpsService,
    private readonly llm: LlmService,
  ) {}

  /** §7.1 — the right channel for the right person. */
  async pickChannel(audience: Audience, targetId: string): Promise<Channel> {
    if (audience === 'FIELD_AGENT') return 'AGENT_TERMINAL';
    if (audience === 'VICTIM') return 'APP_PUSH';
    const snap = await this.risk.snapshot();
    const asOf = this.clock.nowMs();
    const rebind = latestRebind(snap, targetId, asOf);
    // The app is bound to another phone (possibly the fraudster's): never push into it.
    if (rebind && (asOf - rebind.linkedAt) / 3_600_000 < SUSPICIOUS.maxRebindHours) return 'SMS';
    return 'APP_PUSH';
  }

  // ------------------------------------------------------------------ outbound

  async warnFieldAgent(agentCode: string, txId: string, mode: 'HOLD' | 'VERIFY', alertId?: string | null): Promise<Notification | null> {
    const existing = await this.prisma.notification.findFirst({ where: { audience: 'FIELD_AGENT', targetId: agentCode, txId } });
    if (existing) return existing;
    const tx = await this.prisma.transaction.findUnique({ where: { id: txId } });
    if (!tx || tx.agentCode !== agentCode) return null;
    const customer = await this.prisma.customer.findUnique({ where: { id: tx.customerId }, select: { name: true } });
    const tpl = mode === 'HOLD' ? T.fieldAgentHold(tx.amount, customer?.name ?? '?') : T.fieldAgentVerify(tx.amount, customer?.name ?? '?');
    return this.create('FIELD_AGENT', agentCode, 'AGENT_TERMINAL', tpl, txId, alertId ?? null, tx.scenarioRunId);
  }

  /** Victims upstream of a cluster: one message per victim, listing the flagged numbers. */
  async notifyVictims(customerIds: string[], clusterIds: string[], alertId: string | null): Promise<Notification[]> {
    const snap = await this.risk.snapshot();
    const asOf = this.clock.nowMs();
    const cluster = new Set(clusterIds);
    const out: Notification[] = [];
    for (const id of [...new Set(customerIds)]) {
      if (cluster.has(id)) continue;
      const sent = snap.transfers.filter(
        (t) => t.customerId === id && t.toCustomerId && cluster.has(t.toCustomerId) && t.createdAt <= asOf && t.createdAt > asOf - WINDOW.week,
      );
      if (sent.length === 0) continue;
      const dup = await this.prisma.notification.findFirst({ where: { audience: 'VICTIM', targetId: id, alertId } });
      if (dup) continue;
      const victim = snap.customers.get(id)!;
      const lang = (await this.prisma.customer.findUnique({ where: { id }, select: { lang: true } }))?.lang ?? 'fr';
      const phones = [...new Set(sent.map((t) => snap.customers.get(t.toCustomerId!)?.phone ?? '?'))];
      const amount = sent.reduce((a, t) => a + t.amount, 0);
      const tpl = T.victim(phones, amount, lang);
      if (lang !== 'ln') tpl.body = await this.maybeRephrase(tpl.body);
      const n = await this.create('VICTIM', id, 'APP_PUSH', tpl, null, alertId, null, victim.name);
      out.push(n);
    }
    return out;
  }

  /** Holders of old accounts that behave like mules (lent or hijacked accounts). */
  async askAccountHolders(customerIds: string[], clusterIds: string[], alertId: string | null): Promise<Notification[]> {
    const snap = await this.risk.snapshot();
    const asOf = this.clock.nowMs();
    const cluster = new Set(clusterIds);
    const out: Notification[] = [];
    for (const id of [...new Set(customerIds)]) {
      if (!cluster.has(id)) continue;
      if (accountAgeHours(snap, id, asOf) < SUSPICIOUS.maxAgeHours) continue; // recent account = mule, nobody to ask
      const dup = await this.prisma.notification.findFirst({ where: { audience: 'ACCOUNT_HOLDER', targetId: id, alertId } });
      if (dup) continue;
      const channel = await this.pickChannel('ACCOUNT_HOLDER', id);
      let tpl: T.Template;
      if (channel === 'SMS') {
        const rebind = latestRebind(snap, id, asOf)!;
        tpl = T.holderSms(new Date(rebind.linkedAt));
      } else {
        tpl = T.holderApp(inflow24h(snap, id, asOf));
        tpl.body = await this.maybeRephrase(tpl.body);
      }
      out.push(await this.create('ACCOUNT_HOLDER', id, channel, tpl, null, alertId, null, snap.customers.get(id)?.name));
    }
    return out;
  }

  private async create(
    audience: Audience,
    targetId: string,
    channel: Channel,
    tpl: T.Template,
    txId: string | null,
    alertId: string | null,
    runId: string | null,
    targetName?: string,
  ): Promise<Notification> {
    const n = await this.prisma.notification.create({
      data: { audience, targetId, channel, title: tpl.title, body: tpl.body, choices: JSON.stringify(tpl.choices), txId, alertId, createdAt: this.clock.now() },
    });
    const who = audience === 'FIELD_AGENT' ? `l'agent ${targetId}` : `${targetName ?? targetId}`;
    await this.events.emit('GUARDIAN_NOTIFIED', 'GUARDIAN', `${tpl.title} → ${who} (${T.CHANNEL_NOTES[channel]})`, {
      notificationId: n.id,
      audience,
      targetId,
      channel,
      txId,
      alertId,
    }, runId);
    return n;
  }

  /**
   * Optional LLM rewording (3 lines max, no link, never asks for a code). Any violation → template kept.
   * Field-agent messages are never reworded: they are operational instructions.
   */
  private async maybeRephrase(body: string): Promise<string> {
    if (!this.llm.enabled) return body;
    try {
      const r = await this.llm.complete({
        system:
          "Tu reformules des messages de prévention de fraude pour des clients d'illicocash (RDC). Français simple et chaleureux, 3 lignes maximum, " +
          "aucun lien, ne demande jamais de code, de PIN ni de mot de passe. Garde exactement les montants et numéros. Réponds uniquement par le message.",
        messages: [{ role: 'user', content: [{ type: 'text', text: body }] }],
        maxTokens: 1000,
      });
      const text = textOf(r);
      const lines = text.split('\n').filter((l) => l.trim());
      const amounts = body.match(/\d+(?:[.,]\d+)? \$/g) ?? [];
      const ok =
        r.stopReason === 'end_turn' &&
        text.length > 20 &&
        text.length < 450 &&
        lines.length <= 3 &&
        !/(https?:|www\.|\.com|\bcode\b|\bpin\b|mot de passe|otp)/i.test(text) &&
        amounts.every((a) => text.includes(a));
      return ok ? text : body;
    } catch {
      return body;
    }
  }

  // ------------------------------------------------------------------ inbound

  async list(audience?: string, targetId?: string): Promise<NotificationDto[]> {
    const rows = await this.prisma.notification.findMany({
      where: { ...(audience ? { audience } : {}), ...(targetId ? { targetId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map(toDto);
  }

  async answer(id: string, answer: string): Promise<NotificationDto> {
    const n = await this.prisma.notification.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('Notification inconnue');
    const choices = parseJson<NotificationChoice[]>(n.choices, []);
    if (!choices.some((c) => c.value === answer)) throw new BadRequestException('Réponse non proposée');
    if (n.answer) throw new ConflictException('Déjà répondu');
    const r = await this.prisma.notification.updateMany({ where: { id, answer: null }, data: { answer } });
    if (r.count === 0) throw new ConflictException('Déjà répondu');

    const label = choices.find((c) => c.value === answer)!.label;
    const who = n.audience === 'FIELD_AGENT' ? `Agent ${n.targetId}` : (await this.prisma.customer.findUnique({ where: { id: n.targetId } }))?.name ?? n.targetId;
    const extra: Record<string, unknown> = {};

    switch (answer) {
      case 'REFUSED':
        extra.cooperative = true;
        break;
      case 'PAID_ANYWAY':
        // Cash already left the drawer: the held cashout is in fact paid.
        if (n.txId) await this.txOps.complete(n.txId, 'HUMAN', "l'agent a payé malgré l'alerte");
        extra.agentRisk = await this.agentRisk.update(n.targetId);
        break;
      case 'VERIFIED':
        if (n.txId) await this.txOps.complete(n.txId, 'HUMAN', 'identité vérifiée par l’agent');
        break;
      case 'SCAMMED': {
        const recoverable = await this.recoverableFor(n.targetId, n.alertId);
        extra.recoverableAmount = recoverable;
        await this.addNote(n.alertId, `Témoignage de ${who} : victime d'une arnaque. ${recoverable > 0 ? `${fmtUsd(recoverable)} récupérables (gelés).` : ''}`);
        break;
      }
      case 'LEGIT':
        await this.addNote(n.alertId, `${who} déclare une opération normale.`);
        break;
      case 'LENT':
        await this.addNote(n.alertId, `Témoignage de ${who} : a prêté son compte à un tiers.`);
        await this.prisma.notification.create({
          data: {
            audience: n.audience,
            targetId: n.targetId,
            channel: n.channel,
            title: 'ℹ️ Prévention',
            body: T.PREVENTION_MESSAGE,
            choices: '[]',
            alertId: n.alertId,
            createdAt: this.clock.now(),
          },
        });
        break;
      case 'NOT_RECOGNIZED':
        extra.requalified = 'ACCOUNT_TAKEOVER';
        if (n.alertId) await this.prisma.alert.update({ where: { id: n.alertId }, data: { accountTakeover: true } });
        await this.addNote(n.alertId, `${who} ne reconnaît pas les opérations : cas requalifié en piratage de compte.`);
        break;
    }

    const summary =
      answer === 'NOT_RECOGNIZED' ? `${who} : « ${label} » → requalifié en piratage de compte` : `${who} a répondu : « ${label} »`;
    await this.events.emit('NOTIFICATION_ANSWERED', 'HUMAN', summary, {
      notificationId: id,
      audience: n.audience,
      targetId: n.targetId,
      answer,
      txId: n.txId,
      alertId: n.alertId,
      ...extra,
    });
    return toDto((await this.prisma.notification.findUnique({ where: { id } }))!);
  }

  private async recoverableFor(victimId: string, alertId: string | null): Promise<number> {
    if (!alertId) return 0;
    const alert = await this.prisma.alert.findUnique({ where: { id: alertId } });
    const cluster = parseJson<string[]>(alert?.clusterIds, []);
    const frozen = new Set(
      (await this.prisma.customer.findMany({ where: { id: { in: cluster }, status: 'FROZEN' }, select: { id: true } })).map((c) => c.id),
    );
    const sent = await this.prisma.transaction.findMany({ where: { type: 'TRANSFER', customerId: victimId, toCustomerId: { in: [...frozen] } } });
    return sent.reduce((a, t) => a + t.amount, 0);
  }

  private async addNote(alertId: string | null, note: string) {
    if (!alertId) return;
    const a = await this.prisma.alert.findUnique({ where: { id: alertId } });
    if (!a) return;
    const notes = parseJson<string[]>(a.notes, []);
    notes.push(note);
    await this.prisma.alert.update({ where: { id: alertId }, data: { notes: JSON.stringify(notes) } });
  }
}

export function toDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    audience: n.audience as NotificationDto['audience'],
    targetId: n.targetId,
    channel: n.channel as NotificationDto['channel'],
    channelNote: T.CHANNEL_NOTES[n.channel] ?? null,
    title: n.title,
    body: n.body,
    choices: parseJson(n.choices, []),
    txId: n.txId,
    answer: n.answer,
    createdAt: n.createdAt.toISOString(),
  };
}
