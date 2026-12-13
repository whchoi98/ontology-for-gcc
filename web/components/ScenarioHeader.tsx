// Header of a scenario page: the scenario letter (A–N), its Korean title and
// the pipeline the page runs on (BM25 / KNN / RRF / Cypher / …). Also used by
// the object explorer, the meta pages and the ops console, which omit the
// letter.
//
// The active persona is not repeated here — the persona switch sits in the
// same row (see LayoutShell).

import { PageHeader } from "./PageHeader";

interface Props {
  scenario?: string;           // "A" .. "N" (omit for objects / meta / ops)
  title: string;
  /** What the page runs on, in one line. Only name what the API does. */
  tech: string;
  rightSlot?: React.ReactNode; // optional extras (counts, toggle buttons)
}

export function ScenarioHeader({ scenario, title, tech, rightSlot }: Props) {
  return (
    <PageHeader code={scenario} title={title} meta={tech}>
      {rightSlot}
    </PageHeader>
  );
}
