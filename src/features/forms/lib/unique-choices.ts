import type { Model } from "survey-core";

type MatrixWithColumns = {
  value?: Array<Record<string, unknown>>;
  getColumnByName?: (name: string) => { isUnique?: boolean } | null;
};

/**
 * In a table column marked `isUnique`, leave out choices already picked in another row.
 * SurveyJS on its own only shows an error after the duplicate has been picked.
 */
export function hidePickedChoices(model: Model) {
  model.onShowingChoiceItem.add((_, options) => {
    const cell = options.question;
    const matrix = cell.parentQuestion as unknown as MatrixWithColumns | null;

    if (!matrix?.getColumnByName?.(cell.name)?.isUnique || !Array.isArray(matrix.value)) {
      return;
    }

    const picked = options.item.value;
    if (cell.value !== picked && matrix.value.some((row) => row[cell.name] === picked)) {
      options.visible = false;
    }
  });
}
