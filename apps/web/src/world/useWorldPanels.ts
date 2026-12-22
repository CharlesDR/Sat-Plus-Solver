/** Which world panel is picked, whether it is open, and bringing it into view. */
import { useCallback, useEffect, useId, useState } from 'react';

export const TABS = [
  'Ledger',
  'Factories',
  'Links',
  'Shortfalls',
  'Spare',
  'Power',
  'Nodes',
  'Groups',
] as const;
export type Tab = (typeof TABS)[number];

export interface WorldPanelsState {
  /** Prefix of the tabs' and the panel's element ids. */
  id: string;
  tab: Tab;
  open: boolean;
  setOpen(open: boolean): void;
  /** Opens a tab where it is. */
  setTab(tab: Tab): void;
  /** Opens a tab and scrolls it into view. */
  showTab(tab: Tab): void;
}

/** Whether the world panels were open when the world view was last shown. */
let panelWasOpen = false;

/**
 * The panels start collapsed to the tab row, so the canvas gets the height;
 * picking a tab opens them, and they stay as left for this page visit (UX-A).
 */
export function useWorldPanels(): WorldPanelsState {
  const id = useId();
  const [tab, pickTab] = useState<Tab>('Factories');
  const [open, openPanel] = useState(() => panelWasOpen);
  const setOpen = useCallback((next: boolean) => {
    panelWasOpen = next;
    openPanel(next);
  }, []);
  const setTab = useCallback(
    (t: Tab) => {
      pickTab(t);
      setOpen(true);
    },
    [setOpen],
  );
  // A panel opened from its tab, the tab keys or a diagnostic comes into view,
  // since on a laptop it opens below the fold (UV-2). A link drawn on the
  // canvas marks its row and scrolls that instead.
  const [reveal, setReveal] = useState(0);
  const showTab = useCallback(
    (t: Tab) => {
      setTab(t);
      setReveal((k) => k + 1);
    },
    [setTab],
  );
  useEffect(() => {
    if (reveal) document.getElementById(`${id}-panel`)?.scrollIntoView({ block: 'nearest' });
  }, [reveal, id]);
  return { id, tab, open, setOpen, setTab, showTab };
}
