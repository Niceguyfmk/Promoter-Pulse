import "server-only";

import { AppError } from "@/core/errors/app-error";
import { createAuthService } from "@/features/auth/server/app-auth-service";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/shared/supabase/server";
import type { Database, Json } from "@/shared/supabase/database.types";
import {
  DEFAULT_ALLOWED_RADIUS_METERS,
  validateGpsCheckIn,
  type GpsCheckInMetadata
} from "../lib/gps-validation";
import { MAX_VOICE_NOTE_SECONDS, MAX_VOICE_NOTES_PER_REPORT } from "../lib/voice-notes";
import { closeStaleVisitReports } from "./close-stale-visits";
import { addDays, appDayStart } from "@/shared/time/app-time";
import { Model } from "survey-core";

type StoreRow = Database["public"]["Tables"]["retail_stores"]["Row"];
type UserRow = Database["public"]["Tables"]["users"]["Row"];
export type VisitReportRow = Database["public"]["Tables"]["visit_reports"]["Row"];

export type VisitReportWithRelations = VisitReportRow & {
  retail_stores?: Pick<
    StoreRow,
    "name" | "address" | "city" | "country" | "latitude" | "longitude" | "allowed_radius_meters"
  > | null;
  users?: Pick<UserRow, "full_name" | "email"> | null;
  survey_forms?: { schema_json: Json } | null;
};

export type VisitReportPayload = {
  reportId: string;
  storeId: string;
  formId: string | null;
  formName: string | null;
  formAnswers: Record<string, Json>;
  photoItems: Array<{ label: string; name: string; size: number; file: File }>;
  note: string | null;
  submit: boolean;
};

export type VisitReportPhotoItem = {
  label: string;
  name: string;
  size: number;
  bucket: string;
  path: string;
  contentType: string;
  url?: string;
};

const VISIT_REPORT_PHOTO_BUCKET = "visit-report-photos";
const MAX_PHOTO_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif"
]);

export type VisitReportVoiceNoteItem = {
  id: string;
  name: string;
  size: number;
  bucket: string;
  path: string;
  contentType: string;
  durationSeconds: number;
  createdAt: string;
  url?: string;
};

const VISIT_REPORT_VOICE_NOTE_BUCKET = "visit-report-voice-notes";
const MAX_VOICE_NOTE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_VOICE_NOTE_TYPES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav"
]);

const bucketsReady = new Map<string, Promise<void>>();

export type ReportStatusFilter = "all" | "under-review" | "accepted" | "rejected";
function isMissingVisitReportsTable(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { code?: string };
  return candidate.code === "42P01";
}

function visitReportStoreError(error: unknown) {
  if (isMissingVisitReportsTable(error)) {
    return new AppError(
      "INTERNAL_ERROR",
      "Visit reports are not set up in Supabase yet. Run the latest database migration, then try checking in again.",
      error
    );
  }

  return new AppError("INTERNAL_ERROR", "Failed to load visit report", error);
}

function sanitizeFileName(name: string) {
  return (
    name
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "photo"
  );
}

function asVisitReportVoiceNoteItems(value: Json): VisitReportVoiceNoteItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is VisitReportVoiceNoteItem => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return false;
    }

    return (
      typeof item.id === "string" &&
      typeof item.name === "string" &&
      typeof item.size === "number" &&
      typeof item.bucket === "string" &&
      typeof item.path === "string" &&
      typeof item.contentType === "string" &&
      typeof item.durationSeconds === "number" &&
      typeof item.createdAt === "string"
    );
  });
}

function asVisitReportPhotoItems(value: Json): VisitReportPhotoItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is VisitReportPhotoItem => {
    if (!item || typeof item !== "object") {
      return false;
    }

    return (
      "label" in item &&
      "name" in item &&
      "size" in item &&
      "bucket" in item &&
      "path" in item &&
      "contentType" in item &&
      typeof item.label === "string" &&
      typeof item.name === "string" &&
      typeof item.size === "number" &&
      typeof item.bucket === "string" &&
      typeof item.path === "string" &&
      typeof item.contentType === "string" &&
      (!("url" in item) || typeof item.url === "string")
    );
  });
}

export class VisitReportService {
  constructor(private readonly authService = createAuthService()) {}

