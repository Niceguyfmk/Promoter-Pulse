"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Model } from "survey-core";
import { Survey } from "survey-react-ui";
import "survey-core/survey-core.css";
import { promoterShiftFormTheme } from "../lib/theme";

import type { Json } from "@/shared/supabase/database.types";
import { normalizeSurveyAnswers } from "../lib/survey-schema";
import { hidePickedChoices } from "../lib/unique-choices";
import { uploadSurveyFileAction } from "@/features/attendance/server/visit-report-actions";
import { useLoading } from "@/shared/loading";

export type AssignedFormOption = {
  description: string | null;
  id: string;
  name: string;
  schema_json: Json;
};

export function AssignedSurveyForm({
  forms,
  formId,
  initialAnswers,
  initialFormId,
  reportId,
  storeId,
  onChange
}: {
  forms: AssignedFormOption[];
  formId: string;
  initialAnswers: Record<string, Json>;
  initialFormId: string | null;
  reportId: string;
  storeId: string;
  onChange: (formId: string, formName: string, answers: Record<string, Json>) => void;
}) {
  const isMounted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false
  );
  const [selectedFormId, setSelectedFormId] = useState(initialFormId ?? forms[0]?.id ?? "");
  const { trackOperation } = useLoading();

  const effectiveSelectedFormId =
    forms.find((form) => form.id === selectedFormId)?.id ?? forms[0]?.id ?? "";
  const selectedForm = forms.find((form) => form.id === effectiveSelectedFormId) ?? null;

  const surveyModel = useMemo(() => {
    if (!selectedForm) {
      return null;
    }

    const nextModel = new Model(selectedForm.schema_json);
    nextModel.applyTheme(promoterShiftFormTheme);
    hidePickedChoices(nextModel);
    nextModel.showCompletedPage = false;
    nextModel.completeText = "Save form";
    nextModel.data = normalizeSurveyAnswers(initialAnswers);

    // Keep SurveyJS completion aligned with the outer visit report save action.
    nextModel.onCompleting.add((_, options) => {
      options.allowComplete = false;

      const submitBtn = document.querySelector(
        `button[form="${formId}"][value="save"]`
      ) as HTMLButtonElement | null;
      if (submitBtn) {
        submitBtn.click();
      } else {
        const form = document.getElementById(formId) as HTMLFormElement | null;
        if (form) {
          const hiddenIntent = document.createElement("input");
          hiddenIntent.type = "hidden";
          hiddenIntent.name = "intent";
          hiddenIntent.value = "save";
          form.appendChild(hiddenIntent);
          form.requestSubmit();
          hiddenIntent.remove();
        }
      }
    });

    nextModel.onUploadFiles.add((_, options) => {
      const promises = options.files.map(async (file) => {
        const formData = new FormData();
        formData.append("reportId", reportId);
        formData.append("storeId", storeId);
        formData.append("file", file);
        const result = await trackOperation(uploadSurveyFileAction(formData), {
          kind: "upload",
          label: `Uploading ${file.name}`
        });
        return { file, content: result.content };
      });

      Promise.all(promises)
        .then((results) => {
          options.callback("success", results);
        })
        .catch((err) => {
          options.callback("error", err instanceof Error ? err.message : "Upload failed");
        });
    });

    return nextModel;
  }, [formId, initialAnswers, reportId, selectedForm, storeId, trackOperation]);

  useEffect(() => {
    if (!surveyModel) {
      return;
    }

    const update = () => {
      onChange(effectiveSelectedFormId, selectedForm?.name ?? "", surveyModel.data ?? {});
    };

    update();

    surveyModel.onValueChanged.add(update);
    surveyModel.onCurrentPageChanged.add(update);

    return () => {
      surveyModel.onValueChanged.remove(update);
      surveyModel.onCurrentPageChanged.remove(update);
    };
  }, [effectiveSelectedFormId, onChange, selectedForm?.name, surveyModel]);

  if (forms.length === 0) {
    return (
      <div className="rounded-xl border border-warning/30 bg-warning-tint p-4 text-sm leading-6 text-warning">
        No forms are assigned to this place yet. Ask your manager to assign a form before submitting
        a visit report.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <label className="block">
        <span className="text-sm font-bold text-text">Assigned form</span>
        <select
          className="mt-3 h-11 w-full rounded-lg border border-border px-3 text-sm outline-none focus:border-pp-green focus:ring-1 focus:ring-pp-green"
          onChange={(event) => setSelectedFormId(event.target.value)}
          value={effectiveSelectedFormId}
        >
          {forms.map((form) => (
            <option key={form.id} value={form.id}>
              {form.name}
            </option>
          ))}
        </select>
      </label>

      {selectedForm?.description ? (
        <p className="rounded-xl bg-surface px-4 py-3 text-sm leading-6 text-text-2">
          {selectedForm.description}
        </p>
      ) : null}

      {isMounted && surveyModel ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card p-4">
          <Survey key={selectedForm?.id ?? "survey"} model={surveyModel} />
        </div>
      ) : (
        <div className="min-h-40 rounded-xl border border-border bg-surface" />
      )}
    </div>
  );
}
