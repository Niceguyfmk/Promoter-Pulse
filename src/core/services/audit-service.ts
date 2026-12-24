export type AuditAction =
  | "auth.session_resolved"
  | "photo.signed_upload_requested"
  | "admin.user_updated"
  | "report.deleted";

export type AuditEventInput = {
  tenantId: string;
  actorUserId: string | null;
  action: AuditAction;
  targetType: string;
  targetId: string | null;
  requestId?: string;
  metadata?: Record<string, unknown>;
};

export interface AuditService {
  record(event: AuditEventInput): Promise<void>;
}