  private async ensureBucket(name: string, maxSizeBytes: number, allowedMimeTypes: Set<string>) {
    let ready = bucketsReady.get(name);
    if (!ready) {
      ready = (async () => {
        const admin = createSupabaseAdminClient();
        const { data: bucket } = await admin.storage.getBucket(name);

        if (bucket) {
          return;
        }

        const { error } = await admin.storage.createBucket(name, {
          public: false,
          fileSizeLimit: `${maxSizeBytes}`,
          allowedMimeTypes: Array.from(allowedMimeTypes)
        });

        if (error && !error.message.toLowerCase().includes("already exists")) {
          throw new AppError("INTERNAL_ERROR", `Failed to provision ${name} storage`, error);
        }
      })().catch((error) => {
        bucketsReady.delete(name);
        throw error;
      });
      bucketsReady.set(name, ready);
    }

    await ready;
  }

  private ensurePhotoBucket() {
    return this.ensureBucket(VISIT_REPORT_PHOTO_BUCKET, MAX_PHOTO_SIZE_BYTES, ALLOWED_PHOTO_TYPES);
  }

  private async uploadVisitReportPhotos(args: {
    tenantId: string;
    reportId: string;
    storeId: string;
    files: VisitReportPayload["photoItems"];
  }) {
    if (args.files.length === 0) {
      return [] as VisitReportPhotoItem[];
    }

    await this.ensurePhotoBucket();
    const admin = createSupabaseAdminClient();

    return Promise.all(
      args.files.map(async (item) => {
        if (item.size > MAX_PHOTO_SIZE_BYTES) {
          throw new AppError("VALIDATION_ERROR", `${item.label} exceeds the 10 MB upload limit`);
        }

        const contentType = item.file.type || "application/octet-stream";
        if (!ALLOWED_PHOTO_TYPES.has(contentType)) {
          throw new AppError(
            "VALIDATION_ERROR",
            `${item.label} must be a JPG, PNG, WebP, or HEIC image`
          );
        }

        const storagePath = [
          args.tenantId,
          args.storeId,
          args.reportId,
          `${crypto.randomUUID()}-${sanitizeFileName(item.name)}`
        ].join("/");

        const { error } = await admin.storage
          .from(VISIT_REPORT_PHOTO_BUCKET)
          .upload(storagePath, item.file, { contentType, upsert: false });

        if (error) {
          throw new AppError(
            "INTERNAL_ERROR",
            `Failed to upload ${item.label.toLowerCase()}`,
            error
          );
        }

        return {
          label: item.label,
          name: item.name,
          size: item.size,
          bucket: VISIT_REPORT_PHOTO_BUCKET,
          path: storagePath,
          contentType
        } satisfies VisitReportPhotoItem;
      })
    );
  }

  async uploadSurveyFile(reportId: string, storeId: string, file: File) {
    const session = await this.authService.requireSession();
    const report = await this.getEditableReport(reportId);

    if (!report || report.store_id !== storeId) {
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }

    await this.ensurePhotoBucket();
    const admin = createSupabaseAdminClient();

    if (file.size > MAX_PHOTO_SIZE_BYTES) {
      throw new AppError("VALIDATION_ERROR", `File exceeds the 10 MB upload limit`);
    }

    const contentType = file.type || "application/octet-stream";
    const isImage = contentType.startsWith("image/");
    if (isImage && !ALLOWED_PHOTO_TYPES.has(contentType)) {
      throw new AppError("VALIDATION_ERROR", `Image must be a JPG, PNG, WebP, or HEIC image`);
    }

    const storagePath = [
      session.user.tenantId,
      storeId,
      reportId,
      `${crypto.randomUUID()}-${sanitizeFileName(file.name)}`
    ].join("/");

    const { error } = await admin.storage
      .from(VISIT_REPORT_PHOTO_BUCKET)
      .upload(storagePath, file, { contentType, upsert: false });

    if (error) {
      throw new AppError("INTERNAL_ERROR", `Failed to upload file`, error);
    }

    // Immediately return a signed URL so SurveyJS can preview it
    const { data: urlData } = await admin.storage
      .from(VISIT_REPORT_PHOTO_BUCKET)
      .createSignedUrl(storagePath, 60 * 60 * 24 * 30); // 30 days expiry

    return {
      name: file.name,
      type: file.type,
      content: urlData?.signedUrl || ""
    };
  }

