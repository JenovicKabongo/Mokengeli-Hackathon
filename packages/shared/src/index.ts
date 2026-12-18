// Shared types between the API and the web app. Types only (erased at runtime).

export type Actor = 'RED' | 'SYSTEM' | 'BLUE' | 'GUARDIAN' | 'HUMAN';

export type EventType =
  | 'ACCOUNT_CREATED'
  | 'DEVICE_REBOUND'
  | 'TRANSFER_COMPLETED'
  | 'CASHOUT_REQUESTED'
  | 'RISK_EVALUATED'
  | 'TX_COMPLETED'
  | 'TX_HELD'
  | 'TX_BLOCKED'
  | 'CLUSTER_DETECTED'
  | 'ALERT_RAISED'
  | 'BLUE_TOOL_CALL'
  | 'BLUE_DECISION'
  | 'MANIPULATION_DETECTED'
  | 'ACTION_PENDING_APPROVAL'
  | 'ACTION_APPROVED'
  | 'ACTION_REJECTED'
  | 'CLUSTER_FROZEN'
  | 'AGENT_FLOAT_SUSPENDED'
  | 'AGENT_RISK_UPDATED'
  | 'GUARDIAN_NOTIFIED'
  | 'NOTIFICATION_ANSWERED'
  | 'RULE_PROPOSED'
  | 'RULE_ACTIVATED'
  | 'SCENARIO_STARTED'
  | 'SCENARIO_PHASE'
  | 'SCENARIO_STEP'
  | 'SCENARIO_ENDED'
  | 'SHIELD_CHANGED'
  | 'LLM_CHANGED'
  | 'DEMO_RESET';

export interface StreamEvent {
  id: string;
  type: EventType;
  actor: Actor;
  summary: string;
  payload: Record<string, unknown>;
  scenarioRunId: string | null;
  createdAt: string;
}

export type MetricName =
  | 'account_age_hours'
  | 'passthrough_ratio_24h'
  | 'distinct_senders_24h'
  | 'inflow_ratio_avg_24h'
  | 'rebind_age_hours'
  | 'cluster_size'
  | 'manipulation_memo_7d'
  | 'agent_suspicious_accounts_60min'
  | 'sync_cashout_accounts_2h';

export type Op = '<' | '<=' | '>' | '>=' | '==';

export interface Condition {
  metric: MetricName;
  op: Op;
  value: number | boolean;
}

export interface RuleDef {
  metric: MetricName;
  op: Op;
  value: number | boolean;
  when?: Condition[];
}

export interface RiskReason {
  ruleId: string;
  label: string;
  weight: number;
}

export type Decision = 'ALLOW' | 'VERIFY' | 'HOLD';

export type TxStatus = 'PENDING' | 'HELD' | 'COMPLETED' | 'BLOCKED';

export type GraphNodeKind = 'VICTIM' | 'MULE' | 'LENT' | 'DEVICE' | 'AGENT';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  flagged: boolean;
  frozen?: boolean;
  suspended?: boolean;
}

export type GraphEdgeKind = 'TRANSFER' | 'REBIND' | 'CASHOUT';

export interface GraphEdge {
  id: string;
  kind: GraphEdgeKind;
  source: string;
  target: string;
  amount?: number;
  status?: TxStatus;
  manipulation?: boolean;
}

export interface GraphDto {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface BacktestResult {
  fraudCaught: number;
  fraudTotal: number;
  falsePositiveRate: number;
}

export interface NotificationChoice {
  value: string;
  label: string;
  tone: 'green' | 'red' | 'neutral';
}

export interface NotificationDto {
  id: string;
  audience: 'FIELD_AGENT' | 'VICTIM' | 'ACCOUNT_HOLDER';
  targetId: string;
  channel: 'AGENT_TERMINAL' | 'APP_PUSH' | 'SMS' | 'CALL_CENTER';
  channelNote: string | null;
  title: string;
  body: string;
  choices: NotificationChoice[];
  txId: string | null;
  answer: string | null;
  createdAt: string;
}

export interface PendingActionDto {
  id: string;
  alertId: string | null;
  name: 'freeze_cluster' | 'suspend_agent_float' | 'activate_rule';
  args: Record<string, unknown>;
  rationale: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

export interface AlertDto {
  id: string;
  kind: 'TRANSACTION' | 'AGENT';
  entityId: string;
  clusterIds: string[];
  txIds: string[];
  score: number;
  reasons: RiskReason[];
  explanation: string | null;
  manipulationAttempt: boolean;
  accountTakeover: boolean;
  status: 'OPEN' | 'CLOSED';
  createdAt: string;
  actions: PendingActionDto[];
}

export interface RuleDto {
  id: string;
  label: string;
  definition: RuleDef;
  weight: number;
  source: 'BASE' | 'LEARNED';
  active: boolean;
  backtest: BacktestResult | null;
  pendingActionId: string | null;
}

export interface MetricsDto {
  savedAmount: number;
  lostAmount: number;
  avgDetectionMs: number | null;
  frozenAccounts: number;
  suspendedAgents: number;
  blockedAttacks: { blocked: number; total: number };
  manipulationAttempts: number;
  falsePositives: number;
}

export interface DemoStateDto {
  shield: boolean;
  llmEnabled: boolean;
  llmAvailable: boolean;
  publicWebUrl: string;
  runningScenario: { runId: string; variant: 'BASE' | 'EVASION' } | null;
}
