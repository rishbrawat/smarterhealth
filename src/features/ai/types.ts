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
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string;
  timestamp: string;
  response?: CopilotResponse;
}