  private async withSignedPhotoUrls<T extends { bucket: string; path: string; url?: string }>(
    items: T[]
  ) {
    if (items.length === 0) {
      return items;
    }

    const admin = createSupabaseAdminClient();

    return Promise.all(
      items.map(async (item) => {
        const { data, error } = await admin.storage
          .from(item.bucket)
          .createSignedUrl(item.path, 60 * 60);
        if (error || !data?.signedUrl) {
          console.error("[VisitReportService] Failed to sign photo URL:", error);
          return item;
        }

        return {
          ...item,
          url: data.signedUrl
        };
      })
    );
  }

  // Form uploads are saved inside the answers as expiring signed links. Re-sign them on read,
  // and only for files under the report's own company folder.
  async withFreshAnswerUrls(answers: Json, tenantId: string): Promise<Json> {
    if (Array.isArray(answers)) {
      return Promise.all(answers.map((item) => this.withFreshAnswerUrls(item, tenantId)));
    }

    if (!answers || typeof answers !== "object") {
      return answers;
    }

    const record = answers as Record<string, Json>;
    if (typeof record.content === "string") {
      const marker = `/object/sign/${VISIT_REPORT_PHOTO_BUCKET}/`;
      const path = decodeURIComponent(record.content.split(marker)[1]?.split("?")[0] ?? "");
      if (!path.startsWith(`${tenantId}/`) || path.includes("..")) {
        return record;
      }

      const [signed] = await this.withSignedPhotoUrls([
        { bucket: VISIT_REPORT_PHOTO_BUCKET, path, url: record.content }
      ]);
      return { ...record, content: signed?.url ?? record.content };
    }

    const entries = await Promise.all(
      Object.entries(record).map(
        async ([key, value]) =>
          [key, await this.withFreshAnswerUrls(value as Json, tenantId)] as const
      )
    );
    return Object.fromEntries(entries);
  }

  async uploadVoiceNote(args: {
    reportId: string;
    storeId: string;
    file: File;
    durationSeconds: number;
  }) {
    const session = await this.authService.requireSession();
    const report = await this.getEditableReport(args.reportId);

    if (!report || report.store_id !== args.storeId) {
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }

    const existing = asVisitReportVoiceNoteItems(report.voice_note_items);
    if (existing.length >= MAX_VOICE_NOTES_PER_REPORT) {
      throw new AppError(
        "VALIDATION_ERROR",
        `A report can have at most ${MAX_VOICE_NOTES_PER_REPORT} voice notes`
      );
    }

    if (args.file.size === 0) {
      throw new AppError("VALIDATION_ERROR", "Voice note is empty");
    }

    if (args.file.size > MAX_VOICE_NOTE_SIZE_BYTES) {
      throw new AppError("VALIDATION_ERROR", "Voice note exceeds the 5 MB upload limit");
    }

    // MediaRecorder reports e.g. "audio/webm;codecs=opus"; storage matches on the base type.
    const contentType = (args.file.type.split(";")[0] ?? "").trim().toLowerCase();
    if (!ALLOWED_VOICE_NOTE_TYPES.has(contentType)) {
      throw new AppError("VALIDATION_ERROR", "Voice note format is not supported");
    }

    await this.ensureBucket(
      VISIT_REPORT_VOICE_NOTE_BUCKET,
      MAX_VOICE_NOTE_SIZE_BYTES,
      ALLOWED_VOICE_NOTE_TYPES
    );
    const admin = createSupabaseAdminClient();
    const id = crypto.randomUUID();
    const storagePath = [
      session.user.tenantId,
      args.storeId,
      args.reportId,
      `${id}-${sanitizeFileName(args.file.name)}`
    ].join("/");

    const { error: uploadError } = await admin.storage
      .from(VISIT_REPORT_VOICE_NOTE_BUCKET)
      .upload(storagePath, args.file, { contentType, upsert: false });

    if (uploadError) {
      throw new AppError("INTERNAL_ERROR", "Failed to upload voice note", uploadError);
    }

    const item: VisitReportVoiceNoteItem = {
      id,
      name: args.file.name,
      size: args.file.size,
      bucket: VISIT_REPORT_VOICE_NOTE_BUCKET,
      path: storagePath,
      contentType,
      durationSeconds: Math.min(
        Math.max(Math.round(args.durationSeconds) || 1, 1),
        MAX_VOICE_NOTE_SECONDS
      ),
      createdAt: new Date().toISOString()
    };

    const { data, error } = await admin
      .from("visit_reports")
      .update({
        voice_note_items: [...existing, item] as Json,
        updated_at: new Date().toISOString()
      })
      .eq("id", args.reportId)
      .eq("store_id", args.storeId)
      .eq("promoter_user_id", session.user.id)
      .eq("tenant_id", session.user.tenantId)
      .in("status", ["draft", "rejected"])
      .select("id")
      .maybeSingle();

    if (error || !data) {
      await admin.storage.from(VISIT_REPORT_VOICE_NOTE_BUCKET).remove([storagePath]);
      if (error) {
        console.error("[VisitReportService] Failed to save voice note:", error);
        throw new AppError("INTERNAL_ERROR", "Failed to save voice note", error);
      }
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }

    const [signed] = await this.withSignedPhotoUrls([item]);
    return signed ?? item;
  }

