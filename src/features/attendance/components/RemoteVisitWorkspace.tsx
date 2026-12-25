"use client";

import { useActionState, useCallback, useState, useMemo } from "react";
import type { Json } from "@/shared/supabase/database.types";
import type {
  VisitReportRow,
  VisitReportVoiceNoteItem
} from "@/features/attendance/server/visit-report-service";
import { saveVisitReportAction } from "@/features/attendance/server/visit-report-actions";
import {
  AssignedSurveyForm,
  type AssignedFormOption
} from "@/features/forms/components/AssignedSurveyForm";
import { VoiceNoteRecorder } from "@/features/attendance/components/VoiceNoteRecorder";
import { ShiftTimer } from "@/features/promoter/components/ShiftTimer";
import { formatTime } from "@/features/promoter/lib";
import { ButtonLoader, LoadingLink } from "@/shared/loading";

type Store = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  country: string | null;
};

function asRecord(value: Json): Record<string, Json> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, Json>;
}

export function RemoteVisitWorkspace({
  assignedForms,
  report,
  store,
  voiceNotes
}: {
  assignedForms: AssignedFormOption[];
  report: VisitReportRow;
  store: Store;
  voiceNotes: VisitReportVoiceNoteItem[];
}) {
  const visitFormId = "visit-report-form";
  const formAnswers = useMemo(() => asRecord(report.form_answers), [report.form_answers]);
  const hasSavedForm = Boolean(report.form_id && Object.keys(formAnswers).length > 0);

  const initialFormId = report.form_id ?? assignedForms[0]?.id ?? "";
  const initialFormName = assignedForms.find((f) => f.id === initialFormId)?.name ?? "";

  const [currentAnswers, setCurrentAnswers] = useState<Record<string, Json>>(formAnswers);
  const [currentFormId, setCurrentFormId] = useState(initialFormId);
  const [currentFormName, setCurrentFormName] = useState(initialFormName);
  const [pendingIntent, setPendingIntent] = useState<"save" | "submit" | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const selectedForm = assignedForms.find((form) => form.id === currentFormId) ?? assignedForms[0];
  const formSummary = useMemo(() => getFormSummary(selectedForm?.schema_json), [selectedForm]);
  const answeredRequired = formSummary.requiredNames.filter((name) =>
    hasAnswer(currentAnswers[name])
  ).length;

  const [saveState, saveAction] = useActionState(saveVisitReportAction, { error: null });
  const [prevSaveState, setPrevSaveState] = useState(saveState);
  if (saveState !== prevSaveState) {
    setPrevSaveState(saveState);
    setPendingIntent(null);
  }

  // Reset the pending indicator once a fresh `report` prop lands after a save
  // action revalidates (saveVisitReportAction doesn't redirect on plain saves).
  const [prevReport, setPrevReport] = useState(report);
  if (report !== prevReport) {
    setPrevReport(report);
    setPendingIntent(null);
  }

  const handleFormChange = useCallback(
    (formId: string, formName: string, answers: Record<string, Json>) => {
      setCurrentFormId(formId);
      setCurrentFormName(formName);
      setCurrentAnswers(answers);
    },
    []
  );

  return (
    <main className="flex flex-col gap-0.5">
      <header className="flex items-center gap-1 bg-pp-deep py-2 pl-1 pr-4 text-white">
        <LoadingLink
          aria-label="Back to Today"
          className="grid h-11 w-11 shrink-0 place-items-center text-2xl"
          href="/activities"
        >
          ←
        </LoadingLink>
        <div className="min-w-0">
          <h1 className="truncate font-semibold">{store.name}</h1>
          <p className="truncate text-[13px] text-pp-soft">
            {[store.address, store.city, store.country].filter(Boolean).join(", ") ||
              "No address provided"}
          </p>
        </div>
      </header>
      <section className="space-y-1 bg-pp-deep px-4 py-4 text-white">
        <p className="text-[13px] text-pp-soft">
          {report.checked_out_at ? "Time on shift · checked out" : "Time on shift"} · checked in{" "}
          {formatTime(report.started_at)}
        </p>
        <ShiftTimer endedAt={report.checked_out_at} startedAt={report.started_at} />
      </section>
      {report.status === "rejected" && report.review_note ? (
        <p className="bg-pp-red px-4 py-3 text-sm font-semibold text-white">{report.review_note}</p>
      ) : null}

      <form
        action={saveAction}
        className="hidden"
        id={visitFormId}
        onSubmit={(event) => {
          const submitter = (event.nativeEvent as SubmitEvent)
            .submitter as HTMLButtonElement | null;
          setPendingIntent(submitter?.value === "submit" ? "submit" : "save");
        }}
      >
        <input name="reportId" type="hidden" value={report.id} />
        <input name="storeId" type="hidden" value={store.id} />
        <input name="formAnswersJson" type="hidden" value={JSON.stringify(currentAnswers)} />
        <input name="formId" type="hidden" value={currentFormId} />
        <input name="formName" type="hidden" value={currentFormName} />
      </form>

      <VoiceNoteRecorder initialNotes={voiceNotes} reportId={report.id} storeId={store.id} />

      <section className="space-y-3 bg-white px-4 py-3.5">
        {selectedForm ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="min-w-0 truncate text-lg font-bold">{selectedForm.name}</h2>
              <span className="shrink-0 text-[13px] text-pp-muted">
                {Object.keys(currentAnswers).length > 0
                  ? `Draft · ${answeredRequired} of ${formSummary.requiredNames.length} required`
                  : "Not started"}
              </span>
            </div>
            <p className="text-sm text-pp-muted">
              {formSummary.total} fields · {formSummary.requiredNames.length} required
              {selectedForm.description ? ` · ${selectedForm.description}` : ""}
            </p>
            <button
              className="h-14 w-full bg-pp-ink text-sm font-bold text-white"
              onClick={() => setFormOpen(true)}
              type="button"
            >
              {Object.keys(currentAnswers).length > 0 ? "Continue form" : "Open form"}
            </button>
          </>
        ) : (
          <p className="bg-pp-amber p-3 text-sm font-semibold">
            No form is assigned to this place yet.
          </p>
        )}
      </section>

      {saveState.error ? (
        <p className="bg-pp-red px-4 py-3 text-sm font-semibold text-white" role="alert">
          {saveState.error}
        </p>
      ) : null}
      <button
        className="min-h-12 w-full border-2 border-pp-ink bg-white text-sm font-bold"
        disabled={pendingIntent !== null}
        form={visitFormId}
        name="intent"
        type="submit"
        value="save"
      >
        <ButtonLoader
          label="Save progress"
          loading={pendingIntent === "save"}
          loadingLabel="Saving..."
        />
      </button>
      <button
        className="min-h-[60px] w-full bg-pp-green text-[17px] font-bold text-white disabled:cursor-not-allowed disabled:bg-pp-off disabled:text-pp-ink"
        disabled={!hasSavedForm || pendingIntent !== null}
        form={visitFormId}
        name="intent"
        type="submit"
        value="submit"
      >
        <ButtonLoader
          label={hasSavedForm ? "Check out & submit" : "Save a form to check out"}
          loading={pendingIntent === "submit"}
          loadingLabel="Submitting..."
        />
      </button>

      <div
        aria-hidden={!formOpen}
        className={[
          "fixed inset-0 z-[70] bg-card transition",
          formOpen ? "visible opacity-100" : "invisible pointer-events-none opacity-0"
        ].join(" ")}
      >
        <div className="flex h-dvh flex-col">
          <header className="flex h-[72px] shrink-0 items-center justify-between gap-4 bg-pp-deep px-5 text-white sm:px-8">
            <div className="flex min-w-0 items-center gap-4">
              <button
                aria-label="Close form"
                className="grid h-10 w-10 shrink-0 place-items-center transition hover:bg-white/10"
                onClick={() => setFormOpen(false)}
                type="button"
              >
                <CloseIcon />
              </button>
              <h2 className="truncate text-xl font-bold">{currentFormName || "Assigned form"}</h2>
            </div>
            <span className="text-sm text-white/75">Visit form</span>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto bg-card">
            <div className="mx-auto max-w-3xl px-5 py-7 sm:px-8">
              <AssignedSurveyForm
                forms={assignedForms}
                formId={visitFormId}
                initialAnswers={formAnswers}
                initialFormId={report.form_id}
                reportId={report.id}
                storeId={store.id}
                onChange={handleFormChange}
              />
            </div>
          </div>

          <footer className="shrink-0 border-t border-border bg-card px-5 py-4 sm:px-8">
            <div className="mx-auto flex max-w-3xl gap-3">
              <button
                className="h-12 flex-1 border-2 border-pp-ink bg-white text-sm font-bold text-pp-ink"
                onClick={() => setFormOpen(false)}
                type="button"
              >
                Close
              </button>
              <button
                className="h-12 flex-1 bg-pp-green text-sm font-bold text-white disabled:opacity-60"
                disabled={pendingIntent !== null}
                form={visitFormId}
                name="intent"
                onClick={() => setFormOpen(false)}
                type="submit"
                value="save"
              >
                <ButtonLoader
                  label="Save & close"
                  loading={pendingIntent === "save"}
                  loadingLabel="Saving..."
                />
              </button>
            </div>
          </footer>
        </div>
      </div>
    </main>
  );
}

function getFormSummary(schema: Json | undefined) {
  const fields: Array<{ name: string; required: boolean }> = [];

  function visit(value: unknown) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }

    const record = value as Record<string, unknown>;
    if (typeof record.name === "string" && typeof record.type === "string") {
      fields.push({ name: record.name, required: record.isRequired === true });
    }
    Object.values(record).forEach(visit);
  }

  visit(schema);
  return {
    requiredNames: fields.filter((field) => field.required).map((field) => field.name),
    total: fields.length
  };
}

function hasAnswer(value: Json | undefined) {
  if (value == null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function CloseIcon() {
  return (
    <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" strokeWidth="2" />
    </svg>
  );
}
