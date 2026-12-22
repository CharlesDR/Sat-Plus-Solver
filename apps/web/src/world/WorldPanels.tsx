/** The world view's tab row and the open tab's panel. */
import type { World } from '@sps/world';
import { useMemo, type KeyboardEvent } from 'react';
import type { Names } from '../diagnostics';
import type { Catalog, WorldAction, WorldSummary } from '../solver/protocol';
import type { SolveOutcome } from '../solver/client';
import type { WorldStore } from '../store';
import type { LinkDraft } from './LinkEditor';
import {
  FactoriesPanel,
  GroupsPanel,
  LedgerPanel,
  LinksPanel,
  NodesPanel,
  PowerPanel,
  SparePanel,
} from './Panels';
import { ShortfallPanel } from './ShortfallPanel';
import { TABS, type Tab, type WorldPanelsState } from './useWorldPanels';
import { spareRows } from './viewModel';

/** The ARIA tab pattern: arrows move and select, Home/End jump to the ends. */
function nextTab(key: string, k: number): number | undefined {
  if (key === 'ArrowRight') return (k + 1) % TABS.length;
  if (key === 'ArrowLeft') return (k - 1 + TABS.length) % TABS.length;
  if (key === 'Home') return 0;
  if (key === 'End') return TABS.length - 1;
  return undefined;
}

export function WorldPanels(props: {
  panels: WorldPanelsState;
  world: World;
  store: WorldStore;
  catalog: Catalog;
  summary: WorldSummary | undefined;
  busy: boolean;
  names: Names;
  itemName(id: string): string;
  traceItem: string | undefined;
  onTrace(item: string | undefined): void;
  /** The link just drawn on the canvas, marked in the Links tab. */
  drawn: string | undefined;
  onDraft(draft: LinkDraft): void;
  onEditLink(id: string): void;
  onOpen(factoryId: string): void;
  onSizePower(factoryId: string): void;
  run(action: WorldAction): Promise<SolveOutcome | null>;
}) {
  const { panels, world, store, catalog, summary, names, itemName, onDraft, onOpen } = props;
  const { id, tab } = panels;
  const spare = useMemo(
    () => (summary ? spareRows(summary, names.factory, names.item).length : 0),
    [summary, names],
  );
  /** The number beside a tab's name; Shortfalls and Spare show none at 0. */
  const counts: Partial<Record<Tab, number>> = {
    Factories: world.factories.length,
    Links: world.links.length,
    Groups: world.groups.length,
    ...(summary?.shortfalls.length ? { Shortfalls: summary.shortfalls.length } : {}),
    ...(spare ? { Spare: spare } : {}),
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const next = nextTab(e.key, TABS.indexOf(tab));
    if (next === undefined) return;
    e.preventDefault();
    panels.showTab(TABS[next]!);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  };

  return (
    <>
      <div className="tabs-row">
        <div className="tabs" role="tablist" aria-label="World panels" onKeyDown={onKeyDown}>
          {TABS.map((t, k) => (
            <button
              key={t}
              id={`${id}-tab-${k}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls={summary && panels.open ? `${id}-panel` : undefined}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => panels.showTab(t)}
            >
              <span data-help={`tab:${t}`}>{t}</span>
              {counts[t] !== undefined && (
                <>
                  {' '}
                  <span className="tab-count">{counts[t]}</span>
                </>
              )}
            </button>
          ))}
        </div>
        {panels.open && (
          <button
            type="button"
            className="link-button tabs-collapse"
            aria-expanded="true"
            onClick={() => panels.setOpen(false)}
          >
            Hide panel
          </button>
        )}
      </div>
      {summary && panels.open && (
        <section
          id={`${id}-panel`}
          className="summary panel"
          role="tabpanel"
          aria-label={tab}
          tabIndex={0}
        >
          {tab === 'Ledger' && (
            <LedgerPanel
              summary={summary}
              itemName={itemName}
              traceItem={props.traceItem}
              onTrace={props.onTrace}
            />
          )}
          {tab === 'Factories' && (
            <FactoriesPanel
              world={world}
              summary={summary}
              store={store}
              itemName={itemName}
              onOpen={onOpen}
            />
          )}
          {tab === 'Links' && (
            <LinksPanel
              world={world}
              summary={summary}
              store={store}
              itemName={itemName}
              highlight={props.drawn}
              onAdd={() => {
                const [a, b] = world.factories;
                if (a && b) onDraft({ from: a.id, to: b.id });
              }}
              onEdit={props.onEditLink}
            />
          )}
          {tab === 'Shortfalls' && (
            <ShortfallPanel
              world={world}
              summary={summary}
              store={store}
              catalog={catalog}
              itemName={itemName}
              run={props.run}
            />
          )}
          {tab === 'Spare' && (
            <SparePanel
              world={world}
              summary={summary}
              itemName={itemName}
              onLink={(from, item) => {
                const to = world.factories.find((f) => f.id !== from);
                if (to) onDraft({ from, to: to.id, item });
              }}
            />
          )}
          {tab === 'Power' && (
            <PowerPanel
              world={world}
              summary={summary}
              busy={props.busy}
              onSizePower={props.onSizePower}
            />
          )}
          {tab === 'Nodes' && <NodesPanel world={world} summary={summary} catalog={catalog} />}
          {tab === 'Groups' && <GroupsPanel world={world} summary={summary} store={store} />}
        </section>
      )}
    </>
  );
}