  async deleteVoiceNote(reportId: string, storeId: string, noteId: string) {
    const session = await this.authService.requireSession();
    const report = await this.getEditableReport(reportId);

    if (!report || report.store_id !== storeId) {
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }

    const existing = asVisitReportVoiceNoteItems(report.voice_note_items);
    const target = existing.find((item) => item.id === noteId);
    if (!target) {
      return;
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("visit_reports")
      .update({
        voice_note_items: existing.filter((item) => item.id !== noteId) as Json,
        updated_at: new Date().toISOString()
      })
      .eq("id", reportId)
      .eq("store_id", storeId)
      .eq("promoter_user_id", session.user.id)
      .eq("tenant_id", session.user.tenantId)
      .in("status", ["draft", "rejected"])
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to delete voice note:", error);
      throw new AppError("INTERNAL_ERROR", "Failed to delete voice note", error);
    }

    if (!data) {
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }

    const { error: removeError } = await admin.storage.from(target.bucket).remove([target.path]);
    if (removeError) {
      console.error("[VisitReportService] Failed to remove voice note file:", removeError);
    }
  }

  async getVoiceNotes(report: VisitReportRow) {
    const session = await this.authService.requireSession();
    if (report.promoter_user_id !== session.user.id || report.tenant_id !== session.user.tenantId) {
      throw new AppError("FORBIDDEN", "You cannot view these voice notes");
    }

    return this.withSignedPhotoUrls(asVisitReportVoiceNoteItems(report.voice_note_items));
  }

  async getPlace(storeId: string) {
    const session = await this.authService.requireSession();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("retail_stores")
      .select("*")
      .eq("id", storeId)
      .eq("tenant_id", session.user.tenantId)
      .single();

    if (error || !data) {
      throw new AppError("NOT_FOUND", "Place not found");
    }

    return data as StoreRow;
  }

  async getActiveReportForPlace(storeId: string) {
    const session = await this.authService.requireSession();
    await closeStaleVisitReports();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("visit_reports")
      .select("*")
      .eq("tenant_id", session.user.tenantId)
      .eq("store_id", storeId)
      .eq("promoter_user_id", session.user.id)
      .eq("status", "draft")
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to load active visit report:", error);
      throw visitReportStoreError(error);
    }

