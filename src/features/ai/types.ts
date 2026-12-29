export interface RagSource {
  kind: string;
  label: string;
  count: number;
}

export interface CopilotChart {
  title: string;
  type: 'bar' | 'line' | 'pie';
  subtitle?: string | null;
  labels: string[];
  values: number[];
  unit?: string | null;
}

export interface CopilotTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface CopilotSlide {
  title: string;
  bullets: string[];
  note?: string | null;
}

export interface CopilotSettings {
  writeAccessEnabled: boolean;
  memoryEnabled: boolean;
  ragContextEnabled: boolean;
  streamingEnabled: boolean;
  autoFollowUps: boolean;
  historyTurns: number;
  responseStyle: 'concise' | 'balanced' | 'detailed';
}

export interface CopilotActionField {
  key: string;
  label: string;
  value: string;
}

export interface CopilotActionProposal {
  actionId: string;
  actionType: string;
  title: string;
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  targetId?: string | null;
  requiredScope: string;
  fields: CopilotActionField[];
  parameters: Record<string, string>;
  status: 'Proposed' | 'Executed' | 'Cancelled' | 'Failed' | 'Skipped';
  auditId?: string | null;
  resultMessage?: string | null;
  resolvedAt?: string | null;
}

export interface CopilotBatchResult {
  ok: boolean;
  status: string;
  completedCount: number;
  totalCount: number;
  message: string;
  updatedProposals: CopilotActionProposal[];
}

export interface CopilotActionResult {
  ok: boolean;
  status: string;
  auditId?: string | null;
  message: string;
  resultData?: unknown;
  updatedProposal?: CopilotActionProposal | null;
}

export interface CopilotActionAuditEntry {
  auditId: string;
  userRole: string;
  effectiveRole: string;
  conversationId?: string | null;
  actionType: string;
  targetId?: string | null;
  summary: string;
  status: string;
  resultJson?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface CopilotMemoryItem {
  memoryId: string;
  category: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface CopilotResponse {
  reply: string;
  reportTitle: string;
  usedGemini: boolean;
  sources: RagSource[];
  charts: CopilotChart[];
  table?: CopilotTable | null;
  slides: CopilotSlide[];
  suggestedFollowUps: string[];
  conversationId?: string | null;
  conversationTitle?: string | null;
  messageId?: string | null;
  roleScope?: string | null;
  proposedAction?: CopilotActionProposal | null;
  proposedActions?: CopilotActionProposal[] | null;
  memorySaved?: string | null;
}

export interface CopilotCapabilities {
  role: string;
  actualRole?: string;
  scopeLabel: string;
  switchableRoles?: string[];
  allowedScopes: string[];
  restrictedScopes: string[];
  starterPrompts: string[];
}

export interface CopilotConversationSummary {
  conversationId: string;
  title: string;
  activeSection?: string | null;
  messageCount: number;
  lastMessagePreview?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CopilotApiMessage {
  messageId: string;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string | null;
  createdAt: string;
  response?: CopilotResponse | null;
}

export interface CopilotConversationDetail {
  conversationId: string;
  title: string;
  activeSection?: string | null;
  userRole: string;
  createdAt: string;
  updatedAt: string;
  messages: CopilotApiMessage[];
}

export interface CopilotAttachment {
  name: string;
  mimeType: string;
  base64?: string;
  text?: string;
  sizeBytes: number;
  truncated?: boolean;
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string;
  timestamp: string;
  response?: CopilotResponse;
  isNew?: boolean;
}
