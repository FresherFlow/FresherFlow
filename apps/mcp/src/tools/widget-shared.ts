import { z } from 'zod';
import { JOB_CARDS_URI } from '../widget/job-cards-resource.js';

/**
 * Registration fragments shared identically by the four display-only widget
 * tools (show_job_cards, show_job_detail, show_company,
 * show_submission_result).
 *
 * This module, not schemas.ts: that file is the submit_opportunity contract,
 * and importing the widget resource URI there would pull the widget HTML
 * into every schema consumer. Here the only imports are zod and the URI
 * constant, so no tool-to-tool cycle is introduced.
 */
export const WIDGET_DISPLAY_ANNOTATIONS = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
};

export const WIDGET_UI_META = { ui: { resourceUri: JOB_CARDS_URI } };

export const DISPLAYED_TRUE_SCHEMA = z.literal(true);