    return data as VisitReportRow | null;
  }

  async getEditableReport(reportId: string) {
    const session = await this.authService.requireSession();
    await closeStaleVisitReports();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("visit_reports")
      .select("*")
      .eq("id", reportId)
      .eq("tenant_id", session.user.tenantId)
      .eq("promoter_user_id", session.user.id)
      .in("status", ["draft", "rejected"])
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to load editable report:", error);
      throw visitReportStoreError(error);
    }

    return data as VisitReportRow | null;
  }

  // GPS is the only way to check in: the promoter must be inside the store radius.
  async startGpsCheckIn(storeId: string, metadata: GpsCheckInMetadata) {
    const session = await this.authService.requireSession();
    if (
      !session.roles.includes("promoter") ||
      session.roles.some((role) => role === "admin" || role === "manager")
    ) {
      throw new AppError("FORBIDDEN", "Only promoters can check in");
    }

    const supabase = await createSupabaseServerClient();

    const { data: store, error: storeError } = await supabase
      .from("retail_stores")
      .select("id, is_active, latitude, longitude, allowed_radius_meters, geofence_radius_meters")
      .eq("id", storeId)
      .eq("tenant_id", session.user.tenantId)
      .single();

    if (storeError || !store) {
      throw new AppError("NOT_FOUND", "Place not found");
    }

    if (store.is_active === false) {
      throw new AppError("VALIDATION_ERROR", "This place is inactive");
    }

    const { data: assignment } = await supabase
      .from("place_promoter_assignments")
      .select("store_id")
      .eq("store_id", storeId)
      .eq("user_id", session.user.id)
      .maybeSingle();

    if (!assignment) {
      throw new AppError("FORBIDDEN", "This place is not assigned to you");
    }

    if (store.latitude == null || store.longitude == null) {
      throw new AppError("VALIDATION_ERROR", "This place does not have GPS coordinates configured");
    }

    const validation = validateGpsCheckIn(metadata, {
      latitude: Number(store.latitude),
      longitude: Number(store.longitude),
      allowedRadiusMeters:
        store.allowed_radius_meters ?? store.geofence_radius_meters ?? DEFAULT_ALLOWED_RADIUS_METERS
    });

    if (!validation.allowed) {
      throw new AppError("VALIDATION_ERROR", validation.message);
    }

    const existing = await this.getActiveReportForPlace(storeId);
    if (existing) {
      return existing;
    }

    // Written with the service role after the checks above.
    const { data, error } = await createSupabaseAdminClient()
      .from("visit_reports")
      .insert({
        tenant_id: session.user.tenantId,
        store_id: storeId,
        promoter_user_id: session.user.id,
        check_in_type: "gps",
        status: "draft",
        checkin_lat: metadata.latitude,
        checkin_lng: metadata.longitude,
        checkin_accuracy: metadata.accuracy,
        // Server time: the phone clock can be wrong or changed.
        checkin_at: new Date().toISOString(),
        checkin_distance_meters: Number(validation.distanceMeters.toFixed(2))
      })
      .select("*")
      .single();

    if (error || !data) {
      console.error("[VisitReportService] Failed to check in:", error);
      if (error && isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to check in", error);
    }

    return data as VisitReportRow;
  }

  async saveVisitReport(payload: VisitReportPayload) {
    const session = await this.authService.requireSession();
    const supabase = createSupabaseAdminClient();
    const existingReport = await this.getEditableReport(payload.reportId);

    if (!existingReport || existingReport.store_id !== payload.storeId) {
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }

    let resolvedFormId = payload.formId;

    if (!resolvedFormId) {
      const { data: defaultAssignment, error: defaultAssignmentError } = await supabase
        .from("place_form_assignments")
        .select("form_id")
        .eq("store_id", payload.storeId)
        .limit(1)
        .maybeSingle();

      if (defaultAssignmentError) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Failed to resolve assigned form",
          defaultAssignmentError
        );
      }

      resolvedFormId = defaultAssignment?.form_id ?? null;
    }

    if (!resolvedFormId) {
      throw new AppError("VALIDATION_ERROR", "Select an assigned form before saving the report");
    }

    const { data: formRecord, error: formRecordError } = await supabase
      .from("survey_forms")
      .select("id, name, tenant_id, is_active, deleted_at, schema_json")
      .eq("id", resolvedFormId)
      .maybeSingle();

    if (formRecordError) {
      throw new AppError("INTERNAL_ERROR", "Failed to load selected form", formRecordError);
    }

    if (
      !formRecord ||
      formRecord.tenant_id !== session.user.tenantId ||
      !formRecord.is_active ||
      formRecord.deleted_at
    ) {
      throw new AppError("VALIDATION_ERROR", "This form is not available for the selected place");
    }

    const { data: assignment, error: assignmentError } = await supabase
      .from("place_form_assignments")
      .select("form_id")
      .eq("store_id", payload.storeId)
      .eq("form_id", resolvedFormId)
      .maybeSingle();

    if (assignmentError) {
      throw new AppError("INTERNAL_ERROR", "Failed to verify assigned form", assignmentError);
    }

    if (!assignment) {
      throw new AppError("VALIDATION_ERROR", "This form is not assigned to the selected place");
    }

    if (payload.submit) {
      const model = new Model(formRecord.schema_json);
      model.data = payload.formAnswers;
      if (!model.validate(false, false)) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Answer all required questions in the form before you submit"
        );
      }
    }

    const existingPhotoItems = asVisitReportPhotoItems(existingReport.photo_items);
    const uploadedPhotoItems = await this.uploadVisitReportPhotos({
      tenantId: session.user.tenantId,
      reportId: payload.reportId,
      storeId: payload.storeId,
      files: payload.photoItems
    });
    const mergedPhotoItems = new Map(existingPhotoItems.map((item) => [item.label, item]));

    for (const item of uploadedPhotoItems) {
      mergedPhotoItems.set(item.label, item);
    }

    const updates = {
      form_id: resolvedFormId,
      form_name: formRecord.name,
      form_answers: payload.formAnswers as Json,
      ...(mergedPhotoItems.size > 0
        ? { photo_items: Array.from(mergedPhotoItems.values()) as Json }
        : {}),
      note: payload.note,
      ...(payload.submit
        ? {
            status: "submitted" as const,
            checked_out_at: existingReport.checked_out_at ?? new Date().toISOString(),
            reviewed_by_user_id: null,
            reviewed_at: null,
            review_note: null
          }
        : {}),
      updated_at: new Date().toISOString()
    } satisfies Database["public"]["Tables"]["visit_reports"]["Update"];

    const { data, error } = await supabase
      .from("visit_reports")
      .update(updates)
      .eq("id", payload.reportId)
      .eq("store_id", payload.storeId)
      .eq("promoter_user_id", session.user.id)
      .eq("tenant_id", session.user.tenantId)
      .in("status", ["draft", "rejected"])
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to save visit report:", error);
      if (isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to save visit report", error);
    }

    if (!data) {
      throw new AppError("INVALID_STATE", "This report can no longer be edited");
    }
  }

  async getReportForReview(reportId: string) {
    const session = await this.authService.requireSession();
    const isAdmin = session.roles.includes("admin");
    const isManager = session.roles.includes("manager");

    if (!isAdmin && !isManager) {
      throw new AppError("FORBIDDEN", "Only managers can review reports");
    }

    const admin = createSupabaseAdminClient();
    let query = admin
      .from("visit_reports")
      .select(
        `
        *,
        retail_stores!visit_reports_store_id_fkey(name, address, city, country, latitude, longitude, allowed_radius_meters),
        users!visit_reports_promoter_user_id_fkey(full_name, email),
        survey_forms!visit_reports_form_id_fkey(schema_json)
      `
      )
      .eq("id", reportId)
      .is("deleted_at", null);

    if (!isAdmin) {
      query = query.eq("tenant_id", session.user.tenantId);
    }

    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to load report:", error);
      if (isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to load report", error);
    }

    if (!data) {
      return null;
    }

    const report = data as unknown as VisitReportWithRelations;
    const [photoItems, voiceNotes] = await Promise.all([
      this.withSignedPhotoUrls(asVisitReportPhotoItems(report.photo_items)),
      this.withSignedPhotoUrls(asVisitReportVoiceNoteItems(report.voice_note_items))
    ]);
    report.photo_items = photoItems as Json;
    report.form_answers = await this.withFreshAnswerUrls(report.form_answers, report.tenant_id);

    return { ...report, voiceNotes };
  }

  async listReportsForReview(filters?: {
    formName?: string | undefined;
    promoterName?: string | undefined;
    submittedDate?: string | undefined;
    status?: ReportStatusFilter;
  }) {
    const session = await this.authService.requireSession();
    const isAdmin = session.roles.includes("admin");
    const isManager = session.roles.includes("manager");

    if (!isAdmin && !isManager) {
      throw new AppError("FORBIDDEN", "Only managers can review reports");
    }

    const admin = createSupabaseAdminClient();
    // List view only renders scalar fields — the heavy jsonb columns
    // (form_answers/photo_items/sales_numbers/merchandising) and the
    // survey_forms.schema_json join are fetched per-row by getReportForReview
    // instead, since they're only needed on the single-report detail view.
    let query = admin
      .from("visit_reports")
      .select(
        `
        id, tenant_id, store_id, promoter_user_id, check_in_type, status,
        started_at, checkin_at, checked_out_at, form_id, form_name, note,
        reviewed_by_user_id, reviewed_at, review_note, created_at, updated_at,
        retail_stores!visit_reports_store_id_fkey(name, address, city, country, latitude, longitude, allowed_radius_meters),
        users!visit_reports_promoter_user_id_fkey(full_name, email)
      `
      )
      .is("deleted_at", null)
      .order("checked_out_at", { ascending: false, nullsFirst: false })
      .order("started_at", { ascending: false })
      .limit(50);

    if (!isAdmin) {
      query = query.eq("tenant_id", session.user.tenantId);
    }

    if (filters?.formName) {
      query = query.ilike("form_name", `%${filters.formName}%`);
    }

    if (filters?.promoterName) {
      // Resolve names first so the 50-row limit applies to matching reports only.
      let usersQuery = admin.from("users").select("id, full_name, email");
      if (!isAdmin) {
        usersQuery = usersQuery.eq("tenant_id", session.user.tenantId);
      }
      const { data: users, error: usersError } = await usersQuery;
      if (usersError) {
        throw new AppError("INTERNAL_ERROR", "Failed to load reports", usersError);
      }

      const needle = filters.promoterName.toLowerCase();
      query = query.in(
        "promoter_user_id",
        (users ?? [])
          .filter((user) => (user.full_name || user.email).toLowerCase().includes(needle))
          .map((user) => user.id)
      );
    }

    if (filters?.status && filters.status !== "all") {
      query = query.eq("status", filters.status === "under-review" ? "submitted" : filters.status);
    }

    if (filters?.submittedDate) {
      const start = appDayStart(filters.submittedDate);
      const end = addDays(start, 1);
      query = query
        .gte("checked_out_at", start.toISOString())
        .lt("checked_out_at", end.toISOString());
    }

    const { data, error } = await query;

    if (error) {
      console.error("[VisitReportService] Failed to load reports:", error);
      if (isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to load reports", error);
    }

    return (data ?? []) as unknown as VisitReportWithRelations[];
  }

  // The signed-in promoter's voice notes, newest first, from their latest 50 visits.
  async listPromoterVoiceNotes() {
    const session = await this.authService.requireSession();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("visit_reports")
      .select("voice_note_items, retail_stores!visit_reports_store_id_fkey(name)")
      .eq("tenant_id", session.user.tenantId)
      .eq("promoter_user_id", session.user.id)
      .is("deleted_at", null)
      .order("started_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("[VisitReportService] Failed to load voice notes:", error);
      throw visitReportStoreError(error);
    }

    const rows = (data ?? []) as unknown as Array<{
      voice_note_items: Json;
      retail_stores: { name: string } | null;
    }>;
    const notes = rows.flatMap((row) =>
      asVisitReportVoiceNoteItems(row.voice_note_items).map((note) => ({
        ...note,
        storeName: row.retail_stores?.name || "Store"
      }))
    );
    const signed = await this.withSignedPhotoUrls(notes);

    return signed
      .flatMap((note) =>
        note.url
          ? [
              {
                createdAt: note.createdAt,
                durationSeconds: note.durationSeconds,
                id: note.id,
                storeName: note.storeName,
                url: note.url
              }
            ]
          : []
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async listPromoterReports(filters: {
    formName?: string | undefined;
    submittedDate?: string | undefined;
    status?: ReportStatusFilter;
  }) {
    const session = await this.authService.requireSession();
    if (
      !session.roles.includes("promoter") ||
      session.roles.some((role) => role === "admin" || role === "manager")
    ) {
      throw new AppError("FORBIDDEN", "Only promoters can view their reports");
    }

    const supabase = await createSupabaseServerClient();
    // Same rationale as listReportsForReview: drop the heavy jsonb columns
    // that this list view never renders.
    let query = supabase
      .from("visit_reports")
      .select(
        `
        id, tenant_id, store_id, promoter_user_id, check_in_type, status,
        started_at, checkin_at, checked_out_at, form_id, form_name, note,
        reviewed_by_user_id, reviewed_at, review_note, created_at, updated_at,
        retail_stores!visit_reports_store_id_fkey(name, address, city, country, latitude, longitude, allowed_radius_meters)
      `
      )
      .eq("tenant_id", session.user.tenantId)
      .eq("promoter_user_id", session.user.id)
      .neq("status", "draft")
      .is("deleted_at", null)
      .order("checked_out_at", { ascending: false, nullsFirst: false })
      .limit(50);

    if (filters.formName) {
      query = query.ilike("form_name", `%${filters.formName}%`);
    }

    if (filters.status && filters.status !== "all") {
      query = query.eq("status", filters.status === "under-review" ? "submitted" : filters.status);
    }

    if (filters.submittedDate) {
      const start = appDayStart(filters.submittedDate);
      const end = addDays(start, 1);
      query = query
        .gte("checked_out_at", start.toISOString())
        .lt("checked_out_at", end.toISOString());
    }

    const { data, error } = await query;

    if (error) {
      console.error("[VisitReportService] Failed to load promoter reports:", error);
      if (isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to load reports", error);
    }

    return (data ?? []) as unknown as VisitReportWithRelations[];
  }

  async reviewReport(reportId: string, status: "accepted" | "rejected", reviewNote: string | null) {
    const session = await this.authService.requireSession();
    if (!session.roles.some((role) => role === "admin" || role === "manager")) {
      throw new AppError("FORBIDDEN", "Only managers can review reports");
    }

    const admin = createSupabaseAdminClient();
    let query = admin
      .from("visit_reports")
      .update({
        status,
        reviewed_by_user_id: session.user.id,
        reviewed_at: new Date().toISOString(),
        review_note: reviewNote,
        updated_at: new Date().toISOString()
      })
      .eq("id", reportId)
      .eq("status", "submitted")
      .is("deleted_at", null);

    // Platform admins can open any company's report, so they can review it too.
    if (!session.roles.includes("admin")) {
      query = query.eq("tenant_id", session.user.tenantId);
    }

    const { data, error } = await query.select("id").maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to review report:", error);
      if (isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to review report", error);
    }

    if (!data) {
      throw new AppError("INVALID_STATE", "Report not found or no longer waiting for review");
    }
  }

  async deleteReport(reportId: string) {
    const session = await this.authService.requireSession();
    const isAdmin = session.roles.includes("admin");
    const isManager = session.roles.includes("manager");

    if (!isAdmin && !isManager) {
      throw new AppError("FORBIDDEN", "Only managers can delete reports");
    }

    const admin = createSupabaseAdminClient();
    let query = admin
      .from("visit_reports")
      .update({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq("id", reportId)
      .is("deleted_at", null)
      .select("id, tenant_id");

    if (!isAdmin) {
      query = query.eq("tenant_id", session.user.tenantId);
    }

    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error("[VisitReportService] Failed to delete report:", error);
      if (isMissingVisitReportsTable(error)) {
        throw visitReportStoreError(error);
      }
      throw new AppError("INTERNAL_ERROR", "Failed to delete report", error);
    }

    if (!data) {
      throw new AppError("NOT_FOUND", "Report not found");
    }

    await this.recordReportDeletions(session.user.id, [data], { bulk: false });
  }

  private async recordReportDeletions(
    actorUserId: string,
    deleted: { id: string; tenant_id: string }[],
    metadata: Record<string, Json>
  ) {
    if (deleted.length === 0) {
      return;
    }

    const idsByTenant = new Map<string, string[]>();
    for (const report of deleted) {
      idsByTenant.set(report.tenant_id, [...(idsByTenant.get(report.tenant_id) ?? []), report.id]);
    }

    const { error } = await createSupabaseAdminClient()
      .from("audit_logs")
      .insert(
        [...idsByTenant].map(([tenantId, reportIds]) => ({
          tenant_id: tenantId,
          actor_user_id: actorUserId,
          action: "report.deleted" as const,
          target_type: "visit_report",
          target_id: reportIds.length === 1 ? (reportIds[0] ?? null) : null,
          metadata: { ...metadata, count: reportIds.length, reportIds }
        }))
      );

    if (error) {
      console.error("[VisitReportService] Reports deleted but audit log failed:", error);
      throw new AppError(
        "INTERNAL_ERROR",
        "Reports were deleted but logging the deletion failed",
        error
      );
    }
  }

  async deleteReportsBefore(cutoffDate: string) {
    const session = await this.authService.requireSession();

    if (!session.roles.includes("admin")) {
      throw new AppError("FORBIDDEN", "Only admins can bulk delete reports");
    }

    const cutoff = appDayStart(cutoffDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate) || Number.isNaN(cutoff.getTime())) {
      throw new AppError("VALIDATION_ERROR", "A valid cutoff date is required");
    }
    const cutoffIso = cutoff.toISOString();

    // "Date submitted" is checked_out_at; drafts have none, so fall back to created_at.
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("visit_reports")
      .update({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .is("deleted_at", null)
      .or(`checked_out_at.lt.${cutoffIso},and(checked_out_at.is.null,created_at.lt.${cutoffIso})`)
      .select("id, tenant_id");

    if (error) {
      console.error("[VisitReportService] Failed to bulk delete reports:", error);
      throw new AppError("INTERNAL_ERROR", "Failed to delete reports", error);
    }

    await this.recordReportDeletions(session.user.id, data ?? [], {
      bulk: true,
      cutoffDate
    });

    return data?.length ?? 0;
  }
}

export function createVisitReportService() {
  return new VisitReportService();
}
